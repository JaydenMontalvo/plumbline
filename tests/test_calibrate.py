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
    assert set(rows[0]) == {"case_id", "trial", "input", "expected", "output", "human_pass"}
    assert all(row["human_pass"] == "" for row in rows)
    assert all(row["input"] == f"q: {row['case_id']}" for row in rows)
    assert "looks right" not in sheet and "judge" not in sheet
    assert sheet == label_sheet(run, n=8, seed=3)
    assert sheet != label_sheet(run, n=8, seed=4)


def test_sheet_requires_a_judged_run():
    with pytest.raises(CalibrationError, match="no model-graded checks"):
        label_sheet(make_run("r_plain", {"a": (1, 1)}))


def test_read_labels_accepts_common_spellings_and_skips_blanks():
    text = "case_id,trial,human_pass\na,0,pass\nb,0,FAIL\nc,1,y\nd,0,\ne,0,0\n"
    assert read_labels(text) == {("a", 0): True, ("b", 0): False, ("c", 1): True, ("e", 0): False}


def test_read_labels_rejects_unclear_values_and_missing_columns():
    with pytest.raises(CalibrationError, match="line 2: human_pass must be pass or fail"):
        read_labels("case_id,trial,human_pass\na,0,maybe\n")
    with pytest.raises(CalibrationError, match="missing column"):
        read_labels("case_id,verdict\na,pass\n")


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
    # Corrected rate recovers the human pass rate on the labelled sample exactly.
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
