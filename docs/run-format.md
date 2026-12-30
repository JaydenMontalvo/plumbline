# Run file format

Every `plumb run` writes one JSON file to `.plumbline/runs/<run id>.json`. The CLI,
the comparison code and the web viewer all read this format, so it is the contract
between them. `schema` is bumped on any breaking change.

## Run

| Field | Type | Meaning |
|---|---|---|
| `schema` | int | Format version. Currently `1`. |
| `id` | string | `r_<UTC yyyymmdd>_<hhmmss>_<6 hex>`. The hex part is milliseconds then random digits, so ids sort by creation time. |
| `suite` | string | Suite name from the suite file. |
| `created_at` | string | ISO 8601 UTC timestamp. |
| `git` | object or null | `{commit, branch, dirty}` of the working tree the run was made from. `branch` is `HEAD` when detached. Null outside a git repository. |
| `variant` | object | What was tested, see below. |
| `judge` | object or null | `{provider, model, rubric_hash}` when any grader is model-graded. |
| `dataset_hash` | string | First 12 hex chars of the SHA-256 of the cases. Runs are only comparable when this matches. |
| `trials` | int | How many times each case was run. |
| `cases` | array | One entry per case, see below. |
| `summary` | object | Precomputed aggregates, see below. |

### `variant`

| Field | Type | Meaning |
|---|---|---|
| `name` | string | Label chosen in the suite file, for example `prompt-v2`. |
| `provider` | string | `claude-code`, `openai-compatible` or `mock`. |
| `model` | string | Model identifier passed to the provider. |
| `prompt_hash` | string | First 12 hex chars of the SHA-256 of the system prompt and template. |
| `params` | object | Extra provider parameters. |

### `cases[]`

| Field | Type | Meaning |
|---|---|---|
| `id` | string | Stable case id, unique in the suite. Runs are paired on this. |
| `vars` | object | Template variables for the case. |
| `expected` | string or null | Reference answer, if the case has one. |
| `tags` | string[] | Free-form labels used for filtering. |
| `trials` | array | One entry per trial, in order. |
| `passes` | int | Number of passing trials. |
| `pass_rate` | number | Passes divided by non-errored trials. `0` when every trial errored; such a case is left out of `summary.n_cases`, so show it as not available instead of as 0%. |
| `flaky` | bool | True when trials disagree with each other. |

### `cases[].trials[]`

| Field | Type | Meaning |
|---|---|---|
| `output` | string | Model output. Empty when `error` is set. |
| `passed` | bool | True when every grader passed. |
| `score` | number | Mean grader score in `[0, 1]`. |
| `grades` | array | `{grader, type, passed, score, reason}` per grader. `type` is `exact`, `contains`, `regex`, `json` or `rubric`; `grader` is the same unless the suite gave the check a name. For `rubric` grades, `reason` is the judge's rationale. |
| `latency_ms` | number | Wall-clock time of the model call. |
| `tokens_in`, `tokens_out` | int or null | Token usage when the provider reports it. |
| `cost_usd` | number or null | Cost when the provider reports it. |
| `error` | string or null | Harness or provider failure. An errored trial is not a model failure and is excluded from pass rates. When set, `passed` is false and `score` is 0. If the model call itself failed, `output` is empty, `latency_ms` is 0 and `grades` is empty. If the judge failed after the model answered, `output` and `latency_ms` are kept and `grades` holds the code-graded checks that ran. A trial that a code-graded check already failed is recorded as a failed trial, not an error, even if the judge was unavailable. |

### `summary`

| Field | Type | Meaning |
|---|---|---|
| `n_cases` | int | Cases with at least one non-errored trial. |
| `pass_rate` | number | Mean of per-case pass rates. |
| `ci` | [number, number] | 95% interval for `pass_rate`. Wilson when `trials == 1`, otherwise a bootstrap that resamples cases, so repeated trials of one case are not counted as independent evidence. When every case has the same rate (usually all passing) the bootstrap has no spread to resample and Wilson on the case count is used instead. |
| `reliability` | number | Share of cases that passed on every one of their non-errored trials. |
| `flaky_cases` | int | Cases whose trials disagree. |
| `errors` | int | Errored trials. |
| `mean_latency_ms` | number | Mean over non-errored trials. |
| `cost_usd` | number or null | Total, when reported. |
