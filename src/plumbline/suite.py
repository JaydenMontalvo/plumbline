"""Suite files: what to test, against what, and how to grade it."""

from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import yaml

_PLACEHOLDER = re.compile(r"\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}")


class SuiteError(ValueError):
    """A suite file is invalid. The message names the file and the field."""


@dataclass(frozen=True)
class Case:
    id: str
    vars: dict[str, Any]
    expected: str | None = None
    tags: tuple[str, ...] = ()
    graders: tuple[dict[str, Any], ...] = ()


@dataclass(frozen=True)
class Variant:
    name: str
    provider: str
    model: str
    prompt: str
    system: str | None = None
    params: dict[str, Any] = field(default_factory=dict)

    @property
    def prompt_hash(self) -> str:
        return short_hash({"system": self.system, "prompt": self.prompt})


@dataclass(frozen=True)
class Judge:
    provider: str
    model: str
    params: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class Suite:
    name: str
    trials: int
    concurrency: int
    variants: tuple[Variant, ...]
    cases: tuple[Case, ...]
    judge: Judge | None
    path: Path

    def variant(self, name: str | None) -> Variant:
        if name is None:
            if len(self.variants) == 1:
                return self.variants[0]
            names = ", ".join(v.name for v in self.variants)
            raise SuiteError(f"{self.path}: several variants defined, pick one of: {names}")
        for v in self.variants:
            if v.name == name:
                return v
        names = ", ".join(v.name for v in self.variants)
        raise SuiteError(f"{self.path}: no variant named {name!r} (have: {names})")

    @property
    def dataset_hash(self) -> str:
        return short_hash(
            [
                {"id": c.id, "vars": c.vars, "expected": c.expected, "graders": list(c.graders)}
                for c in self.cases
            ]
        )

    @property
    def uses_judge(self) -> bool:
        return any(g.get("type") == "rubric" for c in self.cases for g in c.graders)

    @property
    def rubric_hash(self) -> str | None:
        rubrics = sorted({g["rubric"] for c in self.cases for g in c.graders if "rubric" in g})
        return short_hash(rubrics) if rubrics else None


def short_hash(value: Any) -> str:
    blob = json.dumps(value, sort_keys=True, ensure_ascii=False).encode()
    return hashlib.sha256(blob).hexdigest()[:12]


def render(template: str, variables: dict[str, Any]) -> str:
    """Fill `{{name}}` placeholders. Unknown names are an error, not an empty string."""

    def replace(match: re.Match[str]) -> str:
        name = match.group(1)
        if name not in variables:
            raise SuiteError(f"template uses {{{{{name}}}}} but the case does not define it")
        return str(variables[name])

    return _PLACEHOLDER.sub(replace, template)


def load_suite(path: str | Path) -> Suite:
    path = Path(path)
    try:
        raw = yaml.safe_load(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        raise SuiteError(f"{path}: file not found") from None
    except yaml.YAMLError as exc:
        raise SuiteError(f"{path}: invalid YAML: {exc}") from None
    if not isinstance(raw, dict):
        raise SuiteError(f"{path}: expected a mapping at the top level")

    def need(mapping: dict, key: str, where: str) -> Any:
        if key not in mapping or mapping[key] in (None, ""):
            raise SuiteError(f"{path}: {where} is missing required field {key!r}")
        return mapping[key]

    variants = tuple(
        Variant(
            name=str(need(v, "name", f"variants[{i}]")),
            provider=str(need(v, "provider", f"variants[{i}]")),
            model=str(need(v, "model", f"variants[{i}]")),
            prompt=str(need(v, "prompt", f"variants[{i}]")),
            system=v.get("system"),
            params=dict(v.get("params") or {}),
        )
        for i, v in enumerate(need(raw, "variants", "suite"))
    )
    if len({v.name for v in variants}) != len(variants):
        raise SuiteError(f"{path}: variant names must be unique")

    default_graders = tuple((raw.get("defaults") or {}).get("graders") or ())
    raw_cases = list(raw.get("cases") or [])
    if "cases_file" in raw:
        extra = yaml.safe_load((path.parent / raw["cases_file"]).read_text(encoding="utf-8"))
        raw_cases.extend(extra or [])
    if not raw_cases:
        raise SuiteError(f"{path}: suite has no cases")

    cases = []
    for i, c in enumerate(raw_cases):
        graders = tuple(c.get("graders") or default_graders)
        if not graders:
            raise SuiteError(f"{path}: cases[{i}] has no graders and no defaults.graders is set")
        for g in graders:
            if "type" not in g:
                raise SuiteError(f"{path}: cases[{i}] has a grader without a type")
        cases.append(
            Case(
                id=str(need(c, "id", f"cases[{i}]")),
                vars=dict(c.get("vars") or {}),
                expected=None if c.get("expected") is None else str(c["expected"]),
                tags=tuple(str(t) for t in c.get("tags") or ()),
                graders=graders,
            )
        )
    ids = [c.id for c in cases]
    duplicates = sorted({i for i in ids if ids.count(i) > 1})
    if duplicates:
        raise SuiteError(f"{path}: duplicate case ids: {', '.join(duplicates)}")

    judge = None
    if raw.get("judge"):
        j = raw["judge"]
        judge = Judge(
            provider=str(need(j, "provider", "judge")),
            model=str(need(j, "model", "judge")),
            params=dict(j.get("params") or {}),
        )

    trials = int(raw.get("trials", 1))
    if trials < 1:
        raise SuiteError(f"{path}: trials must be at least 1")

    suite = Suite(
        name=str(need(raw, "name", "suite")),
        trials=trials,
        concurrency=max(1, int(raw.get("concurrency", 4))),
        variants=variants,
        cases=tuple(cases),
        judge=judge,
        path=path,
    )
    if suite.uses_judge and judge is None:
        raise SuiteError(f"{path}: a rubric grader is used but no judge is configured")
    return suite
