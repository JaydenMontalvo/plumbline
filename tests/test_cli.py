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
