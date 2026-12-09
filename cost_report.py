"""Estimated dollar cost of runs, with and without prompt caching.

    python cost_report.py                       # every run folder that has a task log
    python cost_report.py B_frontier D_delegate # just these
    python cost_report.py --ratio 20            # what-if: the cheap model costs 1/20 of the frontier model

No API calls: it reads the token counts in runs/<name>/<task>.json and the prices in config.yaml.

Prompt caching is a billing discount: the part of a prompt that is identical to an earlier request
(from the first token onwards) is charged at a lower rate. This estimates that part per call:
  frontier / executor modes   one growing conversation, so each call can reuse the whole previous prompt
  compacting mode             the estimate logged during the run (masking and summarizing break the prefix)
  orchestrated / score modes  the prompt is rebuilt every turn, so only its fixed instructions at the top
                              (system prompt + AppWorld guide + task) can be reused; calls that continue
                              the same turn or executor window can reuse the whole previous prompt
The fixed-instruction size is estimated from the prompt templates at ~4 characters per token.
Two discounts are shown: the cached-input price in config.yaml, and a 90% discount (the most
generous current provider rate).
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent


def prices(cfg: dict) -> dict:
    m = cfg["models"]
    return {"frontier": m["planner"]["price_per_m"], "cheap": m["executor"]["price_per_m"]}


def static_prefix_tokens() -> dict:
    """Tokens at the top of each rebuilt prompt that are identical on every call of a run."""
    import re
    sys.path.insert(0, str(ROOT))
    from score import prompts as P
    const = {"guide": P.APPWORLD_GUIDE, "task_line": "x" * 300, "k_min": "2", "k_max": "8", "inv_turns": "2", "retrieval_note": ""}

    def head(tpl: str) -> int:
        m = [f for f in re.finditer(r"\{(\w+)\}", tpl) if f.group(1) not in const]
        cut = tpl[: m[0].start()] if m else tpl
        return len(re.sub(r"\{(\w+)\}", lambda f: const.get(f.group(1), ""), cut)) // 4

    return {"planner": head(P.PLANNER_PROMPT),
            "planner_delegate": head(P.PLANNER_DELEGATE_PROMPT), "executor": head(P.EXECUTOR_PROMPT),
            "solo": head(P.SOLO_PROMPT) + head(P.SOLO_TURN)}


def cached_estimates(mode: str, calls: list[dict], planner_mode: str | None) -> list[int]:
    st = static_prefix_tokens()
    out, prev = [], {}
    last = None
    for c in calls:
        p = (c.get("usage") or {}).get("prompt_tokens") or 0
        role, win, note = c["role"], c.get("window"), c.get("note") or ""
        if mode in ("frontier", "executor"):
            ca = prev.get(role, 0)
        elif mode == "compacting":
            ca = c.get("cache_prefix_est") or 0
        elif mode == "orchestrated":
            cont = last is not None and (str(last.get("note", "")).startswith("fetch") or "rejected" in str(last.get("note", ""))
                                         or not last.get("produced_code"))
            ca = prev.get(role, 0) if cont else st["solo"]
        else:   # score: same role + same window continues the conversation; a new window rebuilds it
            key = (role, win)
            if key in prev:
                ca = prev[key]
            else:
                ca = st["executor"] if role == "executor" else st["planner_delegate" if planner_mode == "delegate_only" else "planner"]
            prev[key] = p
        if mode in ("frontier", "executor", "orchestrated"):
            prev[role] = p
        out.append(min(ca, p))
        last = c
    return out


def cost_of(run_dir: Path, task_file: Path, price: dict) -> dict:
    d = json.loads(task_file.read_text(encoding="utf-8"))
    mode = d.get("mode", "")
    mode = {"frontier_only": "frontier", "executor_only": "executor"}.get(mode, mode)
    calls = d.get("calls", [])
    cached = cached_estimates(mode, calls, d.get("planner_mode"))
    tot = {"frontier": [0.0, 0.0, 0.0], "cheap": [0.0, 0.0, 0.0], "cached_tokens": 0, "prompt_tokens": 0}
    for c, ca in zip(calls, cached):
        u = c.get("usage") or {}
        p, o = u.get("prompt_tokens") or 0, u.get("completion_tokens") or 0
        tier = "frontier" if c["role"] in ("planner", "frontier") and mode != "executor" else "cheap"
        pr = price[tier]
        no_cache = (p * pr["input"] + o * pr["output"]) / 1e6
        with_cfg = ((p - ca) * pr["input"] + ca * pr.get("cached_input", pr["input"]) + o * pr["output"]) / 1e6
        with_90 = ((p - ca) * pr["input"] + ca * pr["input"] * 0.1 + o * pr["output"]) / 1e6
        for i, v in enumerate((no_cache, with_cfg, with_90)):
            tot[tier][i] += v
        tot["cached_tokens"] += ca
        tot["prompt_tokens"] += p
    ev = d.get("evaluation") or {}
    return {"run": run_dir.name, "task": task_file.stem, "mode": mode, "grade": ev.get("pass_percentage", 0.0), **tot}


def main() -> None:
    cfg = yaml.safe_load((ROOT / "config.yaml").read_text(encoding="utf-8"))
    price = prices(cfg)
    args = sys.argv[1:]
    if "--ratio" in args:   # what-if: the cheap model costs 1/N of the frontier model per token
        i = args.index("--ratio")
        n = float(args[i + 1])
        del args[i:i + 2]
        price["cheap"] = {k: v / n for k, v in price["frontier"].items()}
        print(f"What-if: cheap model priced at 1/{n:g} of the frontier model.")
    names = args
    dirs = [ROOT / "runs" / n for n in names] if names else sorted(p for p in (ROOT / "runs").iterdir() if p.is_dir())
    rows = []
    for rd in dirs:
        for tf in sorted(rd.glob("*.json")):
            try:
                rows.append(cost_of(rd, tf, price))
            except Exception as e:  # noqa: BLE001
                print(f"skipped {rd.name}/{tf.name}: {e}", file=sys.stderr)
    print(f"Prices per 1M tokens: frontier {price['frontier']} | cheap {price['cheap']}")
    print("Cached = estimated share of prompt tokens a provider's prefix cache could reuse.\n")
    hdr = f"{'run':22} {'task':11} {'mode':12} {'grade':>6} {'cached':>7}  {'$ no cache':>10} {'$ cfg cache':>11} {'$ 90% cache':>11}"
    print(hdr)
    print("-" * len(hdr))
    for r in rows:
        f, c = r["frontier"], r["cheap"]
        share = r["cached_tokens"] / r["prompt_tokens"] if r["prompt_tokens"] else 0
        print(f"{r['run'][:22]:22} {r['task'][:11]:11} {r['mode'][:12]:12} {r['grade']:>5.1f}% {share:>6.0%}  "
              f"{f[0] + c[0]:>10.4f} {f[1] + c[1]:>11.4f} {f[2] + c[2]:>11.4f}")
    print("\nTotals are frontier + cheap model cost. The cheap model's price in config.yaml may be a placeholder.")
    out = ROOT / "runs" / "cost_report.json"
    out.write_text(json.dumps(rows, indent=1), encoding="utf-8")
    print(f"Details: {out}")


if __name__ == "__main__":
    main()
