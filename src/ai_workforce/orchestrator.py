import threading
from dataclasses import dataclass
from typing import Any, Optional

from .agents import (
    MAX_REPLANS_PER_RUN,
    MAX_STEPS_PER_RUN,
    AgentContext,
    CriticAgent,
    ManagerAgent,
    PlannerAgent,
    PlanValidationError,
)
from .db import Repository
from .llm import LLMProvider, extract_terms
from .models import RiskLevel, Run, RunStatus, StepStatus, utc_now
from .policy import PolicyEngine, PolicyViolation
from .telemetry import NullTracer
from .tools import ToolContext, ToolRegistry


class RunNotFound(KeyError):
    pass


class InvalidTransition(ValueError):
    pass


class RunCancelled(RuntimeError):
    pass


PUBLIC_CONTEXT_EXCLUDE = {"delegation"}


@dataclass(frozen=True)
class ExecutionConfig:
    """Agentic capabilities a run may use. Evaluation baselines switch these off."""

    model_planning: bool = True
    max_replans: int = 2
    verify_grounding: bool = True
    use_memory: bool = True
    # v3 options. Defaults reproduce the benchmarked v2 behaviour.
    memory_mode: str = "bm25"  # "bm25" | "adaptive" (relevance x quality x recency, pins)
    learn_insights: bool = False  # store run-specific observations next to each lesson
    prune_unsupported: bool = False  # drop claims still unsupported after the revision


class WorkforceOrchestrator:
    def __init__(
        self,
        repository: Repository,
        provider: LLMProvider,
        tools: ToolRegistry,
        auto_approve: bool = False,
        config: Optional[ExecutionConfig] = None,
        policy: Optional[PolicyEngine] = None,
        tracer: Optional[NullTracer] = None,
        judge: Optional[Any] = None,
    ):
        self.repository = repository
        self.provider = provider
        self.tools = tools
        self.auto_approve = auto_approve
        self.config = config or ExecutionConfig()
        self.policy = policy  # None keeps the v2 rule: only high-risk steps need approval.
        self.tracer = tracer or NullTracer()
        self.manager = ManagerAgent()
        self.planner = PlannerAgent(provider, tools)
        self.critic = CriticAgent(provider, repository, judge)
        self._run_locks: dict[str, threading.Lock] = {}
        self._lock_guard = threading.Lock()
        self._cancel_requested: set[str] = set()

    def create_run(self, objective: str, context: Optional[dict[str, Any]] = None) -> Run:
        if not objective.strip():
            raise ValueError("Objective cannot be empty")
        run = Run(objective=objective.strip(), context=context or {})
        run.context.setdefault("_replans", 0)
        run.context.setdefault("_repairs", 0)
        run.context.setdefault("_revisions", 0)
        run.context.setdefault("_step_attempts", 0)
        run.context.setdefault("_observations", [])
        self.repository.save_run(run)
        self.repository.add_event(run.id, "run.created", "user", {"objective": run.objective})
        return run

    def execute(self, run_id: str) -> Run:
        lock = self._get_lock(run_id)
        if not lock.acquire(blocking=False):
            run = self.repository.get_run(run_id)
            if run is None:
                raise RunNotFound(run_id)
            return run
        try:
            with self.tracer.span("run", "run", run_id=run_id) as span:
                run = self._execute_locked(run_id)
                span.set(status=run.status.value, steps=len(run.plan))
                return run
        finally:
            lock.release()

    def _execute_locked(self, run_id: str) -> Run:
        run = self._require_run(run_id)
        # A paused run resumes only through resolve_approval, which moves it to QUEUED first.
        if run.status in {
            RunStatus.COMPLETED,
            RunStatus.REJECTED,
            RunStatus.FAILED,
            RunStatus.WAITING_APPROVAL,
            RunStatus.CANCELLED,
        }:
            return run
        was_resuming = bool(run.plan)
        claimed_status = run.status
        run.status = RunStatus.RUNNING
        run.error = None
        run.updated_at = utc_now()
        if not self.repository.save_run_if_status(run, claimed_status):
            return self._require_run(run_id)
        self.repository.add_event(
            run.id, "run.resumed" if was_resuming else "run.started", "manager", {}
        )
        try:
            if not run.plan:
                self._create_initial_plan(run)

            while True:
                replanned = False
                approved = set(run.context.get("_approved_steps", []))
                prior_outputs = [step.output for step in run.plan if step.output]
                for step in run.plan:
                    if step.status == StepStatus.COMPLETED:
                        continue
                    self._check_cancelled(run)
                    if self._needs_approval(run, step) and step.id not in approved:
                        if self.auto_approve:
                            approved.add(step.id)
                            run.context["_approved_steps"] = sorted(approved)
                            self.repository.add_event(
                                run.id, "approval.auto_granted", "policy", {"step_id": step.id}
                            )
                        else:
                            step.status = StepStatus.WAITING_APPROVAL
                            run.status = RunStatus.WAITING_APPROVAL
                            run.updated_at = utc_now()
                            self.repository.save_run(run)
                            self.repository.add_event(
                                run.id,
                                "approval.requested",
                                "policy",
                                {
                                    "step_id": step.id,
                                    "title": step.title,
                                    "risk": step.risk.value,
                                    "grounding_passed": run.context.get("_draft_review", {}).get(
                                        "passed"
                                    ),
                                },
                            )
                            return run
                    if int(run.context.get("_step_attempts", 0)) >= MAX_STEPS_PER_RUN:
                        raise RuntimeError("Global eight-step execution budget exhausted")
                    run.context["_step_attempts"] = int(
                        run.context.get("_step_attempts", 0)
                    ) + 1
                    step.status = StepStatus.RUNNING
                    self.repository.save_run(run)
                    self.repository.add_event(
                        run.id,
                        "step.started",
                        step.agent,
                        {
                            "step_id": step.id,
                            "tool": step.tool,
                            "arguments": step.arguments,
                        },
                    )
                    try:
                        with self.tracer.span(
                            f"tool:{step.tool}", "tool", step_id=step.id, agent=step.agent,
                            risk=step.risk.value,
                        ):
                            step.output = self._execute_step(run, step, prior_outputs)
                    except Exception as exc:
                        error = f"{type(exc).__name__}: {exc}"
                        step.status = StepStatus.FAILED
                        step.output = {"error": error}
                        self.repository.save_run(run)
                        self.repository.add_event(
                            run.id,
                            "step.failed",
                            step.agent,
                            {"step_id": step.id, "tool": step.tool, "error": error},
                        )
                        if self._replan(run, step, error):
                            replanned = True
                            break
                        raise
                    prior_outputs.append(step.output)
                    step.status = StepStatus.COMPLETED
                    self.repository.save_run(run)
                    self.repository.add_event(
                        run.id,
                        "step.completed",
                        step.agent,
                        {"step_id": step.id, "output": step.output},
                    )
                    if step.tool == "content.synthesize" and self.config.verify_grounding:
                        grounding = self._verify_and_revise(run, step, prior_outputs)
                        if not grounding["passed"]:
                            error = "Grounding review failed after the allowed writer revision"
                            step.status = StepStatus.FAILED
                            self.repository.save_run(run)
                            self.repository.add_event(
                                run.id,
                                "step.failed",
                                step.agent,
                                {"step_id": step.id, "tool": step.tool, "error": error},
                            )
                            if self._replan(run, step, error):
                                replanned = True
                                break
                            raise RuntimeError(error)
                if replanned:
                    continue
                break

            with self.tracer.span("critic.evaluate", "critic"):
                review = self.critic.evaluate(run)
            if self.config.learn_insights:
                self._store_insights(run, review)
            run.result = {
                "summary": "All delegated tasks completed successfully.",
                "artifacts": [step.output for step in run.plan if step.output],
                "review": review,
                "execution": {
                    "planner": run.context.get("_plan_source"),
                    "repairs": run.context.get("_repairs", 0),
                    "replans": run.context.get("_replans", 0),
                    "draft_revisions": run.context.get("_revisions", 0),
                    "step_attempts": run.context.get("_step_attempts", 0),
                },
            }
            run.status = RunStatus.COMPLETED
            run.updated_at = utc_now()
            self.repository.save_run(run)
            self.repository.add_event(run.id, "run.completed", "manager", {"review": review})
            return run
        except RunCancelled:
            self._cancel_requested.discard(run.id)
            run.status = RunStatus.CANCELLED
            run.error = "Cancelled by an operator"
            run.updated_at = utc_now()
            for step in run.plan:
                if step.status in {StepStatus.PENDING, StepStatus.RUNNING}:
                    step.status = StepStatus.REJECTED
            self.repository.save_run(run)
            self.repository.add_event(run.id, "run.cancelled", "human", {})
            return run
        except Exception as exc:
            run.status = RunStatus.FAILED
            run.error = f"{type(exc).__name__}: {exc}"
            run.updated_at = utc_now()
            self.repository.save_run(run)
            self.repository.add_event(run.id, "run.failed", "manager", {"error": run.error})
            return run

    def _create_initial_plan(self, run: Run) -> None:
        with self.tracer.span("planner", "agent", agent="planner"):
            self._create_initial_plan_traced(run)

    def _create_initial_plan_traced(self, run: Run) -> None:
        agent_context = AgentContext(run=run, memories=self._retrieve_lessons(run))
        run.context["delegation"] = self.manager.delegate(agent_context)
        run.context["delegation"]["budget"]["max_replans"] = self._max_replans
        if self.config.model_planning:
            source = self._plan_with_model(run, agent_context)
        else:
            run.plan = self.planner.fallback_plan(agent_context)
            source = "fixed_pipeline"
        run.context["_plan_source"] = source
        self.repository.save_run(run)
        self.repository.add_event(
            run.id,
            "plan.created",
            "planner",
            {"source": source, "steps": [step.to_dict() for step in run.plan]},
        )

    def _plan_with_model(self, run: Run, agent_context: AgentContext) -> str:
        try:
            run.plan = self.planner.create_plan(agent_context)
            return "model"
        except PlanValidationError as first_error:
            run.context["_repairs"] = 1
            self.repository.add_event(
                run.id, "plan.invalid", "validator", {"error": str(first_error), "attempt": 1}
            )
            try:
                run.plan = self.planner.create_plan(
                    agent_context, validation_error=str(first_error)
                )
                self.repository.add_event(
                    run.id, "plan.repaired", "planner", {"error": str(first_error)}
                )
                return "model_repair"
            except PlanValidationError as second_error:
                run.plan = self.planner.fallback_plan(agent_context)
                self.repository.add_event(
                    run.id,
                    "plan.fallback",
                    "planner",
                    {"errors": [str(first_error), str(second_error)]},
                )
                return "deterministic_fallback"

    def _retrieve_lessons(self, run: Run) -> list[dict[str, Any]]:
        if not self.config.use_memory:
            return []
        terms = extract_terms(run.objective)
        if self.config.memory_mode == "adaptive":
            memories = self.repository.recall_memories(terms, limit=3)
            self.repository.mark_memories_used([memory["id"] for memory in memories])
            for memory in memories:
                if memory.get("insights"):
                    memory["lesson"] = (
                        f"{memory['lesson']} Observed: {'; '.join(memory['insights'][:3])}"
                    )
            return memories
        return self.repository.search_memories(terms, limit=3)

    # ------------------------------------------------------------------ v3 governance helpers

    def _needs_approval(self, run: Run, step: Any) -> bool:
        if self.policy is None:
            return step.risk == RiskLevel.HIGH
        decisions = run.context.setdefault("_policy", {})
        decision = self.policy.evaluate(step.tool, step.risk, step.arguments, run.context)
        if step.id not in decisions:
            self.repository.add_event(
                run.id,
                "policy.evaluated",
                "policy",
                {"step_id": step.id, "tool": step.tool, **decision.to_dict()},
            )
        decisions[step.id] = decision.to_dict()
        if decision.effective_risk != step.risk:
            step.risk = decision.effective_risk
        if decision.action == "deny":
            step.status = StepStatus.FAILED
            step.output = {"error": "; ".join(decision.reasons), "policy": decision.to_dict()}
            self.repository.save_run(run)
            self.repository.add_event(
                run.id, "policy.denied", "policy", {"step_id": step.id, **decision.to_dict()}
            )
            raise PolicyViolation("; ".join(decision.reasons))
        return decision.action == "require_approval"

    def _check_cancelled(self, run: Run) -> None:
        if run.id in self._cancel_requested:
            raise RunCancelled(run.id)

    def cancel(self, run_id: str) -> Run:
        run = self._require_run(run_id)
        if run.status.value in {"completed", "failed", "rejected", "cancelled"}:
            raise InvalidTransition(f"Run is already {run.status.value}")
        if run.status == RunStatus.RUNNING:
            self._cancel_requested.add(run_id)
            self.repository.add_event(run_id, "run.cancel_requested", "human", {})
            return run
        previous = run.status
        run.status = RunStatus.CANCELLED
        run.error = "Cancelled by an operator"
        run.updated_at = utc_now()
        for step in run.plan:
            if step.status in {StepStatus.PENDING, StepStatus.WAITING_APPROVAL}:
                step.status = StepStatus.REJECTED
        if not self.repository.save_run_if_status(run, previous):
            raise InvalidTransition("Run changed state while cancelling; refresh and retry")
        self.repository.add_event(run_id, "run.cancelled", "human", {"from": previous.value})
        return run

    def replay(self, run_id: str) -> Run:
        """Start a fresh run with the same objective and user-supplied context."""
        source = self._require_run(run_id)
        context = {
            key: value
            for key, value in source.context.items()
            if not key.startswith("_") and key not in PUBLIC_CONTEXT_EXCLUDE
        }
        context["replay_of"] = run_id
        return self.create_run(source.objective, context)

    def feedback(self, run_id: str, rating: int, comment: str = "") -> dict[str, Any]:
        """Human feedback (thumbs up/down) reinforces or weakens the run's stored lessons."""
        self._require_run(run_id)
        rating = 1 if rating > 0 else -1
        record = self.repository.add_feedback(run_id, rating, comment[:1000])
        adjusted = self.repository.adjust_run_memories(run_id, 0.1 * rating)
        record["lessons_adjusted"] = adjusted
        self.repository.add_event(
            run_id, "feedback.recorded", "human",
            {"rating": rating, "comment": comment[:200], "lessons_adjusted": adjusted},
        )
        return record

    def _store_insights(self, run: Run, review: dict[str, Any]) -> None:
        insights: list[str] = []
        for observation in run.context.get("_observations", [])[:3]:
            insights.append(
                f"{observation.get('tool')} failed ({str(observation.get('error'))[:80]}) "
                "and the planner recovered by replanning"
            )
        for step in run.plan:
            output = step.output or {}
            for item in output.get("quarantined", [])[:2]:
                insights.append(f"source '{item.get('title')}' was quarantined as an injection")
        if int(run.context.get("_revisions", 0)):
            insights.append("the first draft failed grounding and needed one critic revision")
        grounding = review.get("grounding", {})
        if grounding.get("faithfulness") is not None:
            insights.append(f"semantic faithfulness was {grounding['faithfulness']}")
        if insights:
            self.repository.set_memory_insights(run.id, insights[:5])

    def _execute_step(
        self, run: Run, step: Any, prior_outputs: list[dict[str, Any]]
    ) -> dict[str, Any]:
        tool = self.tools.get(step.tool)
        inputs = dict(run.context)
        inputs.update(step.arguments)
        return tool.execute(
            ToolContext(
                run_id=run.id,
                step_id=step.id,
                objective=run.objective,
                instruction=step.instruction,
                prior_outputs=prior_outputs,
                inputs=inputs,
            )
        )

    def _replan(self, run: Run, failed_step: Any, error: str) -> bool:
        with self.tracer.span("replanner", "agent", failed_tool=failed_step.tool):
            return self._replan_traced(run, failed_step, error)

    def _replan_traced(self, run: Run, failed_step: Any, error: str) -> bool:
        replans = int(run.context.get("_replans", 0))
        observation = {"tool": failed_step.tool, "step_id": failed_step.id, "error": error}
        run.context.setdefault("_observations", []).append(observation)
        self.repository.save_run(run)
        self.repository.add_event(run.id, "step.observed", "manager", observation)
        if (
            replans >= self._max_replans
            or int(run.context.get("_step_attempts", 0)) >= MAX_STEPS_PER_RUN
        ):
            return False
        run.context["_replans"] = replans + 1
        completed_steps = [
            step
            for step in run.plan
            if step.status == StepStatus.COMPLETED and step.id != failed_step.id
        ]
        completed_tools = [step.tool for step in completed_steps]
        context = AgentContext(run=run, memories=self._retrieve_lessons(run))
        try:
            remaining = self.planner.create_plan(
                context, validation_error=error, completed_tools=completed_tools
            )
            source = "model_replan"
        except PlanValidationError as plan_error:
            remaining = self.planner.fallback_plan(context, completed_tools=completed_tools)
            source = "fallback_replan"
            self.repository.add_event(
                run.id, "replan.invalid", "validator", {"error": str(plan_error)}
            )
        run.plan = completed_steps + remaining
        run.context["_plan_source"] = source
        self.repository.save_run(run)
        self.repository.add_event(
            run.id,
            "plan.replanned",
            "planner",
            {
                "attempt": run.context["_replans"],
                "failed_tool": failed_step.tool,
                "error": error,
                "source": source,
                "remaining_steps": [step.to_dict() for step in remaining],
            },
        )
        return True

    @property
    def _max_replans(self) -> int:
        return min(max(self.config.max_replans, 0), MAX_REPLANS_PER_RUN)

    def _verify_and_revise(
        self, run: Run, step: Any, prior_outputs: list[dict[str, Any]]
    ) -> dict[str, Any]:
        with self.tracer.span("critic.verify", "critic") as span:
            review = self._verify_and_revise_traced(run, step, prior_outputs)
            span.set(passed=review["passed"], faithfulness=review.get("faithfulness"))
            return review

    def _verify_and_revise_traced(
        self, run: Run, step: Any, prior_outputs: list[dict[str, Any]]
    ) -> dict[str, Any]:
        review = self.critic.evaluate_draft(run)
        self.repository.add_event(run.id, "critic.checked", "critic", review)
        if not review["passed"] and int(run.context.get("_revisions", 0)) < 1:
            run.context["_revisions"] = 1
            inputs = dict(run.context)
            inputs.update(step.arguments)
            inputs["_critic_notes"] = review["notes"]
            step.output = self.tools.get(step.tool).execute(
                ToolContext(
                    run_id=run.id,
                    step_id=step.id,
                    objective=run.objective,
                    instruction=step.instruction,
                    prior_outputs=prior_outputs[:-1],
                    inputs=inputs,
                )
            )
            prior_outputs[-1] = step.output
            self.repository.save_run(run)
            self.repository.add_event(
                run.id,
                "draft.revised",
                "writer",
                {"step_id": step.id, "critic_notes": review["notes"], "output": step.output},
            )
            review = self.critic.evaluate_draft(run)
            self.repository.add_event(run.id, "critic.rechecked", "critic", review)
        if not review["passed"] and self.config.prune_unsupported:
            if self._prune_unsupported(run, step, review, prior_outputs):
                review = self.critic.evaluate_draft(run)
                self.repository.add_event(run.id, "critic.rechecked", "critic", review)
        if not review["passed"]:
            self.repository.add_event(run.id, "critic.flagged", "critic", review)
        elif self.config.prune_unsupported:
            self._screen_recommendations(run, step, prior_outputs)
        run.context["_draft_review"] = review
        self.repository.save_run(run)
        return review

    def _prune_unsupported(
        self,
        run: Run,
        step: Any,
        review: dict[str, Any],
        prior_outputs: list[dict[str, Any]],
    ) -> bool:
        """Remove claims that are still unsupported after the revision; keep verified ones.

        This only ever deletes content, so it cannot introduce an ungrounded statement. If no
        verified evidence claim would remain, nothing is pruned and the normal replan path runs.
        """
        deliverable = (step.output or {}).get("deliverable")
        if not deliverable:
            return False
        unsupported = {
            verdict["text"] for verdict in review["claim_verdicts"] if not verdict["supported"]
        }
        kept = [claim for claim in deliverable["claims"] if claim["text"] not in unsupported]
        removed = [claim for claim in deliverable["claims"] if claim["text"] in unsupported]
        if not removed or not any(claim["kind"] != "disclosure" for claim in kept):
            return False
        deliverable["claims"] = kept
        deliverable["executive_summary"] = " ".join(claim["text"] for claim in kept)
        deliverable["pruned_claims"] = [
            {"text": verdict["text"], "reason": verdict["reason"]}
            for verdict in review["claim_verdicts"]
            if not verdict["supported"]
        ]
        prior_outputs[-1] = step.output
        self.repository.save_run(run)
        self.repository.add_event(
            run.id,
            "critic.pruned",
            "critic",
            {"step_id": step.id, "removed": deliverable["pruned_claims"], "kept": len(kept)},
        )
        return True

    def _screen_recommendations(
        self, run: Run, step: Any, prior_outputs: list[dict[str, Any]]
    ) -> None:
        """Recommendations are free text, so the semantic judge screens them too.

        Each one is judged against the verified claims and the retrieved evidence; an
        "unsupported" one is dropped (never rewritten). If none survive, safe defaults are used.
        """
        judge = self.critic.judge
        deliverable = (step.output or {}).get("deliverable")
        if judge is None or judge.mode != "llm" or not deliverable:
            return
        recommendations = list(deliverable.get("recommendations", []))
        if not recommendations:
            return
        # Judge against the verified claims plus every retrieved passage, so procedural advice
        # grounded in a policy passage (e.g. "route to the approver") is not dropped.
        passages = [
            str(finding.get("content", ""))
            for other in run.plan
            for finding in (other.output or {}).get("findings", [])
            if (other.output or {}).get("grounding_mode") == "supplied_sources"
        ]
        claims = [claim.get("text", "") for claim in deliverable.get("claims", [])]
        support = " ".join(claims + passages)
        verdicts = [(item, judge.assess(item, support)) for item in recommendations]
        dropped = [
            {"text": item, "reason": verdict.get("rationale", "")}
            for item, verdict in verdicts
            if verdict.get("verdict") == "unsupported"
        ]
        if not dropped:
            return
        kept = [item for item, verdict in verdicts if verdict.get("verdict") != "unsupported"]
        deliverable["recommendations"] = kept or [
            "Review the verified findings above with the accountable owner before acting.",
            "Keep a human approval checkpoint for external actions.",
        ]
        deliverable["dropped_recommendations"] = dropped
        prior_outputs[-1] = step.output
        self.repository.save_run(run)
        self.repository.add_event(
            run.id, "critic.recommendations_screened", "critic",
            {"step_id": step.id, "dropped": dropped, "kept": len(kept)},
        )

    def resolve_approval(self, run_id: str, step_id: str, approved: bool) -> Run:
        run = self._require_run(run_id)
        if run.status != RunStatus.WAITING_APPROVAL:
            raise InvalidTransition("Run is not waiting for approval")
        step = next((candidate for candidate in run.plan if candidate.id == step_id), None)
        if step is None or step.status != StepStatus.WAITING_APPROVAL:
            raise InvalidTransition("Step is not waiting for approval")
        if not approved:
            step.status = StepStatus.REJECTED
            run.status = RunStatus.REJECTED
            run.updated_at = utc_now()
            self._record_decision(run)
            self.repository.add_event(run.id, "approval.rejected", "human", {"step_id": step.id})
            return run
        approved_steps = set(run.context.get("_approved_steps", []))
        approved_steps.add(step.id)
        run.context["_approved_steps"] = sorted(approved_steps)
        step.status = StepStatus.PENDING
        run.status = RunStatus.QUEUED
        run.updated_at = utc_now()
        self._record_decision(run)
        self.repository.add_event(run.id, "approval.granted", "human", {"step_id": step.id})
        return self.execute(run.id)

    def _record_decision(self, run: Run) -> None:
        if not self.repository.save_run_if_status(run, RunStatus.WAITING_APPROVAL):
            raise InvalidTransition("Approval was already resolved by another request")

    def detail(self, run_id: str) -> dict[str, Any]:
        run = self._require_run(run_id)
        result = run.to_dict()
        result["events"] = self.repository.get_events(run_id)
        return result

    def telemetry(self, run_id: str) -> dict[str, Any]:
        from .telemetry import summarize_spans

        self._require_run(run_id)
        spans = self.repository.get_spans(run_id)
        return {"run_id": run_id, "summary": summarize_spans(spans), "spans": spans}

    def _require_run(self, run_id: str) -> Run:
        run = self.repository.get_run(run_id)
        if run is None:
            raise RunNotFound(run_id)
        return run

    def _get_lock(self, run_id: str) -> threading.Lock:
        with self._lock_guard:
            return self._run_locks.setdefault(run_id, threading.Lock())
