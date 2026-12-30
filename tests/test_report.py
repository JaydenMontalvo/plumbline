from plumbline import report
from plumbline.calibrate import calibrate
from plumbline.compare import compare
from tests.conftest import make_run


def cases(n, passes):
    return {f"c{i:03d}": (passes, 5) for i in range(n)}


def test_no_change_sentence_states_the_margin():
    result = compare(make_run("r_a", cases(400, 4)), make_run("r_b", cases(400, 4)))
    assert report.verdict_sentence(result) == (
        "No change: the difference is within ±2.0 points (95% CI -1.0 to +1.0)."
    )


def test_inconclusive_sentence_says_how_many_cases_would_settle_it():
    noisy = {**cases(30, 4)}
    noisy.update({f"c{i:03d}": (5, 5) for i in range(6)})
    noisy.update({f"c{i:03d}": (3, 5) for i in range(6, 12)})
    result = compare(make_run("r_a", cases(30, 4)), make_run("r_b", noisy))
    sentence = report.verdict_sentence(result)
    assert sentence.startswith("Inconclusive: the difference is +0.0 points")
    assert sentence.endswith(
        f"Detecting a change of that size would take about {result['needed_cases']} paired cases."
    )


def test_p_values_are_never_printed_as_zero():
    assert report.p_text(0.00001) == "p < 0.001"
    assert report.p_text(0.0421) == "p = 0.042"


def test_calibration_text_reports_matrix_and_corrected_rate():
    run = make_run("r_j", {f"c{i:02d}": (1 if i < 14 else 0, 1) for i in range(20)}, judged=True)
    human = {f"c{i:02d}" for i in range(12)} | {"c14", "c15"}
    text = report.calibration_text(
        calibrate(run, {(c["id"], 0): c["id"] in human for c in run["cases"]})
    )
    assert "judge judge-1 against 20 human labels" in text
    assert "judge pass             12            2" in text
    assert (
        "Across all 20 judged outputs in the run the judge reports 70.0%. "
        "Corrected for its error rates the estimate is 70.0%"
    ) in text
