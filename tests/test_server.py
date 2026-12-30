import json
import threading
import urllib.error
import urllib.request
from http import HTTPStatus
from http.server import ThreadingHTTPServer

import pytest

from plumbline.server import ApiError, api, make_handler
from tests.conftest import make_run


@pytest.fixture
def filled(store):
    store.save_run(make_run("r_20260101_000000_aaaaaa", {"a": (5, 5), "b": (5, 5)}))
    store.save_run(make_run("r_20260102_000000_bbbbbb", {"a": (0, 5), "b": (5, 5)}, variant="v2"))
    return store


def test_runs_endpoint_returns_headers_newest_first(filled):
    runs = api(filled, "/api/runs", {})
    assert [r["id"] for r in runs] == ["r_20260102_000000_bbbbbb", "r_20260101_000000_aaaaaa"]
    assert "cases" not in runs[0]


def test_run_endpoint_returns_the_full_file_or_404(filled):
    assert len(api(filled, "/api/runs/r_20260101_000000_aaaaaa", {})["cases"]) == 2
    with pytest.raises(ApiError) as err:
        api(filled, "/api/runs/nope", {})
    assert err.value.status == HTTPStatus.NOT_FOUND


@pytest.mark.parametrize("run_id", ["../../outside", "..\\..\\outside", "a/b", "outside.json", ""])
def test_run_ids_cannot_reach_files_outside_the_store(filled, run_id):
    outside = filled.root.parent / "outside.json"
    outside.write_text('{"secret": true}', encoding="utf-8")
    with pytest.raises(ApiError) as err:
        api(filled, "/api/runs/x", {})  # sanity: unknown id is a 404
    assert err.value.status == HTTPStatus.NOT_FOUND
    with pytest.raises(ApiError):
        api(filled, "/api/compare", {"baseline": [run_id], "candidate": [run_id]})
    from plumbline.store import StoreError

    with pytest.raises(StoreError):
        filled.load_run(run_id)


def test_compare_endpoint(filled):
    query = {"baseline": ["r_20260101_000000_aaaaaa"], "candidate": ["r_20260102_000000_bbbbbb"]}
    result = api(filled, "/api/compare", query)
    assert result["counts"]["regressed"] == 1
    with pytest.raises(ApiError) as err:
        api(filled, "/api/compare", {"baseline": ["x"]})
    assert err.value.status == HTTPStatus.BAD_REQUEST


def test_calibration_endpoint_is_404_until_a_report_exists(filled):
    with pytest.raises(ApiError):
        api(filled, "/api/calibration", {})
    filled.save_calibration({"n": 50})
    assert api(filled, "/api/calibration", {}) == {"n": 50}


@pytest.fixture
def live(filled, tmp_path):
    viewer = tmp_path / "viewer"
    (viewer / "assets").mkdir(parents=True)
    (viewer / "index.html").write_text("<title>app shell</title>", encoding="utf-8")
    (viewer / "assets" / "app.js").write_text("console.log(1)", encoding="utf-8")
    (tmp_path / "secret.txt").write_text("do not serve", encoding="utf-8")
    server = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(filled, viewer))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_address[1]}"
    server.shutdown()
    server.server_close()


def get(url):
    with urllib.request.urlopen(url, timeout=5) as response:
        return response.status, response.headers["Content-Type"], response.read().decode()


def test_http_serves_api_assets_and_falls_back_to_the_app_shell(live):
    status, kind, body = get(f"{live}/api/runs")
    assert status == 200 and kind.startswith("application/json") and len(json.loads(body)) == 2

    assert get(f"{live}/assets/app.js")[2] == "console.log(1)"
    assert "app shell" in get(f"{live}/runs/r_20260101_000000_aaaaaa")[2]
    assert "app shell" in get(f"{live}/")[2]


def test_http_does_not_serve_files_outside_the_viewer_folder(live):
    assert "do not serve" not in get(f"{live}/../secret.txt")[2]
    assert "do not serve" not in get(f"{live}/%2e%2e/secret.txt")[2]


def test_http_errors_are_json(live):
    with pytest.raises(urllib.error.HTTPError) as err:
        get(f"{live}/api/runs/nope")
    assert err.value.code == 404
    assert "no run with id" in json.loads(err.value.read())["error"]
