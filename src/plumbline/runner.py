"""Run a suite variant: every case, several times, graded, summarised."""

from __future__ import annotations

import asyncio
from collections.abc import Callable
from dataclasses import asdict
from typing import Any

from . import stats
from .graders import grade
from .providers import Completion, Provider, ProviderError, get_provider
from .store import Store, cache_key, git_info, new_run_id, utc_now_iso
from .suite import Case, Suite, Variant, render

SCHEMA_VERSION = 1
Progress = Callable[[int, int], None]


async def run_suite(
    suite: Suite,
    variant: Variant,
    *,
    store: Store,
    trials: int | None = None,
    use_cache: bool = True,
    provider: Provider | None = None,
    judge_provider: Provider | None = None,
    progress: Progress | None = None,
) -> dict[str, Any]:
    trials = trials or suite.trials
    provider = provider or get_provider(variant.provider)
    if suite.uses_judge and judge_provider is None:
        judge_provider = get_provider(suite.judge.provider)
    limit = asyncio.Semaphore(suite.concurrency)
    in_flight: dict[str, asyncio.Future[Completion]] = {}
    done = 0
    total = len(suite.cases) * trials

    async def complete(
        who: Provider, system: str | None, prompt: str, model: str, params: dict, trial: int
    ) -> Completion:
        key = cache_key(who.name, model, system, prompt, params, trial)
        if use_cache and (hit := store.cache_get(key)) is not None:
            return Completion(**hit)
        # Identical requests that are already running share one call. Without
        # this, two trials with the same output would each ask the judge and
        # could get different verdicts for the same text within one run.
        if key in in_flight:
            return await in_flight[key]
        future = in_flight[key] = asyncio.get_running_loop().create_future()
        try:
            async with limit:
                result = await who.complete(
                    system=system, prompt=prompt, model=model, params=params, trial=trial
                )
        except BaseException as exc:
            future.set_exception(exc)
            future.exception()  # mark as retrieved; waiters, if any, still get it
            raise
        finally:
            del in_flight[key]
        store.cache_put(key, asdict(result))
        future.set_result(result)
        return result

    async def judge_call(system: str, prompt: str) -> str:
        # The judge is asked once per distinct (rubric, output) pair. Its own
        # run-to-run noise is measured by `plumb calibrate`, not hidden here.
        reply = await complete(
            judge_provider, system, prompt, suite.judge.model, suite.judge.params, 0
        )
        return reply.text

    async def one_trial(case: Case, trial: int) -> dict[str, Any]:
        nonlocal done
        prompt = render(variant.prompt, case.vars)
        record: dict[str, Any] = {
            "output": "", "passed": False, "score": 0.0, "grades": [], "latency_ms": 0.0,
            "tokens_in": None, "tokens_out": None, "cost_usd": None, "error": None,
        }  # fmt: skip
        try:
            reply = await complete(
                provider, variant.system, prompt, variant.model, variant.params, trial
            )
            record.update(
                output=reply.text, latency_ms=round(reply.latency_ms, 1),
                tokens_in=reply.tokens_in, tokens_out=reply.tokens_out, cost_usd=reply.cost_usd,
            )  # fmt: skip
        except ProviderError as exc:
            record["error"] = str(exc)
        else:
            # Code-graded checks run first and cannot fail to produce a grade.
            # If the judge then errors, a trial that a code check already
            # failed is still a failed trial; only a trial whose outcome
            # depended on the missing judge verdict becomes an error.
            graded: dict[int, dict[str, Any]] = {}
            judge_error = None
            ordered = sorted(enumerate(case.graders), key=lambda item: item[1]["type"] == "rubric")
            for index, spec in ordered:
                try:
                    graded[index] = await grade(case, prompt, reply.text, spec, judge_call)
                except ProviderError as exc:
                    judge_error = str(exc)
                    break
            grades = [graded[i] for i in sorted(graded)]
            record["grades"] = grades
            if judge_error is None or any(not g["passed"] for g in grades):
                record["passed"] = judge_error is None and all(g["passed"] for g in grades)
                record["score"] = sum(g["score"] for g in grades) / len(case.graders)
            else:
                record["error"] = judge_error
        done += 1
        if progress:
            progress(done, total)
        return record

    async def one_case(case: Case) -> dict[str, Any]:
        results = await asyncio.gather(*(one_trial(case, t) for t in range(trials)))
        return case_record(case, list(results))

    cases = list(await asyncio.gather(*(one_case(c) for c in suite.cases)))
    return {
        "schema": SCHEMA_VERSION,
        "id": new_run_id(),
        "suite": suite.name,
        "created_at": utc_now_iso(),
        "git": git_info(suite.path.parent),
        "variant": {
            "name": variant.name,
            "provider": variant.provider,
            "model": variant.model,
            "prompt_hash": variant.prompt_hash,
            "params": variant.params,
        },  # fmt: skip
        "judge": (
            {
                "provider": suite.judge.provider,
                "model": suite.judge.model,
                "rubric_hash": suite.rubric_hash,
            }  # fmt: skip
            if suite.uses_judge
            else None
        ),
        "dataset_hash": suite.dataset_hash,
        "trials": trials,
        "cases": cases,
        "summary": summarize(cases, trials),
    }


def case_record(case: Case, trials: list[dict[str, Any]]) -> dict[str, Any]:
    valid = [t for t in trials if t["error"] is None]
    passes = sum(t["passed"] for t in valid)
    return {
        "id": case.id,
        "vars": case.vars,
        "expected": case.expected,
        "tags": list(case.tags),
        "trials": trials,
        "passes": passes,
        "pass_rate": passes / len(valid) if valid else 0.0,
        "flaky": 0 < passes < len(valid),
    }


def valid_trials(case: dict[str, Any]) -> int:
    return sum(t["error"] is None for t in case["trials"])


def summarize(cases: list[dict[str, Any]], trials: int) -> dict[str, Any]:
    scored = [c for c in cases if valid_trials(c) > 0]
    passes = [c["passes"] for c in scored]
    counts = [valid_trials(c) for c in scored]
    ok = [t for c in cases for t in c["trials"] if t["error"] is None]
    costs = [t["cost_usd"] for t in ok if t["cost_usd"] is not None]
    lo, hi = stats.pass_rate_interval(passes, counts)
    return {
        "n_cases": len(scored),
        "pass_rate": sum(p / n for p, n in zip(passes, counts, strict=True)) / len(scored)
        if scored
        else 0.0,
        "ci": [lo, hi],
        "reliability": stats.reliability(passes, counts),
        "flaky_cases": sum(c["flaky"] for c in cases),
        "errors": sum(t["error"] is not None for c in cases for t in c["trials"]),
        "mean_latency_ms": round(sum(t["latency_ms"] for t in ok) / len(ok), 1) if ok else 0.0,
        "cost_usd": round(sum(costs), 6) if costs else None,
    }
