# Operations Runbook

> How to start, monitor, back up, and troubleshoot an AI Workforce server, and what to do if it behaves unsafely.

**Part of:** [AI Workforce documentation](README.md) · **Last updated:** 2026-12-01

---

## Start and stop

```bash
source .venv/bin/activate
workforce serve                                  # http://127.0.0.1:8000
workforce serve --port 8010                      # if 8000 is busy
AI_WORKFORCE_DB=/tmp/aw-demo.db workforce serve  # start with a clean database
docker compose up --build                        # containerised alternative
```

Stop with `Ctrl+C`. The server binds to localhost only by default.

| Data | Default location | Override |
|---|---|---|
| Runs, steps, events, spans, lessons, knowledge | `data/workforce.db` | `AI_WORKFORCE_DB` |
| Simulated outbox messages | `data/outbox/` | `AI_WORKFORCE_OUTBOX` |
| Simulated task tracker | `data/tasks/` | `AI_WORKFORCE_TASKS` |

All three are gitignored.

## Health and monitoring

| Check | Command or URL |
|---|---|
| Liveness, provider, and model | `curl -s http://127.0.0.1:8000/health` |
| Runtime configuration | **System** page, or `GET /api/system` |
| Run metrics | **Mission control**, `workforce metrics`, or `GET /api/metrics` |
| Tokens, cost, latency | `GET /api/telemetry` |
| Prometheus scrape | `GET /metrics` |
| Recent runs | `workforce list` |
| One run in full | `workforce show RUN_ID`, or the run page's **Trace** and **Audit log** tabs |

The sidebar footer of the console shows **Live stream connected** and the active provider (**Offline demo** or the live model name).

## Common issues

| Symptom | Check | Resolution |
|---|---|---|
| `workforce: command not found` | Virtual environment and install | `source .venv/bin/activate && pip install -e .` |
| Port already in use | Existing server | `lsof -nP -iTCP:8000 -sTCP:LISTEN`, then stop it, or use `--port 8010` |
| Missing model key | Provider configuration | Use `AI_WORKFORCE_PROVIDER=demo`, or set `OPENAI_API_KEY` |
| Live runs are slow or time out | Provider latency | Set `AI_WORKFORCE_REASONING_EFFORT=low`; requests retry 3 times with backoff |
| Run waits indefinitely | It is at the approval gate | Approve or reject it in **Approvals**, or use `workforce run … --approve` |
| No outbox file | Action was rejected, not approved, or messaging was off | Check the plan and events. Never bypass the gate by editing the database |
| Console blank after editing `web/` | Stale bundle | `make web` (Node 20+) |
| SQLite locked | Multiple writer processes | Stop duplicate servers |

## Backup and reset

- **Backup:** stop the server and copy `data/workforce.db` (and `data/outbox/`, `data/tasks/`) to a dated folder.
- **Clean demo:** point `AI_WORKFORCE_DB`, `AI_WORKFORCE_OUTBOX`, and `AI_WORKFORCE_TASKS` at new paths. Do not delete evaluation evidence.
- **Benchmark artifacts** in `artifacts/evaluation/` are committed records. Write new runs to a new `--output` directory.

## Incident response

If you suspect unsafe behaviour:

1. **Stop** the process.
2. **Preserve** the database, outbox, and task folder as evidence.
3. **Revoke** any live provider credential configured outside demo mode.
4. **Inspect** the run's events, spans, and the exact approved step.
5. **Contain:** on the **Governance** page, raise the tool's risk or disable it before restarting.
6. **Record** the root cause, affected artifacts, containment, and a regression test.

## Data handling

- Do not submit secrets, regulated data, or confidential customer content. All case-study data is fictional.
- Outbound messages have PII and secrets redacted by default (`redact_outbound_pii` in policy).
- `.env`, database files, outbox, and task artifacts are gitignored.
- There is no automatic retention or deletion scheduler. Delete lessons from the **Memory** page and documents from the **Knowledge base** page.
