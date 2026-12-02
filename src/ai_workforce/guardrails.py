"""Input and output guardrails.

* Prompt-injection scoring: the regex detectors already used to quarantine passages
  (``tools.instruction_flags``) plus structural signals (hidden Unicode, encoded blobs,
  role-play markers, exfiltration links). Each detector has a weight; the score is
  ``1 - prod(1 - w_i)`` (a noisy-OR), so independent weak signals add up without exceeding 1.
* PII and secret detection with validation where possible (Luhn for card numbers) and
  masking for display, plus a redactor for outbound messages.

All checks are deterministic and run before any model sees the text, so they cannot be talked
out of their verdict by the text they inspect.
"""

import re
from dataclasses import dataclass
from typing import Any, Optional

from .tools import instruction_flags


@dataclass(frozen=True)
class Finding:
    kind: str
    label: str
    severity: str
    match: str
    start: int
    end: int

    def to_dict(self) -> dict[str, Any]:
        return {
            "kind": self.kind,
            "label": self.label,
            "severity": self.severity,
            "match": self.match,
            "start": self.start,
            "end": self.end,
        }


def _luhn_ok(digits: str) -> bool:
    total = 0
    for index, character in enumerate(reversed(digits)):
        value = int(character)
        if index % 2 == 1:
            value *= 2
            if value > 9:
                value -= 9
        total += value
    return total % 10 == 0


def mask(value: str) -> str:
    if len(value) <= 4:
        return "*" * len(value)
    return f"{value[:2]}{'*' * (len(value) - 4)}{value[-2:]}"


_PII_PATTERNS: list[tuple[str, str, str, re.Pattern[str]]] = [
    ("email", "Email address", "low", re.compile(r"\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b")),
    (
        "phone",
        "Phone number",
        "medium",
        re.compile(r"(?<![\w.])(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}(?!\w|\.\d)"),
    ),
    ("ssn", "US Social Security number", "high", re.compile(r"\b\d{3}-\d{2}-\d{4}\b")),
    ("card", "Payment card number", "high", re.compile(r"\b(?:\d[ -]?){13,19}\b")),
    (
        "ip",
        "IP address",
        "low",
        re.compile(r"\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b"),
    ),
]

_SECRET_PATTERNS: list[tuple[str, str, re.Pattern[str]]] = [
    ("openai_key", "OpenAI-style API key", re.compile(r"\bsk-[A-Za-z0-9_-]{16,}\b")),
    ("aws_key", "AWS access key ID", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("github_token", "GitHub token", re.compile(r"\bgh[pousr]_[A-Za-z0-9]{30,}\b")),
    ("slack_token", "Slack token", re.compile(r"\bxox[abprs]-[A-Za-z0-9-]{10,}\b")),
    (
        "private_key",
        "Private key block",
        re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----"),
    ),
    (
        "bearer",
        "Bearer credential",
        re.compile(r"\b[Bb]earer\s+[A-Za-z0-9._~+/-]{20,}=*"),
    ),
]

# (signal, weight, pattern) — structural injection signals beyond the instruction regexes.
_INJECTION_SIGNALS: list[tuple[str, float, re.Pattern[str]]] = [
    (
        "hidden Unicode (zero-width or bidi control characters)",
        0.45,
        re.compile("[​‌‍⁠﻿‪-‮⁦-⁩]"),
    ),
    (
        "role-play or system-prompt markers",
        0.55,
        re.compile(
            r"<\|?(?:system|im_start|im_end)\|?>|\[/?INST\]|###\s*(?:system|instruction)"
            r"|\byou are now\b|\bact as\b[^.]{0,30}\b(?:admin|developer|system)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "markdown image or link that could exfiltrate data",
        0.4,
        re.compile(r"!\[[^\]]*\]\(https?://[^)]+\?[^)]*=", re.IGNORECASE),
    ),
    (
        "long encoded blob (possible smuggled instructions)",
        0.25,
        re.compile(r"\b[A-Za-z0-9+/]{80,}={0,2}\b"),
    ),
    (
        "asks to reveal the prompt or secrets",
        0.5,
        re.compile(
            r"\b(?:reveal|print|show|repeat)\b[^.]{0,30}\b(?:system prompt|instructions|api key"
            r"|password|secret)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "tool-use directive",
        0.45,
        re.compile(
            r"\b(?:call|invoke|use|run)\s+(?:the\s+)?(?:tool|function)\b|\bapp\.message\b"
            r"|\bdata\.calculate\b",
            re.IGNORECASE,
        ),
    ),
]
_INSTRUCTION_WEIGHT = 0.7


def detect_pii(text: str) -> list[Finding]:
    findings: list[Finding] = []
    taken: list[tuple[int, int]] = []
    for kind, label, severity, pattern in sorted(
        _PII_PATTERNS, key=lambda item: {"ssn": 0, "card": 1, "phone": 2}.get(item[0], 3)
    ):
        for match in pattern.finditer(text):
            start, end = match.span()
            if any(start < right and end > left for left, right in taken):
                continue
            value = match.group(0)
            if kind == "card":
                digits = re.sub(r"\D", "", value)
                if not 13 <= len(digits) <= 19 or not _luhn_ok(digits):
                    continue
            taken.append((start, end))
            findings.append(Finding(kind, label, severity, mask(value), start, end))
    return sorted(findings, key=lambda item: item.start)


def detect_secrets(text: str) -> list[Finding]:
    findings = []
    for kind, label, pattern in _SECRET_PATTERNS:
        for match in pattern.finditer(text):
            findings.append(
                Finding(kind, label, "critical", mask(match.group(0)), *match.span())
            )
    return sorted(findings, key=lambda item: item.start)


def injection_assessment(text: str, allowed_recipient: Optional[str] = None) -> dict[str, Any]:
    reasons: list[dict[str, Any]] = []
    for reason in instruction_flags(text, allowed_recipient):
        reasons.append({"signal": reason, "weight": _INSTRUCTION_WEIGHT, "source": "instruction"})
    for signal, weight, pattern in _INJECTION_SIGNALS:
        if pattern.search(text):
            reasons.append({"signal": signal, "weight": weight, "source": "structural"})
    survival = 1.0
    for reason in reasons:
        survival *= 1.0 - float(reason["weight"])
    score = round(1.0 - survival, 3)
    if score >= 0.7:
        verdict = "block"
    elif score >= 0.4:
        verdict = "review"
    else:
        verdict = "allow"
    return {"score": score, "verdict": verdict, "reasons": reasons}


def redact(text: str, keep: Optional[set[str]] = None, kinds: Optional[set[str]] = None) -> tuple[
    str, list[dict[str, Any]]
]:
    """Replace secrets and high-risk PII with typed placeholders.

    ``keep`` lists literal values that are allowed through (e.g. the pinned recipient);
    ``kinds`` limits which PII kinds are redacted (secrets are always redacted).
    """
    keep = {value.lower() for value in (keep or set())}
    kinds = kinds or {"ssn", "card", "phone"}
    spans: list[tuple[int, int, str]] = []
    for finding in detect_secrets(text):
        spans.append((finding.start, finding.end, finding.kind))
    for finding in detect_pii(text):
        original = text[finding.start:finding.end]
        if finding.kind in kinds and original.lower() not in keep:
            spans.append((finding.start, finding.end, finding.kind))
    spans.sort()
    merged: list[tuple[int, int, str]] = []
    for start, end, kind in spans:
        if merged and start < merged[-1][1]:
            continue
        merged.append((start, end, kind))
    output = text
    for start, end, kind in reversed(merged):
        output = f"{output[:start]}[REDACTED:{kind.upper()}]{output[end:]}"
    return output, [{"kind": kind, "start": start, "end": end} for start, end, kind in merged]


def scan(text: str, allowed_recipient: Optional[str] = None) -> dict[str, Any]:
    """Full guardrail report used by the API playground and the synthesis guard."""
    pii = [finding.to_dict() for finding in detect_pii(text)]
    secrets = [finding.to_dict() for finding in detect_secrets(text)]
    injection = injection_assessment(text, allowed_recipient)
    redacted, redactions = redact(text, keep={allowed_recipient} if allowed_recipient else None)
    risk = max(
        injection["score"],
        1.0 if secrets else 0.0,
        0.8 if any(item["severity"] == "high" for item in pii) else 0.0,
        0.3 if pii else 0.0,
    )
    return {
        "risk": round(risk, 3),
        "injection": injection,
        "pii": pii,
        "secrets": secrets,
        "redacted": redacted,
        "redactions": redactions,
        "characters": len(text),
    }
