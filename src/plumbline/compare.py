"""Paired comparison of two runs: did the candidate really change anything?

Both runs answer the same cases, so the right unit is the per-case
difference in pass rate. Pairing removes the case-difficulty variance that
dominates an unpaired comparison of two means, which is why a paired test can
see a small regression that two overlapping error bars would hide.
"""

from __future__ import annotations

from typing import Any

import numpy as np

from . import stats
from .runner import valid_trials
from .store import header

DEFAULT_MARGIN = 0.02
CASE_SHIFT = 0.5
SMALL_SAMPLE = 20

_METRICS = (
    ("reliability", "Reliability (pass on every trial)", "ratio", True),
    ("flaky_cases", "Flaky cases", "count", False),
    ("mean_latency_ms", "Mean latency", "ms", False),
    ("cost_usd", "Cost", "usd", False),
)


def compare(
    baseline: dict[str, Any], candidate: dict[str, Any], margin: float = DEFAULT_MARGIN
) -> dict[str, Any]:
    base_cases = {c["id"]: c for c in baseline["cases"] if valid_trials(c)}
    cand_cases = {c["id"]: c for c in candidate["cases"] if valid_trials(c)}
    paired_ids = [i for i in base_cases if i in cand_cases]

    cases = [_case_row(base_cases[i], cand_cases[i]) for i in paired_ids]
    cases.sort(key=lambda row: (row["delta"], row["id"]))
    diffs = [row["delta"] for row in cases]
    counts = {
        status: sum(row["status"] == status for row in cases)
        for status in ("regressed", "improved", "unchanged")
    }

    result: dict[str, Any] = {
        "baseline": header(baseline),
        "candidate": header(candidate),
        "comparable": bool(cases),
        "warnings": _warnings(baseline, candidate, base_cases, cand_cases, len(cases)),
        "margin": margin,
        "n_paired": len(cases),
        "counts": counts,
        "cases": cases,
        "only_in_baseline": sorted(set(base_cases) - set(cand_cases)),
        "only_in_candidate": sorted(set(cand_cases) - set(base_cases)),
    }
    if not cases:
        result.update(
            verdict="inconclusive", delta=0.0, ci=[0.0, 0.0], p_value=1.0,
            needed_cases=None, metrics=[],
        )  # fmt: skip
        return result

    delta = float(np.mean(diffs))
    lo, hi = stats.bootstrap_mean_ci(diffs)
    verdict = decide(lo, hi, margin)
    spread = float(np.std(diffs, ddof=1)) if len(diffs) > 1 else 0.0
    base_rate = float(np.mean([row["baseline"]["pass_rate"] for row in cases]))
    result.update(
        verdict=verdict,
        delta=delta,
        ci=[lo, hi],
        p_value=stats.paired_permutation_p(diffs),
        needed_cases=stats.needed_cases(spread, margin) if verdict == "inconclusive" else None,
        metrics=[
            {
                "name": "pass_rate",
                "label": "Pass rate",
                "unit": "ratio",
                "higher_is_better": True,
                "baseline": base_rate,
                "candidate": base_rate + delta,
                "delta": delta,
                "ci": [lo, hi],
            },  # fmt: skip
            *_summary_metrics(baseline["summary"], candidate["summary"]),
        ],
    )
    return result


def decide(lo: float, hi: float, margin: float) -> str:
    """Turn the interval for the pass-rate difference into a verdict.

    `no_change` is a positive claim (the whole interval sits inside the
    margin), not merely a failure to find a difference. A wide interval that
    straddles zero is `inconclusive`: the honest answer is "run more cases".
    """
    if hi < 0:
        return "regressed"
    if lo > 0:
        return "improved"
    if -margin <= lo and hi <= margin:
        return "no_change"
    return "inconclusive"


def _side(case: dict[str, Any]) -> dict[str, Any]:
    return {
        "passes": case["passes"],
        "trials": valid_trials(case),
        "pass_rate": case["pass_rate"],
        "flaky": case["flaky"],
    }


def _case_row(base: dict[str, Any], cand: dict[str, Any]) -> dict[str, Any]:
    """One paired case.

    A case counts as changed when its pass rate moved by at least CASE_SHIFT,
    meaning at least half of its trials changed outcome. The Fisher p-value is
    reported next to it but is not the gate: with 3 trials a side, a case that
    goes from 3/3 to 0/3 only reaches p = 0.10, so a p < 0.05 rule could never
    flag anything at the trial counts people actually run. Per-case statuses
    are a guide to where to look; the run-level verdict carries the inference.
    """
    b, c = _side(base), _side(cand)
    delta = c["pass_rate"] - b["pass_rate"]
    single = b["trials"] == 1 and c["trials"] == 1
    p_value = (
        None
        if single
        else stats.fisher_exact(
            b["passes"], b["trials"] - b["passes"], c["passes"], c["trials"] - c["passes"]
        )
    )
    status = "unchanged"
    if abs(delta) >= CASE_SHIFT:
        status = "regressed" if delta < 0 else "improved"
    return {
        "id": base["id"],
        "tags": base["tags"],
        "baseline": b,
        "candidate": c,
        "delta": delta,
        "status": status,
        "p_value": p_value,
    }


def _summary_metrics(base: dict[str, Any], cand: dict[str, Any]) -> list[dict[str, Any]]:
    rows = []
    for name, label, unit, higher_is_better in _METRICS:
        b, c = base.get(name), cand.get(name)
        if b is None or c is None:
            continue
        rows.append(
            {
                "name": name,
                "label": label,
                "unit": unit,
                "higher_is_better": higher_is_better,
                "baseline": b,
                "candidate": c,
                "delta": c - b,
                "ci": None,
            }  # fmt: skip
        )
    return rows


def _warnings(
    baseline: dict[str, Any], candidate: dict[str, Any], base_cases: dict, cand_cases: dict, n: int
) -> list[str]:
    notes = []
    if baseline["suite"] != candidate["suite"]:
        notes.append(
            f"Different suites: {baseline['suite']} and {candidate['suite']}. "
            "Only cases with matching ids are compared."
        )
    elif baseline["dataset_hash"] != candidate["dataset_hash"]:
        notes.append(
            "The dataset changed between these runs. Cases are paired by id, "
            "but their inputs or graders may differ."
        )
    if baseline.get("judge") != candidate.get("judge"):
        notes.append(
            "The judge or its rubric differs between these runs, "
            "so part of the difference may come from grading, not from the model."
        )
    if baseline["trials"] != candidate["trials"]:
        notes.append(
            f"Trial counts differ ({baseline['trials']} and {candidate['trials']}); "
            "the run with fewer trials has noisier per-case rates."
        )
    unpaired = len(set(base_cases) ^ set(cand_cases))
    if unpaired:
        notes.append(f"{unpaired} case(s) appear in only one run and are left out.")
    if 0 < n < SMALL_SAMPLE:
        notes.append(
            f"Only {n} paired cases. Bootstrap intervals are approximate at this size; "
            "treat the verdict as provisional."
        )
    errors = baseline["summary"]["errors"] + candidate["summary"]["errors"]
    if errors:
        notes.append(f"{errors} trial(s) errored and were excluded from pass rates.")
    return notes
