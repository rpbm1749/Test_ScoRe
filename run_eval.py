"""Run the controlled evaluation one run at a time, on one frozen code version.

Every call runs ONE run and then stops, so you decide when to start the next one:

    python run_eval.py --list                                  # what's done and what's left
    python run_eval.py                                         # run the next one on the list
    python run_eval.py --setup delegate --task 042a9fc_1 --rep 1   # run a specific one

Setups: frontier, industry, orch, v7, delegate. Repeats: 1-3. Tasks: tasks/eval8.txt.

Nothing is ever overwritten. Each repeat has its own folder, runs/eval_<setup>_r<rep>/, and a
run that already finished is refused (asking for it again just says it's done). Only a run
that crashed or was stopped halfway is run again.

Stopping: Ctrl+C at any time. The run you stopped is simply run again next time.

Common design: the first run records a fingerprint of run.py, config.yaml and score/*.py in
runs/eval_frozen.json. If any of them changes afterwards, this script refuses to run, because
runs from different code versions shouldn't be compared (--allow-code-change overrides).

Summarize any time with: python summarize_eval.py
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent
RUNS = ROOT / "runs"

# name -> run.py arguments. Everything else (models, guide, validator, pagination hint,
# limits) comes from the same config.yaml for all of them.
SETUPS = {
    "frontier": ["--mode", "frontier"],                    # frontier model alone, growing history
    "industry": ["--mode", "compacting"],                  # + old outputs shortened, history summarized past 8K
    "orch":     ["--mode", "orchestrated"],                # frontier model inside the orchestrator
    "v7":       ["--mode", "score"],                       # ScoRe: planner may act every window, dynamic k
    "delegate": ["--mode", "score", "--delegate-only"],    # ScoRe delegate-only (final design)
}
FROZEN_FILE = RUNS / "eval_frozen.json"


def fingerprint() -> tuple[str, list[str]]:
    files = [ROOT / "run.py", ROOT / "config.yaml", *sorted((ROOT / "score").glob("*.py"))]
    h = hashlib.sha256()
    for f in files:
        h.update(f.name.encode())
        h.update(f.read_bytes().replace(b"\r\n", b"\n"))   # same hash on Windows and Linux
    return h.hexdigest()[:16], [str(f.relative_to(ROOT)) for f in files]


def check_frozen(allow_change: bool) -> str:
    fp, files = fingerprint()
    if FROZEN_FILE.exists():
        saved = json.loads(FROZEN_FILE.read_text(encoding="utf-8"))
        if saved["fingerprint"] != fp and not allow_change:
            raise SystemExit(
                f"The code or config changed since this evaluation started "
                f"(frozen {saved['fingerprint']}, now {fp}).\n"
                "Undo the change, or pass --allow-code-change if you really want to mix versions.")
    else:
        RUNS.mkdir(exist_ok=True)
        FROZEN_FILE.write_text(json.dumps({"fingerprint": fp, "files": files,
                                           "started": datetime.now().isoformat(timespec="seconds")}, indent=1),
                               encoding="utf-8")
    return fp


def latest_rows(results: Path) -> dict[str, dict]:
    rows: dict[str, dict] = {}
    if results.exists():
        for line in results.read_text(encoding="utf-8").splitlines():
            if line.strip():
                r = json.loads(line)
                rows[r["task_id"]] = r
    return rows


def is_done(row: dict | None) -> bool:
    return bool(row) and row.get("end_reason") != "error" and not row.get("eval_error")


def load_tasks(path: Path) -> list[str]:
    return [l.strip() for l in path.read_text(encoding="utf-8").splitlines() if l.strip() and not l.startswith("#")]


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--list", action="store_true", help="show what's done and what's left, run nothing")
    ap.add_argument("--setup", choices=list(SETUPS), help="run this setup (with --task and --rep)")
    ap.add_argument("--task", help="task ID (with --setup and --rep)")
    ap.add_argument("--rep", type=int, help="repeat number (with --setup and --task)")
    ap.add_argument("--tasks", default="tasks/eval8.txt")
    ap.add_argument("--reps", type=int, default=3, help="number of repeats in the plan")
    ap.add_argument("--allow-code-change", action="store_true")
    args = ap.parse_args()

    tasks = load_tasks(ROOT / args.tasks)
    plan = [(rep, t, s) for rep in range(1, args.reps + 1) for t in tasks for s in SETUPS]
    status = {p: latest_rows(RUNS / f"eval_{p[2]}_r{p[0]}" / "results.jsonl").get(p[1]) for p in plan}
    todo = [p for p in plan if not is_done(status[p])]

    if args.list:
        print(f"{len(plan) - len(todo)} of {len(plan)} runs done ({len(SETUPS)} setups x {len(tasks)} tasks x {args.reps} repeats).\n")
        for p in plan:
            rep, t, s = p
            row = status[p]
            mark = (f"done   grade {row.get('pass_percentage', 0):g}%" if is_done(row)
                    else "crashed, will be redone" if row else "to do")
            print(f"  repeat {rep}  {t:<10}  {s:<9}  {mark}")
        if todo:
            rep, t, s = todo[0]
            print(f"\nNext: python run_eval.py   (repeat {rep}, {t}, {s})")
        return

    if args.setup or args.task or args.rep:
        if not (args.setup and args.task and args.rep):
            raise SystemExit("Give all three: --setup, --task and --rep.")
        target = (args.rep, args.task, args.setup)
        if target not in status:
            raise SystemExit(f"{args.task} repeat {args.rep} isn't in the plan ({args.tasks}, repeats 1-{args.reps}).")
        if is_done(status[target]):
            raise SystemExit(f"Already done: repeat {args.rep}, {args.task}, {args.setup} "
                             f"(grade {status[target].get('pass_percentage', 0):g}%). Nothing was changed.")
    else:
        if not todo:
            print("All runs are done. Next: python summarize_eval.py")
            return
        target = todo[0]

    fp = check_frozen(args.allow_code_change)
    rep, task, setup = target
    run_name = f"eval_{setup}_r{rep}"
    done_count = len(plan) - len(todo)
    print(f"Run {done_count + 1} of {len(plan)}: repeat {rep}, {task}, {setup}  -> runs/{run_name}  (code {fp})", flush=True)
    cmd = [sys.executable, "-X", "utf8", str(ROOT / "run.py"), *SETUPS[setup],
           "--run-name", run_name, "--task-ids", task, "--quiet"]
    t0 = time.time()
    try:
        rc = subprocess.call(cmd, cwd=ROOT, env={**os.environ, "PYTHONUTF8": "1"})
    except KeyboardInterrupt:
        print("\nStopped. This run will be redone next time.")
        return
    mins = (time.time() - t0) / 60
    if rc == 2:
        print("\nThe API quota is used up (run.py exited with code 2). Try again later.")
        return
    row = latest_rows(RUNS / run_name / "results.jsonl").get(task)
    if rc != 0 or not is_done(row):
        print(f"-> did not finish (exit code {rc}, {mins:.1f} min). It will be redone next time.")
        return
    f_tok = (row.get("frontier_prompt_tokens") or 0) + (row.get("frontier_completion_tokens") or 0)
    c_tok = (row.get("cheap_prompt_tokens") or 0) + (row.get("cheap_completion_tokens") or 0)
    print(f"-> grade {row.get('pass_percentage', 0):g}%, {row.get('env_steps')} steps, "
          f"frontier {f_tok:,} / cheap {c_tok:,} tokens, {mins:.1f} min")
    remaining = [p for p in todo if p != target]
    if remaining:
        r2, t2, s2 = remaining[0]
        print(f"{len(remaining)} left. Next: python run_eval.py   (repeat {r2}, {t2}, {s2})")
    else:
        print("That was the last one. Next: python summarize_eval.py")


if __name__ == "__main__":
    main()
