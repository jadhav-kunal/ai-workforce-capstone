"""Tracing, LLM metering, and cost accounting.

The tracer records an OpenTelemetry-shaped span tree per run (run → plan → step → tool / llm /
critic / policy) into SQLite, so the console can draw a waterfall and every model call can be
attributed to the step that caused it. Spans are written when they close, so a crash mid-span
leaves the event log (the source of truth) intact.
"""

import os
import threading
import time
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass, field
from typing import Any, Optional

from .llm import LLMProvider
from .models import new_id, utc_now

# USD per one million tokens (input, output). Override with AI_WORKFORCE_PRICE_IN/OUT.
PRICE_TABLE: dict[str, tuple[float, float]] = {
    "gpt-4o-mini": (0.15, 0.60),
    "gpt-4o": (2.50, 10.00),
    "gpt-4.1-mini": (0.40, 1.60),
    "gpt-4.1": (2.00, 8.00),
    "gpt-oss-120b": (0.0, 0.0),  # ASU Voyager gateway: no per-token charge to the team
    "qwen3-30b-a3b": (0.0, 0.0),
    "llama4-scout-17b": (0.0, 0.0),
    "scripted-offline": (0.0, 0.0),
}


def price_for(model: str) -> Optional[tuple[float, float]]:
    if os.getenv("AI_WORKFORCE_PRICE_IN") and os.getenv("AI_WORKFORCE_PRICE_OUT"):
        return float(os.environ["AI_WORKFORCE_PRICE_IN"]), float(
            os.environ["AI_WORKFORCE_PRICE_OUT"]
        )
    return PRICE_TABLE.get(model)


def estimate_cost(model: str, prompt_tokens: int, completion_tokens: int) -> Optional[float]:
    price = price_for(model)
    if price is None:
        return None
    return round((prompt_tokens * price[0] + completion_tokens * price[1]) / 1_000_000, 8)


@dataclass
class Span:
    name: str
    kind: str
    run_id: Optional[str]
    parent_id: Optional[str] = None
    id: str = field(default_factory=lambda: new_id("span"))
    started_at: str = field(default_factory=utc_now)
    start_perf: float = field(default_factory=time.perf_counter)
    duration_ms: float = 0.0
    status: str = "ok"
    attributes: dict[str, Any] = field(default_factory=dict)

    def set(self, **attributes: Any) -> None:
        self.attributes.update(attributes)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "run_id": self.run_id,
            "parent_id": self.parent_id,
            "name": self.name,
            "kind": self.kind,
            "started_at": self.started_at,
            "duration_ms": round(self.duration_ms, 3),
            "status": self.status,
            "attributes": self.attributes,
        }


class NullTracer:
    """Default tracer: keeps the orchestrator's code path identical without persisting spans."""

    @contextmanager
    def span(
        self, name: str, kind: str, run_id: Optional[str] = None, **attributes: Any
    ) -> Iterator[Span]:
        yield Span(name=name, kind=kind, run_id=run_id, attributes=dict(attributes))

    def current_run_id(self) -> Optional[str]:
        return None


class Tracer(NullTracer):
    def __init__(self, sink: Any):
        self.sink = sink  # anything with add_span(dict)
        # An immutable stack in a ContextVar: copied into worker threads via copy_context(),
        # so parallel judge calls still attach to the span that spawned them.
        self._stack_var: ContextVar[tuple[Span, ...]] = ContextVar(
            f"workforce_spans_{id(self)}", default=()
        )

    def current_run_id(self) -> Optional[str]:
        stack = self._stack_var.get()
        return stack[-1].run_id if stack else None

    @contextmanager
    def span(
        self, name: str, kind: str, run_id: Optional[str] = None, **attributes: Any
    ) -> Iterator[Span]:
        stack = self._stack_var.get()
        parent = stack[-1] if stack else None
        span = Span(
            name=name,
            kind=kind,
            run_id=run_id or (parent.run_id if parent else None),
            parent_id=parent.id if parent else None,
            attributes=dict(attributes),
        )
        token = self._stack_var.set(stack + (span,))
        try:
            yield span
        except BaseException as exc:
            span.status = "error"
            span.attributes["error"] = f"{type(exc).__name__}: {exc}"[:500]
            raise
        finally:
            self._stack_var.reset(token)
            span.duration_ms = (time.perf_counter() - span.start_perf) * 1000
            if span.run_id:
                try:
                    self.sink.add_span(span.to_dict())
                except Exception:  # noqa: BLE001 - telemetry must never break a run
                    pass


class InstrumentedProvider(LLMProvider):
    """Wraps any provider: one ``llm`` span per call with latency, tokens, and estimated cost."""

    def __init__(self, inner: LLMProvider, tracer: NullTracer, model: str):
        self.inner = inner
        self.tracer = tracer
        self.model = model
        self.reports_usage = inner.reports_usage
        self.calls = 0
        self._lock = threading.Lock()

    def token_usage(self) -> dict[str, int]:
        return self.inner.token_usage()

    def _metered(self, name: str, call: Any, **attributes: Any) -> Any:
        with self.tracer.span(name, "llm", model=self.model, **attributes) as span:
            before = self.inner.token_usage()
            with self._lock:
                self.calls += 1
            result = call()
            after = self.inner.token_usage()
            prompt = after["prompt_tokens"] - before["prompt_tokens"]
            completion = after["completion_tokens"] - before["completion_tokens"]
            span.set(
                prompt_tokens=prompt,
                completion_tokens=completion,
                total_tokens=prompt + completion,
                cost_usd=estimate_cost(self.model, prompt, completion),
                metered=self.inner.reports_usage,
            )
            return result

    def complete(self, system: str, prompt: str) -> str:
        return self._metered(
            "llm.complete",
            lambda: self.inner.complete(system, prompt),
            prompt_chars=len(system) + len(prompt),
        )

    def create_plan(self, request: dict[str, Any]) -> dict[str, Any]:
        return self._metered(
            "llm.plan",
            lambda: self.inner.create_plan(request),
            tools=len(request.get("tools", [])),
            lessons=len(request.get("lessons", [])),
        )

    def judge(self, system: str, prompt: str) -> str:
        return self._metered(
            "llm.judge", lambda: self.inner.complete(system, prompt), prompt_chars=len(prompt)
        )


def summarize_spans(spans: list[dict[str, Any]]) -> dict[str, Any]:
    llm = [span for span in spans if span["kind"] == "llm"]
    tools = [span for span in spans if span["kind"] == "tool"]
    tokens = sum(int(span["attributes"].get("total_tokens") or 0) for span in llm)
    costs = [span["attributes"].get("cost_usd") for span in llm]
    known = [cost for cost in costs if cost is not None]
    root = next((span for span in spans if span["parent_id"] is None), None)
    return {
        "spans": len(spans),
        "llm_calls": len(llm),
        "tool_calls": len(tools),
        "total_tokens": tokens,
        "prompt_tokens": sum(int(s["attributes"].get("prompt_tokens") or 0) for s in llm),
        "completion_tokens": sum(int(s["attributes"].get("completion_tokens") or 0) for s in llm),
        "cost_usd": round(sum(known), 6) if known else None,
        "llm_ms": round(sum(span["duration_ms"] for span in llm), 2),
        "tool_ms": round(sum(span["duration_ms"] for span in tools), 2),
        "wall_ms": round(sum(s["duration_ms"] for s in spans if s["parent_id"] is None), 2)
        if root
        else 0.0,
        "errors": sum(1 for span in spans if span["status"] == "error"),
    }


def prometheus_text(stats: dict[str, Any]) -> str:
    """Render repository stats in the Prometheus text exposition format (v0.0.4)."""
    lines = [
        "# HELP workforce_runs_total Runs by terminal or current status.",
        "# TYPE workforce_runs_total gauge",
    ]
    for status, count in sorted(stats["runs_by_status"].items()):
        lines.append(f'workforce_runs_total{{status="{status}"}} {count}')
    lines += [
        "# HELP workforce_tool_calls_total Tool spans by tool and outcome.",
        "# TYPE workforce_tool_calls_total counter",
    ]
    for (tool, status), count in sorted(stats["tool_calls"].items()):
        lines.append(f'workforce_tool_calls_total{{tool="{tool}",status="{status}"}} {count}')
    lines += [
        "# HELP workforce_llm_tokens_total Tokens billed by the model provider.",
        "# TYPE workforce_llm_tokens_total counter",
        f"workforce_llm_tokens_total {stats['llm_tokens']}",
        "# HELP workforce_llm_calls_total Model calls.",
        "# TYPE workforce_llm_calls_total counter",
        f"workforce_llm_calls_total {stats['llm_calls']}",
        "# HELP workforce_approvals_pending Runs waiting for a human decision.",
        "# TYPE workforce_approvals_pending gauge",
        f"workforce_approvals_pending {stats['runs_by_status'].get('waiting_approval', 0)}",
        "# HELP workforce_lessons_total Lessons in long-term memory.",
        "# TYPE workforce_lessons_total gauge",
        f"workforce_lessons_total {stats['lessons']}",
        "# HELP workforce_events_total Audit events recorded.",
        "# TYPE workforce_events_total counter",
        f"workforce_events_total {stats['events']}",
    ]
    return "\n".join(lines) + "\n"
