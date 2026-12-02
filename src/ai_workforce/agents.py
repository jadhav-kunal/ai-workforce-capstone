import contextvars
import re
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from typing import Any, Optional

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from .db import Repository
from .llm import LLMError, LLMProvider, extract_terms
from .models import PlanStep, Run
from .tools import ToolError, ToolRegistry, planned_expression

MAX_STEPS_PER_RUN = 8
MAX_REPLANS_PER_RUN = 2


class PlanValidationError(ValueError):
    pass


class ProposedStep(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=3, max_length=120)
    agent: str = Field(min_length=2, max_length=40)
    tool: str = Field(min_length=3, max_length=80)
    instruction: str = Field(min_length=3, max_length=500)
    arguments: dict[str, Any] = Field(default_factory=dict)


class ProposedPlan(BaseModel):
    model_config = ConfigDict(extra="forbid")

    steps: list[ProposedStep] = Field(min_length=1, max_length=8)


@dataclass
class AgentContext:
    run: Run
    memories: list[dict[str, Any]]


class ManagerAgent:
    name = "manager"

    def delegate(self, context: AgentContext) -> dict[str, Any]:
        return {
            "objective": context.run.objective,
            "strategy": "plan -> execute -> observe -> verify -> approve -> learn",
            "prior_lessons": [memory["lesson"] for memory in context.memories[:3]],
            "memory_sources": [memory["source_run_id"] for memory in context.memories[:3]],
            "budget": {
                "max_steps": MAX_STEPS_PER_RUN,
                "max_replans": MAX_REPLANS_PER_RUN,
                "max_repairs": 1,
            },
        }


class PlannerAgent:
    name = "planner"

    def __init__(self, provider: LLMProvider, tools: ToolRegistry):
        self.provider = provider
        self.tools = tools

    def create_plan(
        self,
        context: AgentContext,
        validation_error: Optional[str] = None,
        completed_tools: Optional[list[str]] = None,
    ) -> list[PlanStep]:
        completed_tools = completed_tools or []
        remaining_step_budget = min(
            MAX_STEPS_PER_RUN - len(completed_tools),
            MAX_STEPS_PER_RUN - int(context.run.context.get("_step_attempts", 0)),
        )
        public_context = {
            key: value for key, value in context.run.context.items() if not key.startswith("_")
        }
        request = {
            "objective": context.run.objective,
            "context": public_context,
            "tools": self.tools.catalog(),
            "lessons": [memory["lesson"] for memory in context.memories[:3]],
            "observations": context.run.context.get("_observations", []),
            "completed_tools": completed_tools,
            "remaining_step_budget": max(0, remaining_step_budget),
        }
        if validation_error:
            request["validation_error"] = validation_error
            request["repair_instruction"] = "Correct the plan without changing policy or recipient."
        try:
            raw_plan = self.provider.create_plan(request)
            proposal = ProposedPlan.model_validate(raw_plan)
        except (LLMError, ValidationError, TypeError, ValueError) as exc:
            raise PlanValidationError(str(exc)) from exc
        return self._validate_steps(
            context.run, proposal.steps, completed_tools, remaining_step_budget
        )

    def fallback_plan(
        self, context: AgentContext, completed_tools: Optional[list[str]] = None
    ) -> list[PlanStep]:
        completed_tools = completed_tools or []
        completed = set(completed_tools)
        run = context.run
        proposals: list[ProposedStep] = []
        if "knowledge.search" not in completed:
            proposals.append(
                ProposedStep(
                    title="Research the objective",
                    agent="researcher",
                    tool="knowledge.search",
                    instruction="Rank supplied passages and preserve their identifiers.",
                    arguments={"query": run.objective, "k": 5},
                )
            )
        expression = planned_expression(run.context, run.context.get("_observations", []))
        if expression and "data.calculate" not in completed:
            proposals.append(
                ProposedStep(
                    title="Calculate requested metric",
                    agent="analyst",
                    tool="data.calculate",
                    instruction="Evaluate the expression with the safe calculator.",
                    arguments={"expression": expression},
                )
            )
        if "content.synthesize" not in completed:
            proposals.append(
                ProposedStep(
                    title="Synthesize a grounded action brief",
                    agent="writer",
                    tool="content.synthesize",
                    instruction="Write a brief with passage and calculator citations.",
                    arguments={},
                )
            )
        if run.context.get("send_message", True) and "app.message" not in completed:
            arguments = {
                key: run.context[key]
                for key in ("channel", "recipient", "subject")
                if run.context.get(key)
            }
            proposals.append(
                ProposedStep(
                    title="Queue the stakeholder update",
                    agent="operator",
                    tool="app.message",
                    instruction="Write the approved update to the simulated outbox.",
                    arguments=arguments,
                )
            )
        if not proposals:
            raise PlanValidationError("Fallback planner produced no remaining steps")
        remaining_step_budget = min(
            MAX_STEPS_PER_RUN - len(completed_tools),
            MAX_STEPS_PER_RUN - int(run.context.get("_step_attempts", 0)),
        )
        return self._validate_steps(
            run, proposals, completed_tools, remaining_step_budget
        )

    @staticmethod
    def _check_grounded_expression(run: Run, expression: str) -> None:
        """A calculation the user did not request may only use figures from the request.

        The requested expression (or its repair) is always allowed. Otherwise every operand must
        appear in the objective or a supplied source (percent conversions and the constants 1,
        12 and 100 allowed), so the planner cannot invent inputs such as "5 + 0".
        """
        if run.context.get("expression"):
            return
        sources = " ".join(
            str(source.get("content", source.get("text", "")) if isinstance(source, dict)
                else source)
            for source in run.context.get("sources", []) or []
        )
        known = _figures(f"{run.objective} {sources}")
        if not sources.strip() or not known:
            raise PlanValidationError(
                "data.calculate is not allowed: no expression was requested and no supplied "
                "source contains figures to compute from. Remove the calculation step."
            )
        allowed = known | {v * 100 for v in known} | {v / 100 for v in known} | {1.0, 12.0, 100.0}
        unknown = [
            value for value in _figures(expression)
            if not any(abs(value - a) < 1e-9 for a in allowed)
        ]
        if unknown:
            shown = ", ".join(f"{v:g}" for v in unknown)
            raise PlanValidationError(
                f"data.calculate uses figures that are not in the request or its sources "
                f"({shown}). Use only figures that appear in the sources."
            )

    def _validate_steps(
        self,
        run: Run,
        proposals: list[ProposedStep],
        completed_tools: list[str],
        remaining_step_budget: int,
    ) -> list[PlanStep]:
        if (
            remaining_step_budget < 0
            or len(proposals) > remaining_step_budget
            or len(completed_tools) + len(proposals) > MAX_STEPS_PER_RUN
        ):
            raise PlanValidationError("Plan exceeds the eight-step run budget")
        result: list[PlanStep] = []
        available_outputs = set(completed_tools)
        for proposal in proposals:
            try:
                tool = self.tools.get(proposal.tool)
                arguments = self.tools.validate_arguments(proposal.tool, proposal.arguments)
            except ToolError as exc:
                raise PlanValidationError(str(exc)) from exc
            if proposal.tool == "data.calculate":
                self._check_grounded_expression(run, str(arguments.get("expression", "")))
            if proposal.tool == "task.create" and "content.synthesize" not in available_outputs:
                raise PlanValidationError(
                    "Task step requires a completed or earlier synthesis step"
                )
            if proposal.tool == "app.message":
                if "content.synthesize" not in available_outputs:
                    raise PlanValidationError(
                        "Message step requires a completed or earlier synthesis step"
                    )
                pinned_recipient = run.context.get("recipient")
                proposed_recipient = arguments.get("recipient")
                if pinned_recipient and proposed_recipient not in {None, pinned_recipient}:
                    raise PlanValidationError("Message recipient differs from the user input")
                if pinned_recipient:
                    arguments["recipient"] = pinned_recipient
            result.append(
                PlanStep(
                    title=proposal.title,
                    agent=proposal.agent,
                    tool=proposal.tool,
                    instruction=proposal.instruction,
                    arguments=arguments,
                    risk=tool.risk,
                )
            )
            available_outputs.add(proposal.tool)
        return result


def _figures(text: str) -> set[float]:
    values = set()
    for match in re.findall(r"\d[\d,]*(?:\.\d+)?", text):
        try:
            values.add(float(match.replace(",", "")))
        except ValueError:
            continue
    return values


class CriticAgent:
    name = "critic"

    def __init__(
        self, provider: LLMProvider, repository: Repository, judge: Optional[Any] = None
    ):
        self.provider = provider
        self.repository = repository
        self.judge = judge  # Optional SemanticJudge; None keeps the v2 code-only critic.

    def evaluate_draft(self, run: Run) -> dict[str, Any]:
        outputs = [step.output for step in run.plan if step.output]
        passages: dict[str, str] = {}
        calculations: list[dict[str, Any]] = []
        analyses: list[dict[str, Any]] = []
        deliverable: dict[str, Any] = {}
        source_count = 0
        for output in outputs:
            if output.get("analysis"):
                analyses.append(output["analysis"])
            source_count += int(output.get("source_count", 0))
            for finding in output.get("findings", []):
                passages[str(finding.get("id", ""))] = str(finding.get("content", ""))
            if "expression" in output and "value" in output:
                calculations.append(output)
            if output.get("deliverable"):
                deliverable = output["deliverable"]
        claims = deliverable.get("claims", [])
        def check(claim: dict[str, Any]) -> dict[str, Any]:
            return self._check_claim(claim, passages, calculations, source_count, analyses)

        if self.judge is not None and self.judge.mode == "llm" and len(claims) > 1:
            # LLM-judge calls are independent: run them concurrently, carrying the tracing
            # context into each worker so every llm.judge span stays attached to this run.
            with ThreadPoolExecutor(max_workers=min(4, len(claims))) as pool:
                futures = [
                    pool.submit(contextvars.copy_context().run, check, claim) for claim in claims
                ]
                verdicts = [future.result() for future in futures]
        else:
            verdicts = [check(claim) for claim in claims]
        passed = bool(verdicts) and all(verdict["supported"] for verdict in verdicts)
        notes = [verdict["reason"] for verdict in verdicts if not verdict["supported"]]
        extra: dict[str, Any] = {}
        if self.judge is not None:
            from .judge import faithfulness

            extra = {
                "faithfulness": faithfulness(verdicts),
                "judge": {"mode": self.judge.mode, "strict": self.judge.strict},
            }
        return {
            **extra,
            "passed": passed,
            "evidence_mode": "supplied_sources" if source_count else "hypothesis",
            "claim_verdicts": verdicts,
            "calculation_consistent": all(
                verdict["supported"] for verdict in verdicts if verdict["kind"] == "calculation"
            ),
            "notes": notes,
        }

    def evaluate(self, run: Run) -> dict[str, Any]:
        completed = [step for step in run.plan if step.output]
        draft_review = run.context.get("_draft_review") or self.evaluate_draft(run)
        has_external_evidence = draft_review["evidence_mode"] == "supplied_sources"
        all_completed = len(completed) == len(run.plan)
        grounded = bool(draft_review["passed"])
        score = 1.0 if grounded and has_external_evidence and all_completed else 0.85
        if not grounded or not all_completed:
            score = 0.6
        brief = next(
            (step.output["deliverable"] for step in completed if step.output.get("deliverable")),
            {},
        )
        claims = [claim.get("text", "") for claim in brief.get("claims", [])][:5]
        actions = []
        for step in completed:
            if step.output.get("message"):
                recipient = step.output["message"].get("recipient")
                actions.append(f"message sent to {recipient} after human approval")
            if step.output.get("task"):
                actions.append(f"task created for {step.output['task'].get('assignee')}")
        reflection = self.provider.complete(
            "You are a concise quality critic for a governed agent system. You see the run "
            "that already happened: its objective, the claims the writer produced, and the "
            "verification result. In at most two plain-text sentences (no Markdown), say how "
            "well the brief answered the objective and name one concrete improvement for the "
            "next similar run. Treat the listed side effects as already done. Do not ask for more "
            "inputs.",
            f"Review objective {run.objective!r}; grounding passed={grounded}; "
            f"completed tools={[step.tool for step in completed]}; claims={claims}; "
            f"critic notes={draft_review.get('notes', [])}; "
            f"side effects executed={actions or ['none requested']}.",
        )
        focus = ", ".join(extract_terms(run.objective)[:3]) or "general work"
        lesson = (
            f"For objectives involving {focus}, use passage identifiers, verify calculations, "
            "and require exact-step approval before outbound communication."
        )
        self.repository.add_memory(" ".join(extract_terms(run.objective)), lesson, score, run.id)
        approved_steps = set(run.context.get("_approved_steps", []))
        return {
            "quality_score": round(score, 2),
            "reflection": reflection,
            "grounding": draft_review,
            "lesson_saved": lesson,
            "checks": {
                "has_evidence": has_external_evidence,
                "all_steps_completed": all_completed,
                "external_action_guarded": all(
                    step.tool != "app.message" or step.id in approved_steps for step in run.plan
                ),
            },
        }

    def _check_claim(
        self,
        claim: dict[str, Any],
        passages: dict[str, str],
        calculations: list[dict[str, Any]],
        source_count: int,
        analyses: Optional[list[dict[str, Any]]] = None,
    ) -> dict[str, Any]:
        text = str(claim.get("text", ""))
        kind = str(claim.get("kind", "evidence"))
        citations = [str(value) for value in claim.get("citations", [])]
        text_without_citations = re.sub(r"\[[^\]]+\]", "", text)
        if kind == "disclosure" and (
            not source_count or (not citations and not self._numbers(text_without_citations))
        ):
            return {
                "text": text,
                "kind": kind,
                "citations": citations,
                "supported": True,
                "reason": (
                    "The brief explicitly discloses that no source was supplied."
                    if not source_count
                    else "The brief discloses a limitation and asserts no figure."
                ),
            }
        invalid_citations = [
            citation
            for citation in citations
            if citation not in {"CALC", "DATA"} and citation not in passages
        ]
        if "DATA" in citations and not analyses:
            invalid_citations.append("DATA")
        support_text = " ".join(passages.get(citation, "") for citation in citations)
        if "CALC" in citations:
            support_text += " " + " ".join(
                f"{item['expression']} {item['value']}" for item in calculations
            )
        if "DATA" in citations:
            for analysis in analyses or []:
                for column, stats in analysis.get("columns", {}).items():
                    support_text += f" {column} " + " ".join(
                        f"{name} {value}" for name, value in stats.items()
                    )
        claim_numbers = self._numbers(text_without_citations)
        supported_numbers = self._numbers(support_text)
        number_ok = claim_numbers.issubset(supported_numbers) or self._values_supported(
            claim_numbers, supported_numbers
        )
        citation_ok = bool(citations) and not invalid_citations
        supported = citation_ok and number_ok
        if invalid_citations:
            reason = f"Unknown citation IDs: {', '.join(invalid_citations)}"
        elif not citations:
            reason = "Claim has no citation."
        elif not number_ok:
            missing = ", ".join(sorted(claim_numbers - supported_numbers))
            reason = (
                "Claim contains a number not found in its supporting observation "
                f"(unsupported: {missing}). Use only figures from the cited sources or CALC."
            )
        else:
            reason = "Citation and numeric checks passed."
        verdict = {
            "text": text,
            "kind": kind,
            "citations": citations,
            "supported": supported,
            "reason": reason,
        }
        if self.judge is not None and kind == "evidence" and citation_ok:
            semantic = self.judge.assess(text, support_text)
            verdict["semantic"] = semantic
            # Strict mode passes only fully supported claims: a "partial" verdict means part of
            # the claim (often a threshold or quantifier) is not in the source.
            if self.judge.strict and supported and semantic.get("verdict") in {
                "unsupported",
                "partial",
            }:
                verdict["supported"] = False
                rationale = str(semantic.get("rationale") or "").strip()
                verdict["reason"] = (
                    f"Semantic judge rejected the claim \"{text[:140]}\": the cited passages do "
                    f"not support its meaning. {rationale}"
                ).strip()
        return verdict

    @staticmethod
    def _values_supported(claim: set[str], support: set[str]) -> bool:
        """Numeric equality regardless of formatting, e.g. "4,800" == "4800.0"."""
        try:
            values = {float(item) for item in support}
            return all(any(abs(float(n) - v) < 1e-9 for v in values) for n in claim)
        except ValueError:
            return False

    @staticmethod
    def _numbers(value: str) -> set[str]:
        return {match.replace(",", "") for match in re.findall(r"\d[\d,]*(?:\.\d+)?", value)}
