"""Local read-only server for the web viewer. See docs/api.md."""

from __future__ import annotations

import json
import mimetypes
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, unquote, urlparse

from .compare import DEFAULT_MARGIN, compare
from .store import Store, StoreError

VIEWER_DIR = Path(__file__).parent / "viewer_dist"
DEFAULT_PORT = 8347

_NOT_BUILT = (
    b"<!doctype html><meta charset=utf-8><title>plumbline</title>"
    b"<body style='font:14px/1.5 system-ui;max-width:40em;margin:4em auto'>"
    b"<h1>Viewer not built</h1><p>The API is running, but the web viewer has not been "
    b"built. Run <code>npm install</code> and <code>npm run build</code> in the "
    b"<code>web/</code> folder, then reload.</p>"
)


class ApiError(Exception):
    def __init__(self, status: HTTPStatus, message: str) -> None:
        super().__init__(message)
        self.status = status


def api(store: Store, path: str, query: dict[str, list[str]]) -> Any:
    """Resolve an /api/ path to a JSON-serialisable value."""
    parts = [unquote(p) for p in path.strip("/").split("/")][1:]
    try:
        if parts == ["runs"]:
            return store.headers()
        if len(parts) == 2 and parts[0] == "runs":
            return store.load_run(parts[1])
        if parts == ["compare"]:
            try:
                baseline, candidate = query["baseline"][0], query["candidate"][0]
            except (KeyError, IndexError):
                raise ApiError(
                    HTTPStatus.BAD_REQUEST, "baseline and candidate query parameters are required"
                ) from None
            margin = float(query.get("margin", [DEFAULT_MARGIN])[0])
            return compare(store.load_run(baseline), store.load_run(candidate), margin)
        if parts == ["calibration"]:
            report = store.load_calibration()
            if report is None:
                raise ApiError(HTTPStatus.NOT_FOUND, "no calibration report yet")
            return report
    except StoreError as exc:
        raise ApiError(HTTPStatus.NOT_FOUND, str(exc)) from None
    except ValueError as exc:
        raise ApiError(HTTPStatus.BAD_REQUEST, str(exc)) from None
    raise ApiError(HTTPStatus.NOT_FOUND, f"unknown endpoint {path}")


def make_handler(store: Store, viewer_dir: Path = VIEWER_DIR) -> type[BaseHTTPRequestHandler]:
    root = viewer_dir.resolve()

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:  # noqa: N802 (name fixed by the base class)
            url = urlparse(self.path)
            if url.path.startswith("/api/"):
                try:
                    self._send_json(HTTPStatus.OK, api(store, url.path, parse_qs(url.query)))
                except ApiError as exc:
                    self._send_json(exc.status, {"error": str(exc)})
                return
            self._send_static(unquote(url.path))

        def _send_json(self, status: HTTPStatus, value: Any) -> None:
            body = json.dumps(value, ensure_ascii=False).encode("utf-8")
            self._send(status, "application/json; charset=utf-8", body)

        def _send_static(self, path: str) -> None:
            if not (root / "index.html").is_file():
                self._send(HTTPStatus.OK, "text/html; charset=utf-8", _NOT_BUILT)
                return
            target = (root / path.lstrip("/")).resolve()
            # Anything that is not a real file inside the viewer folder gets the
            # app shell, which also covers client-side routes and path traversal.
            if not target.is_file() or root not in target.parents:
                target = root / "index.html"
            kind = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
            self._send(HTTPStatus.OK, kind, target.read_bytes())

        def _send(self, status: HTTPStatus, content_type: str, body: bytes) -> None:
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, format: str, *args: Any) -> None:
            pass

    return Handler


def serve(store: Store, port: int = DEFAULT_PORT) -> ThreadingHTTPServer:
    # Bound to loopback only: run files can contain prompts and model output.
    return ThreadingHTTPServer(("127.0.0.1", port), make_handler(store))
