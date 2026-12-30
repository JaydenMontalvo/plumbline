"""A deterministic fake model, for tests and for trying the tool offline."""

from __future__ import annotations

import hashlib
from collections.abc import Callable
from typing import Any

from . import Completion, ProviderError

Responder = Callable[[str | None, str, int], str]


class MockProvider:
    """Replies from a function, or from `params` in a suite file.

    Suite params:
      replies: list of strings; one is picked per (prompt, trial), stably.
      fail_trials: list of trial indexes that raise a provider error.
    With no params it echoes the prompt.
    """

    name = "mock"

    def __init__(self, responder: Responder | None = None) -> None:
        self._responder = responder

    async def complete(
        self, *, system: str | None, prompt: str, model: str, params: dict[str, Any], trial: int
    ) -> Completion:
        if trial in (params.get("fail_trials") or ()):
            raise ProviderError("mock provider: simulated failure")
        if self._responder is not None:
            text = self._responder(system, prompt, trial)
        elif params.get("replies"):
            replies = params["replies"]
            digest = hashlib.sha256(f"{model}\x00{prompt}\x00{trial}".encode()).digest()
            text = str(replies[int.from_bytes(digest[:4], "big") % len(replies)])
        else:
            text = prompt
        return Completion(text=text, latency_ms=0.0, tokens_in=0, tokens_out=0, cost_usd=0.0)
