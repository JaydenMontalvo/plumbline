import csv
import io

import pytest

from plumbline.calibrate import CalibrationError, calibrate, label_sheet, read_labels
from tests.conftest import make_run


@pytest.fixture
def run():
    # 20 cases x 1 trial; the judge passes the first 14.
    return make_run(
        "r_judged", {f"c{i:02d}": (1 if i < 14 else 0, 1) for i in range(20)}, judged=True
    )


def labels_for(run, human_passes):
    return {(c["id"], 0): c["id"] in human_passes for c in run["cases"]}


def test_sheet_is_blind_and_reproducible(run):
    sheet = label_sheet(run, n=8, seed=3)
    rows = list(csv.DictReader(io.StringIO(sheet)))
    assert len(rows) == 8
    assert set(rows[0]) == {
        "run_id", "case_id", "trial", "input", "expected", "output", "human_pass",
    }  # fmt: skip
    assert {row["run_id"] for row in rows} == {"r_judged"}
    assert all(row["human_pass"] == "" for row in rows)
    assert all(row["input"] == f"q: {row['case_id']}" for row in rows)
    assert "looks right" not in sheet and "looks wrong" not in sheet
    assert sheet == label_sheet(run, n=8, seed=3)
    assert sheet != label_sheet(run, n=8, seed=4)


def test_sheet_requires_a_judged_run():
    with pytest.raises(CalibrationError, match="no model-graded checks"):
        label_sheet(make_run("r_plain", {"a": (1, 1)}))


def test_read_labels_accepts_common_spellings_and_skips_blanks():
    text = "case_id,trial,human_pass\na,0,pass\nb,0,FAIL\nc,1,y\nd,0,\ne,0,0\n"
    assert read_labels(text) == (
        None,
        {("a", 0): True, ("b", 0): False, ("c", 1): True, ("e", 0): False},
    )


def test_read_labels_rejects_unclear_values_and_missing_columns():
    with pytest.raises(CalibrationError, match="line 2: human_pass must be pass or fail"):
        read_labels("case_id,trial,human_pass\na,0,maybe\n")
    with pytest.raises(CalibrationError, match="missing column"):
        read_labels("case_id,verdict\na,pass\n")
    with pytest.raises(CalibrationError, match="line 2: trial must be a whole number"):
        read_labels("case_id,trial,human_pass\na,first,pass\n")


def test_a_sheet_remembers_its_run_and_cannot_be_scored_against_another(run):
    filled = label_sheet(run, n=20).replace(",\n", ",pass\n", 12).replace(",\n", ",fail\n")
    sheet_run_id, labels = read_labels(filled)
    assert sheet_run_id == "r_judged" and len(labels) == 20
    assert calibrate(run, labels, sheet_run_id)["n"] == 20

    other = make_run("r_other", {c["id"]: (1, 1) for c in run["cases"]}, judged=True)
    with pytest.raises(CalibrationError, match="drawn from run r_judged, not r_other"):
        calibrate(other, labels, sheet_run_id)
    with pytest.raises(CalibrationError, match="mixes runs"):
        read_labels("run_id,case_id,trial,human_pass\nr_a,a,0,pass\nr_b,b,0,fail\n")


def test_report_matches_a_hand_computed_confusion_matrix(run):
    # Judge passes c00..c13. A person passes c00..c11 and also c14, c15.
    # So tp=12, fp=2 (c12, c13), fn=2 (c14, c15), tn=4.
    human = {f"c{i:02d}" for i in range(12)} | {"c14", "c15"}
    report = calibrate(run, labels_for(run, human))

    assert report["confusion"] == {"tp": 12, "fp": 2, "fn": 2, "tn": 4}
    assert report["n"] == 20 and report["agreement"] == pytest.approx(0.8)
    assert report["sensitivity"] == pytest.approx(12 / 14)
    assert report["specificity"] == pytest.approx(4 / 6)
    assert report["false_pass_rate"] == pytest.approx(2 / 6)
    assert report["observed_pass_rate"] == pytest.approx(0.7)
    # po = 0.8, pe = 0.7*0.7 + 0.3*0.3 = 0.58, kappa = 0.22 / 0.42
    assert report["kappa"] == pytest.approx(0.22 / 0.42)
    assert report["kappa_ci"][0] < report["kappa"] < report["kappa_ci"][1]
    assert report["n_judged"] == 20 and report["sample_pass_rate"] == pytest.approx(0.7)
    # Every judged output was labelled here, so the corrected rate must land
    # on the human pass rate. This is a consistency check, not the use case.
    assert report["corrected_pass_rate"] == pytest.approx(14 / 20)
    assert report["corrected_ci"][0] <= 0.7 <= report["corrected_ci"][1]
    assert [d["case_id"] for d in report["disagreements"]] == ["c12", "c13", "c14", "c15"]
    assert (
        report["disagreements"][0]["judge_passed"]
        and not report["disagreements"][0]["human_passed"]
    )


def test_a_judge_that_carries_no_information_cannot_be_corrected(run):
    # The judge passes 14 of 20. Choose human labels so that the judge passes
    # the same share of human-pass and human-fail outputs: sens + spec = 1.
    human = {f"c{i:02d}" for i in range(7)} | {"c14", "c15", "c16"}
    report = calibrate(run, labels_for(run, human))
    assert report["sensitivity"] + report["specificity"] == pytest.approx(1.0)
    assert report["corrected_pass_rate"] is None and report["corrected_ci"] is None
    assert report["kappa"] == pytest.approx(0.0)


def test_calibration_rejects_unusable_label_sets(run):
    with pytest.raises(CalibrationError, match="need at least 10 labels"):
        calibrate(run, {("c00", 0): True, ("c14", 0): False})
    with pytest.raises(CalibrationError, match="every human label is the same"):
        calibrate(run, labels_for(run, {c["id"] for c in run["cases"]}))
    with pytest.raises(CalibrationError, match="do not match a judged output"):
        calibrate(run, {**labels_for(run, {"c00"}), ("ghost", 0): True})


def test_correction_applies_to_the_whole_run_not_to_the_labelled_sample():
    # 100 judged outputs; the judge passes 90 of them. Only 20 are labelled:
    # of 10 human-pass outputs the judge passes 9 (sensitivity 0.9),
    # of 10 human-fail outputs the judge passes 3 (specificity 0.7).
    run = make_run("r_big", {f"c{i:03d}": (1 if i < 90 else 0, 1) for i in range(100)}, judged=True)
    judge_pass_human_pass = [f"c{i:03d}" for i in range(9)]
    judge_fail_human_pass = ["c090"]
    judge_pass_human_fail = [f"c{i:03d}" for i in range(9, 12)]
    judge_fail_human_fail = [f"c{i:03d}" for i in range(91, 98)]
    labels = {(c, 0): True for c in judge_pass_human_pass + judge_fail_human_pass}
    labels |= {(c, 0): False for c in judge_pass_human_fail + judge_fail_human_fail}

    report = calibrate(run, labels)
    assert report["confusion"] == {"tp": 9, "fp": 3, "fn": 1, "tn": 7}
    assert report["sample_pass_rate"] == pytest.approx(0.6)
    assert report["observed_pass_rate"] == pytest.approx(0.9)
    # (0.9 + 0.7 - 1) / (0.9 + 0.7 - 1) = 1.0: a judge with these error rates
    # reporting 90% is what a 100% true pass rate looks like.
    assert report["corrected_pass_rate"] == pytest.approx(1.0)
    assert report["corrected_pass_rate"] != pytest.approx(report["sample_pass_rate"])


def test_labelled_outputs_from_one_case_are_resampled_together():
    # 10 cases x 4 trials, all labelled. Within a case every output gets the
    # same verdicts, so there are 10 units of evidence, not 40.
    run = make_run("r_c", {f"c{i}": (4 if i < 6 else 0, 4) for i in range(10)}, judged=True)
    human = {"c0", "c1", "c2", "c3", "c4", "c6"}
    labels = {(c["id"], t): c["id"] in human for c in run["cases"] for t in range(4)}
    clustered = calibrate(run, labels)["kappa_ci"]

    spread = make_run("r_s", {f"c{i:02d}": (1 if i < 24 else 0, 1) for i in range(40)}, judged=True)
    human_spread = {f"c{i:02d}" for i in range(20)} | {f"c{i:02d}" for i in range(24, 28)}
    independent = calibrate(
        spread, {(c["id"], 0): c["id"] in human_spread for c in spread["cases"]}
    )["kappa_ci"]
    # Same confusion matrix (20, 4, 4, 12) either way, but the clustered data is less certain.
    assert (clustered[1] - clustered[0]) > 1.3 * (independent[1] - independent[0])
