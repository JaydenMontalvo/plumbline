"""Plain-text and Markdown rendering of results, for terminals and pull requests."""

from __future__ import annotations

from typing import Any

_VERDICT_WORD = {
    "regressed": "Regressed",
    "improved": "Improved",
    "no_change": "No change",
    "inconclusive": "Inconclusive",
}


def pct(value: float, digits: int = 1) -> str:
    return f"{value * 100:.{digits}f}%"


def points(value: float, signed: bool = True) -> str:
    scaled = round(value * 100, 1) + 0.0  # adding 0.0 turns -0.0 into 0.0
    return f"{scaled:+.1f}" if signed else f"{scaled:.1f}"


def p_text(p: float) -> str:
    return "p < 0.001" if p < 0.001 else f"p = {p:.3f}"


def run_line(run: dict[str, Any]) -> str:
    s = run["summary"]
    parts = [
        f"{pct(s['pass_rate'])} pass (95% CI {pct(s['ci'][0])} to {pct(s['ci'][1])})",
        f"{s['n_cases']} cases x {run['trials']} trials",
        f"reliability {pct(s['reliability'])}",
        f"{s['flaky_cases']} flaky",
    ]
    if s["errors"]:
        parts.append(f"{s['errors']} errored")
    return ", ".join(parts)


def verdict_sentence(cmp: dict[str, Any]) -> str:
    if not cmp["comparable"]:
        return "Not comparable: the two runs share no cases."
    lo, hi = cmp["ci"]
    interval = f"95% CI {points(lo)} to {points(hi)}"
    word = _VERDICT_WORD[cmp["verdict"]]
    margin = points(cmp["margin"], signed=False)
    if cmp["verdict"] == "regressed":
        return (
            f"{word}: pass rate fell {points(-cmp['delta'], signed=False)} points "
            f"({interval}), {p_text(cmp['p_value'])}."
        )
    if cmp["verdict"] == "improved":
        return (
            f"{word}: pass rate rose {points(cmp['delta'], signed=False)} points "
            f"({interval}), {p_text(cmp['p_value'])}."
        )
    if cmp["verdict"] == "no_change":
        return f"{word}: the difference is within ±{margin} points ({interval})."
    sentence = f"{word}: the difference is {points(cmp['delta'])} points but the {interval} "
    sentence += f"is too wide to rule a ±{margin}-point change in or out."
    if cmp["needed_cases"]:
        sentence += (
            f" Detecting a change of that size would take about {cmp['needed_cases']} paired cases."
        )
    return sentence


def compare_text(cmp: dict[str, Any], limit: int = 10) -> str:
    base, cand = cmp["baseline"], cmp["candidate"]
    lines = [
        f"baseline   {base['id']}  {base['variant']['name']} ({base['variant']['model']})",
        f"candidate  {cand['id']}  {cand['variant']['name']} ({cand['variant']['model']})",
        "",
    ]
    lines += [f"warning: {w}" for w in cmp["warnings"]]
    if cmp["warnings"]:
        lines.append("")
    lines.append(verdict_sentence(cmp))
    if not cmp["comparable"]:
        return "\n".join(lines)
    c = cmp["counts"]
    lines.append(
        f"{c['regressed']} regressed, {c['improved']} improved, {c['unchanged']} unchanged "
        f"of {cmp['n_paired']} paired cases."
    )
    changed = [row for row in cmp["cases"] if row["status"] != "unchanged"]
    if changed:
        width = max(len(row["id"]) for row in changed[:limit])
        lines.append("")
        for row in changed[:limit]:
            b, k = row["baseline"], row["candidate"]
            lines.append(
                f"  {row['status']:<9}  {row['id']:<{width}}  "
                f"{b['passes']}/{b['trials']} -> {k['passes']}/{k['trials']}"
            )
        if len(changed) > limit:
            lines.append(f"  ... and {len(changed) - limit} more")
    return "\n".join(lines)


def compare_markdown(cmp: dict[str, Any], limit: int = 15) -> str:
    base, cand = cmp["baseline"], cmp["candidate"]
    out = [f"### plumbline: {_VERDICT_WORD[cmp['verdict']].lower()}", "", verdict_sentence(cmp), ""]
    out += [f"> **Warning:** {w}" for w in cmp["warnings"]]
    if cmp["warnings"]:
        out.append("")
    out += [
        "| | Baseline | Candidate |",
        "|---|---|---|",
        f"| Run | `{base['id']}` | `{cand['id']}` |",
        f"| Variant | {base['variant']['name']} | {cand['variant']['name']} |",
        f"| Model | {base['variant']['model']} | {cand['variant']['model']} |",
    ]
    for metric in cmp.get("metrics", []):
        before, after = _metric(metric, "baseline"), _metric(metric, "candidate")
        out.append(f"| {metric['label']} | {before} | {after} |")
    changed = [row for row in cmp["cases"] if row["status"] != "unchanged"]
    if changed:
        out += ["", "| Case | Baseline | Candidate | Status |", "|---|---|---|---|"]
        for row in changed[:limit]:
            b, k = row["baseline"], row["candidate"]
            out.append(
                f"| `{row['id']}` | {b['passes']}/{b['trials']} | "
                f"{k['passes']}/{k['trials']} | {row['status']} |"
            )
        if len(changed) > limit:
            out.append(f"| ... {len(changed) - limit} more | | | |")
    return "\n".join(out) + "\n"


def _metric(metric: dict[str, Any], side: str) -> str:
    value = metric[side]
    if metric["unit"] == "ratio":
        return pct(value)
    if metric["unit"] == "ms":
        return f"{value:,.0f} ms"
    if metric["unit"] == "usd":
        return f"${value:.4f}"
    return f"{value:g}"


def _kappa_interval(ci: list[float] | None) -> str:
    return f" (95% CI {ci[0]:.2f} to {ci[1]:.2f})" if ci else ""


def calibration_text(report: dict[str, Any]) -> str:
    m = report["confusion"]
    lines = [
        f"judge {report['judge']['model']} against {report['n']} human labels",
        "",
        "                 human pass   human fail",
        f"  judge pass     {m['tp']:>10}   {m['fp']:>10}",
        f"  judge fail     {m['fn']:>10}   {m['tn']:>10}",
        "",
        f"agreement    {pct(report['agreement'])}",
        f"kappa        {report['kappa']:.2f}" + _kappa_interval(report["kappa_ci"]),
        f"false pass   {pct(report['false_pass_rate'])}  (judge passes an output a person failed)",
        f"false fail   {pct(report['false_fail_rate'])}  (judge fails an output a person passed)",
        "",
    ]
    if report["corrected_pass_rate"] is None:
        lines.append(
            "The judge is no better than chance on these labels, so its pass rates "
            "cannot be corrected. Fix the rubric or change the judge."
        )
    else:
        sentence = (
            f"Across all {report['n_judged']} judged outputs in the run the judge reports "
            f"{pct(report['observed_pass_rate'])}. Corrected for its error rates the "
            f"estimate is {pct(report['corrected_pass_rate'])}"
        )
        if report["corrected_ci"]:
            lo, hi = report["corrected_ci"]
            sentence += f" (95% CI {pct(lo)} to {pct(hi)})"
        lines.append(sentence + ".")
    return "\n".join(lines)
