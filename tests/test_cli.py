import json
import textwrap

import pytest

from plumbline import cli

SUITE = """\
name: labels
trials: 3
variants:
  - name: good
    provider: mock
    model: fake-1
    prompt: "{{text}}"
    params: {replies: [refund]}
  - name: bad
    provider: mock
    model: fake-1
    prompt: "{{text}}"
    params: {replies: [billing]}
defaults:
  graders:
    - type: exact
cases:
"""


@pytest.fixture
def project(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    cases = "".join(
        f"  - id: case-{i:02d}\n    vars: {{text: 'ticket {i}'}}\n    expected: refund\n"
        for i in range(25)
    )
    (tmp_path / "suite.yaml").write_text(textwrap.dedent(SUITE) + cases, encoding="utf-8")
    return tmp_path


def plumb(*argv):
    return cli.main(list(argv))


def test_run_compare_gate_end_to_end(project, capsys):
    assert plumb("run", "suite.yaml", "--variant", "good") == cli.EXIT_OK
    out = capsys.readouterr().out
    assert "labels / good (fake-1)" in out
    assert "100.0% pass" in out and "25 cases x 3 trials" in out

    assert plumb("run", "suite.yaml", "--variant", "bad") == cli.EXIT_OK
    capsys.readouterr()

    assert plumb("compare") == cli.EXIT_GATE_FAILED
    out = capsys.readouterr().out
    assert "Regressed: pass rate fell 100.0 points" in out
    assert "25 regressed, 0 improved, 0 unchanged of 25 paired cases." in out
    assert "regressed  case-00  3/3 -> 0/3" in out

    assert plumb("compare", "--fail-on", "never") == cli.EXIT_OK
    assert plumb("compare", "latest", "latest~1") == cli.EXIT_OK
    assert "Improved: pass rate rose 100.0 points" in capsys.readouterr().out


def test_compare_output_formats(project, capsys):
    plumb("run", "suite.yaml", "--variant", "good")
    plumb("run", "suite.yaml", "--variant", "bad")
    capsys.readouterr()

    plumb("compare", "--json")
    payload = json.loads(capsys.readouterr().out)
    assert payload["verdict"] == "regressed" and payload["n_paired"] == 25

    plumb("compare", "--markdown")
    markdown = capsys.readouterr().out
    assert markdown.startswith("### plumbline: regressed\n")
    assert "| Pass rate | 100.0% | 0.0% |" in markdown
    assert "| ... 10 more | | | |" in markdown


def test_list_shows_runs_or_a_hint(project, capsys):
    assert plumb("list") == cli.EXIT_OK
    assert "plumb run suite.yaml" in capsys.readouterr().out
    plumb("run", "suite.yaml", "--variant", "good")
    capsys.readouterr()
    plumb("list")
    assert "labels" in capsys.readouterr().out


def test_trials_override_and_single_trial_interval(project, capsys):
    plumb("run", "suite.yaml", "--variant", "good", "--trials", "1")
    assert "25 cases x 1 trials" in capsys.readouterr().out


def test_errors_are_one_line_messages_with_exit_code_2(project, capsys):
    assert plumb("run", "missing.yaml") == cli.EXIT_USAGE
    assert capsys.readouterr().err.strip() == "plumb: missing.yaml: file not found"
    assert plumb("run", "suite.yaml") == cli.EXIT_USAGE
    assert "pick one of: good, bad" in capsys.readouterr().err
    assert plumb("compare") == cli.EXIT_USAGE
    assert "only 0 run(s) stored" in capsys.readouterr().err
    plumb("run", "suite.yaml", "--variant", "good")
    assert plumb("labels") == cli.EXIT_USAGE
    assert "no model-graded checks" in capsys.readouterr().err
    with pytest.raises(SystemExit):
        plumb("run", "suite.yaml", "--variant", "good", "--trials", "0")
    assert "must be at least 1" in capsys.readouterr().err


class TestGateExitCode:
    def result(self, **overrides):
        return {"comparable": True, "coverage": 1.0, "verdict": "no_change", **overrides}

    def test_default_policy_fails_only_on_regression(self):
        assert cli.gate_exit_code(self.result(verdict="regressed"), "regressed") == 1
        assert cli.gate_exit_code(self.result(verdict="inconclusive"), "regressed") == 0
        assert cli.gate_exit_code(self.result(verdict="improved"), "regressed") == 0

    def test_strict_policy_also_fails_when_undecided(self):
        assert cli.gate_exit_code(self.result(verdict="inconclusive"), "inconclusive") == 1
        assert cli.gate_exit_code(self.result(verdict="no_change"), "inconclusive") == 0

    def test_a_candidate_that_cannot_be_compared_fails_the_gate(self):
        assert cli.gate_exit_code(self.result(comparable=False, coverage=0.0), "regressed") == 1
        assert (
            cli.gate_exit_code(self.result(coverage=0.7, verdict="inconclusive"), "regressed") == 1
        )

    def test_never_always_passes(self):
        assert cli.gate_exit_code(self.result(comparable=False, coverage=0.0), "never") == 0


JUDGED_SUITE = """\
name: judged
variants:
  - name: only
    provider: mock
    model: fake-1
    prompt: "{{text}}"
    params: {replies: [fine]}
judge:
  provider: mock
  model: judge-1
  params:
    replies:
      - '{"reasoning": "ok", "verdict": "pass"}'
      - '{"reasoning": "no", "verdict": "fail"}'
defaults:
  graders:
    - type: rubric
      rubric: "Is the reply to {{text}} acceptable?"
cases:
"""


def test_labels_then_calibrate_round_trip(tmp_path, monkeypatch, capsys):
    monkeypatch.chdir(tmp_path)
    cases = "".join(f"  - id: c{i:02d}\n    vars: {{text: 'ticket {i}'}}\n" for i in range(30))
    (tmp_path / "suite.yaml").write_text(JUDGED_SUITE + cases, encoding="utf-8")
    assert plumb("run", "suite.yaml") == cli.EXIT_OK
    assert plumb("labels", "-n", "24") == cli.EXIT_OK
    assert "plumb calibrate labels.csv" in capsys.readouterr().out

    # A second export must not silently destroy a sheet someone has filled in.
    assert plumb("labels") == cli.EXIT_USAGE
    assert "already exists; pass --force" in capsys.readouterr().err

    sheet = (tmp_path / "labels.csv").read_text(encoding="utf-8")
    filled = sheet.replace(",\n", ",pass\n", 14).replace(",\n", ",fail\n")
    (tmp_path / "labels.csv").write_text(filled, encoding="utf-8")

    # No --run needed: the sheet names its run.
    assert plumb("calibrate", "labels.csv") == cli.EXIT_OK
    out = capsys.readouterr().out
    assert "judge judge-1 against 24 human labels" in out
    assert "Across all 30 judged outputs in the run the judge reports" in out
    assert (tmp_path / ".plumbline" / "calibration.json").is_file()

    (tmp_path / "labels.csv").write_bytes(
        "case_id,trial,human_pass\nc00,0,pass\xff\n".encode("latin-1")
    )
    assert plumb("calibrate", "labels.csv") == cli.EXIT_USAGE
    assert "not UTF-8 text" in capsys.readouterr().err
