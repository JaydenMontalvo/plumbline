import textwrap

import pytest

from plumbline.store import Store
from plumbline.suite import load_suite

SUITE_YAML = """\
name: sentiment
trials: 4
concurrency: 8
variants:
  - name: v1
    provider: mock
    model: fake-1
    system: Classify sentiment.
    prompt: "Review: {{review}}"
  - name: v2
    provider: mock
    model: fake-1
    system: Classify sentiment carefully.
    prompt: "Review: {{review}}"
defaults:
  graders:
    - type: contains
cases:
  - id: loved-it
    vars: {review: "Loved it"}
    expected: positive
    tags: [easy]
  - id: hated-it
    vars: {review: "Hated it"}
    expected: negative
    tags: [easy]
  - id: mixed
    vars: {review: "Good food, rude staff"}
    expected: negative
    tags: [hard]
"""


@pytest.fixture
def store(tmp_path):
    return Store(tmp_path / ".plumbline")


@pytest.fixture
def write_suite(tmp_path):
    def write(text: str = SUITE_YAML, name: str = "suite.yaml"):
        path = tmp_path / name
        path.write_text(textwrap.dedent(text), encoding="utf-8")
        return path

    return write


@pytest.fixture
def suite(write_suite):
    return load_suite(write_suite())


def make_run(
    run_id,
    cases,
    *,
    variant="v1",
    judged=False,
    dataset_hash="d1",
    suite_name="synthetic",
    outputs=None,
):
    """Build a run file from {case_id: (passes, trials)} without calling any model."""
    from plumbline.runner import summarize

    kind = "rubric" if judged else "contains"
    records = []
    for case_id, (passes, trials) in cases.items():
        trial_records = [
            {
                "output": (outputs or {}).get((case_id, t), f"{case_id} output {t}"),
                "passed": t < passes,
                "score": 1.0 if t < passes else 0.0,
                "grades": [
                    {
                        "grader": kind,
                        "type": kind,
                        "passed": t < passes,
                        "score": 1.0 if t < passes else 0.0,
                        "reason": "looks right" if t < passes else "looks wrong",
                    }
                ],
                "latency_ms": 100.0,
                "tokens_in": 10,
                "tokens_out": 5,
                "cost_usd": 0.001,
                "error": None,
            }
            for t in range(trials)
        ]
        records.append(
            {
                "id": case_id,
                "vars": {"q": case_id},
                "expected": None,
                "tags": [],
                "trials": trial_records,
                "passes": passes,
                "pass_rate": passes / trials,
                "flaky": 0 < passes < trials,
            }
        )
    trials = max(t for _, t in cases.values())
    return {
        "schema": 1,
        "id": run_id,
        "suite": suite_name,
        "created_at": "2026-01-01T00:00:00Z",
        "git": None,
        "variant": {
            "name": variant,
            "provider": "mock",
            "model": "fake-1",
            "prompt_hash": "p" + variant,
            "params": {},
        },
        "judge": {"provider": "mock", "model": "judge-1", "rubric_hash": "r1"} if judged else None,
        "dataset_hash": dataset_hash,
        "trials": trials,
        "cases": records,
        "summary": summarize(records, trials),
    }
