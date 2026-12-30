"""Check the judge against human labels, then correct for its mistakes.

A model-graded pass rate is a measurement taken with an instrument nobody
calibrated. `plumb labels` draws a sample of judged outputs for a person to
grade blind; `plumb calibrate` scores the judge against those labels and
reports what the pass rate would be if the judge made no errors.
"""

from __future__ import annotations

import csv
import io
import random
from typing import Any

import numpy as np

from . import stats
from .store import utc_now_iso

SHEET_COLUMNS = ("run_id", "case_id", "trial", "input", "expected", "output", "human_pass")
_TRUE = {"pass", "p", "1", "y", "yes", "true", "t"}
_FALSE = {"fail", "f", "0", "n", "no", "false"}
MIN_LABELS = 10


class CalibrationError(ValueError):
    pass


def judged_trials(run: dict[str, Any]) -> list[dict[str, Any]]:
    """Every non-errored trial that the judge model graded."""
    rows = []
    for case in run["cases"]:
        for index, trial in enumerate(case["trials"]):
            if trial["error"] is not None:
                continue
            verdicts = [g for g in trial["grades"] if g.get("type") == "rubric"]
            if not verdicts:
                continue
            rows.append(
                {
                    "case_id": case["id"],
                    "trial": index,
                    # One "name: value" line per variable reads better in a
                    # spreadsheet cell than a JSON blob does.
                    "input": "\n".join(f"{k}: {v}" for k, v in case["vars"].items()),
                    "expected": case["expected"] or "",
                    "output": trial["output"],
                    "judge_passed": all(g["passed"] for g in verdicts),
                    "judge_reason": " ".join(g["reason"] for g in verdicts),
                }
            )
    return rows


def label_sheet(run: dict[str, Any], n: int = 50, seed: int = 0) -> str:
    """A CSV for a person to fill in, without the judge's verdict on it.

    The sample is a simple random draw. Sampling equal numbers of judge-pass
    and judge-fail outputs would label more failures, but it would bias the
    sensitivity and specificity estimates, which condition on the truth and
    not on what the judge said. The judge's verdict is left off the sheet so
    the labeller cannot anchor on it. Every row carries the run id, so a sheet
    cannot be scored against a different run by accident.
    """
    if run.get("judge") is None:
        raise CalibrationError("this run has no model-graded checks, so there is no judge to check")
    rows = judged_trials(run)
    if not rows:
        raise CalibrationError("this run has no judged outputs to label")
    sample = random.Random(seed).sample(rows, min(n, len(rows)))
    buffer = io.StringIO()
    writer = csv.DictWriter(buffer, fieldnames=SHEET_COLUMNS, lineterminator="\n")
    writer.writeheader()
    for row in sample:
        writer.writerow(
            {
                "run_id": run["id"],
                **{k: row[k] for k in ("case_id", "trial", "input", "expected", "output")},
                "human_pass": "",
            }
        )
    return buffer.getvalue()


def read_labels(text: str) -> tuple[str | None, dict[tuple[str, int], bool]]:
    """Parse a filled-in sheet into (run id, {(case id, trial): human verdict}).

    Blank verdicts are skipped, so a partly labelled sheet is usable. The run
    id is None for sheets without a run_id column.
    """
    labels: dict[tuple[str, int], bool] = {}
    run_ids: set[str] = set()
    reader = csv.DictReader(io.StringIO(text))
    missing = {"case_id", "trial", "human_pass"} - set(reader.fieldnames or ())
    if missing:
        raise CalibrationError(f"label file is missing column(s): {', '.join(sorted(missing))}")
    for line, row in enumerate(reader, start=2):
        raw = (row["human_pass"] or "").strip().lower()
        if not raw:
            continue
        if raw not in _TRUE | _FALSE:
            raise CalibrationError(
                f"line {line}: human_pass must be pass or fail, got {row['human_pass']!r}"
            )
        try:
            trial = int(row["trial"])
        except (TypeError, ValueError):
            raise CalibrationError(
                f"line {line}: trial must be a whole number, got {row['trial']!r}"
            ) from None
        labels[(row["case_id"], trial)] = raw in _TRUE
        if row.get("run_id"):
            run_ids.add(row["run_id"].strip())
    if len(run_ids) > 1:
        raise CalibrationError(f"label file mixes runs: {', '.join(sorted(run_ids))}")
    return (run_ids.pop() if run_ids else None), labels


def calibrate(
    run: dict[str, Any], labels: dict[tuple[str, int], bool], sheet_run_id: str | None = None
) -> dict[str, Any]:
    if sheet_run_id is not None and sheet_run_id != run["id"]:
        raise CalibrationError(f"these labels were drawn from run {sheet_run_id}, not {run['id']}")
    all_judged = judged_trials(run)
    judged = {(r["case_id"], r["trial"]): r for r in all_judged}
    unknown = sorted(k for k in labels if k not in judged)
    if unknown:
        raise CalibrationError(
            f"{len(unknown)} label(s) do not match a judged output in run {run['id']}, "
            f"first: {unknown[0][0]} trial {unknown[0][1]}"
        )
    keys = sorted(labels)
    if len(keys) < MIN_LABELS:
        raise CalibrationError(f"need at least {MIN_LABELS} labels, found {len(keys)}")
    human = np.array([labels[k] for k in keys])
    judge = np.array([judged[k]["judge_passed"] for k in keys])
    if human.all() or not human.any():
        raise CalibrationError(
            "every human label is the same; sensitivity and specificity need "
            "at least one pass and one fail"
        )

    tp = int(np.sum(judge & human))
    fp = int(np.sum(judge & ~human))
    fn = int(np.sum(~judge & human))
    tn = int(np.sum(~judge & ~human))
    sensitivity, specificity = tp / (tp + fn), tn / (tn + fp)

    # The rate being corrected is the judge's pass rate over the whole run.
    # The labelled sample only supplies the judge's error rates. (Correcting
    # the sample's own rate with error rates measured on that same sample
    # just returns the human pass rate of the sample, which says nothing new.)
    observed = float(np.mean([r["judge_passed"] for r in all_judged]))

    # Several labelled outputs can come from one case, and so can the run's
    # judged outputs, so both are resampled by case rather than by output.
    case_ids = sorted({k[0] for k in keys})
    members = [np.array([i for i, k in enumerate(keys) if k[0] == c]) for c in case_ids]
    run_cases: dict[str, list[bool]] = {}
    for r in all_judged:
        run_cases.setdefault(r["case_id"], []).append(r["judge_passed"])
    run_sums = np.array([sum(v) for v in run_cases.values()], dtype=float)
    run_counts = np.array([len(v) for v in run_cases.values()], dtype=float)
    run_rng = np.random.default_rng(stats.DEFAULT_SEED + 1)

    def rows_for(case_draw: np.ndarray) -> np.ndarray:
        return np.concatenate([members[i] for i in case_draw])

    def kappa_on(case_draw: np.ndarray) -> float:
        idx = rows_for(case_draw)
        return stats.cohen_kappa(list(judge[idx]), list(human[idx]))

    def corrected_on(case_draw: np.ndarray) -> float | None:
        idx = rows_for(case_draw)
        h, j = human[idx], judge[idx]
        if h.all() or not h.any():
            return None
        sens = float(np.sum(j & h) / np.sum(h))
        spec = float(np.sum(~j & ~h) / np.sum(~h))
        pick = run_rng.integers(0, len(run_sums), size=len(run_sums))
        return stats.rogan_gladen(float(run_sums[pick].sum() / run_counts[pick].sum()), sens, spec)

    corrected = stats.rogan_gladen(observed, sensitivity, specificity)
    corrected_ci = (
        stats.bootstrap_statistic_ci(len(case_ids), corrected_on) if corrected is not None else None
    )
    kappa_ci = stats.bootstrap_statistic_ci(len(case_ids), kappa_on)

    return {
        "created_at": utc_now_iso(),
        "run_id": run["id"],
        "judge": run["judge"],
        "n": len(keys),
        "n_judged": len(all_judged),
        "confusion": {"tp": tp, "fp": fp, "fn": fn, "tn": tn},
        "agreement": (tp + tn) / len(keys),
        "kappa": stats.cohen_kappa(list(judge), list(human)),
        "kappa_ci": list(kappa_ci) if kappa_ci else None,
        "sensitivity": sensitivity,
        "specificity": specificity,
        "sensitivity_ci": list(stats.wilson_interval(tp, tp + fn)),
        "specificity_ci": list(stats.wilson_interval(tn, tn + fp)),
        "false_pass_rate": 1 - specificity,
        "false_fail_rate": 1 - sensitivity,
        "sample_pass_rate": float(judge.mean()),
        "observed_pass_rate": observed,
        "corrected_pass_rate": corrected,
        "corrected_ci": list(corrected_ci) if corrected_ci else None,
        "disagreements": [
            {
                "case_id": k[0],
                "trial": k[1],
                "output": judged[k]["output"],
                "judge_passed": bool(judged[k]["judge_passed"]),
                "human_passed": bool(labels[k]),
                "judge_reason": judged[k]["judge_reason"],
            }
            for k in keys
            if judged[k]["judge_passed"] != labels[k]
        ],
    }
