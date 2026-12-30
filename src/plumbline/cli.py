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
from .compare import DEFAULT_MARGIN, MIN_COVERAGE, compare
from .providers import ProviderError
from .runner import run_suite
from .server import DEFAULT_PORT, serve
from .store import Store, StoreError
from .suite import SuiteError, load_suite

EXIT_OK, EXIT_GATE_FAILED, EXIT_USAGE = 0, 1, 2


def positive_int(text: str) -> int:
    value = int(text)
    if value < 1:
        raise argparse.ArgumentTypeError("must be at least 1")
    return value


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="plumb",
        description="A statistics-first regression gate for LLM apps.",
    )
    parser.add_argument("--version", action="version", version=f"plumbline {__version__}")
    parser.add_argument(
        "--home",
        type=Path,
        help="folder holding runs/ and the cache (default: .plumbline, or $PLUMBLINE_HOME)",
    )
    sub = parser.add_subparsers(dest="command", required=True, metavar="command")

    run = sub.add_parser("run", help="run a suite variant and store the result")
    run.add_argument("suite", type=Path, help="path to a suite YAML file")
    run.add_argument("--variant", help="variant name (required when the suite has several)")
    run.add_argument("--trials", type=positive_int, help="override the suite's trial count")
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
    labels.add_argument("--force", action="store_true", help="overwrite an existing sheet")
    labels.set_defaults(func=cmd_labels)

    cal = sub.add_parser("calibrate", help="score the judge against a filled-in label sheet")
    cal.add_argument("labels", type=Path)
    cal.add_argument(
        "--run", help="the run the sheet was drawn from (default: read from the sheet)"
    )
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
    return gate_exit_code(result, args.fail_on)


def gate_exit_code(result: dict, fail_on: str) -> int:
    """Exit status for a comparison used as a merge gate.

    A candidate that cannot be compared (no shared cases, or too many of the
    baseline's cases lost to errors) fails the gate even under the default
    policy. Otherwise a broken candidate would pass by having nothing to say.
    """
    if fail_on == "never":
        return EXIT_OK
    if not result["comparable"] or result["coverage"] < MIN_COVERAGE:
        return EXIT_GATE_FAILED
    failing = {"regressed"} if fail_on == "regressed" else {"regressed", "inconclusive"}
    return EXIT_GATE_FAILED if result["verdict"] in failing else EXIT_OK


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
    if args.output.exists() and not args.force:
        raise CalibrationError(
            f"{args.output} already exists; pass --force to overwrite it "
            "(any labels filled in would be lost)"
        )
    sheet = label_sheet(run, args.n, args.seed)
    args.output.write_text(sheet, encoding="utf-8", newline="")
    rows = sum(1 for _ in csv.reader(io.StringIO(sheet))) - 1  # cells can span lines
    print(f"Wrote {rows} outputs from {run['id']} to {args.output}")
    print("Fill the human_pass column with pass or fail, then run:")
    print(f"  plumb calibrate {args.output}")
    return EXIT_OK


def cmd_calibrate(args: argparse.Namespace, store: Store) -> int:
    try:
        text = args.labels.read_text(encoding="utf-8-sig")
    except FileNotFoundError:
        raise CalibrationError(f"{args.labels}: file not found") from None
    except UnicodeDecodeError:
        raise CalibrationError(
            f"{args.labels}: not UTF-8 text; in Excel, save as 'CSV UTF-8'"
        ) from None
    sheet_run_id, labels = read_labels(text)
    ref = args.run or sheet_run_id
    if ref is None:
        raise CalibrationError(
            f"{args.labels} has no run_id column; say which run it came from with --run"
        )
    run = store.load_run(store.resolve(ref))
    result = calibrate(run, labels, sheet_run_id)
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
        return args.func(args, Store(args.home))
    except (SuiteError, StoreError, CalibrationError, ProviderError, OSError) as exc:
        print(f"plumb: {exc}", file=sys.stderr)
        return EXIT_USAGE


if __name__ == "__main__":
    sys.exit(main())
