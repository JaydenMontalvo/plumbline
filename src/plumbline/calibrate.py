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

SHEET_COLUMNS = ("case_id", "trial", "input", "expected", "output", "human_pass")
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
    the labeller cannot anchor on it.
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
        writer.writerow({**{k: row[k] for k in SHEET_COLUMNS[:-1]}, "human_pass": ""})
    return buffer.getvalue()


def read_labels(text: str) -> dict[tuple[str, int], bool]:
    labels: dict[tuple[str, int], bool] = {}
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
        labels[(row["case_id"], int(row["trial"]))] = raw in _TRUE
    return labels


def calibrate(run: dict[str, Any], labels: dict[tuple[str, int], bool]) -> dict[str, Any]:
    judged = {(r["case_id"], r["trial"]): r for r in judged_trials(run)}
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
    observed = float(judge.mean())

    def kappa_on(idx: np.ndarray) -> float:
        return stats.cohen_kappa(list(judge[idx]), list(human[idx]))

    def corrected_on(idx: np.ndarray) -> float | None:
        h, j = human[idx], judge[idx]
        if h.all() or not h.any():
            return None
        sens = float(np.sum(j & h) / np.sum(h))
        spec = float(np.sum(~j & ~h) / np.sum(~h))
        return stats.rogan_gladen(float(j.mean()), sens, spec)

    corrected = stats.rogan_gladen(observed, sensitivity, specificity)
    corrected_ci = (
        stats.bootstrap_statistic_ci(len(keys), corrected_on) if corrected is not None else None
    )
    kappa_ci = stats.bootstrap_statistic_ci(len(keys), kappa_on)

    return {
        "created_at": utc_now_iso(),
        "run_id": run["id"],
        "judge": run["judge"],
        "n": len(keys),
        "confusion": {"tp": tp, "fp": fp, "fn": fn, "tn": tn},
        "agreement": (tp + tn) / len(keys),
        "kappa": stats.cohen_kappa(list(judge), list(human)),
        "kappa_ci": list(kappa_ci) if kappa_ci else [0.0, 0.0],
        "sensitivity": sensitivity,
        "specificity": specificity,
        "sensitivity_ci": list(stats.wilson_interval(tp, tp + fn)),
        "specificity_ci": list(stats.wilson_interval(tn, tn + fp)),
        "false_pass_rate": 1 - specificity,
        "false_fail_rate": 1 - sensitivity,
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
