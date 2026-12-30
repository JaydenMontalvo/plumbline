"""Run prompts through the Claude Code CLI in non-interactive mode.

This uses whatever login the local `claude` command already has, so a Claude
subscription can power an eval without a separate API key. Each call is a
fresh, tool-less, single-turn session.

Limits worth knowing:
  * Sampling temperature cannot be set, so run-to-run variation is whatever
    the CLI's defaults produce. Repeated trials measure that variation.
  * The CLI adds a short system preamble of its own in front of yours.
  * `cost_usd` is the CLI's list-price estimate, not a charge on a subscription.
"""

from __future__ import annotations

import asyncio
import json
import os
import shutil
import sys
import tempfile
import time
from typing import Any

from . import Completion, ProviderError

DEFAULT_TIMEOUT_S = 180


class ClaudeCodeProvider:
    name = "claude-code"

    def __init__(self, executable: str | None = None) -> None:
        self._executable = executable

    def _resolve(self) -> str:
        exe = self._executable or shutil.which("claude")
        if not exe:
            raise ProviderError(
                "the `claude` command was not found on PATH; install Claude Code and sign in"
            )
        return exe

    async def complete(
        self, *, system: str | None, prompt: str, model: str, params: dict[str, Any], trial: int
    ) -> Completion:
        exe = self._resolve()
        timeout = float(params.get("timeout_s", DEFAULT_TIMEOUT_S))
        # A scratch working directory keeps project instructions and settings
        # out of the eval. The system prompt goes through a file because long,
        # multi-line arguments do not survive Windows command-line quoting.
        with tempfile.TemporaryDirectory(
            prefix="plumbline-", ignore_cleanup_errors=True
        ) as workdir:
            args = [
                exe,
                "--print",
                "--model", model,
                "--output-format", "json",
                "--tools", "",
                "--no-session-persistence",
                "--strict-mcp-config",
            ]  # fmt: skip
            if system:
                system_file = os.path.join(workdir, "system.txt")
                with open(system_file, "w", encoding="utf-8") as fh:
                    fh.write(system)
                args += ["--system-prompt-file", system_file]

            started = time.perf_counter()
            try:
                proc = await asyncio.create_subprocess_exec(
                    *args,
                    stdin=asyncio.subprocess.PIPE,
                    stdout=asyncio.subprocess.PIPE,
                    stderr=asyncio.subprocess.PIPE,
                    cwd=workdir,
                )
            except OSError as exc:
                raise ProviderError(f"could not start claude: {exc}") from exc
            try:
                stdout, stderr = await asyncio.wait_for(
                    proc.communicate(prompt.encode("utf-8")), timeout
                )
            except asyncio.TimeoutError:
                await _kill_tree(proc)
                raise ProviderError(f"claude timed out after {timeout:.0f}s") from None
            latency_ms = (time.perf_counter() - started) * 1000

        return parse_result(stdout.decode("utf-8", "replace"), stderr, proc.returncode, latency_ms)


async def _kill_tree(proc: asyncio.subprocess.Process) -> None:
    """Stop the CLI and anything it started.

    On Windows `claude` is a .cmd shim, so killing the process we launched
    would leave the real one running and holding the scratch directory open.
    """
    if sys.platform == "win32":
        killer = await asyncio.create_subprocess_exec(
            "taskkill", "/T", "/F", "/PID", str(proc.pid),
            stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.DEVNULL,
        )  # fmt: skip
        await killer.wait()
    else:
        proc.kill()
    await proc.wait()


def parse_result(
    stdout: str, stderr: bytes, returncode: int | None, latency_ms: float
) -> Completion:
    try:
        payload = json.loads(stdout)
    except json.JSONDecodeError:
        detail = (stderr.decode("utf-8", "replace") or stdout).strip()[:300]
        raise ProviderError(f"claude exited {returncode} without JSON output: {detail}") from None
    if payload.get("is_error") or "result" not in payload:
        detail = str(payload.get("result") or payload.get("subtype") or "unknown error")[:300]
        raise ProviderError(f"claude reported an error: {detail}")
    usage = payload.get("usage") or {}
    tokens_in = sum(
        int(usage.get(key) or 0)
        for key in ("input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens")
    )
    return Completion(
        text=str(payload["result"]),
        latency_ms=float(payload.get("duration_api_ms") or latency_ms),
        tokens_in=tokens_in or None,
        tokens_out=usage.get("output_tokens"),
        cost_usd=payload.get("total_cost_usd"),
    )
