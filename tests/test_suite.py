import pytest

from plumbline.suite import SuiteError, load_suite, render


def test_loads_variants_cases_and_default_graders(suite):
    assert suite.name == "sentiment"
    assert [v.name for v in suite.variants] == ["v1", "v2"]
    assert [c.id for c in suite.cases] == ["loved-it", "hated-it", "mixed"]
    assert suite.cases[0].graders == ({"type": "contains"},)
    assert not suite.uses_judge


def test_variant_must_be_named_when_there_are_several(suite):
    assert suite.variant("v2").name == "v2"
    with pytest.raises(SuiteError, match="pick one of: v1, v2"):
        suite.variant(None)
    with pytest.raises(SuiteError, match="no variant named 'v9'"):
        suite.variant("v9")


def test_prompt_hash_changes_with_the_prompt_but_dataset_hash_does_not(suite):
    v1, v2 = suite.variants
    assert v1.prompt_hash != v2.prompt_hash
    assert len(suite.dataset_hash) == 12


def test_dataset_hash_changes_when_a_case_changes(write_suite, suite):
    from tests.conftest import SUITE_YAML

    edited = load_suite(write_suite(SUITE_YAML.replace("Hated it", "Despised it"), "b.yaml"))
    assert edited.dataset_hash != suite.dataset_hash


def test_render_fills_placeholders_and_rejects_unknown_names():
    assert render("Hi {{ name }}, {{name}}!", {"name": "Ada"}) == "Hi Ada, Ada!"
    with pytest.raises(SuiteError, match="{{missing}}"):
        render("{{missing}}", {})


@pytest.mark.parametrize(
    ("mutation", "message"),
    [
        (lambda s: s.replace("name: sentiment\n", ""), "missing required field 'name'"),
        (lambda s: s.replace("id: hated-it", "id: loved-it"), "duplicate case ids: loved-it"),
        (lambda s: s.replace("trials: 4", "trials: 0"), "trials must be at least 1"),
        (
            lambda s: s.replace("- type: contains", "- type: rubric\n      rubric: Is it right?"),
            "no judge is configured",
        ),
        (lambda s: s.split("defaults:")[0] + "cases: []\n", "suite has no cases"),
    ],
)
def test_invalid_suites_fail_with_a_message_naming_the_problem(write_suite, mutation, message):
    from tests.conftest import SUITE_YAML

    with pytest.raises(SuiteError, match=message):
        load_suite(write_suite(mutation(SUITE_YAML)))


def test_missing_file_is_a_suite_error(tmp_path):
    with pytest.raises(SuiteError, match="file not found"):
        load_suite(tmp_path / "nope.yaml")
