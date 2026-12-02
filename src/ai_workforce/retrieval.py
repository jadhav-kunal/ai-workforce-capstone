"""Hybrid retrieval: sparse (BM25) + dense (vector) search fused with Reciprocal Rank Fusion,
then diversified with Maximal Marginal Relevance.

Everything here runs offline. The default dense encoder is a deterministic feature-hashing
embedder (word unigrams, word bigrams, and character trigrams), so CI and graders need no model
download or API key. When a live OpenAI-compatible endpoint exposes ``/embeddings`` the
``ProviderEmbedder`` can be used instead; it falls back to hashing on any error.
"""

import hashlib
import json
import math
import re
from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Any, Optional, Protocol
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

import numpy as np
from rank_bm25 import BM25Okapi

RRF_K = 60
DEFAULT_DIMENSIONS = 512
_SENTENCE_BOUNDARY = re.compile(r"(?<=[.!?])\s+(?=[\"'(\[$]?[A-Z0-9])")
_STOP_WORDS = frozenset(
    "a an and are as at be by for from has have in is it its of on or that the this to was were "
    "will with which who what when where how than then into over per not no can could should "
    "would our your their they them we you he she his her been being do does did".split()
)


def tokenize(text: str) -> list[str]:
    return [
        "".join(character for character in word.lower() if character.isalnum())
        for word in text.split()
        if any(character.isalnum() for character in word)
    ]


def content_terms(text: str) -> list[str]:
    """Tokens without stop words; used by the dense encoder and the lexical entailment judge."""
    return [token for token in tokenize(text) if token not in _STOP_WORDS and len(token) > 1]


# ---------------------------------------------------------------------------------------------
# Chunking
# ---------------------------------------------------------------------------------------------


def chunk_text(text: str, max_chars: int = 700, overlap_sentences: int = 1) -> list[str]:
    """Sentence-aware chunking with a sliding sentence overlap.

    Chunks never split a sentence (so decimals like "3.5%" stay intact). A single sentence longer
    than ``max_chars`` becomes its own chunk rather than being cut mid-word.
    """
    paragraphs = [part.strip() for part in re.split(r"\n\s*\n", text) if part.strip()]
    sentences: list[str] = []
    for paragraph in paragraphs:
        sentences.extend(
            part.strip() for part in _SENTENCE_BOUNDARY.split(" ".join(paragraph.split()))
            if part.strip()
        )
    chunks: list[str] = []
    current: list[str] = []
    for sentence in sentences:
        candidate = " ".join(current + [sentence])
        if current and len(candidate) > max_chars:
            chunks.append(" ".join(current))
            current = current[-overlap_sentences:] if overlap_sentences else []
            if current and len(" ".join(current + [sentence])) > max_chars:
                current = []
        current.append(sentence)
    if current:
        tail = " ".join(current)
        if not chunks or tail != chunks[-1]:
            chunks.append(tail)
    return chunks


# ---------------------------------------------------------------------------------------------
# Embedders
# ---------------------------------------------------------------------------------------------


class Embedder(Protocol):
    name: str
    dimensions: int

    def embed(self, texts: Sequence[str]) -> np.ndarray: ...


class HashingEmbedder:
    """Deterministic, dependency-free dense encoder (the "hashing trick").

    Features are signed-hashed into ``dimensions`` buckets, sub-linearly weighted (1 + log tf)
    and L2-normalised, so cosine similarity is a dot product. It captures lexical overlap,
    morphology (character trigrams survive "savings" vs "saving") and short phrases (bigrams).
    """

    name = "hashing-v1"

    def __init__(self, dimensions: int = DEFAULT_DIMENSIONS):
        self.dimensions = dimensions

    def _features(self, text: str) -> dict[str, float]:
        terms = content_terms(text)
        features: dict[str, float] = {}
        for term in terms:
            features[f"w:{term}"] = features.get(f"w:{term}", 0.0) + 1.0
            padded = f"#{term}#"
            for index in range(len(padded) - 2):
                gram = f"c:{padded[index:index + 3]}"
                features[gram] = features.get(gram, 0.0) + 0.35
        for left, right in zip(terms, terms[1:]):
            features[f"b:{left}_{right}"] = features.get(f"b:{left}_{right}", 0.0) + 0.8
        return features

    def embed(self, texts: Sequence[str]) -> np.ndarray:
        matrix = np.zeros((len(texts), self.dimensions), dtype=np.float32)
        for row, text in enumerate(texts):
            for feature, weight in self._features(text).items():
                digest = hashlib.blake2b(feature.encode("utf-8"), digest_size=8).digest()
                value = int.from_bytes(digest, "little")
                bucket = value % self.dimensions
                sign = 1.0 if (value >> 63) & 1 else -1.0
                matrix[row, bucket] += sign * (1.0 + math.log(weight)) if weight >= 1 else (
                    sign * weight
                )
            norm = float(np.linalg.norm(matrix[row]))
            if norm:
                matrix[row] /= norm
        return matrix


class ProviderEmbedder:
    """OpenAI-compatible ``/embeddings`` client with a hashing fallback."""

    def __init__(self, api_key: str, base_url: str, model: str = "text-embedding-3-small"):
        self.api_key = api_key
        self.base_url = base_url.rstrip("/")
        self.model = model
        self.name = f"provider:{model}"
        self.fallback = HashingEmbedder()
        self.dimensions = self.fallback.dimensions
        self.degraded = False

    def embed(self, texts: Sequence[str]) -> np.ndarray:
        if not texts:
            return np.zeros((0, self.dimensions), dtype=np.float32)
        body = json.dumps({"model": self.model, "input": list(texts)}).encode("utf-8")
        request = Request(
            f"{self.base_url}/embeddings",
            data=body,
            headers={
                "Authorization": f"Bearer {self.api_key}",
                "Content-Type": "application/json",
            },
            method="POST",
        )
        try:
            with urlopen(request, timeout=30) as response:
                payload = json.loads(response.read().decode("utf-8"))
            vectors = np.array([item["embedding"] for item in payload["data"]], dtype=np.float32)
        except (HTTPError, URLError, TimeoutError, KeyError, ValueError, TypeError):
            self.degraded = True
            return self.fallback.embed(texts)
        norms = np.linalg.norm(vectors, axis=1, keepdims=True)
        norms[norms == 0] = 1.0
        self.dimensions = vectors.shape[1]
        return vectors / norms


def create_embedder(mode: str, api_key: str = "", base_url: str = "", model: str = "") -> Any:
    if mode == "provider" and api_key:
        return ProviderEmbedder(api_key, base_url, model or "text-embedding-3-small")
    return HashingEmbedder()


# ---------------------------------------------------------------------------------------------
# Hybrid retriever
# ---------------------------------------------------------------------------------------------


@dataclass
class ScoredDocument:
    document: dict[str, Any]
    bm25: float = 0.0
    dense: float = 0.0
    bm25_rank: Optional[int] = None
    dense_rank: Optional[int] = None
    rrf: float = 0.0
    mmr: Optional[float] = None
    signals: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            **self.document,
            "scores": {
                "bm25": round(self.bm25, 4),
                "dense": round(self.dense, 4),
                "bm25_rank": self.bm25_rank,
                "dense_rank": self.dense_rank,
                "rrf": round(self.rrf, 5),
                "mmr": None if self.mmr is None else round(self.mmr, 4),
            },
        }


class HybridRetriever:
    """Sparse + dense retrieval fused with Reciprocal Rank Fusion (Cormack et al., 2009).

    RRF(d) = sum over rankers r of 1 / (k + rank_r(d)). It needs no score normalisation, which
    matters because BM25 scores are unbounded while cosine similarity lies in [-1, 1].
    MMR (Carbonell & Goldstein, 1998) then trades relevance against redundancy:
    MMR(d) = lambda * rel(d) - (1 - lambda) * max_{s in selected} sim(d, s).
    """

    def __init__(
        self,
        embedder: Optional[Any] = None,
        rrf_k: int = RRF_K,
        mmr_lambda: float = 0.72,
        dense_weight: float = 1.0,
        sparse_weight: float = 1.0,
    ):
        self.embedder = embedder or HashingEmbedder()
        self.rrf_k = rrf_k
        self.mmr_lambda = mmr_lambda
        self.dense_weight = dense_weight
        self.sparse_weight = sparse_weight

    @staticmethod
    def _text(document: dict[str, Any]) -> str:
        return f"{document.get('title', '')} {document.get('content', '')}".strip()

    def search(
        self,
        query: str,
        documents: list[dict[str, Any]],
        k: int = 5,
        mode: str = "hybrid",
        diversify: bool = True,
        vectors: Optional[np.ndarray] = None,
    ) -> list[ScoredDocument]:
        if not documents:
            return []
        texts = [self._text(document) for document in documents]
        scored = [ScoredDocument(document=document) for document in documents]

        query_tokens = tokenize(query)
        corpus = [tokenize(text) or ["_empty_"] for text in texts]
        if query_tokens:
            bm25_scores = BM25Okapi(corpus).get_scores(query_tokens)
            for item, score in zip(scored, bm25_scores):
                item.bm25 = float(score)
        bm25_order = sorted(range(len(scored)), key=lambda i: (-scored[i].bm25, i))
        for rank, index in enumerate(bm25_order, start=1):
            scored[index].bm25_rank = rank

        query_vector = self.embedder.embed([query])[0]
        document_vectors = vectors
        if document_vectors is None or document_vectors.shape[1] != query_vector.shape[0]:
            document_vectors = self.embedder.embed(texts)
        if document_vectors.shape[1] != query_vector.shape[0]:
            # The provider recovered or degraded mid-search: fall back to one consistent space.
            fallback = HashingEmbedder()
            document_vectors, query_vector = fallback.embed(texts), fallback.embed([query])[0]
        dense_scores = document_vectors @ query_vector if len(document_vectors) else []
        for item, score in zip(scored, dense_scores):
            item.dense = float(score)
        dense_order = sorted(range(len(scored)), key=lambda i: (-scored[i].dense, i))
        for rank, index in enumerate(dense_order, start=1):
            scored[index].dense_rank = rank

        for item in scored:
            if mode in {"hybrid", "bm25"} and item.bm25_rank is not None:
                item.rrf += self.sparse_weight / (self.rrf_k + item.bm25_rank)
            if mode in {"hybrid", "dense"} and item.dense_rank is not None:
                item.rrf += self.dense_weight / (self.rrf_k + item.dense_rank)

        ranked_indices = sorted(range(len(scored)), key=lambda i: (-scored[i].rrf, i))
        if not diversify or len(ranked_indices) <= 1:
            return [scored[index] for index in ranked_indices[:k]]
        return self._mmr(scored, ranked_indices, document_vectors, k)

    def _mmr(
        self,
        scored: list[ScoredDocument],
        ranked_indices: list[int],
        vectors: np.ndarray,
        k: int,
    ) -> list[ScoredDocument]:
        best = max(item.rrf for item in scored) or 1.0
        relevance = {index: scored[index].rrf / best for index in ranked_indices}
        selected: list[int] = []
        candidates = list(ranked_indices)
        while candidates and len(selected) < k:
            def value(index: int) -> float:
                redundancy = max(
                    (float(vectors[index] @ vectors[chosen]) for chosen in selected), default=0.0
                )
                return self.mmr_lambda * relevance[index] - (1 - self.mmr_lambda) * redundancy

            choice = max(candidates, key=lambda index: (value(index), -index))
            scored[choice].mmr = value(choice)
            selected.append(choice)
            candidates.remove(choice)
        return [scored[index] for index in selected]


def lexical_support(claim: str, support: str) -> float:
    """Share of a claim's content terms that appear in the supporting text (0..1).

    A cheap, deterministic entailment proxy used by the offline judge. Citations such as [S1]
    are removed first so they never count as evidence.
    """
    claim_terms = set(content_terms(re.sub(r"\[[^\]]+\]", " ", claim)))
    if not claim_terms:
        return 1.0
    support_terms = set(content_terms(support))
    support_stems = {term[:5] for term in support_terms}
    hits = sum(1 for term in claim_terms if term in support_terms or term[:5] in support_stems)
    return hits / len(claim_terms)
