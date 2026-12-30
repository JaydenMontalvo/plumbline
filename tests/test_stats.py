import math

import numpy as np
import pytest

from plumbline import stats


class TestWilson:
    def test_matches_published_value(self):
        lo, hi = stats.wilson_interval(8, 10)
        assert lo == pytest.approx(0.4902, abs=1e-4)
        assert hi == pytest.approx(0.9433, abs=1e-4)

    def test_stays_in_unit_interval_at_the_extremes(self):
        assert stats.wilson_interval(0, 10) == pytest.approx((0.0, 0.2775), abs=1e-4)
        assert stats.wilson_interval(10, 10) == pytest.approx((0.7225, 1.0), abs=1e-4)

    def test_no_data_is_total_uncertainty(self):
        assert stats.wilson_interval(0, 0) == (0.0, 1.0)

    def test_rejects_impossible_counts(self):
        with pytest.raises(ValueError):
            stats.wilson_interval(11, 10)


class TestBootstrap:
    def test_is_deterministic_and_brackets_the_mean(self):
        values = [0.0, 0.2, 0.4, 0.6, 0.8, 1.0, 1.0, 1.0]
        first = stats.bootstrap_mean_ci(values)
        assert first == stats.bootstrap_mean_ci(values)
        assert first[0] < np.mean(values) < first[1]

    def test_constant_sample_has_zero_width(self):
        assert stats.bootstrap_mean_ci([0.6] * 12) == (0.6, 0.6)

    def test_covers_the_true_mean_about_95_percent_of_the_time(self):
        rng = np.random.default_rng(7)
        true_mean, hits, reps = 0.7, 0, 300
        for i in range(reps):
            sample = rng.binomial(5, true_mean, size=60) / 5
            lo, hi = stats.bootstrap_mean_ci(sample, n_boot=1000, seed=i)
            hits += lo <= true_mean <= hi
        assert 0.90 <= hits / reps <= 0.99


class TestPassRateInterval:
    def test_single_trial_uses_wilson(self):
        passes, trials = [1] * 8 + [0] * 2, [1] * 10
        assert stats.pass_rate_interval(passes, trials) == stats.wilson_interval(8, 10)

    def test_all_cases_passing_is_not_reported_as_exactly_100_percent(self):
        # Resampling 30 identical cases shows no spread; the interval must not collapse.
        assert stats.pass_rate_interval([4] * 30, [4] * 30) == stats.wilson_interval(30, 30)
        assert stats.pass_rate_interval([4] * 30, [4] * 30)[0] == pytest.approx(0.886, abs=1e-3)

    def test_repeated_trials_are_not_counted_as_independent(self):
        # 20 cases, each run 5 times, each either always passing or always failing.
        # Pooling the 100 trials would claim far more certainty than 20 cases give.
        passes, trials = [5] * 10 + [0] * 10, [5] * 20
        lo, hi = stats.pass_rate_interval(passes, trials)
        pooled_lo, pooled_hi = stats.wilson_interval(50, 100)
        assert (hi - lo) > 1.8 * (pooled_hi - pooled_lo)


def test_reliability_is_the_share_of_cases_that_passed_every_trial():
    assert stats.reliability([5, 4, 5, 0], [5, 5, 5, 5]) == 0.5
    assert stats.reliability([], []) == 0.0


class TestPairedPermutation:
    def test_exact_value_for_four_same_sign_differences(self):
        # Only the all-plus and all-minus patterns are as extreme: 2 of 16.
        assert stats.paired_permutation_p([0.2, 0.2, 0.2, 0.2]) == pytest.approx(0.125)

    def test_no_differences_is_no_evidence(self):
        assert stats.paired_permutation_p([0.0, 0.0, 0.0]) == 1.0

    def test_zeros_do_not_dilute_the_test(self):
        assert stats.paired_permutation_p([0.2] * 4 + [0.0] * 50) == pytest.approx(0.125)

    def test_monte_carlo_detects_a_consistent_shift(self):
        assert stats.paired_permutation_p([-0.2] * 30 + [0.2] * 2) < 0.001

    def test_monte_carlo_is_calm_about_balanced_noise(self):
        assert stats.paired_permutation_p([-0.2] * 16 + [0.2] * 16) > 0.9

    def test_monte_carlo_p_value_is_never_zero(self):
        assert stats.paired_permutation_p([1.0] * 100) > 0


class TestFisher:
    def test_matches_textbook_tea_tasting_table(self):
        assert stats.fisher_exact(3, 1, 1, 3) == pytest.approx(0.485714, abs=1e-6)

    def test_perfect_separation(self):
        assert stats.fisher_exact(5, 0, 0, 5) == pytest.approx(2 / 252)

    def test_identical_rows_give_one(self):
        assert stats.fisher_exact(3, 2, 3, 2) == pytest.approx(1.0)


def test_needed_cases_matches_the_paired_sample_size_formula():
    assert stats.needed_cases(diff_sd=0.3, effect=0.05) == 283
    assert stats.needed_cases(diff_sd=0.0, effect=0.05) is None
    assert stats.needed_cases(diff_sd=0.3, effect=0.0) is None


class TestKappa:
    def test_hand_computed_value(self):
        a = [True] * 5 + [False] * 5
        b = [True] * 4 + [False] + [True] + [False] * 4
        assert stats.cohen_kappa(a, b) == pytest.approx(0.6)

    def test_chance_level_agreement_is_zero(self):
        a = [True, True, False, False]
        b = [True, False, True, False]
        assert stats.cohen_kappa(a, b) == pytest.approx(0.0)

    def test_single_label_edge_case_stays_numeric(self):
        assert stats.cohen_kappa([True] * 4, [True] * 4) == 1.0


class TestRoganGladen:
    def test_recovers_the_true_rate(self):
        true, sens, spec = 0.75, 0.9, 0.8
        observed = true * sens + (1 - true) * (1 - spec)
        assert stats.rogan_gladen(observed, sens, spec) == pytest.approx(true)

    def test_perfect_judge_changes_nothing(self):
        assert stats.rogan_gladen(0.82, 1.0, 1.0) == pytest.approx(0.82)

    def test_useless_judge_cannot_be_corrected(self):
        assert stats.rogan_gladen(0.5, 0.5, 0.5) is None

    def test_result_is_clipped_to_a_valid_rate(self):
        assert stats.rogan_gladen(0.99, 0.9, 0.9) == 1.0


def test_bootstrap_statistic_ci_skips_undefined_draws():
    data = np.array([1.0, 2.0, 3.0, 4.0, 5.0, 6.0])

    def mean(idx):
        return float(data[idx].mean())

    lo, hi = stats.bootstrap_statistic_ci(len(data), mean, n_boot=500)
    assert lo < 3.5 < hi
    assert stats.bootstrap_statistic_ci(len(data), lambda idx: None, n_boot=100) is None
    assert math.isfinite(lo)


class TestPairedDifferenceInterval:
    def test_uses_the_bootstrap_when_differences_vary(self):
        diffs = [-0.5, 0.0, 0.25, -0.25, 0.0, -0.75]
        assert stats.paired_difference_ci(diffs) == stats.bootstrap_mean_ci(diffs)

    def test_identical_differences_still_get_a_real_interval(self):
        lo, hi = stats.paired_difference_ci([0.0] * 30)
        slack = stats.wilson_interval(0, 30)[1]
        assert (lo, hi) == pytest.approx((-slack, slack))
        assert slack == pytest.approx(0.1135, abs=1e-4)

    def test_interval_tightens_with_more_cases_and_stays_in_range(self):
        assert stats.paired_difference_ci([0.0] * 400)[1] < 0.01
        assert stats.paired_difference_ci([-1.0])[0] == -1.0
