"""Persistent knowledge base (RAG corpus).

Ingestion pipeline: guardrail scan → sentence-aware chunking with overlap → dense embedding
→ SQLite (chunks keep their float32 vectors as BLOBs). Retrieval runs the hybrid retriever
over a collection and returns chunks as citable passages ``K1..Kn``.

Documents whose injection score reaches the policy's quarantine threshold are still stored
(so reviewers can see them) but are excluded from retrieval by default.
"""

from typing import Any, Optional

import numpy as np

from .db import Repository
from .guardrails import scan
from .models import new_id
from .retrieval import HashingEmbedder, HybridRetriever, chunk_text

MAX_DOCUMENT_CHARS = 200_000


class KnowledgeError(ValueError):
    pass


class KnowledgeBase:
    def __init__(
        self,
        repository: Repository,
        embedder: Optional[Any] = None,
        quarantine_threshold: float = 0.7,
    ):
        self.repository = repository
        self.embedder = embedder or HashingEmbedder()
        self.retriever = HybridRetriever(self.embedder)
        self.quarantine_threshold = quarantine_threshold

    def create_collection(self, name: str, description: str = "") -> dict[str, Any]:
        name = name.strip()
        if not name:
            raise KnowledgeError("Collection name is required")
        return self.repository.create_collection(new_id("kb"), name[:80], description[:400])

    def ingest(
        self,
        collection_id: str,
        title: str,
        text: str,
        source: Optional[str] = None,
        chunk_chars: int = 700,
    ) -> dict[str, Any]:
        if self.repository.get_collection(collection_id) is None:
            raise KnowledgeError("Collection not found")
        text = text.strip()
        if not text:
            raise KnowledgeError("Document is empty")
        if len(text) > MAX_DOCUMENT_CHARS:
            raise KnowledgeError(f"Document exceeds {MAX_DOCUMENT_CHARS} characters")
        report = scan(text)
        chunks = chunk_text(text, max_chars=chunk_chars)
        display_title = (title.strip() or "Untitled document")[:160]
        vectors = (
            self.embedder.embed(
                [
                    f"{display_title} · part {index + 1} {chunk}"
                    for index, chunk in enumerate(chunks)
                ]
            )
            if chunks
            else np.zeros((0, 1), dtype=np.float32)
        )
        document = {
            "id": new_id("doc"),
            "collection_id": collection_id,
            "title": display_title,
            "source": source,
            "characters": len(text),
            "risk": report["risk"],
            "scan": {
                "injection": report["injection"],
                "pii": len(report["pii"]),
                "secrets": len(report["secrets"]),
            },
        }
        self.repository.add_document(
            document,
            [
                {
                    "id": new_id("chk"),
                    "position": index,
                    "content": chunk,
                    "embedder": self.embedder.name,
                    "vector": vectors[index].astype(np.float32).tobytes(),
                }
                for index, chunk in enumerate(chunks)
            ],
        )
        document["chunks"] = len(chunks)
        document["quarantined"] = report["injection"]["score"] >= self.quarantine_threshold
        return document

    def search(
        self,
        collection_id: str,
        query: str,
        k: int = 5,
        mode: str = "hybrid",
        include_quarantined: bool = False,
        diversify: bool = True,
    ) -> dict[str, Any]:
        rows = self.repository.get_chunks(collection_id)
        quarantined_docs = sorted(
            {row["document_title"] for row in rows if row["document_risk"] >= 0.7}
        )
        if not include_quarantined:
            rows = [
                row for row in rows if row["document_risk"] < self.quarantine_threshold
            ]
        documents = [
            {
                "id": f"K{index + 1}",
                "chunk_id": row["id"],
                "title": f"{row['document_title']} · part {row['position'] + 1}",
                "content": row["content"],
                "document_id": row["document_id"],
                "origin": "knowledge_base",
            }
            for index, row in enumerate(rows)
        ]
        vectors = self._vectors(rows)
        results = self.retriever.search(
            query, documents, k=k, mode=mode, diversify=diversify, vectors=vectors
        )
        return {
            "query": query,
            "mode": mode,
            "embedder": self.embedder.name,
            "candidates": len(documents),
            "excluded_documents": quarantined_docs if not include_quarantined else [],
            "results": [item.to_dict() for item in results],
        }

    def _vectors(self, rows: list[dict[str, Any]]) -> Optional[np.ndarray]:
        if not rows:
            return None
        if any(row["embedder"] != self.embedder.name or not row["vector"] for row in rows):
            return None  # Embedder changed since ingestion: re-embed on the fly.
        return np.vstack([np.frombuffer(row["vector"], dtype=np.float32) for row in rows])
