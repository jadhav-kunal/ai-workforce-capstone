import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

load_dotenv()


def _as_bool(value: str) -> bool:
    return value.strip().lower() in {"1", "true", "yes", "on"}


@dataclass(frozen=True)
class Settings:
    provider: str = field(default_factory=lambda: os.getenv("AI_WORKFORCE_PROVIDER", "demo"))
    model: str = field(default_factory=lambda: os.getenv("AI_WORKFORCE_MODEL", "gpt-4o-mini"))
    api_key: str = field(default_factory=lambda: os.getenv("OPENAI_API_KEY", ""))
    base_url: str = field(
        default_factory=lambda: os.getenv("OPENAI_BASE_URL", "https://api.openai.com/v1")
    )
    database_path: str = field(
        default_factory=lambda: os.getenv("AI_WORKFORCE_DB", "data/workforce.db")
    )
    outbox_path: str = field(
        default_factory=lambda: os.getenv("AI_WORKFORCE_OUTBOX", "data/outbox")
    )
    auto_approve: bool = field(
        default_factory=lambda: _as_bool(os.getenv("AI_WORKFORCE_AUTO_APPROVE", "false"))
    )
    host: str = field(default_factory=lambda: os.getenv("AI_WORKFORCE_HOST", "127.0.0.1"))
    port: int = field(default_factory=lambda: int(os.getenv("AI_WORKFORCE_PORT", "8000")))
    # ---- v3 platform settings (the evaluation harness never reads these) ----
    tasks_path: str = field(
        default_factory=lambda: os.getenv("AI_WORKFORCE_TASKS", "data/tasks")
    )
    retrieval_mode: str = field(
        default_factory=lambda: os.getenv("AI_WORKFORCE_RETRIEVAL", "hybrid")
    )  # bm25 | dense | hybrid
    embeddings: str = field(
        default_factory=lambda: os.getenv("AI_WORKFORCE_EMBEDDINGS", "hashing")
    )  # hashing | provider
    embedding_model: str = field(
        default_factory=lambda: os.getenv("AI_WORKFORCE_EMBEDDING_MODEL", "text-embedding-3-small")
    )
    judge_mode: str = field(
        default_factory=lambda: os.getenv("AI_WORKFORCE_JUDGE", "lexical")
    )  # off | lexical | llm
    judge_strict: bool = field(
        default_factory=lambda: _as_bool(os.getenv("AI_WORKFORCE_JUDGE_STRICT", "false"))
    )
    writer_mode: str = field(
        default_factory=lambda: os.getenv("AI_WORKFORCE_WRITER", "extractive")
    )  # extractive | abstractive
    extended_tools: bool = field(
        default_factory=lambda: _as_bool(os.getenv("AI_WORKFORCE_EXTENDED_TOOLS", "true"))
    )
    memory_mode: str = field(
        default_factory=lambda: os.getenv("AI_WORKFORCE_MEMORY", "adaptive")
    )  # bm25 | adaptive
    api_token: str = field(default_factory=lambda: os.getenv("AI_WORKFORCE_API_TOKEN", ""))
    judge_model: str = field(
        default_factory=lambda: os.getenv("AI_WORKFORCE_JUDGE_MODEL", "")
    )  # empty = same model as the planner
    reasoning_effort: str = field(
        default_factory=lambda: os.getenv("AI_WORKFORCE_REASONING_EFFORT", "")
    )  # low | medium | high, for reasoning models such as gpt-oss; empty = provider default

    def ensure_directories(self) -> None:
        Path(self.database_path).parent.mkdir(parents=True, exist_ok=True)
        Path(self.outbox_path).mkdir(parents=True, exist_ok=True)

    def public(self) -> dict:
        """Feature flags safe to show in the console: never keys, tokens, or endpoints."""
        return {
            "provider": self.provider,
            "model": self.model if self.provider != "demo" else "scripted-offline",
            "retrieval_mode": self.retrieval_mode,
            "embeddings": self.embeddings,
            "judge_mode": self.judge_mode,
            "judge_model": (self.judge_model or self.model) if self.provider != "demo" else "",
            "reasoning_effort": self.reasoning_effort or "default",
            "judge_strict": self.judge_strict,
            "writer_mode": self.writer_mode,
            "extended_tools": self.extended_tools,
            "memory_mode": self.memory_mode,
            "auto_approve": self.auto_approve,
            "auth_required": bool(self.api_token),
        }


def get_settings() -> Settings:
    settings = Settings()
    settings.ensure_directories()
    if settings.provider == "openai" and not settings.api_key:
        raise ValueError("OPENAI_API_KEY is required when AI_WORKFORCE_PROVIDER=openai")
    return settings
