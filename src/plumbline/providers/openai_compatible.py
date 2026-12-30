"""Any server that speaks the OpenAI chat-completions wire format.

Covers hosted APIs and local servers alike. Configure per variant:

    params:
      base_url: http://localhost:8080/v1     # default: $OPENAI_BASE_URL or api.openai.com
      api_key_env: MY_KEY                    # default: OPENAI_API_KEY; never put keys in a suite
      temperature: 0.7
"""

from __future__ import annotations

import os
import time
from typing import Any

import httpx

from . import Completion, ProviderError

_PASSTHROUGH = ("temperature", "top_p", "max_tokens", "seed")


class OpenAICompatibleProvider:
    name = "openai-compatible"

    def __init__(self, transport: httpx.AsyncBaseTransport | None = None) -> None:
        self._transport = transport

    async def complete(
        self, *, system: str | None, prompt: str, model: str, params: dict[str, Any], trial: int
    ) -> Completion:
        base_url = (
            params.get("base_url")
            or os.environ.get("OPENAI_BASE_URL")
            or "https://api.openai.com/v1"
        ).rstrip("/")
        key = os.environ.get(params.get("api_key_env", "OPENAI_API_KEY"), "")
        headers = {"Authorization": f"Bearer {key}"} if key else {}
        messages = [{"role": "system", "content": system}] if system else []
        messages.append({"role": "user", "content": prompt})
        body = {"model": model, "messages": messages}
        body.update({k: params[k] for k in _PASSTHROUGH if k in params})

        started = time.perf_counter()
        try:
            async with httpx.AsyncClient(
                transport=self._transport, timeout=float(params.get("timeout_s", 120))
            ) as client:
                response = await client.post(
                    f"{base_url}/chat/completions", json=body, headers=headers
                )
        except httpx.HTTPError as exc:
            raise ProviderError(f"request to {base_url} failed: {exc}") from exc
        latency_ms = (time.perf_counter() - started) * 1000

        if response.status_code != 200:
            raise ProviderError(
                f"{base_url} returned {response.status_code}: {response.text[:300]}"
            )
        try:
            data = response.json()
            text = data["choices"][0]["message"]["content"]
        except (ValueError, KeyError, IndexError, TypeError):
            raise ProviderError(f"{base_url} returned an unexpected response shape") from None
        usage = data.get("usage") or {}
        return Completion(
            text=text or "",
            latency_ms=latency_ms,
            tokens_in=usage.get("prompt_tokens"),
            tokens_out=usage.get("completion_tokens"),
        )
