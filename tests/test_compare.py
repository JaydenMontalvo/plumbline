import pytest

from plumbline.compare import compare, decide
from tests.conftest import make_run


def cases(n, passes, trials=5, prefix="c"):
    return {f"{prefix}{i:03d}": (passes, trials) for i in range(n)}


class TestDecide:
    def test_interval_entirely_below_zero_is_a_regression(self):
        assert decide(-0.10, -0.01, 0.02) == "regressed"

    def test_interval_entirely_above_zero_is_an_improvement(self):
        assert decide(0.01, 0.10, 0.02) == "improved"

    def test_no_change_requires_the_whole_interval_inside_the_margin(self):
        assert decide(-0.015, 0.02, 0.02) == "no_change"
        assert decide(-0.015, 0.021, 0.02) == "inconclusive"

    def test_wide_interval_around_zero_is_inconclusive(self):
        assert decide(-0.08, 0.05, 0.02) == "inconclusive"


def test_identical_runs_are_no_change():
    base = make_run("r_a", cases(40, 4))
    result = compare(base, make_run("r_b", cases(40, 4), variant="v2"))
    assert result["verdict"] == "no_change"
    assert result["delta"] == 0 and result["ci"] == [0.0, 0.0] and result["p_value"] == 1.0
    assert result["counts"] == {"regressed": 0, "improved": 0, "unchanged": 40}
    assert result["needed_cases"] is None and result["warnings"] == []


def test_a_real_regression_is_detected_and_worst_cases_come_first():
    base = make_run("r_a", cases(40, 5))
    broken = {**cases(40, 5), **{f"c{i:03d}": (0, 5) for i in range(12)}}
    result = compare(base, make_run("r_b", broken, variant="v2"))

    assert result["verdict"] == "regressed"
    assert result["delta"] == pytest.approx(-0.3)
    assert result["ci"][1] < 0 and result["p_value"] < 0.001
    assert result["counts"] == {"regressed": 12, "improved": 0, "unchanged": 28}
    assert [row["status"] for row in result["cases"][:12]] == ["regressed"] * 12
    assert result["cases"][0]["p_value"] == pytest.approx(2 / 252)
    pass_rate = result["metrics"][0]
    assert pass_rate["name"] == "pass_rate"
    assert pass_rate["candidate"] - pass_rate["baseline"] == pytest.approx(result["delta"])


def test_an_improvement_is_detected():
    base = make_run("r_a", {**cases(40, 5), **{f"c{i:03d}": (1, 5) for i in range(15)}})
    result = compare(base, make_run("r_b", cases(40, 5), variant="v2"))
    assert result["verdict"] == "improved" and result["ci"][0] > 0
    assert result["counts"]["improved"] == 15


def test_noise_in_both_directions_is_inconclusive_and_says_how_much_data_is_needed():
    base = make_run("r_a", cases(30, 4))
    noisy = {**cases(30, 4)}
    noisy.update({f"c{i:03d}": (5, 5) for i in range(6)})
    noisy.update({f"c{i:03d}": (3, 5) for i in range(6, 12)})
    result = compare(base, make_run("r_b", noisy, variant="v2"))

    assert result["verdict"] == "inconclusive"
    assert result["delta"] == pytest.approx(0.0)
    assert result["ci"][0] < -0.02 and result["ci"][1] > 0.02
    assert result["needed_cases"] > 30
    # One trial flipping out of five is not evidence that a single case changed.
    assert result["counts"]["unchanged"] == 30


def test_single_trial_runs_count_a_flip_as_a_change():
    base = make_run("r_a", {"a": (1, 1), "b": (1, 1), "c": (0, 1)})
    cand = make_run("r_b", {"a": (0, 1), "b": (1, 1), "c": (1, 1)}, variant="v2")
    result = compare(base, cand)
    by_id = {row["id"]: row for row in result["cases"]}
    assert by_id["a"]["status"] == "regressed" and by_id["a"]["p_value"] is None
    assert by_id["b"]["status"] == "unchanged"
    assert by_id["c"]["status"] == "improved"


def test_warnings_explain_why_a_comparison_may_be_untrustworthy():
    base = make_run("r_a", {**cases(5, 5), "only-base": (5, 5)}, judged=True)
    cand = make_run("r_b", {**cases(5, 5), "only-cand": (5, 5)}, dataset_hash="d2")
    result = compare(base, cand)
    text = " ".join(result["warnings"])
    assert "dataset changed" in text
    assert "judge or its rubric differs" in text
    assert "2 case(s) appear in only one run" in text
    assert "Only 5 paired cases" in text
    assert result["only_in_baseline"] == ["only-base"]
    assert result["only_in_candidate"] == ["only-cand"]


def test_runs_with_no_shared_cases_are_not_comparable():
    result = compare(make_run("r_a", cases(3, 5, prefix="x")), make_run("r_b", cases(3, 5)))
    assert not result["comparable"] and result["verdict"] == "inconclusive"
    assert result["cases"] == [] and result["metrics"] == []


def test_fully_errored_cases_are_left_out_of_the_pairing():
    base = make_run("r_a", cases(3, 5))
    cand = make_run("r_b", cases(3, 5))
    for trial in cand["cases"][0]["trials"]:
        trial["error"] = "timeout"
    result = compare(base, cand)
    assert result["n_paired"] == 2
    assert result["only_in_baseline"] == ["c000"]
