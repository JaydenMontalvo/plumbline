import asyncio

import pytest

from plumbline.graders import JUDGE_SYSTEM, JudgeError, grade, parse_verdict
from plumbline.suite import Case, SuiteError

CASE = Case(id="c1", vars={"topic": "refunds"}, expected="Refund")


def run(spec, output, judge=None, case=CASE):
    return asyncio.run(grade(case, "the prompt", output, spec, judge))


class TestDeterministic:
    def test_exact_ignores_case_and_surrounding_space_by_default(self):
        assert run({"type": "exact"}, "  refund\n")["passed"]
        assert not run({"type": "exact", "ignore_case": False}, "refund")["passed"]

    def test_contains_requires_all_values_unless_mode_is_any(self):
        spec = {"type": "contains", "value": ["refund", "apology"]}
        result = run(spec, "Here is your refund.")
        assert not result["passed"]
        assert result["reason"] == "missing 'apology'"
        assert run({**spec, "mode": "any"}, "Here is your refund.")["passed"]

    def test_contains_falls_back_to_the_expected_answer(self):
        assert run({"type": "contains"}, "We issued a REFUND today")["passed"]

    def test_regex_reports_what_matched(self):
        result = run({"type": "regex", "pattern": r"#\d{4}"}, "Ticket #1234 closed")
        assert result["passed"]
        assert result["reason"] == "matched '#1234'"

    def test_json_accepts_fenced_output_and_checks_fields(self):
        spec = {"type": "json", "required": ["label"], "equals": {"label": "refund"}}
        assert run(spec, '```json\n{"label": "refund", "confidence": 0.9}\n```')["passed"]
        assert "wrong values" in run(spec, '{"label": "billing"}')["reason"]
        assert "missing keys: label" in run(spec, '{"other": 1}')["reason"]
        assert "not valid JSON" in run(spec, "label: refund")["reason"]

    def test_json_equals_can_refer_to_the_case_expected_answer(self):
        spec = {"type": "json", "equals": {"label": "{{expected}}", "topic": "{{topic}}"}}
        assert run(spec, '{"label": "Refund", "topic": "refunds"}')["passed"]
        assert not run(spec, '{"label": "Billing", "topic": "refunds"}')["passed"]

    def test_custom_name_is_used_in_the_grade(self):
        assert run({"type": "exact", "name": "label-match"}, "refund")["grader"] == "label-match"

    def test_misconfigured_graders_are_suite_errors(self):
        bare = Case(id="c2", vars={})
        with pytest.raises(SuiteError, match="needs a value"):
            run({"type": "exact"}, "x", case=bare)
        with pytest.raises(SuiteError, match="bad regex"):
            run({"type": "regex", "pattern": "("}, "x")
        with pytest.raises(SuiteError, match="unknown grader type"):
            run({"type": "vibes"}, "x")


class TestRubric:
    def test_sends_rubric_input_expected_and_output_to_the_judge(self):
        seen = {}

        async def judge(system, prompt):
            seen["system"], seen["prompt"] = system, prompt
            return '{"reasoning": "It mentions refunds.", "verdict": "pass"}'

        spec = {"type": "rubric", "rubric": "Must address {{topic}} and say {{expected}}."}
        result = run(spec, "You get a refund.", judge)
        assert result == {
            "grader": "rubric", "type": "rubric", "passed": True, "score": 1.0,
            "reason": "It mentions refunds.",
        }  # fmt: skip
        assert seen["system"] == JUDGE_SYSTEM
        assert "Must address refunds and say Refund." in seen["prompt"]
        assert "<output>\nYou get a refund.\n</output>" in seen["prompt"]
        assert "<expected>\nRefund\n</expected>" in seen["prompt"]

    @pytest.mark.parametrize(
        "reply",
        [
            '{"reasoning": "ok", "verdict": "fail"}',
            '```json\n{"reasoning": "ok", "verdict": "FAIL"}\n```',
            'Here is my grade:\n{"reasoning": "ok", "verdict": "fail"}',
        ],
    )
    def test_verdict_parsing_tolerates_fences_and_preamble(self, reply):
        assert parse_verdict(reply) == (False, "ok")

    @pytest.mark.parametrize("reply", ["pass", '{"verdict": "maybe"}', '{"verdict": pass}'])
    def test_unusable_judge_replies_are_errors_not_failures(self, reply):
        with pytest.raises(JudgeError):
            parse_verdict(reply)
