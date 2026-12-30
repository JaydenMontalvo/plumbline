import asyncio

import pytest

from plumbline.providers import ProviderError
from plumbline.providers.mock import MockProvider
from plumbline.runner import run_suite
from plumbline.store import StoreError
from plumbline.suite import load_suite


def execute(suite, store, responder, variant="v1", **kwargs):
    return asyncio.run(
        run_suite(
            suite, suite.variant(variant), store=store, provider=MockProvider(responder), **kwargs
        )
    )


def sentiment(system, prompt, trial):
    """Right on the easy cases; right on the hard one only on even trials."""
    if "Loved" in prompt:
        return "positive"
    if "Hated" in prompt:
        return "negative"
    return "negative" if trial % 2 == 0 else "positive"


def test_run_records_every_trial_and_summarises(suite, store):
    run = execute(suite, store, sentiment)
    by_id = {c["id"]: c for c in run["cases"]}

    assert run["schema"] == 1 and run["suite"] == "sentiment" and run["trials"] == 4
    assert run["variant"]["name"] == "v1" and run["judge"] is None
    assert by_id["loved-it"]["passes"] == 4 and not by_id["loved-it"]["flaky"]
    assert by_id["mixed"]["passes"] == 2 and by_id["mixed"]["flaky"]
    assert by_id["mixed"]["trials"][1]["grades"][0]["reason"] == "missing 'negative'"

    summary = run["summary"]
    assert summary["n_cases"] == 3
    assert summary["pass_rate"] == pytest.approx((1 + 1 + 0.5) / 3)
    assert summary["reliability"] == pytest.approx(2 / 3)
    assert summary["flaky_cases"] == 1 and summary["errors"] == 0
    assert summary["ci"][0] <= summary["pass_rate"] <= summary["ci"][1]


def test_provider_errors_are_recorded_and_excluded_from_the_pass_rate(suite, store):
    def flaky_network(system, prompt, trial):
        if "Hated" in prompt and trial == 0:
            raise ProviderError("connection reset")
        return sentiment(system, prompt, trial)

    run = execute(suite, store, flaky_network)
    hated = next(c for c in run["cases"] if c["id"] == "hated-it")
    assert hated["trials"][0]["error"] == "connection reset"
    assert hated["passes"] == 3 and hated["pass_rate"] == 1.0 and not hated["flaky"]
    assert run["summary"]["errors"] == 1


def test_second_run_is_served_from_the_cache(suite, store):
    calls = []

    def counting(system, prompt, trial):
        calls.append(trial)
        return sentiment(system, prompt, trial)

    first = execute(suite, store, counting)
    assert len(calls) == 12
    second = execute(suite, store, counting)
    assert len(calls) == 12
    assert second["summary"]["pass_rate"] == first["summary"]["pass_rate"]
    execute(suite, store, counting, use_cache=False)
    assert len(calls) == 24


def test_a_different_prompt_does_not_reuse_cached_replies(suite, store):
    calls = []

    def counting(system, prompt, trial):
        calls.append(system)
        return "positive"

    execute(suite, store, counting, variant="v1")
    execute(suite, store, counting, variant="v2")
    assert len(calls) == 24


def test_rubric_grades_come_from_the_judge_and_are_recorded_on_the_run(write_suite, store):
    from tests.conftest import SUITE_YAML

    text = SUITE_YAML.replace(
        "- type: contains", "- type: rubric\n      rubric: Label must be {{expected}}."
    ).replace("defaults:", "judge:\n  provider: mock\n  model: judge-1\ndefaults:")
    suite = load_suite(write_suite(text))

    def judge(system, prompt, trial):
        verdict = "pass" if "<output>\npositive" in prompt and "positive." in prompt else "fail"
        return f'{{"reasoning": "checked the label", "verdict": "{verdict}"}}'

    run = asyncio.run(
        run_suite(
            suite,
            suite.variant("v1"),
            store=store,
            provider=MockProvider(lambda s, p, t: "positive"),
            judge_provider=MockProvider(judge),
        )  # fmt: skip
    )
    assert run["judge"] == {
        "provider": "mock",
        "model": "judge-1",
        "rubric_hash": suite.rubric_hash,
    }
    by_id = {c["id"]: c for c in run["cases"]}
    assert by_id["loved-it"]["passes"] == 4
    assert by_id["hated-it"]["passes"] == 0
    assert by_id["loved-it"]["trials"][0]["grades"][0]["reason"] == "checked the label"


def test_store_saves_lists_and_resolves_runs(suite, store):
    first = execute(suite, store, sentiment, variant="v1")
    first["id"] = "r_20260101_000000_aaaaaa"
    second = execute(suite, store, sentiment, variant="v2")
    second["id"] = "r_20260102_000000_bbbbbb"
    store.save_run(first)
    store.save_run(second)

    assert store.run_ids() == [second["id"], first["id"]]
    assert "cases" not in store.headers()[0]
    assert store.resolve("latest") == second["id"]
    assert store.resolve("latest~1") == first["id"]
    assert store.resolve("latest", variant="v1") == first["id"]
    assert store.resolve("r_20260101") == first["id"]
    assert store.load_run(first["id"])["variant"]["name"] == "v1"
    with pytest.raises(StoreError, match="ambiguous"):
        store.resolve("r_2026")
    with pytest.raises(StoreError, match="only 2 run"):
        store.resolve("latest~5")
    with pytest.raises(StoreError, match="no run matches"):
        store.resolve("zzz")


def test_run_ids_sort_by_creation_time_even_within_one_second():
    from datetime import datetime, timedelta, timezone

    from plumbline.store import new_run_id

    start = datetime(2026, 5, 1, 12, 0, 0, tzinfo=timezone.utc)
    ids = [new_run_id(start + timedelta(milliseconds=7 * i)) for i in range(100)]
    assert ids == sorted(ids)
    assert all(len(i) == len("r_20260501_120000_abcdef") for i in ids)


def test_identical_requests_in_flight_share_one_call(write_suite, store):
    from tests.conftest import SUITE_YAML

    text = SUITE_YAML.replace(
        "- type: contains", "- type: rubric\n      rubric: Is the label right?"
    ).replace("defaults:", "judge:\n  provider: mock\n  model: judge-1\ndefaults:")
    suite = load_suite(write_suite(text))
    judge_calls = []

    class SlowJudge:
        name = "mock"

        async def complete(self, *, system, prompt, model, params, trial):
            from plumbline.providers import Completion

            judge_calls.append(prompt)
            await asyncio.sleep(0.01)  # let the other trials reach the judge meanwhile
            # A judge that would disagree with itself if asked twice.
            verdict = "pass" if len(judge_calls) % 2 else "fail"
            return Completion(text=f'{{"reasoning": "r", "verdict": "{verdict}"}}', latency_ms=1)

    run = asyncio.run(
        run_suite(
            suite,
            suite.variant("v1"),
            store=store,
            provider=MockProvider(lambda s, p, t: "same answer"),
            judge_provider=SlowJudge(),
        )  # fmt: skip
    )
    # 3 cases x 4 trials, but only 3 distinct (input, output) pairs to judge.
    assert len(judge_calls) == 3
    assert all(not c["flaky"] for c in run["cases"])


def test_judge_failure_does_not_hide_a_failed_code_check(write_suite, store):
    from tests.conftest import SUITE_YAML

    text = SUITE_YAML.replace(
        "- type: contains",
        "- type: rubric\n      rubric: Is it polite?\n    - type: contains",
    ).replace("defaults:", "judge:\n  provider: mock\n  model: judge-1\ndefaults:")
    suite = load_suite(write_suite(text))

    def broken_judge(system, prompt, trial):
        raise ProviderError("judge unavailable")

    run = asyncio.run(
        run_suite(
            suite,
            suite.variant("v1"),
            store=store,
            provider=MockProvider(lambda s, p, t: "positive"),
            judge_provider=MockProvider(broken_judge),
        )  # fmt: skip
    )
    by_id = {c["id"]: c for c in run["cases"]}
    # "positive" is right for loved-it: the outcome hinged on the judge, so it is an error.
    assert by_id["loved-it"]["trials"][0]["error"] == "judge unavailable"
    # It is wrong for hated-it: the code check already failed it, judge or no judge.
    failed = by_id["hated-it"]["trials"][0]
    assert failed["error"] is None and not failed["passed"]
    assert [g["grader"] for g in failed["grades"]] == ["contains"]
    assert by_id["hated-it"]["passes"] == 0 and run["summary"]["errors"] == 4
