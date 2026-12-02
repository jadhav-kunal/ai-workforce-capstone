# Final Submission Checklist

> Maps each criterion in the CSE 598 final capstone rubric to where the evidence lives in this repository.

**Part of:** [AI Workforce documentation](README.md) · **Last updated:** 2026-12-01

---

## A. Overall project quality (60 points)

### 1. Problem, stakeholder needs, and final deliverables (5)

- [x] Intended users and problem: [README §2](../README.md#2-the-problem-and-stakeholders), [PRODUCT_REQUIREMENTS.md](PRODUCT_REQUIREMENTS.md)
- [x] Success criteria with measurable targets: [README §2](../README.md#success-criteria)
- [x] Deliverables mapped to stakeholder needs: [README §3](../README.md#3-what-we-delivered)
- [x] Real-world case studies with stakeholders: [CASE_STUDIES.md](CASE_STUDIES.md)

### 2. Implemented agentic system and technical quality (20)

- [x] Coherent workflow from input to output: [README §4](../README.md#4-how-it-works)
- [x] Agentic mechanisms, when they are used, and their effect: [README §4](../README.md#agentic-mechanisms-when-they-run-and-what-they-change)
- [x] Execution evidence from a real run: [README §5](../README.md#5-end-to-end-example) (live IR2 screenshots in [`docs/demo/`](demo/))
- [x] Design choices and trade-offs: [README §4](../README.md#key-design-choices), [SYSTEM_DESIGN.md §21](SYSTEM_DESIGN.md#21-design-decisions-adr-log)

### 3. Final evaluation and results analysis (20)

- [x] Proposed system + **two baselines** (B0, B1) + a memory ablation (P−M)
- [x] **Two datasets** with sizes (30 cases each, 8 dev / 22 test) and evaluated counts (22 × 3 repeats = 66 runs per condition)
- [x] Metrics and evaluation conditions: [EVALUATION.md §2–4](EVALUATION.md#2-conditions)
- [x] Fair comparison: same model, temperature, cases, and budgets; isolated database per run
- [x] Improvements, comparable performance, and underperformance analysed: [EVALUATION.md §7](EVALUATION.md#7-analysis)
- [x] Findings connected to success criteria: [EVALUATION.md §8](EVALUATION.md#8-success-criteria)

### 4. Failure analysis and limitations (5)

- [x] Actual failure with execution evidence (`FINQA-test-069a8358`, run IDs and calculator expressions): [README §7](../README.md#7-failure-analysis-and-limitations)
- [x] Observations distinguished from suspected causes
- [x] Additional live-testing failures and fixes: [SYSTEM_DESIGN.md §15.1](SYSTEM_DESIGN.md#151-accuracy-failures-found-in-live-testing)
- [x] Limitations and next steps

### 5. GitHub repository and reproducibility (10)

- [x] Final branch and commit identified: [README §8](../README.md#8-reproducibility)
- [x] Installation and run instructions: [README §1](../README.md#1-quick-start)
- [x] Dependencies (`pyproject.toml`, `requirements.txt`, `web/package.json`) and configuration (`.env.example`, [README §11](../README.md#11-reference))
- [x] Evaluation instructions: [README §8](../README.md#reproduce-the-live-benchmark), [EVALUATION.md §5](EVALUATION.md#5-running-the-evaluation)
- [x] Representative outputs and execution records: [`artifacts/evaluation/`](../artifacts/evaluation/), [`artifacts/evidence/`](../artifacts/evidence/)
- [x] External code, models, and services identified: [README §12](../README.md#12-external-code-models-and-services)

## B. Poster and session presentation (15)

- [ ] Poster covers the problem, system diagram, an end-to-end example, main results, and limitations
- [ ] Figures are labelled and readable from about 1 m away
- [ ] Walkthrough rehearsed with one live or recorded example (recommended: IR2, see [DEMO_GUIDE.md](DEMO_GUIDE.md))
- [ ] Offline fallback ready: `AI_WORKFORCE_PROVIDER=demo workforce serve`

## C. Individual presentation and participation (10)

- [ ] Each member can introduce their own component, explain it technically, and connect it to the whole system
- [ ] Each member has rehearsed likely questions on design choices, results, and limitations ([DEMO_GUIDE.md §7](DEMO_GUIDE.md#7-likely-questions))
- [ ] All members attend the poster session in person

## D. Individual GitHub contribution (15)

- [x] Contribution table with name, GitHub username, specific contributions, and evidence links: [README §10](../README.md#10-team-and-contributions)
- [ ] Each member has reviewed and confirmed their own row
- [ ] Work not fully reflected in commits (data preparation, evaluation runs, testing) is described with links

## Final verification (run from a clean clone)

```bash
python3 -m venv .venv && source .venv/bin/activate
pip install -e '.[dev]'
ruff check src tests                       # expect: All checks passed!
pytest                                     # expect: 112 passed
workforce eval --output /tmp/aw-eval       # offline benchmark; compare with artifacts/evaluation/final-offline
workforce serve                            # then: python scripts/run_case_studies.py → 9/9
```

- [ ] Repository is accessible to the grading team (open it in a private browser window)
- [ ] If the repository link changed since Milestone 2, post the new link on the Poster assignment
- [ ] No `.env`, database, or outbox file is committed

## Honesty check

- [x] The simulated outbox is never called "email delivery"
- [x] Offline (demo) results are labelled as orchestration-only, not model quality
- [x] Scripted approvals and the absence of human ratings are disclosed
- [x] Underperformance (FinQA citation precision, plan-tool match) is reported, not hidden
- [x] No claim of production readiness or validated high-impact use
