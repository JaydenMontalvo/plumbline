"""Local storage: run files, the response cache and calibration reports.

Everything lives under `.plumbline/` in the working directory (override with
PLUMBLINE_HOME). Plain JSON files, so runs can be diffed, committed as
baselines, or uploaded as CI artifacts.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import secrets
import subprocess
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

_LATEST = re.compile(r"^latest(?:~(\d+))?$")
_RUN_ID = re.compile(r"[A-Za-z0-9_-]+")


class StoreError(LookupError):
    pass


class Store:
    def __init__(self, root: str | Path | None = None) -> None:
        self.root = Path(root or os.environ.get("PLUMBLINE_HOME") or ".plumbline")

    @property
    def runs_dir(self) -> Path:
        return self.root / "runs"

    @property
    def cache_dir(self) -> Path:
        return self.root / "cache"

    @property
    def calibration_path(self) -> Path:
        return self.root / "calibration.json"

    # runs

    def save_run(self, run: dict[str, Any]) -> Path:
        self.runs_dir.mkdir(parents=True, exist_ok=True)
        path = self.runs_dir / f"{run['id']}.json"
        _write_json(path, run)
        return path

    def run_ids(self) -> list[str]:
        """All run ids, newest first. Ids start with a UTC timestamp, so they sort by time."""
        if not self.runs_dir.is_dir():
            return []
        return sorted((p.stem for p in self.runs_dir.glob("r_*.json")), reverse=True)

    def load_run(self, run_id: str) -> dict[str, Any]:
        # Ids reach this from the HTTP API, so anything that is not a plain
        # id (path separators, dots) is rejected before it touches the disk.
        if not _RUN_ID.fullmatch(run_id):
            raise StoreError(f"no run with id {run_id!r}")
        path = self.runs_dir / f"{run_id}.json"
        if not path.is_file():
            raise StoreError(f"no run with id {run_id!r}")
        return json.loads(path.read_text(encoding="utf-8"))

    def headers(self) -> list[dict[str, Any]]:
        return [header(self.load_run(i)) for i in self.run_ids()]

    def resolve(self, ref: str, *, variant: str | None = None) -> str:
        """Turn a user-typed reference into a run id.

        Accepts a full id, a unique prefix, `latest`, or `latest~N` (N runs
        back). `variant` restricts `latest` to runs of that variant.
        """
        ids = self.run_ids()
        match = _LATEST.match(ref)
        if match:
            if variant is not None:
                ids = [i for i in ids if self.load_run(i)["variant"]["name"] == variant]
            back = int(match.group(1) or 0)
            if back >= len(ids):
                scope = f" for variant {variant!r}" if variant else ""
                raise StoreError(f"{ref}: only {len(ids)} run(s) stored{scope}")
            return ids[back]
        hits = [i for i in ids if i == ref] or [i for i in ids if i.startswith(ref)]
        if not hits:
            raise StoreError(f"no run matches {ref!r}")
        if len(hits) > 1:
            raise StoreError(f"{ref!r} is ambiguous: {', '.join(hits[:5])}")
        return hits[0]

    # response cache

    def cache_get(self, key: str) -> dict[str, Any] | None:
        path = self.cache_dir / key[:2] / f"{key}.json"
        if not path.is_file():
            return None
        return json.loads(path.read_text(encoding="utf-8"))

    def cache_put(self, key: str, value: dict[str, Any]) -> None:
        path = self.cache_dir / key[:2] / f"{key}.json"
        path.parent.mkdir(parents=True, exist_ok=True)
        _write_json(path, value)

    # calibration

    def save_calibration(self, report: dict[str, Any]) -> Path:
        self.root.mkdir(parents=True, exist_ok=True)
        _write_json(self.calibration_path, report)
        return self.calibration_path

    def load_calibration(self) -> dict[str, Any] | None:
        if not self.calibration_path.is_file():
            return None
        return json.loads(self.calibration_path.read_text(encoding="utf-8"))


def header(run: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in run.items() if k != "cases"}


def cache_key(*parts: Any) -> str:
    blob = json.dumps(parts, sort_keys=True, ensure_ascii=False).encode()
    return hashlib.sha256(blob).hexdigest()


def new_run_id(now: datetime | None = None) -> str:
    """A run id that sorts by creation time.

    The suffix is milliseconds (3 hex digits) then 3 random hex digits, so two
    runs started within the same second still order correctly and `latest`
    means what it says.
    """
    now = now or datetime.now(timezone.utc)
    millis = now.microsecond // 1000
    return f"r_{now:%Y%m%d}_{now:%H%M%S}_{millis:03x}{secrets.token_hex(2)[:3]}"


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def git_info(cwd: str | Path | None = None) -> dict[str, Any] | None:
    def git(*args: str) -> str:
        return subprocess.run(
            ["git", *args], cwd=cwd, capture_output=True, text=True, check=True, timeout=10
        ).stdout.strip()

    try:
        return {
            "commit": git("rev-parse", "HEAD"),
            "branch": git("rev-parse", "--abbrev-ref", "HEAD"),
            "dirty": bool(git("status", "--porcelain")),
        }
    except (OSError, subprocess.SubprocessError):
        return None


def _write_json(path: Path, value: Any) -> None:
    # Write then rename, so an interrupted run never leaves a half-written file.
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(value, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    tmp.replace(path)
