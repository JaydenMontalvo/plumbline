"""Statistical primitives.

Everything here is a pure function of numbers, so it can be tested against
hand-computed values. Methods follow Miller, "Adding Error Bars to Evals"
(2024): treat cases as the unit of sampling, and compare runs with paired
differences rather than two independent means.
"""

from __future__ import annotations

import math
from collections.abc import Sequence
from statistics import NormalDist

import numpy as np

DEFAULT_SEED = 20240613
_EXACT_PERMUTATION_LIMIT = 14  # 2**14 sign patterns is cheap to enumerate


def _z(confidence: float) -> float:
    return NormalDist().inv_cdf(0.5 + confidence / 2)


def wilson_interval(successes: int, n: int, confidence: float = 0.95) -> tuple[float, float]:
    """Wilson score interval for a binomial proportion.

    Preferred over the normal approximation because it stays inside [0, 1]
    and behaves at 0/n and n/n, which eval suites hit constantly.
    """
    if n <= 0:
        return (0.0, 1.0)
    if not 0 <= successes <= n:
        raise ValueError(f"successes must be in [0, {n}], got {successes}")
    z = _z(confidence)
    p = successes / n
    denom = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / denom
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / denom
    return (max(0.0, centre - half), min(1.0, centre + half))


def bootstrap_mean_ci(
    values: Sequence[float],
    confidence: float = 0.95,
    n_boot: int = 10_000,
    seed: int = DEFAULT_SEED,
) -> tuple[float, float]:
    """Percentile bootstrap interval for the mean of `values`.

    Each value is one case (its pass rate, or its paired difference), so
    resampling values resamples cases. Repeated trials of a case are already
    folded into its value and are never treated as independent evidence.
    """
    arr = np.asarray(values, dtype=float)
    n = arr.size
    if n == 0:
        raise ValueError("cannot bootstrap an empty sample")
    if n == 1 or np.all(arr == arr[0]):
        return (float(arr[0]), float(arr[0]))
    rng = np.random.default_rng(seed)
    means = np.empty(n_boot)
    chunk = max(1, min(n_boot, 2_000_000 // n))
    for start in range(0, n_boot, chunk):
        size = min(chunk, n_boot - start)
        idx = rng.integers(0, n, size=(size, n))
        means[start : start + size] = arr[idx].mean(axis=1)
    alpha = (1 - confidence) / 2
    lo, hi = np.quantile(means, [alpha, 1 - alpha])
    return (float(lo), float(hi))


def pass_rate_interval(
    case_passes: Sequence[int],
    case_trials: Sequence[int],
    confidence: float = 0.95,
    seed: int = DEFAULT_SEED,
) -> tuple[float, float]:
    """Interval for a suite pass rate (the mean of per-case pass rates).

    With one trial per case the cases are independent Bernoulli draws and the
    Wilson interval applies. With repeated trials the per-case rates are
    bootstrapped, which is the clustered analysis: 5 trials of 40 cases is 40
    units of evidence, not 200.
    """
    if len(case_passes) != len(case_trials):
        raise ValueError("case_passes and case_trials must have the same length")
    if not case_passes:
        return (0.0, 1.0)
    if all(t == 1 for t in case_trials):
        return wilson_interval(sum(case_passes), len(case_passes), confidence)
    rates = [p / t for p, t in zip(case_passes, case_trials, strict=True)]
    if len(set(rates)) == 1:
        # Every case has the same rate (typically all pass), so resampling
        # cases cannot show any spread and would report a zero-width interval.
        # Fall back to Wilson on the number of cases: 30 of 30 passing is
        # evidence for "above about 89%", not for "exactly 100%".
        n = len(rates)
        return wilson_interval(round(rates[0] * n), n, confidence)
    return bootstrap_mean_ci(rates, confidence, seed=seed)


def paired_difference_ci(
    diffs: Sequence[float], confidence: float = 0.95, seed: int = DEFAULT_SEED
) -> tuple[float, float]:
    """Interval for the mean per-case difference between two runs.

    Bootstrap over cases, except when every difference is identical (usually
    all zero). Then the sample shows no spread to resample, and a zero-width
    interval would claim certainty the data cannot support. Instead, bound the
    share of cases that could differ from what was seen: with 0 of n cases
    deviating, the Wilson upper bound u on that share limits the mean to
    within u of the observed value, since one case moves the mean by at most
    1/n. Thirty identical cases give about +/-11 points, not +/-0.
    """
    if not diffs:
        raise ValueError("no paired differences")
    if len(set(diffs)) == 1:
        slack = wilson_interval(0, len(diffs), confidence)[1]
        return (max(-1.0, diffs[0] - slack), min(1.0, diffs[0] + slack))
    return bootstrap_mean_ci(diffs, confidence, seed=seed)


def reliability(case_passes: Sequence[int], case_trials: Sequence[int]) -> float:
    """Share of cases that passed on every one of their trials.

    A suite at 90% pass rate can be 90% of cases always passing, or every case
    passing 90% of the time. Users experience those very differently; this
    number separates them. It is the plain all-pass share rather than the mean
    of pass_rate ** trials, because the latter is biased upward at small trial
    counts (a case with true rate 0.75 has a 32% chance of 4 passes in a row,
    but the plug-in estimate averages 46%).
    """
    if not case_passes:
        return 0.0
    return sum(p == t for p, t in zip(case_passes, case_trials, strict=True)) / len(case_passes)


def paired_permutation_p(
    diffs: Sequence[float], n_perm: int = 20_000, seed: int = DEFAULT_SEED
) -> float:
    """Two-sided sign-flip permutation test for mean(diffs) == 0.

    Under the null that baseline and candidate are exchangeable on each case,
    every per-case difference is equally likely to have either sign. Exact for
    small samples, Monte Carlo otherwise. Makes no normality assumption, which
    matters because per-case differences are lumpy (multiples of 1/trials).
    """
    arr = np.asarray(diffs, dtype=float)
    arr = arr[arr != 0]  # zeros are unchanged by a sign flip and carry no information
    n = arr.size
    if n == 0:
        return 1.0
    observed = abs(arr.sum())
    tol = 1e-12 * max(1.0, observed)
    if n <= _EXACT_PERMUTATION_LIMIT:
        patterns = np.arange(2**n)[:, None] >> np.arange(n) & 1
        signs = 1 - 2 * patterns
        sums = np.abs(signs @ arr)
        return float(np.mean(sums >= observed - tol))
    rng = np.random.default_rng(seed)
    signs = rng.choice((-1.0, 1.0), size=(n_perm, n))
    sums = np.abs(signs @ arr)
    # +1 in numerator and denominator counts the observed arrangement itself,
    # so a Monte Carlo p-value can never be reported as exactly zero.
    return float((np.sum(sums >= observed - tol) + 1) / (n_perm + 1))


def fisher_exact(a: int, b: int, c: int, d: int) -> float:
    """Two-sided Fisher exact p-value for the 2x2 table [[a, b], [c, d]].

    Used per case, on (passes, fails) for baseline vs candidate, where counts
    are far too small for a chi-squared approximation.
    """
    if min(a, b, c, d) < 0:
        raise ValueError("counts must be non-negative")
    row1, row2, col1, n = a + b, c + d, a + c, a + b + c + d
    if n == 0:
        return 1.0

    def prob(x: int) -> float:
        return math.comb(row1, x) * math.comb(row2, col1 - x) / math.comb(n, col1)

    p_obs = prob(a)
    lo, hi = max(0, col1 - row2), min(row1, col1)
    total = sum(p for x in range(lo, hi + 1) if (p := prob(x)) <= p_obs * (1 + 1e-9))
    return min(1.0, total)


def needed_cases(
    diff_sd: float, effect: float, alpha: float = 0.05, power: float = 0.8
) -> int | None:
    """Paired cases needed to detect a mean difference of `effect`.

    Standard paired-sample size formula using the observed spread of per-case
    differences. Returns None when it cannot be estimated.
    """
    if effect <= 0 or diff_sd <= 0 or not math.isfinite(diff_sd):
        return None
    z_alpha = NormalDist().inv_cdf(1 - alpha / 2)
    z_power = NormalDist().inv_cdf(power)
    return math.ceil(((z_alpha + z_power) * diff_sd / effect) ** 2)


def cohen_kappa(a: Sequence[bool], b: Sequence[bool]) -> float:
    """Cohen's kappa for two binary raters: agreement beyond chance.

    When both raters give every item the same single label, chance agreement
    is 1 and kappa is undefined; that case returns 1.0 (they agree) by
    convention so reports stay numeric.
    """
    if len(a) != len(b):
        raise ValueError("raters must label the same items")
    n = len(a)
    if n == 0:
        raise ValueError("no labels")
    observed = sum(x == y for x, y in zip(a, b, strict=True)) / n
    pa, pb = sum(a) / n, sum(b) / n
    expected = pa * pb + (1 - pa) * (1 - pb)
    if math.isclose(expected, 1.0):
        return 1.0 if math.isclose(observed, 1.0) else 0.0
    return (observed - expected) / (1 - expected)


def bootstrap_statistic_ci(
    n: int,
    statistic,
    confidence: float = 0.95,
    n_boot: int = 4_000,
    seed: int = DEFAULT_SEED,
) -> tuple[float, float] | None:
    """Percentile bootstrap for any statistic of a resampled index array.

    `statistic(indices)` returns a float, or None when it is undefined on that
    resample. Returns None unless at least 95% of draws are defined.
    """
    rng = np.random.default_rng(seed)
    draws = []
    for _ in range(n_boot):
        value = statistic(rng.integers(0, n, size=n))
        if value is not None and math.isfinite(value):
            draws.append(value)
    # Dropping undefined draws biases the interval toward the draws that
    # survive, so the result is only reported when nearly all of them do.
    if len(draws) < 0.95 * n_boot:
        return None
    alpha = (1 - confidence) / 2
    lo, hi = np.quantile(draws, [alpha, 1 - alpha])
    return (float(lo), float(hi))


def rogan_gladen(observed_rate: float, sensitivity: float, specificity: float) -> float | None:
    """Correct an observed pass rate for a judge's known error rates.

    If the judge passes a truly-passing output with probability `sensitivity`
    and fails a truly-failing one with probability `specificity`, then
    observed = true * sens + (1 - true) * (1 - spec). Solving for `true` gives
    the Rogan-Gladen estimator. Returns None when sens + spec <= 1, meaning the
    judge is no better than a coin and its verdicts cannot be corrected.
    """
    youden = sensitivity + specificity - 1
    if youden <= 1e-9:
        return None
    return min(1.0, max(0.0, (observed_rate + specificity - 1) / youden))
