"""Model providers. A provider turns (system, prompt) into text."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Protocol


class ProviderError(RuntimeError):
    """The model call failed for a reason that is not the model's answer.

    Trials that raise this are recorded as errors and excluded from pass
    rates: a timeout says nothing about whether the prompt is good.
    """


@dataclass(frozen=True)
class Completion:
    text: str
    latency_ms: float
    tokens_in: int | None = None
    tokens_out: int | None = None
    cost_usd: float | None = None


class Provider(Protocol):
    name: str

    async def complete(
        self, *, system: str | None, prompt: str, model: str, params: dict[str, Any], trial: int
    ) -> Completion: ...


def get_provider(name: str) -> Provider:
    if name == "claude-code":
        from .claude_code import ClaudeCodeProvider

        return ClaudeCodeProvider()
    if name == "openai-compatible":
        from .openai_compatible import OpenAICompatibleProvider

        return OpenAICompatibleProvider()
    if name == "mock":
        from .mock import MockProvider

        return MockProvider()
    raise ProviderError(
        f"unknown provider {name!r} (available: claude-code, openai-compatible, mock)"
    )
