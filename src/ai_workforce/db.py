import json
import sqlite3
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

from rank_bm25 import BM25Okapi

from .models import PlanStep, RiskLevel, Run, RunStatus, StepStatus, utc_now

SCHEMA = """
CREATE TABLE IF NOT EXISTS runs (
    id TEXT PRIMARY KEY,
    objective TEXT NOT NULL,
    status TEXT NOT NULL,
    context_json TEXT NOT NULL,
    result_json TEXT,
    error TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS steps (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL,
    position INTEGER NOT NULL,
    title TEXT NOT NULL,
    agent TEXT NOT NULL,
    tool TEXT NOT NULL,
    instruction TEXT NOT NULL,
    arguments_json TEXT NOT NULL DEFAULT '{}',
    risk TEXT NOT NULL,
    status TEXT NOT NULL,
    output_json TEXT,
    FOREIGN KEY(run_id) REFERENCES runs(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id TEXT NOT NULL,
    event_type TEXT NOT NULL,
    actor TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS memories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    objective_key TEXT NOT NULL,
    lesson TEXT NOT NULL,
    score REAL NOT NULL,
    source_run_id TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_steps_run ON steps(run_id, position);
CREATE INDEX IF NOT EXISTS idx_events_run ON events(run_id, id);
CREATE INDEX IF NOT EXISTS idx_memories_key ON memories(objective_key, score DESC);
CREATE TABLE IF NOT EXISTS spans (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL,
    parent_id TEXT,
    name TEXT NOT NULL,
    kind TEXT NOT NULL,
    started_at TEXT NOT NULL,
    duration_ms REAL NOT NULL,
    status TEXT NOT NULL,
    attributes_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_spans_run ON spans(run_id, started_at);
CREATE TABLE IF NOT EXISTS collections (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS documents (
    id TEXT PRIMARY KEY,
    collection_id TEXT NOT NULL,
    title TEXT NOT NULL,
    source TEXT,
    characters INTEGER NOT NULL,
    risk REAL NOT NULL DEFAULT 0,
    scan_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    FOREIGN KEY(collection_id) REFERENCES collections(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS chunks (
    id TEXT PRIMARY KEY,
    document_id TEXT NOT NULL,
    collection_id TEXT NOT NULL,
    position INTEGER NOT NULL,
    content TEXT NOT NULL,
    embedder TEXT NOT NULL,
    vector BLOB,
    FOREIGN KEY(document_id) REFERENCES documents(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_chunks_collection ON chunks(collection_id, document_id, position);
CREATE TABLE IF NOT EXISTS feedback (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id TEXT NOT NULL,
    rating INTEGER NOT NULL,
    comment TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
"""

MEMORY_COLUMNS = {
    "pinned": "INTEGER NOT NULL DEFAULT 0",
    "uses": "INTEGER NOT NULL DEFAULT 0",
    "last_used_at": "TEXT",
    "insights_json": "TEXT NOT NULL DEFAULT '[]'",
}


class Repository:
    def __init__(self, path: str):
        self.path = path
        self._lock = threading.RLock()
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        self.initialize()

    @contextmanager
    def connection(self) -> Iterator[sqlite3.Connection]:
        connection = sqlite3.connect(self.path, timeout=30)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys = ON")
        try:
            yield connection
            connection.commit()
        finally:
            connection.close()

    def initialize(self) -> None:
        with self._lock, self.connection() as connection:
            connection.executescript(SCHEMA)
            step_columns = {
                row["name"] for row in connection.execute("PRAGMA table_info(steps)").fetchall()
            }
            if "arguments_json" not in step_columns:
                connection.execute(
                    "ALTER TABLE steps ADD COLUMN arguments_json TEXT NOT NULL DEFAULT '{}'"
                )
            memory_columns = {
                row["name"] for row in connection.execute("PRAGMA table_info(memories)").fetchall()
            }
            for column, ddl in MEMORY_COLUMNS.items():
                if column not in memory_columns:
                    connection.execute(f"ALTER TABLE memories ADD COLUMN {column} {ddl}")

    def save_run(self, run: Run) -> None:
        with self._lock, self.connection() as connection:
            connection.execute(
                """INSERT INTO runs
                (id, objective, status, context_json, result_json, error, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET status=excluded.status,
                context_json=excluded.context_json, result_json=excluded.result_json,
                error=excluded.error, updated_at=excluded.updated_at""",
                (
                    run.id,
                    run.objective,
                    run.status.value,
                    json.dumps(run.context),
                    json.dumps(run.result) if run.result is not None else None,
                    run.error,
                    run.created_at,
                    run.updated_at,
                ),
            )
            self._write_steps(connection, run)

    def save_run_if_status(self, run: Run, expected: RunStatus) -> bool:
        """Atomically save `run` only if its stored status is still `expected`.

        This is the single decision point for competing transitions. The conditional UPDATE is
        evaluated under SQLite's write lock, so it also holds across API worker processes.
        """
        with self._lock, self.connection() as connection:
            updated = connection.execute(
                """UPDATE runs SET status = ?, context_json = ?, result_json = ?, error = ?,
                updated_at = ? WHERE id = ? AND status = ?""",
                (
                    run.status.value,
                    json.dumps(run.context),
                    json.dumps(run.result) if run.result is not None else None,
                    run.error,
                    run.updated_at,
                    run.id,
                    expected.value,
                ),
            ).rowcount
            if not updated:
                return False
            self._write_steps(connection, run)
            return True

    @staticmethod
    def _write_steps(connection: sqlite3.Connection, run: Run) -> None:
        connection.execute("DELETE FROM steps WHERE run_id = ?", (run.id,))
        connection.executemany(
            """INSERT INTO steps
            (id, run_id, position, title, agent, tool, instruction, arguments_json,
             risk, status, output_json)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            [
                (
                    step.id,
                    run.id,
                    index,
                    step.title,
                    step.agent,
                    step.tool,
                    step.instruction,
                    json.dumps(step.arguments),
                    step.risk.value,
                    step.status.value,
                    json.dumps(step.output) if step.output is not None else None,
                )
                for index, step in enumerate(run.plan)
            ],
        )

    def get_run(self, run_id: str) -> Optional[Run]:
        with self.connection() as connection:
            row = connection.execute("SELECT * FROM runs WHERE id = ?", (run_id,)).fetchone()
            if not row:
                return None
            step_rows = connection.execute(
                "SELECT * FROM steps WHERE run_id = ? ORDER BY position", (run_id,)
            ).fetchall()
        run = Run(
            id=row["id"],
            objective=row["objective"],
            status=RunStatus(row["status"]),
            context=json.loads(row["context_json"]),
            result=json.loads(row["result_json"]) if row["result_json"] else None,
            error=row["error"],
            created_at=row["created_at"],
            updated_at=row["updated_at"],
        )
        run.plan = [
            PlanStep(
                id=step["id"],
                title=step["title"],
                agent=step["agent"],
                tool=step["tool"],
                instruction=step["instruction"],
                arguments=json.loads(step["arguments_json"]),
                risk=RiskLevel(step["risk"]),
                status=StepStatus(step["status"]),
                output=json.loads(step["output_json"]) if step["output_json"] else None,
            )
            for step in step_rows
        ]
        return run

    def list_runs(self, limit: int = 50) -> list[Run]:
        with self.connection() as connection:
            ids = [
                row["id"]
                for row in connection.execute(
                    "SELECT id FROM runs ORDER BY created_at DESC LIMIT ?", (limit,)
                ).fetchall()
            ]
        return [run for run_id in ids if (run := self.get_run(run_id)) is not None]

    def add_event(self, run_id: str, event_type: str, actor: str, payload: dict[str, Any]) -> None:
        with self._lock, self.connection() as connection:
            connection.execute(
                """INSERT INTO events
                (run_id, event_type, actor, payload_json, created_at) VALUES(?,?,?,?,?)""",
                (run_id, event_type, actor, json.dumps(payload), utc_now()),
            )

    def get_events(self, run_id: str) -> list[dict[str, Any]]:
        with self.connection() as connection:
            rows = connection.execute(
                "SELECT * FROM events WHERE run_id = ? ORDER BY id", (run_id,)
            ).fetchall()
        return [
            {
                "id": row["id"],
                "type": row["event_type"],
                "actor": row["actor"],
                "payload": json.loads(row["payload_json"]),
                "created_at": row["created_at"],
            }
            for row in rows
        ]

    def add_memory(self, objective_key: str, lesson: str, score: float, run_id: str) -> None:
        with self._lock, self.connection() as connection:
            connection.execute(
                """INSERT INTO memories
                (objective_key, lesson, score, source_run_id, created_at) VALUES(?,?,?,?,?)""",
                (objective_key, lesson, score, run_id, utc_now()),
            )

    def search_memories(
        self, terms: list[str], limit: int = 3, minimum_score: float = 0.7
    ) -> list[dict[str, Any]]:
        if not terms:
            return []
        with self.connection() as connection:
            rows = connection.execute(
                """SELECT * FROM memories WHERE score >= ?
                ORDER BY score DESC, id DESC LIMIT 100""",
                (minimum_score,),
            ).fetchall()
        memories = [dict(row) for row in rows]
        query = [term.lower() for term in terms[:8]]
        candidates = [
            memory
            for memory in memories
            if set(query)
            & set(self._tokens(f"{memory['objective_key']} {memory['lesson']}"))
        ]
        if not candidates:
            return []
        corpus = [
            self._tokens(f"{memory['objective_key']} {memory['lesson']}")
            for memory in candidates
        ]
        scores = BM25Okapi(corpus).get_scores(query)
        ranked = sorted(
            zip(candidates, scores),
            key=lambda item: (float(item[1]), float(item[0]["score"]), int(item[0]["id"])),
            reverse=True,
        )
        return [memory for memory, _ in ranked[:limit]]

    @staticmethod
    def _tokens(value: str) -> list[str]:
        return [
            "".join(character for character in word.lower() if character.isalnum())
            for word in value.split()
            if any(character.isalnum() for character in word)
        ]

    def metrics(self) -> dict[str, Any]:
        with self.connection() as connection:
            total = connection.execute("SELECT COUNT(*) FROM runs").fetchone()[0]
            completed = connection.execute(
                "SELECT COUNT(*) FROM runs WHERE status = 'completed'"
            ).fetchone()[0]
            waiting = connection.execute(
                "SELECT COUNT(*) FROM runs WHERE status = 'waiting_approval'"
            ).fetchone()[0]
            failed = connection.execute(
                "SELECT COUNT(*) FROM runs WHERE status IN ('failed','rejected')"
            ).fetchone()[0]
            memories = connection.execute("SELECT COUNT(*) FROM memories").fetchone()[0]
        return {
            "total_runs": total,
            "completed_runs": completed,
            "waiting_approval": waiting,
            "failed_runs": failed,
            "success_rate": round(completed / total, 3) if total else 0,
            "lessons_learned": memories,
        }

    # ---------------------------------------------------------------- v3: runs and streaming

    def search_runs(
        self, limit: int = 50, status: Optional[str] = None, query: Optional[str] = None
    ) -> list[Run]:
        clauses, params = [], []
        if status:
            clauses.append("status = ?")
            params.append(status)
        if query:
            clauses.append("(objective LIKE ? OR id LIKE ?)")
            params += [f"%{query}%", f"%{query}%"]
        where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        with self.connection() as connection:
            ids = [
                row["id"]
                for row in connection.execute(
                    f"SELECT id FROM runs {where} ORDER BY created_at DESC LIMIT ?",
                    (*params, limit),
                ).fetchall()
            ]
        return [run for run_id in ids if (run := self.get_run(run_id)) is not None]

    def get_status(self, run_id: str) -> Optional[str]:
        with self.connection() as connection:
            row = connection.execute("SELECT status FROM runs WHERE id = ?", (run_id,)).fetchone()
        return row["status"] if row else None

    def get_events_after(self, run_id: str, after_id: int) -> list[dict[str, Any]]:
        with self.connection() as connection:
            rows = connection.execute(
                "SELECT * FROM events WHERE run_id = ? AND id > ? ORDER BY id",
                (run_id, after_id),
            ).fetchall()
        return [self._event(row) for row in rows]

    def get_recent_events(self, after_id: int = 0, limit: int = 50) -> list[dict[str, Any]]:
        with self.connection() as connection:
            if after_id:
                rows = connection.execute(
                    "SELECT * FROM events WHERE id > ? ORDER BY id LIMIT ?", (after_id, limit)
                ).fetchall()
            else:
                rows = list(
                    reversed(
                        connection.execute(
                            "SELECT * FROM events ORDER BY id DESC LIMIT ?", (limit,)
                        ).fetchall()
                    )
                )
        return [{**self._event(row), "run_id": row["run_id"]} for row in rows]

    @staticmethod
    def _event(row: sqlite3.Row) -> dict[str, Any]:
        return {
            "id": row["id"],
            "type": row["event_type"],
            "actor": row["actor"],
            "payload": json.loads(row["payload_json"]),
            "created_at": row["created_at"],
        }

    # ---------------------------------------------------------------- v3: tracing

    def add_span(self, span: dict[str, Any]) -> None:
        with self._lock, self.connection() as connection:
            connection.execute(
                """INSERT OR REPLACE INTO spans
                (id, run_id, parent_id, name, kind, started_at, duration_ms, status,
                 attributes_json) VALUES (?,?,?,?,?,?,?,?,?)""",
                (
                    span["id"],
                    span["run_id"],
                    span["parent_id"],
                    span["name"],
                    span["kind"],
                    span["started_at"],
                    span["duration_ms"],
                    span["status"],
                    json.dumps(span["attributes"], default=str),
                ),
            )

    def get_spans(self, run_id: str) -> list[dict[str, Any]]:
        with self.connection() as connection:
            rows = connection.execute(
                "SELECT * FROM spans WHERE run_id = ? ORDER BY started_at, rowid", (run_id,)
            ).fetchall()
        return [
            {
                "id": row["id"],
                "run_id": row["run_id"],
                "parent_id": row["parent_id"],
                "name": row["name"],
                "kind": row["kind"],
                "started_at": row["started_at"],
                "duration_ms": row["duration_ms"],
                "status": row["status"],
                "attributes": json.loads(row["attributes_json"]),
            }
            for row in rows
        ]

    def telemetry_stats(self) -> dict[str, Any]:
        with self.connection() as connection:
            by_status = {
                row["status"]: row["n"]
                for row in connection.execute(
                    "SELECT status, COUNT(*) AS n FROM runs GROUP BY status"
                ).fetchall()
            }
            tool_calls = {
                (row["name"][5:] if row["name"].startswith("tool:") else row["name"],
                 row["status"]): row["n"]
                for row in connection.execute(
                    "SELECT name, status, COUNT(*) AS n FROM spans WHERE kind = 'tool' "
                    "GROUP BY name, status"
                ).fetchall()
            }
            llm = connection.execute(
                "SELECT COUNT(*) AS n, COALESCE(SUM(json_extract(attributes_json, "
                "'$.total_tokens')), 0) AS tokens, COALESCE(SUM(json_extract(attributes_json, "
                "'$.cost_usd')), 0) AS cost FROM spans WHERE kind = 'llm'"
            ).fetchone()
            lessons = connection.execute("SELECT COUNT(*) FROM memories").fetchone()[0]
            events = connection.execute("SELECT COUNT(*) FROM events").fetchone()[0]
            latency = [
                row[0]
                for row in connection.execute(
                    "SELECT duration_ms FROM spans WHERE kind = 'run' ORDER BY duration_ms"
                ).fetchall()
            ]
            feedback = connection.execute(
                "SELECT COALESCE(SUM(rating > 0), 0), COALESCE(SUM(rating < 0), 0) FROM feedback"
            ).fetchone()
        return {
            "runs_by_status": by_status,
            "tool_calls": tool_calls,
            "llm_calls": llm["n"],
            "llm_tokens": int(llm["tokens"] or 0),
            "llm_cost_usd": round(float(llm["cost"] or 0), 6),
            "lessons": lessons,
            "events": events,
            "run_latency_p50_ms": latency[len(latency) // 2] if latency else None,
            "run_latency_p95_ms": latency[min(len(latency) - 1, int(len(latency) * 0.95))]
            if latency
            else None,
            "feedback": {"up": feedback[0], "down": feedback[1]},
        }

    # ---------------------------------------------------------------- v3: memory controls

    def recall_memories(
        self,
        terms: list[str],
        limit: int = 3,
        minimum_score: float = 0.7,
        half_life_days: float = 14.0,
    ) -> list[dict[str, Any]]:
        """Adaptive episodic recall: relevance x quality x recency, with pinned lessons boosted.

        final = bm25_norm * (0.6 + 0.4 * score) * 0.5 ** (age_days / half_life) + 0.25 * pinned
        Lessons below ``minimum_score`` are never recalled unless a person pinned them.
        """
        if not terms:
            return []
        with self.connection() as connection:
            rows = connection.execute(
                """SELECT * FROM memories WHERE score >= ? OR pinned = 1
                ORDER BY pinned DESC, score DESC, id DESC LIMIT 300""",
                (minimum_score,),
            ).fetchall()
        memories = [self._memory(row) for row in rows]
        query = [term.lower() for term in terms[:8]]
        candidates = [
            memory
            for memory in memories
            if set(query) & set(self._tokens(f"{memory['objective_key']} {memory['lesson']}"))
        ]
        if not candidates:
            return []
        corpus = [
            self._tokens(f"{memory['objective_key']} {memory['lesson']}") for memory in candidates
        ]
        relevance = BM25Okapi(corpus).get_scores(query)
        best = max(float(value) for value in relevance) or 1.0
        now = datetime.now(timezone.utc)
        ranked = []
        for memory, raw in zip(candidates, relevance):
            try:
                created = datetime.fromisoformat(memory["created_at"])
                age_days = max(0.0, (now - created).total_seconds() / 86400)
            except (TypeError, ValueError):
                age_days = 0.0
            decay = 0.5 ** (age_days / half_life_days) if half_life_days > 0 else 1.0
            final = (max(float(raw), 0.0) / best) * (0.6 + 0.4 * float(memory["score"])) * decay
            final += 0.25 if memory["pinned"] else 0.0
            memory["recall"] = {
                "relevance": round(float(raw), 4),
                "decay": round(decay, 4),
                "final": round(final, 4),
            }
            ranked.append(memory)
        ranked.sort(key=lambda item: (item["recall"]["final"], item["id"]), reverse=True)
        return ranked[:limit]

    def list_memories(self, limit: int = 200) -> list[dict[str, Any]]:
        with self.connection() as connection:
            rows = connection.execute(
                "SELECT * FROM memories ORDER BY pinned DESC, id DESC LIMIT ?", (limit,)
            ).fetchall()
        return [self._memory(row) for row in rows]

    @staticmethod
    def _memory(row: sqlite3.Row) -> dict[str, Any]:
        value = dict(row)
        value["insights"] = json.loads(value.pop("insights_json", "[]") or "[]")
        value["pinned"] = bool(value.get("pinned"))
        return value

    def set_memory_insights(self, run_id: str, insights: list[str]) -> None:
        with self._lock, self.connection() as connection:
            connection.execute(
                "UPDATE memories SET insights_json = ? WHERE source_run_id = ?",
                (json.dumps(insights), run_id),
            )

    def update_memory(self, memory_id: int, pinned: Optional[bool] = None,
                      score: Optional[float] = None) -> Optional[dict[str, Any]]:
        with self._lock, self.connection() as connection:
            if pinned is not None:
                connection.execute(
                    "UPDATE memories SET pinned = ? WHERE id = ?", (int(pinned), memory_id)
                )
            if score is not None:
                connection.execute(
                    "UPDATE memories SET score = ? WHERE id = ?",
                    (max(0.0, min(1.0, score)), memory_id),
                )
            row = connection.execute("SELECT * FROM memories WHERE id = ?", (memory_id,)).fetchone()
        return self._memory(row) if row else None

    def delete_memory(self, memory_id: int) -> bool:
        with self._lock, self.connection() as connection:
            return bool(
                connection.execute("DELETE FROM memories WHERE id = ?", (memory_id,)).rowcount
            )

    def mark_memories_used(self, memory_ids: list[int]) -> None:
        if not memory_ids:
            return
        with self._lock, self.connection() as connection:
            connection.executemany(
                "UPDATE memories SET uses = uses + 1, last_used_at = ? WHERE id = ?",
                [(utc_now(), memory_id) for memory_id in memory_ids],
            )

    def adjust_run_memories(self, run_id: str, delta: float) -> int:
        with self._lock, self.connection() as connection:
            return connection.execute(
                "UPDATE memories SET score = MAX(0.0, MIN(1.0, score + ?)) WHERE source_run_id = ?",
                (delta, run_id),
            ).rowcount

    # ---------------------------------------------------------------- v3: human feedback

    def add_feedback(self, run_id: str, rating: int, comment: str) -> dict[str, Any]:
        with self._lock, self.connection() as connection:
            cursor = connection.execute(
                "INSERT INTO feedback (run_id, rating, comment, created_at) VALUES (?,?,?,?)",
                (run_id, rating, comment, utc_now()),
            )
            feedback_id = cursor.lastrowid
        return {"id": feedback_id, "run_id": run_id, "rating": rating, "comment": comment}

    def get_feedback(self, run_id: str) -> list[dict[str, Any]]:
        with self.connection() as connection:
            rows = connection.execute(
                "SELECT * FROM feedback WHERE run_id = ? ORDER BY id", (run_id,)
            ).fetchall()
        return [dict(row) for row in rows]

    # ---------------------------------------------------------------- v3: settings (policy)

    def get_setting(self, key: str) -> Optional[str]:
        with self.connection() as connection:
            row = connection.execute(
                "SELECT value_json FROM settings WHERE key = ?", (key,)
            ).fetchone()
        return row["value_json"] if row else None

    def set_setting(self, key: str, value_json: str) -> None:
        with self._lock, self.connection() as connection:
            connection.execute(
                """INSERT INTO settings (key, value_json, updated_at) VALUES (?,?,?)
                ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json,
                updated_at = excluded.updated_at""",
                (key, value_json, utc_now()),
            )

    # ---------------------------------------------------------------- v3: knowledge base

    def create_collection(self, collection_id: str, name: str, description: str) -> dict[str, Any]:
        created = utc_now()
        with self._lock, self.connection() as connection:
            connection.execute(
                "INSERT INTO collections (id, name, description, created_at) VALUES (?,?,?,?)",
                (collection_id, name, description, created),
            )
        return {"id": collection_id, "name": name, "description": description,
                "created_at": created, "documents": 0, "chunks": 0}

    def list_collections(self) -> list[dict[str, Any]]:
        with self.connection() as connection:
            rows = connection.execute(
                """SELECT c.*, (SELECT COUNT(*) FROM documents d WHERE d.collection_id = c.id)
                AS documents, (SELECT COUNT(*) FROM chunks k WHERE k.collection_id = c.id)
                AS chunks FROM collections c ORDER BY c.created_at DESC"""
            ).fetchall()
        return [dict(row) for row in rows]

    def get_collection(self, collection_id: str) -> Optional[dict[str, Any]]:
        return next(
            (item for item in self.list_collections() if item["id"] == collection_id), None
        )

    def delete_collection(self, collection_id: str) -> bool:
        with self._lock, self.connection() as connection:
            connection.execute("DELETE FROM chunks WHERE collection_id = ?", (collection_id,))
            connection.execute("DELETE FROM documents WHERE collection_id = ?", (collection_id,))
            return bool(
                connection.execute(
                    "DELETE FROM collections WHERE id = ?", (collection_id,)
                ).rowcount
            )

    def add_document(
        self,
        document: dict[str, Any],
        chunks: list[dict[str, Any]],
    ) -> None:
        with self._lock, self.connection() as connection:
            connection.execute(
                """INSERT INTO documents
                (id, collection_id, title, source, characters, risk, scan_json, created_at)
                VALUES (?,?,?,?,?,?,?,?)""",
                (
                    document["id"],
                    document["collection_id"],
                    document["title"],
                    document.get("source"),
                    document["characters"],
                    document.get("risk", 0.0),
                    json.dumps(document.get("scan", {})),
                    utc_now(),
                ),
            )
            connection.executemany(
                """INSERT INTO chunks
                (id, document_id, collection_id, position, content, embedder, vector)
                VALUES (?,?,?,?,?,?,?)""",
                [
                    (
                        chunk["id"],
                        document["id"],
                        document["collection_id"],
                        chunk["position"],
                        chunk["content"],
                        chunk["embedder"],
                        chunk.get("vector"),
                    )
                    for chunk in chunks
                ],
            )

    def list_documents(self, collection_id: str) -> list[dict[str, Any]]:
        with self.connection() as connection:
            rows = connection.execute(
                """SELECT d.*, (SELECT COUNT(*) FROM chunks k WHERE k.document_id = d.id)
                AS chunks FROM documents d WHERE d.collection_id = ? ORDER BY d.created_at""",
                (collection_id,),
            ).fetchall()
        result = []
        for row in rows:
            value = dict(row)
            value["scan"] = json.loads(value.pop("scan_json") or "{}")
            result.append(value)
        return result

    def delete_document(self, document_id: str) -> bool:
        with self._lock, self.connection() as connection:
            connection.execute("DELETE FROM chunks WHERE document_id = ?", (document_id,))
            return bool(
                connection.execute("DELETE FROM documents WHERE id = ?", (document_id,)).rowcount
            )

    def get_chunks(self, collection_id: str) -> list[dict[str, Any]]:
        with self.connection() as connection:
            rows = connection.execute(
                """SELECT k.*, d.title AS document_title, d.risk AS document_risk
                FROM chunks k JOIN documents d ON d.id = k.document_id
                WHERE k.collection_id = ? ORDER BY d.created_at, k.position""",
                (collection_id,),
            ).fetchall()
        return [dict(row) for row in rows]
