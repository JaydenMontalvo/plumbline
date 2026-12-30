# plumbline

**A statistics-first regression gate for LLM apps.** It answers two questions that a
pass rate alone cannot:

1. Did this prompt or model change actually make things worse, or is the difference noise?
2. Can you trust the AI judge that is doing the grading?

![The compare screen: a regression verdict with its interval plot, metrics and the cases that changed](docs/compare.jpg)

*The viewer comparing the two prompt versions from the worked example below, on real recorded runs.*

## Why

You change a prompt. The eval pass rate goes from 84% to 81%. Is that a regression?

With 30 test cases and a model that gives different answers on different runs, a
three-point move is well inside what you would see by running the *same* prompt twice.
Gating a merge on "pass rate must not drop" then fails good changes at random, and people
learn to re-run the job until it goes green. Gating on a loose threshold lets real
regressions through.

plumbline treats an eval as a measurement and reports it like one:

- **Repeated trials, counted honestly.** Each case is run several times. The interval on
  the pass rate resamples *cases*, so 30 cases run 4 times is 30 units of evidence, not 120.
- **Paired comparison.** Baseline and candidate answer the same cases, so plumbline tests
  the per-case differences. That removes case difficulty from the noise and finds
  regressions two overlapping error bars would hide.
- **Four verdicts, not two.** `regressed`, `improved`, `no change` (the whole interval is
  inside a margin you choose), or `inconclusive`, which comes with an estimate of how many
  cases it would take to detect a change that small.
- **Flakiness is measured.** Cases whose trials disagree are flagged, and `reliability` is
  the share of cases that passed on *every* trial.
- **The judge gets checked.** `plumb calibrate` scores the judge model against labels a
  person gave blind, reports its false-pass and false-fail rates, and corrects the run's
  pass rate for them.

## Quick start

Requires Python 3.10 or newer.

```bash
git clone https://github.com/JaydenMontalvo/plumbline
cd plumbline
pip install -e .

plumb run examples/support-triage/suite.yaml --variant prompt-full
plumb run examples/support-triage/suite.yaml --variant prompt-short
plumb compare          # latest run against the one before it
```

To look around without running any model, point plumbline at the recorded example runs:

```bash
plumb --home examples/support-triage list
plumb --home examples/support-triage compare r_20261230_082756 r_20261230_083050

cd web && npm install && npm run build && cd ..    # build the viewer once
plumb --home examples/support-triage view
```

The example uses the `claude-code` provider, which runs prompts through a locally
installed and signed-in [Claude Code](https://claude.com/claude-code) CLI, so it needs no
API key. See [Providers](#providers) for other options, including one that needs no model
at all.

## A worked example

[`examples/support-triage`](examples/support-triage/suite.yaml) is a triage assistant for
a fictional outdoor-gear shop: 30 tickets, each run 4 times. Every reply is checked twice,
by code (is the category right?) and by a judge model (does the reply follow the refund
policy?). The question is a common one: **the system prompt was shortened to save tokens,
replacing the written policy with "follow company policy". Did anything get worse?**

These are real recorded runs (Claude Haiku as the assistant, Claude Sonnet as the judge),
stored in [`examples/support-triage/runs`](examples/support-triage/runs).

**First, the control: the same prompt, run twice.**

```
$ plumb compare r_20261230_082756 r_20261230_083344
baseline   r_20261230_082756_019977  prompt-full (haiku)
candidate  r_20261230_083344_0a7282  prompt-full (haiku)

Inconclusive: the difference is -2.5 points but the 95% CI -11.7 to +6.7 is too wide to
rule a ±2.0-point change in or out. Detecting a change of that size would take about
1299 paired cases.
3 regressed, 2 improved, 25 unchanged of 30 paired cases.
```

Nothing changed between those runs, and the pass rate still moved from 89.2% to 86.7%.
A gate that fails on any drop would have blocked a no-op. plumbline says what the data
supports: it cannot tell, and a 30-case suite never could at a 2-point margin.

**Then the real change: the shortened prompt.**

```
$ plumb compare r_20261230_082756 r_20261230_083050
baseline   r_20261230_082756_019977  prompt-full (haiku)
candidate  r_20261230_083050_1dc24f  prompt-short (haiku)

Regressed: pass rate fell 19.2 points (95% CI -30.8 to -8.3), p = 0.005.
8 regressed, 1 improved, 21 unchanged of 30 paired cases.

  regressed  shipping-late-4-days             4/4 -> 0/4
  regressed  refund-day-45                    4/4 -> 1/4
  regressed  refund-gift-card                 4/4 -> 1/4
  regressed  billing-invoice-copy             4/4 -> 2/4
  regressed  refund-store-credit-ok           3/4 -> 1/4
  regressed  shipping-late-12-days            4/4 -> 2/4
  regressed  shipping-late-wants-full-refund  2/4 -> 0/4
  regressed  shipping-need-by-friday          4/4 -> 2/4
  improved   other-partnership                1/4 -> 3/4
```

The interval is nowhere near zero, the command exits `1`, and the list shows where it
broke. Without the policy text the assistant holds out a card refund on day 45 and tells
a customer their gift card refund will be processed. Nearly all of the drop is in the
model-graded policy check, which falls 15.8 points on its own (95% CI -25.8 to -5.8); the
code-graded category check barely moves (99.2% to 94.2%, interval touching zero).

| | prompt-full | prompt-full (repeat) | prompt-short |
|---|---|---|---|
| Pass rate | 89.2% | 86.7% | 70.0% |
| 95% interval | 81.7% to 95.8% | 78.3% to 93.3% | 58.3% to 80.8% |
| Reliability (pass on every trial) | 70.0% | 66.7% | 40.0% |
| Flaky cases | 9 of 30 | 10 of 30 | 16 of 30 |

Two things in that table are easy to miss with a single pass-rate number. A third of the
cases are flaky even under the good prompt, and reliability is well below the pass rate:
89% of replies pass, but only 70% of tickets got a passing reply all four times. The control
comparison also labels three cases "regressed" from noise alone, which is why per-case
labels are a guide to where to look and the run-level verdict is what gates.

One note on the dataset. The first recorded run scored 78% because the model and my
labels disagreed on what counts as "refund" versus "product" for a damaged item. The
labels were underspecified, not the model wrong, so both prompts now carry the same
category definitions. Finding that is part of what an eval is for. One ambiguity
remains and is left in on purpose: two late-delivery tickets ask for money back, which the
labels call "shipping" and the definitions could equally call "refund". They account for
the small category movement above.

## How the verdict is reached

For each case present in both runs, take the difference in pass rate,
`d = candidate − baseline`. With 4 trials a side, `d` is a multiple of 0.25.

| Quantity | Method |
|---|---|
| Change in pass rate | Mean of `d` over paired cases |
| 95% interval | Percentile bootstrap, resampling cases (10,000 draws, fixed seed) |
| p-value | Two-sided sign-flip permutation test on `d`; exact up to 14 non-zero differences, Monte Carlo above |
| Cases needed | Paired sample-size formula using the observed spread of `d`: the cases needed to detect a true change the size of the margin at 80% power |

The verdict needs both the interval and the test to agree:

| Evidence | Verdict |
|---|---|
| Interval entirely below zero **and** p < 0.05 | `regressed` |
| Interval entirely above zero **and** p < 0.05 | `improved` |
| Interval entirely inside ±margin (default 2 points) | `no change` |
| Anything else | `inconclusive` |

`no change` is a positive claim. Failing to find a difference in a small suite is
`inconclusive`, and the tool says so instead of passing the change by default.

Three guards keep the verdict from claiming more than the data holds:

- **Sparse changes.** When a handful of cases each slip by one trial, the percentile
  interval can exclude zero while the exact test gives p = 0.125. Requiring both stops
  that being called a regression.
- **No spread.** If every per-case difference is identical (two runs that agree
  everywhere), resampling shows no variation and would report a zero-width interval.
  plumbline instead bounds how many cases could differ: 30 identical cases support
  "within about 11 points", so `no change` at a 2-point margin takes a few hundred.
- **Too little to judge.** Under 10 paired cases, or when the candidate lost more than a
  tenth of the baseline's cases to errors, the verdict is `inconclusive` and the gate
  fails, since a candidate that crashes should not pass by having nothing to compare.

Single-run pass rates get a Wilson interval when there is one trial per case and a
case-resampling bootstrap otherwise. The methods follow Evan Miller's
[Adding Error Bars to Evals](https://arxiv.org/abs/2411.00640); the code is in
[`src/plumbline/stats.py`](src/plumbline/stats.py). The closed-form functions are tested
against hand-computed or published values, and the bootstrap against a coverage
simulation.

Per-case labels (`regressed`, `improved`) mark a case whose pass rate moved by at least 50
points. They are a guide to where to look, not a significance claim: with 3 trials a side
even a 3/3 to 0/3 flip only reaches p = 0.10 on Fisher's exact test, which is reported
next to each case for reference.

## Checking the judge

A model-graded pass rate is a reading from an instrument. `plumb calibrate` tells you how
far off the instrument is.

```bash
plumb labels latest -n 50     # writes labels.csv: a random sample, judge verdicts hidden
# fill in the human_pass column with pass or fail
plumb calibrate labels.csv    # the sheet remembers which run it came from
```

The recorded example has not been calibrated yet: its 50-output sheet is at
[`examples/support-triage/labels.csv`](examples/support-triage/labels.csv), waiting for
human labels. Until then the pass rates above are the judge's word, uncorrected.

The report gives Cohen's kappa with a bootstrap interval, sensitivity and specificity with
Wilson intervals, and the run's pass rate corrected for the judge's error rates with the
Rogan-Gladen estimator:

```
corrected = (observed + specificity − 1) / (sensitivity + specificity − 1)
```

`observed` is the judge's pass rate over every judged output in the run, not just the
labelled ones; the labels supply sensitivity and specificity. (Applying the formula to the
labelled sample alone would only hand back that sample's human pass rate.) Intervals
resample cases, so four labelled outputs from one ticket count as one unit of evidence.

Two design choices worth knowing:

- **The sheet hides the judge's verdict** so the labeller cannot anchor on it.
- **The sample is a simple random draw.** Sampling equal numbers of judge-pass and
  judge-fail outputs would surface more failures to label, but it biases sensitivity and
  specificity, which condition on the truth and not on what the judge said.

If sensitivity + specificity is at or below 1, the judge carries no information and
plumbline refuses to correct anything: the fix is the rubric or the judge, not arithmetic.

## Suite files

A suite is one YAML file. Variants are the things you compare; cases are shared.

```yaml
name: support-triage
trials: 4            # runs per case
concurrency: 4

variants:
  - name: prompt-full
    provider: claude-code
    model: haiku
    system: |
      You triage customer support tickets...
    prompt: |
      Ticket:
      {{ticket}}

judge:               # only needed when a rubric grader is used
  provider: claude-code
  model: sonnet

defaults:
  graders:
    - type: json
      name: category
      required: [category, priority, reply]
      equals: {category: "{{expected}}"}
    - type: rubric
      name: reply-policy
      rubric: |
        Fact about this ticket: {{note}}
        Pass only if the reply ...

cases:
  - id: refund-day-45
    tags: [refund, policy-trap]
    expected: refund
    vars:
      ticket: "I bought a camp stove, delivered 45 days ago..."
      note: "Delivered 45 days ago, so only store credit is allowed."
```

| Grader | Passes when |
|---|---|
| `exact` | Output equals `value` (default: the case's `expected`), ignoring case and outer whitespace |
| `contains` | Output contains `value`, or every item of a list; `mode: any` for at least one |
| `regex` | `pattern` matches somewhere in the output |
| `json` | Output is valid JSON (code fences allowed) with the `required` keys and `equals` values |
| `rubric` | The judge model says the output satisfies `rubric` |

A trial passes when every grader passes. A provider or judge failure is recorded as an
**error**, not a failed trial, and is left out of pass rates: a timeout says nothing about
the prompt.

## Providers

| Provider | Uses | Notes |
|---|---|---|
| `claude-code` | The local Claude Code CLI in non-interactive mode | No API key; uses the CLI's existing login. Sampling temperature cannot be set, and `cost_usd` is a list-price estimate, not a charge. |
| `openai-compatible` | Any server that speaks the OpenAI chat-completions format | Set `params.base_url` and `params.api_key_env`. Keys are read from the environment, never from suite files. |
| `mock` | Canned replies from the suite file | Deterministic. For tests and for trying the tool with no model. |

Model replies are cached under `.plumbline/cache`, keyed on provider, model, prompts,
parameters and trial number, so re-running an unchanged variant makes no calls. Pass
`--no-cache` to force fresh ones.

## Using it as a merge gate

`plumb compare` exits `1` when the candidate regressed.

```bash
plumb run suite.yaml --variant candidate
plumb compare <baseline-run-id> latest --markdown > comment.md
```

| Flag | Effect |
|---|---|
| `--fail-on regressed` | Default. Fail only on a demonstrated regression. |
| `--fail-on inconclusive` | Also fail when the data cannot rule a regression out. Stricter; needs a suite large enough to reach verdicts. |
| `--fail-on never` | Report only. |
| `--margin 0.05` | What counts as no change, as a fraction. |
| `--markdown`, `--json` | Output for a pull-request comment or for another tool. |

Run files are plain JSON in `.plumbline/runs/`, so a baseline can be committed or stored
as a build artifact. The format is documented in [docs/run-format.md](docs/run-format.md).

## Where this sits among other tools

plumbline is deliberately narrow. It is not a replacement for a full eval platform.

- [promptfoo](https://www.promptfoo.dev/) has a far wider set of graders, providers and
  red-team features. Use it when breadth matters.
- [Inspect AI](https://inspect.aisi.org.uk/) has rigorous statistics and is built for
  benchmark-style model evaluation, with solvers, sandboxes and agent support.
- Hosted platforms such as Braintrust, LangSmith and Langfuse add tracing, datasets,
  annotation queues and team workflows.
- Microsoft's [waza](https://microsoft.github.io/waza/) is the closest in spirit on the
  statistics side.

What plumbline adds is the combination, in one small local tool: paired regression
verdicts that can say "not enough data", and judge calibration that feeds back into the
reported number.

## Limitations

- Bootstrap intervals are approximate below about 20 paired cases; the tool warns when
  that is the case, and gives no verdict below 10.
- Sensitivity and specificity intervals treat labelled outputs as independent. Kappa and
  the corrected pass rate do account for several outputs coming from one case.
- The corrected pass rate assumes the judge's error rates on the labelled sample hold for
  the runs it is applied to. A new rubric, judge model or very different outputs need new
  labels.
- Per-case statistics at 3 to 5 trials are weak by nature. The run-level verdict carries
  the inference.
- One judge call is made per distinct output. Judge noise is measured by calibration, not
  averaged away with repeated judge calls.
- No tool-calling or multi-turn evals. Single prompt in, single reply out.

## Development

```bash
pip install -e ".[dev]"
pytest                      # Python tests
ruff check src tests && ruff format --check src tests

cd web
npm install
npm run dev:fixtures        # viewer against synthetic data, no backend needed
npm test && npm run build   # build output is served by `plumb view`
```

Layout:

```
src/plumbline/
  stats.py        intervals, permutation test, Fisher, kappa, Rogan-Gladen
  suite.py        suite file loading and validation
  graders.py      exact, contains, regex, json, rubric
  providers/      claude-code, openai-compatible, mock
  runner.py       trials, caching, run summary
  compare.py      paired comparison and verdict
  calibrate.py    label sheets and judge calibration
  report.py       terminal and Markdown output
  server.py       local API for the viewer
  cli.py          the plumb command
web/              React + TypeScript viewer
docs/             run file and API formats
examples/         the support-triage suite and its recorded runs
```

## License

MIT
