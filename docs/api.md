# Viewer API

`plumb view` serves the web viewer and a small read-only JSON API on localhost.
All statistics are computed in Python; the viewer only displays them.

## `GET /api/runs`

Array of run headers, newest first. A run header is a run (see
[run-format.md](run-format.md)) without its `cases` field.

## `GET /api/runs/{id}`

The full run file. `404` with `{"error": "..."}` when the id is unknown.

## `GET /api/compare?baseline={id}&candidate={id}`

A paired comparison of two runs.

| Field | Type | Meaning |
|---|---|---|
| `baseline`, `candidate` | run header | The two runs. |
| `comparable` | bool | False when the runs share no cases. Then `verdict` is `inconclusive`, `delta` is 0, `ci` is `[0, 0]`, `p_value` is 1, and `metrics` and `cases` are empty. |
| `warnings` | string[] | Reasons to distrust the comparison: different dataset hash, different judge, different trial counts, few paired cases. |
| `verdict` | string | `regressed`, `improved`, `no_change` or `inconclusive`. A change is called only when the interval excludes zero and `p_value` is below 0.05. `no_change` means the whole interval lies inside `±margin`. With fewer than 10 paired cases, or `coverage` below 0.9, the verdict is always `inconclusive`. |
| `delta` | number | Candidate pass rate minus baseline pass rate, over paired cases. |
| `ci` | [number, number] | 95% paired bootstrap interval for `delta`, resampling cases. When every per-case difference is identical, a Wilson bound on the share of cases that could differ is used instead of a zero-width interval. |
| `p_value` | number | Two-sided sign-flip permutation test on the per-case differences. |
| `margin` | number | Equivalence margin. `no_change` means the whole interval lies inside `±margin`. |
| `n_paired` | int | Cases present in both runs. |
| `coverage` | number | `n_paired` divided by the baseline's scored cases. Low coverage means the candidate lost cases, usually to errors. |
| `counts` | object | `{regressed, improved, unchanged}` case counts. |
| `needed_cases` | int or null | For `inconclusive`: paired cases needed to detect a true difference the size of `margin` at 80% power, from the observed spread of per-case differences. Null when it cannot be estimated. |
| `metrics` | array | `{name, label, baseline, candidate, delta, ci, unit, higher_is_better}`. `ci` is null where no interval is computed. Names: `pass_rate`, `reliability`, `flaky_cases`, `mean_latency_ms`, `cost_usd`. `unit` is `ratio`, `count`, `ms` or `usd`. |
| `cases` | array | Paired cases, worst regression first, see below. |
| `only_in_baseline`, `only_in_candidate` | string[] | Unpaired case ids. |

### `cases[]`

| Field | Type | Meaning |
|---|---|---|
| `id` | string | Case id. |
| `tags` | string[] | Case tags. |
| `baseline`, `candidate` | object | `{passes, trials, pass_rate, flaky}` for each side. `trials` counts non-errored trials only, so `passes / trials` equals `pass_rate`. |
| `delta` | number | Candidate pass rate minus baseline pass rate. |
| `status` | string | `regressed`, `improved` or `unchanged`. A case counts as changed when its pass rate moved by at least 50 points, meaning at least half of its trials changed outcome. Smaller moves are treated as trial noise. |
| `p_value` | number or null | Fisher's exact p-value on the two sides' trial counts, null with one trial per side. Shown for reference; it is not what sets `status`, because with 3 trials a side even a complete flip (3/3 to 0/3) only reaches p = 0.10. |

## `GET /api/calibration`

The most recent judge calibration report, written by `plumb calibrate labels.csv`, or `404` when none exists.

| Field | Type | Meaning |
|---|---|---|
| `created_at` | string | ISO 8601 UTC timestamp. |
| `run_id` | string | The run whose judge verdicts were checked. |
| `judge` | object | `{provider, model, rubric_hash}`. |
| `n` | int | Human-labelled outputs. |
| `n_judged` | int | All judged outputs in the run. |
| `confusion` | object | `{tp, fp, fn, tn}` with "positive" meaning pass, human label as truth. |
| `agreement` | number | Raw agreement rate. |
| `kappa` | number | Cohen's kappa. |
| `kappa_ci` | [number, number] or null | 95% bootstrap interval, resampling cases so several labelled outputs of one case count as one unit. |
| `sensitivity`, `specificity` | number | Judge pass rate on human-pass outputs, judge fail rate on human-fail outputs. |
| `sensitivity_ci`, `specificity_ci` | [number, number] | 95% Wilson intervals. These treat labelled outputs as independent. |
| `false_pass_rate`, `false_fail_rate` | number | `1 - specificity`, `1 - sensitivity`. |
| `sample_pass_rate` | number | Judge pass rate on the labelled outputs only. |
| `observed_pass_rate` | number | Judge pass rate over all `n_judged` outputs in the run. This is the number being corrected. |
| `corrected_pass_rate` | number or null | `observed_pass_rate` corrected for the judge's error rates (Rogan-Gladen). Null when the judge is no better than chance. |
| `corrected_ci` | [number, number] or null | 95% bootstrap interval for the corrected rate, resampling both the labelled cases and the run's cases. Null when the correction is undefined in more than 5% of resamples. |
| `disagreements` | array | `{case_id, trial, output, judge_passed, human_passed, judge_reason}`. `trial` is a zero-based index into the case's `trials`. |
