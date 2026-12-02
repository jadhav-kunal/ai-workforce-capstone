# GitHub Issue Drafts

> The scoped, independently testable work items the team used after Milestone 1, with links to the resulting issues and pull requests.

**Part of:** [AI Workforce documentation](README.md) · **Last updated:** 2026-12-01

---

## Status

| # | Issue | Assignee | Status | Resolved by |
|---|---|---|:---:|---|
| [#1](https://github.com/jadhav-kunal/ai-workforce-capstone/issues/1) | Bounded replanning after a recoverable tool error | @asmipulgam | ✅ Closed | PR [#15](https://github.com/jadhav-kunal/ai-workforce-capstone/pull/15) |
| [#2](https://github.com/jadhav-kunal/ai-workforce-capstone/issues/2) | Claim-level grounding checks in the critic | @PratikC-Git | ✅ Closed | — |
| [#3](https://github.com/jadhav-kunal/ai-workforce-capstone/issues/3) | Reproducible two-dataset evaluation runner | @ShreyaK1601 | ✅ Closed | PR [#11](https://github.com/jadhav-kunal/ai-workforce-capstone/pull/11) |
| [#4](https://github.com/jadhav-kunal/ai-workforce-capstone/issues/4) | Approval idempotency through the REST API | @ShreyaK1601 | ✅ Closed | PR [#12](https://github.com/jadhav-kunal/ai-workforce-capstone/pull/12) |
| [#5](https://github.com/jadhav-kunal/ai-workforce-capstone/issues/5) | Dashboard CSS design tokens and components | @ShreyaK1601 | ✅ Closed | PR [#13](https://github.com/jadhav-kunal/ai-workforce-capstone/pull/13) |
| [#6](https://github.com/jadhav-kunal/ai-workforce-capstone/issues/6) | Dashboard layout for mobile and tablet | @ShreyaK1601 | ✅ Closed | — |
| [#7](https://github.com/jadhav-kunal/ai-workforce-capstone/issues/7) | Tabbed run-detail view | @ShreyaK1601 | ✅ Closed | — |
| [#8](https://github.com/jadhav-kunal/ai-workforce-capstone/issues/8) | Delegation form with inline validation | @asmipulgam | ✅ Closed | PR [#17](https://github.com/jadhav-kunal/ai-workforce-capstone/pull/17) → [#19](https://github.com/jadhav-kunal/ai-workforce-capstone/pull/19) |
| [#9](https://github.com/jadhav-kunal/ai-workforce-capstone/issues/9) | Dashboard accessibility and focus states | @asmipulgam | ✅ Closed | PR [#16](https://github.com/jadhav-kunal/ai-workforce-capstone/pull/16) → [#19](https://github.com/jadhav-kunal/ai-workforce-capstone/pull/19) |

The original drafts for issues #1–#4 follow.

## 1. Add bounded replanning after a recoverable tool error

**Label:** `enhancement`

When a registered tool returns a recoverable error, let the planner create a revised remainder of
the plan instead of immediately failing the run.

Acceptance criteria:

- Store the failed observation in the audit trace.
- Allow at most two replans and preserve the global step budget.
- Add a deterministic test that injects one timeout and then completes.

## 2. Add claim-level grounding checks to the critic

**Label:** `enhancement`

Have the critic report whether each factual claim and numeric result is supported by a supplied
source passage or calculator output.

Acceptance criteria:

- Return a structured verdict for every checked claim.
- Permit at most one writer revision when grounding fails.
- Add tests for one supported and one unsupported claim.

## 3. Add a reproducible two-dataset evaluation runner

**Label:** `evaluation`

Create a command that evaluates the fixed pipeline and improved system on two versioned datasets
and writes machine-readable results.

Acceptance criteria:

- Record dataset origin, license, split, and case count.
- Report task success, citation precision, recovery, latency, and token use.
- Save run IDs and raw JSON results for every reported score.

## 4. Test approval idempotency through the REST API

**Label:** `testing`

Add an API regression test proving that repeated start or approval requests cannot create duplicate
simulated messages.

Acceptance criteria:

- Exercise the same run and step IDs more than once.
- Assert that only one outbox artifact exists.
- Assert that the event history preserves the original approval decision.
