"""The `plumb` command."""

from __future__ import annotations

import argparse
import asyncio
import csv
import io
import json
import sys
import webbrowser
from pathlib import Path

from . import __version__, report
from .calibrate import CalibrationError, calibrate, label_sheet, read_labels
from .compare import DEFAULT_MARGIN, compare
from .providers import ProviderError
from .runner import run_suite
from .server import DEFAULT_PORT, serve
from .store import Store, StoreError
from .suite import SuiteError, load_suite

EXIT_OK, EXIT_GATE_FAILED, EXIT_USAGE = 0, 1, 2


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="plumb",
        description="A statistics-first regression gate for LLM apps.",
    )
    parser.add_argument("--version", action="version", version=f"plumbline {__version__}")
    sub = parser.add_subparsers(dest="command", required=True, metavar="command")

    run = sub.add_parser("run", help="run a suite variant and store the result")
    run.add_argument("suite", type=Path, help="path to a suite YAML file")
    run.add_argument("--variant", help="variant name (required when the suite has several)")
    run.add_argument("--trials", type=int, help="override the suite's trial count")
    run.add_argument("--no-cache", action="store_true", help="ignore cached model replies")
    run.set_defaults(func=cmd_run)

    cmp = sub.add_parser(
        "compare",
        help="compare two runs; exits 1 when the candidate regressed",
        description="References are a run id, a unique id prefix, latest, or latest~N.",
    )
    cmp.add_argument("baseline", nargs="?", default="latest~1")
    cmp.add_argument("candidate", nargs="?", default="latest")
    cmp.add_argument(
        "--margin",
        type=float,
        default=DEFAULT_MARGIN,
        help="pass-rate change that counts as no change, as a fraction (default %(default)s)",
    )
    cmp.add_argument(
        "--fail-on",
        choices=("regressed", "inconclusive", "never"),
        default="regressed",
        help="inconclusive also fails when the data cannot rule a regression out",
    )
    fmt = cmp.add_mutually_exclusive_group()
    fmt.add_argument("--markdown", action="store_true", help="print a pull-request comment")
    fmt.add_argument("--json", action="store_true", help="print the full comparison as JSON")
    cmp.set_defaults(func=cmd_compare)

    ls = sub.add_parser("list", help="list stored runs, newest first")
    ls.set_defaults(func=cmd_list)

    labels = sub.add_parser("labels", help="write a blind labelling sheet for a judged run")
    labels.add_argument("run", nargs="?", default="latest")
    labels.add_argument("-n", type=int, default=50, help="outputs to sample (default 50)")
    labels.add_argument("-o", "--output", type=Path, default=Path("labels.csv"))
    labels.add_argument("--seed", type=int, default=0)
    labels.set_defaults(func=cmd_labels)

    cal = sub.add_parser("calibrate", help="score the judge against a filled-in label sheet")
    cal.add_argument("labels", type=Path)
    cal.add_argument("--run", default="latest", help="the run the sheet was drawn from")
    cal.set_defaults(func=cmd_calibrate)

    view = sub.add_parser("view", help="open the web viewer")
    view.add_argument("--port", type=int, default=DEFAULT_PORT)
    view.add_argument("--no-open", action="store_true", help="do not open a browser tab")
    view.set_defaults(func=cmd_view)
    return parser


def cmd_run(args: argparse.Namespace, store: Store) -> int:
    suite = load_suite(args.suite)
    variant = suite.variant(args.variant)
    tty = sys.stderr.isatty()

    def progress(done: int, total: int) -> None:
        if tty:
            print(f"\r{done}/{total} trials", end="", file=sys.stderr, flush=True)

    result = asyncio.run(
        run_suite(
            suite,
            variant,
            store=store,
            trials=args.trials,
            use_cache=not args.no_cache,
            progress=progress,
        )
    )
    if tty:
        print(file=sys.stderr)
    store.save_run(result)
    print(f"{result['id']}  {suite.name} / {variant.name} ({variant.model})")
    print(report.run_line(result))
    return EXIT_OK


def cmd_compare(args: argparse.Namespace, store: Store) -> int:
    baseline = store.load_run(store.resolve(args.baseline))
    candidate = store.load_run(store.resolve(args.candidate))
    result = compare(baseline, candidate, args.margin)
    if args.json:
        print(json.dumps(result, indent=2, ensure_ascii=False))
    elif args.markdown:
        print(report.compare_markdown(result), end="")
    else:
        print(report.compare_text(result))
    failing = {"regressed": {"regressed"}, "inconclusive": {"regressed", "inconclusive"}}
    return EXIT_GATE_FAILED if result["verdict"] in failing.get(args.fail_on, ()) else EXIT_OK


def cmd_list(args: argparse.Namespace, store: Store) -> int:
    headers = store.headers()
    if not headers:
        print("No runs yet. Create one with: plumb run suite.yaml")
        return EXIT_OK
    for h in headers:
        s = h["summary"]
        print(
            f"{h['id']}  {h['suite']:<18} {h['variant']['name']:<14} "
            f"{h['variant']['model']:<18} {report.pct(s['pass_rate']):>6}  "
            f"[{report.pct(s['ci'][0])}, {report.pct(s['ci'][1])}]"
        )
    return EXIT_OK


def cmd_labels(args: argparse.Namespace, store: Store) -> int:
    run = store.load_run(store.resolve(args.run))
    sheet = label_sheet(run, args.n, args.seed)
    args.output.write_text(sheet, encoding="utf-8", newline="")
    rows = sum(1 for _ in csv.reader(io.StringIO(sheet))) - 1  # cells can span lines
    print(f"Wrote {rows} outputs from {run['id']} to {args.output}")
    print("Fill the human_pass column with pass or fail, then run:")
    print(f"  plumb calibrate {args.output} --run {run['id']}")
    return EXIT_OK


def cmd_calibrate(args: argparse.Namespace, store: Store) -> int:
    run = store.load_run(store.resolve(args.run))
    try:
        text = args.labels.read_text(encoding="utf-8-sig")
    except FileNotFoundError:
        raise CalibrationError(f"{args.labels}: file not found") from None
    result = calibrate(run, read_labels(text))
    store.save_calibration(result)
    print(report.calibration_text(result))
    return EXIT_OK


def cmd_view(args: argparse.Namespace, store: Store) -> int:
    server = serve(store, args.port)
    url = f"http://127.0.0.1:{args.port}/"
    print(f"plumbline viewer at {url} (Ctrl+C to stop)")
    if not args.no_open:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return EXIT_OK


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    for stream in (sys.stdout, sys.stderr):
        # Model output is arbitrary Unicode. A console keeps its own code page
        # (with replacement, so a report never crashes); anything piped or
        # redirected is UTF-8, so a Markdown report written on Windows is not
        # mangled when it is posted somewhere else.
        if hasattr(stream, "reconfigure"):
            if stream.isatty():
                stream.reconfigure(errors="replace")
            else:
                stream.reconfigure(encoding="utf-8")
    try:
        return args.func(args, Store())
    except (SuiteError, StoreError, CalibrationError, ProviderError, OSError) as exc:
        print(f"plumb: {exc}", file=sys.stderr)
        return EXIT_USAGE


if __name__ == "__main__":
    sys.exit(main())
