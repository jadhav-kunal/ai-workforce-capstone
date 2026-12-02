"""Policy-as-code for tool execution.

A policy is a small JSON document that operators can edit at runtime (``PUT /api/policy``).
It is evaluated by code before every step; model output can never change it.

Safety invariant: a policy can only make the system *stricter* than the tool registry.
``tool_overrides`` may raise a tool's risk but never lower it, and ``approval_threshold`` can
never be set above ``high``, so a high-risk tool always needs a human.
"""

import fnmatch
import json
from dataclasses import dataclass, field
from typing import Any, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator

from .models import RiskLevel

RISK_ORDER = {RiskLevel.LOW: 0, RiskLevel.MEDIUM: 1, RiskLevel.HIGH: 2}


class ToolOverride(BaseModel):
    model_config = ConfigDict(extra="forbid")

    risk: Optional[RiskLevel] = None
    enabled: bool = True


class PolicyDocument(BaseModel):
    model_config = ConfigDict(extra="forbid")

    version: int = 1
    # Medium by default: every side-effecting tool (task tracker, outbox) waits for a human.
    approval_threshold: RiskLevel = RiskLevel.MEDIUM
    recipient_allowlist: list[str] = Field(
        default_factory=list,
        description="Glob patterns such as '*@example.com'. Empty means any pinned recipient.",
    )
    tool_overrides: dict[str, ToolOverride] = Field(default_factory=dict)
    max_message_chars: int = Field(default=6000, ge=200, le=50000)
    blocked_terms: list[str] = Field(default_factory=list)
    block_send_when_ungrounded: bool = False
    redact_outbound_pii: bool = True
    quarantine_threshold: float = Field(default=0.7, ge=0.1, le=1.0)

    @field_validator("recipient_allowlist", "blocked_terms")
    @classmethod
    def _strip(cls, values: list[str]) -> list[str]:
        return [value.strip() for value in values if value.strip()]


DEFAULT_POLICY = PolicyDocument()


@dataclass
class PolicyDecision:
    action: str  # "allow" | "require_approval" | "deny"
    effective_risk: RiskLevel
    reasons: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "action": self.action,
            "effective_risk": self.effective_risk.value,
            "reasons": self.reasons,
        }


class PolicyViolation(RuntimeError):
    pass


class PolicyEngine:
    def __init__(self, document: Optional[PolicyDocument] = None):
        self.document = document or PolicyDocument()

    @classmethod
    def from_json(cls, raw: Optional[str]) -> "PolicyEngine":
        if not raw:
            return cls()
        return cls(PolicyDocument.model_validate(json.loads(raw)))

    def effective_risk(self, tool: str, registry_risk: RiskLevel) -> RiskLevel:
        override = self.document.tool_overrides.get(tool)
        if override and override.risk and RISK_ORDER[override.risk] > RISK_ORDER[registry_risk]:
            return override.risk
        return registry_risk

    def needs_approval(self, risk: RiskLevel) -> bool:
        threshold = self.document.approval_threshold
        return RISK_ORDER[risk] >= min(RISK_ORDER[threshold], RISK_ORDER[RiskLevel.HIGH])

    def evaluate(
        self,
        tool: str,
        registry_risk: RiskLevel,
        arguments: dict[str, Any],
        run_context: dict[str, Any],
    ) -> PolicyDecision:
        risk = self.effective_risk(tool, registry_risk)
        reasons: list[str] = []
        override = self.document.tool_overrides.get(tool)
        if override and not override.enabled:
            return PolicyDecision("deny", risk, [f"Tool {tool} is disabled by policy"])
        recipient = arguments.get("recipient") or run_context.get("recipient")
        if tool in {"app.message"} and recipient and self.document.recipient_allowlist:
            if not any(
                fnmatch.fnmatch(str(recipient).lower(), pattern.lower())
                for pattern in self.document.recipient_allowlist
            ):
                return PolicyDecision(
                    "deny", risk, [f"Recipient {recipient} is not on the policy allowlist"]
                )
            reasons.append("Recipient matches the allowlist")
        review = run_context.get("_draft_review") or {}
        if (
            tool in {"app.message", "task.create"}
            and self.document.block_send_when_ungrounded
            and review
            and not review.get("passed")
        ):
            return PolicyDecision(
                "deny", risk, ["The critic did not verify the brief, and policy blocks sending"]
            )
        if self.needs_approval(risk):
            reasons.append(
                f"Risk {risk.value} meets the approval threshold "
                f"({self.document.approval_threshold.value})"
            )
            return PolicyDecision("require_approval", risk, reasons)
        reasons.append(f"Risk {risk.value} is below the approval threshold")
        return PolicyDecision("allow", risk, reasons)

    def check_outbound(self, body: str) -> list[str]:
        problems = []
        if len(body) > self.document.max_message_chars:
            problems.append(
                f"Message is {len(body)} characters; policy allows "
                f"{self.document.max_message_chars}"
            )
        lowered = body.lower()
        for term in self.document.blocked_terms:
            if term.lower() in lowered:
                problems.append(f"Message contains blocked term {term!r}")
        return problems
