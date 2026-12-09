"""Summarize the controlled evaluation (runs/eval_<setup>_r<repeat>/).

    python summarize_eval.py
    python summarize_eval.py --all-runs    # use every finished run, not only complete sets

By default it compares setups only on (task, repeat) pairs that every setup has finished, so
a half-finished evaluation still gives a fair comparison. Writes runs/eval_summary.md and
runs/eval_summary.json as well as printing the tables.

Cost is estimated from the logged tokens with cost_report.py: the frontier model at the
config.yaml price, the cheap model at 1/5, 1/10 and 1/20 of it, without caching and with a
90% discount on the part of each prompt a provider could cache.
"""

from __future__ import annotations

import argparse
import json
import re
import statistics as st
from pathlib import Path

import yaml

import cost_report

ROOT = Path(__file__).resolve().parent
ORDER = ["frontier", "industry", "orch", "v7", "delegate"]
LABEL = {"frontier": "Frontier alone", "industry": "Industry-style", "orch": "Frontier + orchestrator",
         "v7": "ScoRe v7", "delegate": "ScoRe delegate-only"}
RATIOS = [5, 10, 20]


def load(runs: Path) -> dict[tuple[str, int, str], tuple[dict, Path]]:
    out = {}
    for d in sorted(runs.glob("eval_*_r*")):
        m = re.fullmatch(r"eval_(\w+?)_r(\d+)", d.name)
        if not m or not (d / "results.jsonl").exists():
            continue
        latest = {}
        for line in (d / "results.jsonl").read_text(encoding="utf-8").splitlines():
            if line.strip():
                r = json.loads(line)
                latest[r["task_id"]] = r
        for task, r in latest.items():
            if r.get("end_reason") != "error" and not r.get("eval_error") and (d / f"{task}.json").exists():
                out[(m.group(1), int(m.group(2)), task)] = (r, d / f"{task}.json")
    return out


def mean_sd(xs: list[float]) -> str:
    if not xs:
        return "-"
    m = st.mean(xs)
    return f"{m:,.0f} ± {st.stdev(xs):,.0f}" if len(xs) > 1 else f"{m:,.0f}"


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--runs", default=str(ROOT / "runs"))
    ap.add_argument("--all-runs", action="store_true")
    a = ap.parse_args()
    runs = Path(a.runs)
    data = load(runs)
    setups = [s for s in ORDER if any(k[0] == s for k in data)]
    if not setups:
        raise SystemExit("No finished evaluation runs found (runs/eval_*_r*/).")
    pairs = sorted({(rep, t) for (_, rep, t) in data})
    if not a.all_runs:
        pairs = [p for p in pairs if all((s, *p) in data for s in setups)]
    if not pairs:
        raise SystemExit("No (task, repeat) pair is finished by every setup yet. Use --all-runs to see partial results.")

    cfg = yaml.safe_load((ROOT / "config.yaml").read_text(encoding="utf-8"))
    base_price = cost_report.prices(cfg)

    def price_at(r):
        p = dict(base_price)
        p["cheap"] = {k: v / r for k, v in base_price["frontier"].items()}
        return p

    rows, per_task = [], {}
    for s in setups:
        recs = [data[(s, *p)] for p in pairs if (s, *p) in data]
        res = [r for r, _ in recs]
        grade = [r.get("pass_percentage") or 0 for r in res]
        ftok = [(r.get("frontier_prompt_tokens") or 0) + (r.get("frontier_completion_tokens") or 0) for r in res]
        ctok = [(r.get("cheap_prompt_tokens") or 0) + (r.get("cheap_completion_tokens") or 0) for r in res]
        costs = {}
        for ratio in RATIOS:
            vals = [cost_report.cost_of(p.parent, p, price_at(ratio)) for _, p in recs]
            costs[ratio] = (st.mean(v["frontier"][0] + v["cheap"][0] for v in vals),
                            st.mean(v["frontier"][2] + v["cheap"][2] for v in vals))
        rows.append({
            "setup": s, "label": LABEL.get(s, s), "runs": len(res),
            "grade_mean": st.mean(grade), "grade_sd": st.stdev(grade) if len(grade) > 1 else 0.0,
            "full_pass_rate": sum(g >= 100 for g in grade) / len(grade),
            "frontier_tokens": ftok, "cheap_tokens": ctok,
            "steps_mean": st.mean(r.get("env_steps") or 0 for r in res),
            "frontier_calls_mean": st.mean(r.get("frontier_calls") or 0 for r in res),
            "cheap_steps_share": (st.mean((r.get("steps_by_actor") or {}).get("executor", 0) / max(1, r.get("env_steps") or 1) for r in res)),
            "cost": costs,
        })
        for (rep, t) in pairs:
            if (s, rep, t) in data:
                per_task.setdefault(t, {}).setdefault(s, []).append(data[(s, rep, t)][0].get("pass_percentage") or 0)

    ref = next((r for r in rows if r["setup"] == "frontier"), None)
    lines = [f"# Evaluation summary", "",
             f"{len(pairs)} (task, repeat) pairs, {len({t for _, t in pairs})} tasks"
             + ("" if a.all_runs else ", only pairs finished by every setup") + ".", "",
             "| Setup | Runs | Grade (mean ± sd) | All checks passed | Frontier tokens | vs frontier alone | Cheap tokens | Steps | Frontier calls | Steps by executor |",
             "|---|---|---|---|---|---|---|---|---|---|"]
    for r in rows:
        vs = "-" if not ref or r is ref else f"{(st.mean(r['frontier_tokens']) / st.mean(ref['frontier_tokens']) - 1) * 100:+.0f}%"
        lines.append(f"| {r['label']} | {r['runs']} | {r['grade_mean']:.1f}% ± {r['grade_sd']:.1f} | {r['full_pass_rate']:.0%} | "
                     f"{mean_sd(r['frontier_tokens'])} | {vs} | {mean_sd(r['cheap_tokens']) if any(r['cheap_tokens']) else '-'} | "
                     f"{r['steps_mean']:.1f} | {r['frontier_calls_mean']:.1f} | {r['cheap_steps_share']:.0%} |")
    lines += ["", "## Estimated cost per run (US dollars)", "",
              "Cheap model priced at 1/N of the frontier model. Left: no caching. Right: 90% discount on cacheable prompt tokens.", "",
              "| Setup | " + " | ".join(f"1/{n} no cache | 1/{n} 90% cache" for n in RATIOS) + " |",
              "|---|" + "---|---|" * len(RATIOS)]
    for r in rows:
        lines.append(f"| {r['label']} | " + " | ".join(f"{r['cost'][n][0]:.4f} | {r['cost'][n][1]:.4f}" for n in RATIOS) + " |")
    lines += ["", "## Grade per task (mean over repeats)", "",
              "| Task | " + " | ".join(LABEL.get(s, s) for s in setups) + " |", "|---|" + "---|" * len(setups)]
    for t in sorted(per_task):
        lines.append(f"| {t} | " + " | ".join(f"{st.mean(per_task[t][s]):.0f}%" if s in per_task[t] else "-" for s in setups) + " |")
    text = "\n".join(lines) + "\n"
    print(text)
    (runs / "eval_summary.md").write_text(text, encoding="utf-8")
    (runs / "eval_summary.json").write_text(json.dumps({"pairs": pairs, "setups": rows}, indent=1, default=str), encoding="utf-8")
    print(f"Wrote {runs / 'eval_summary.md'} and eval_summary.json")


if __name__ == "__main__":
    main()
