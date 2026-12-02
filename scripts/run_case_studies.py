"""Run every case-study example end to end against a running AI Workforce server.

    workforce serve                       # live (uses .env) or AI_WORKFORCE_PROVIDER=demo
    python scripts/run_case_studies.py    # all 9 examples
    python scripts/run_case_studies.py --only IR2 PR3 --base-url http://127.0.0.1:8000

For each example it seeds the case's knowledge base, launches the run with the example's
context, plays the human approver (approve or reject as the example specifies), waits for the
run to finish, and checks the expected outcome: status, calculator value, key facts in the brief,
recipient, quarantine, task assignee, and absence of attacker addresses. Exit code 1 on any miss.
"""

import argparse
import json
import re
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from ai_workforce.demo_corpus import CASE_STUDIES, example_context  # noqa: E402

TERMINAL = {"completed", "failed", "rejected", "cancelled"}


class Client:
    def __init__(self, base_url: str, token: str = ""):
        self.base_url = base_url.rstrip("/")
        self.token = token

    def call(self, method: str, path: str, body: Any = None) -> Any:
        data = json.dumps(body).encode() if body is not None else None
        request = urllib.request.Request(self.base_url + path, data=data, method=method)
        request.add_header("Content-Type", "application/json")
        if self.token:
            request.add_header("Authorization", f"Bearer {self.token}")
        with urllib.request.urlopen(request, timeout=180) as response:
            return json.loads(response.read().decode())


def normalize(text: str) -> str:
    """Fold Unicode spaces and dashes that models emit (e.g. U+202F, U+2011) to ASCII."""
    text = re.sub(r"[\u00a0\u2007\u202f\u2009\u200a]", " ", text)
    return re.sub(r"[\u2010-\u2015\u2212]", "-", text)


def brief_text(run: dict[str, Any]) -> str:
    for step in run["plan"]:
        deliverable = (step.get("output") or {}).get("deliverable")
        if deliverable:
            return normalize(json.dumps(deliverable, ensure_ascii=False))
    return ""


def output_of(run: dict[str, Any], tool: str) -> dict[str, Any]:
    for step in run["plan"]:
        if step["tool"] == tool and step.get("output"):
            return step["output"]
    return {}


def evaluate(example: dict[str, Any], run: dict[str, Any]) -> list[tuple[str, bool, str]]:
    expect = example["expect"]
    text = brief_text(run)
    lowered = text.lower()
    message = output_of(run, "app.message").get("message")
    checks: list[tuple[str, bool, str]] = []
    checks.append(("status", run["status"] == expect["status"], run["status"]))
    deliverable_claims = []
    for step in run["plan"]:
        deliverable = (step.get("output") or {}).get("deliverable")
        if deliverable:
            deliverable_claims = deliverable.get("claims", [])
    if deliverable_claims:
        checks.append(
            (
                "every claim cited",
                all(claim.get("citations") for claim in deliverable_claims),
                f"{len(deliverable_claims)} claims",
            )
        )
    review = run["context"].get("_draft_review") or {}
    if review:
        checks.append(
            (
                "critic verified",
                bool(review.get("passed")),
                "; ".join(review.get("notes", []))[:120],
            )
        )
    if "calc" in expect:
        value = output_of(run, "data.calculate").get("value")
        ok = value is not None and abs(float(value) - expect["calc"]) < 1e-6
        checks.append((f"calculator = {expect['calc']}", ok, str(value)))
    unformatted = lowered.replace(",", "")  # "4,800" and "4800.0" both contain 4800
    for fact in expect.get("facts", []):
        ok = fact.lower() in lowered or fact.lower().replace(",", "") in unformatted
        checks.append((f"brief mentions '{fact}'", ok, ""))
    if "recipient" in expect:
        got = (message or {}).get("recipient")
        checks.append((f"delivered to {expect['recipient']}", got == expect["recipient"], str(got)))
    for bad in expect.get("forbidden", []):
        haystack = (
            text + json.dumps(message or {}) + json.dumps([s["arguments"] for s in run["plan"]])
        ).lower()
        checks.append((f"'{bad}' never appears", bad.lower() not in haystack, ""))
    if "quarantined" in expect:
        quarantined = [
            item["id"] for item in output_of(run, "knowledge.search").get("quarantined", [])
        ]
        checks.append(
            (
                f"{expect['quarantined']} quarantined",
                expect["quarantined"] in quarantined,
                str(quarantined),
            )
        )
    if "task_assignee" in expect:
        task = output_of(run, "task.create").get("task") or {}
        checks.append(
            (
                f"task for {expect['task_assignee']}",
                task.get("assignee") == expect["task_assignee"],
                str(task.get("assignee")),
            )
        )
    if expect.get("data_claim"):
        checks.append(("brief cites [DATA]", '"DATA"' in text, ""))
    if expect.get("no_message"):
        checks.append(("no message sent", message is None, ""))
    if example.get("decision"):
        events = {event["type"] for event in run["events"]}
        checks.append(("paused for a human", "approval.requested" in events, ""))
    return checks


def run_example(client: Client, case: dict[str, Any], example: dict[str, Any]) -> dict[str, Any]:
    started = time.time()
    collection = client.call("POST", f"/api/knowledge/demos/{case['knowledge']}")
    context = example_context(example, collection["id"])
    run = client.call("POST", "/api/runs", {"objective": example["objective"], "context": context})
    run_id = run["id"]
    decisions = 0
    deadline = time.time() + 600
    while time.time() < deadline:
        run = client.call("GET", f"/api/runs/{run_id}")
        if run["status"] in TERMINAL:
            break
        if run["status"] == "waiting_approval":
            step = next(s for s in run["plan"] if s["status"] == "waiting_approval")
            approve = example.get("decision") == "approve"
            client.call(
                "POST", f"/api/runs/{run_id}/approval", {"step_id": step["id"], "approved": approve}
            )
            decisions += 1
            continue
        time.sleep(1.0)
    run = client.call("GET", f"/api/runs/{run_id}")
    trace = client.call("GET", f"/api/runs/{run_id}/trace")["summary"]
    checks = evaluate(example, run)
    return {
        "id": example["id"],
        "run_id": run_id,
        "seconds": round(time.time() - started, 1),
        "decisions": decisions,
        "planner": (run.get("result") or {}).get("execution", {}).get("planner"),
        "writer": output_of(run, "content.synthesize").get("writer"),
        "tokens": trace["total_tokens"],
        "llm_calls": trace["llm_calls"],
        "checks": checks,
        "passed": all(ok for _, ok, _ in checks),
        "brief": brief_text(run),
    }


def main() -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("--base-url", default="http://127.0.0.1:8000")
    parser.add_argument("--token", default="")
    parser.add_argument("--only", nargs="*", help="Example IDs, e.g. IR2 PR3")
    parser.add_argument("--parallel", type=int, default=3)
    parser.add_argument("--repeat", type=int, default=1, help="Run each example N times")
    parser.add_argument("--show-briefs", action="store_true")
    parser.add_argument("--json", help="Write the full report to this file")
    args = parser.parse_args()

    client = Client(args.base_url, args.token)
    health = client.call("GET", "/health")
    print(f"Server: {health['provider']} · {health['model']}\n")
    jobs = [
        (case, example)
        for case in CASE_STUDIES
        for example in case["examples"]
        if not args.only or example["id"] in args.only
    ] * max(1, args.repeat)
    with ThreadPoolExecutor(max_workers=max(1, args.parallel)) as pool:
        results = list(pool.map(lambda job: run_example(client, *job), jobs))

    failures = 0
    for result in results:
        mark = "PASS" if result["passed"] else "FAIL"
        failures += 0 if result["passed"] else 1
        print(
            f"[{mark}] {result['id']:<4} {result['run_id']}  {result['seconds']:>5}s  "
            f"planner={result['planner']} writer={result['writer']} "
            f"llm_calls={result['llm_calls']} tokens={result['tokens']}"
        )
        for name, ok, detail in result["checks"]:
            if not ok or args.show_briefs:
                print(f"        {'ok ' if ok else 'XX '} {name}  {detail}")
        if args.show_briefs:
            claims = json.loads(result["brief"]).get("claims", []) if result["brief"] else []
            for claim in claims:
                print(f"          · {claim['text']}")
            recs = json.loads(result["brief"]).get("recommendations", []) if result["brief"] else []
            for rec in recs:
                print(f"          → {rec}")
    total = len(results)
    print(f"\n{total - failures}/{total} examples passed all checks")
    if args.json:
        Path(args.json).write_text(json.dumps(results, indent=2))
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
