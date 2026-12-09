"""Turn the run logs in runs/ into animation events for the demo app (demo/index.html).

    python demo/build_data.py            # reads runs/, writes demo/data.js
    python demo/build_data.py --runs other_runs_dir

Every run folder with a results.jsonl is included. data.js is a plain script
(window.SCORE_DEMO = {...}) so index.html also works when opened straight from disk.
"""

from __future__ import annotations

import argparse
import ast
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

# Friendly names for the runs used in the presentation. Any other run folder is still
# included, under its folder name.
KNOWN = {
    "B_frontier": ("Frontier alone", "One big model, one growing conversation. No orchestrator, no executor."),
    "E_compact_2": ("Industry-style baseline", "One model, one growing conversation. Old outputs are shortened and the history is summarized past a size limit, the way common agent frameworks manage context."),
    "B_orch": ("Frontier + orchestrator", "One big model, but the orchestrator rebuilds a small, fresh prompt every turn."),
    "B_dynamic_run2": ("ScoRe v7", "Big planner + cheap executor with dynamic step budgets. The planner may also run a step every turn."),
    "D_delegate": ("ScoRe delegate-only", "The planner investigates for 2 turns, then only plans. The cheap executor does the work."),
}
FEATURED = list(KNOWN)

ROLE_PARTS = {
    "planner": ["Task", "Planner's notes", "Step log", "Variables", "API reference", "Since last turn"],
    "exec": ["Task", "Instructions", "Planner's notes", "Variables", "API reference"],
}


# --------------------------------------------------------------------------- helpers
def trim(s, n):
    s = (s or "").strip()
    return s if len(s) <= n else s[: n - 1].rstrip() + "…"


def first_line(code):
    lines = [l.strip() for l in (code or "").strip().splitlines() if l.strip()]
    for l in lines:
        if not l.startswith("#"):
            return l
    return lines[0] if lines else ""


def apps_in(code):
    found = []
    for m in re.finditer(r"apis\.(\w+)\.(\w+)", code or ""):
        app = m.group(1)
        if app not in found:
            found.append(app)
    return found


def api_calls(code):
    out = []
    for m in re.finditer(r"apis\.(\w+)\.(\w+)", code or ""):
        c = f"{m.group(1)}.{m.group(2)}"
        if c not in out:
            out.append(c)
    return out[:4]


def assigned(code):
    try:
        tree = ast.parse(code)
    except SyntaxError:
        return []
    lines = code.splitlines()
    out, seen = [], set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Assign):
            targets = node.targets
        elif isinstance(node, (ast.AugAssign, ast.AnnAssign)):
            targets = [node.target]
        elif isinstance(node, (ast.For, ast.comprehension)):
            continue
        else:
            continue
        for t in targets:
            for n in ast.walk(t):
                if isinstance(n, ast.Name) and not n.id.startswith("_") and n.id not in seen:
                    seen.add(n.id)
                    src = lines[node.lineno - 1].strip() if 0 < node.lineno <= len(lines) else ""
                    out.append((n.id, trim(src, 120)))
    return out


def field(instr, name):
    m = re.search(rf"^\s*\**\s*{name}\s*\**\s*:\s*(.*)$", instr or "", re.I | re.M)
    return m.group(1).strip() if m else ""


def headline(instr):
    for name in ("SUBGOAL", "INTENT"):
        v = field(instr, name)
        if v:
            return trim(v, 170)
    return trim(first_line(instr), 170)


def output_line(out, err):
    out = (out or "").strip()
    if err:
        lines = [l for l in out.splitlines() if l.strip()]
        return trim(lines[-1] if lines else "error", 140)
    out = out.split("[Orchestrator note:")[0].strip()
    return trim(" ".join(out.split()), 140) or "(no output)"


# --------------------------------------------------------------------------- event builder
class Builder:
    def __init__(self, mode):
        self.mode = mode
        self.ev = []
        self.f = self.c = 0
        self.fcalls = self.ccalls = 0   # model calls so far, per role
        self.steps = 0
        self.vars_seen = set()

    def tok(self, call):
        u = call.get("usage") or {}
        n = (u.get("prompt_tokens") or 0) + (u.get("completion_tokens") or 0)
        if call.get("role") in ("planner", "frontier"):
            self.f += n
            self.fcalls += 1
        else:
            self.c += n
            self.ccalls += 1

    def add(self, kind, caption, **e):
        e.update(kind=kind, caption=caption, ftok=self.f, ctok=self.c, steps=self.steps, fcalls=self.fcalls, ccalls=self.ccalls)
        self.ev.append(e)
        return e

    def step(self, s, who, window=None):
        self.steps += 1
        err = bool(s.get("error"))
        out = s.get("output") or ""
        code = s.get("code") or ""
        new = [{"name": n, "src": src, "who": who, "step": s["step"]}
               for n, src in assigned(code) if n not in self.vars_seen]
        self.vars_seen.update(v["name"] for v in new)
        apps = [a for a in apps_in(code) if a != "api_docs"] or (["api_docs"] if "api_docs" in code else [])
        final = "complete_task" in code
        name = {"planner": "The planner", "exec": "The executor", "model": "The model"}[who]
        calls = api_calls(code)
        doing = ("finishes the task" if final else
                 "reads API documentation" if apps == ["api_docs"] else
                 f"calls {', '.join(calls[:2])}" if calls else "runs some Python")
        cap = f"{name} {doing}." + (" It fails, and the error comes back as the output." if err else "")
        if not err and new:
            cap += f" New in memory: {', '.join(v['name'] for v in new[:3])}{'…' if len(new) > 3 else ''}."
        self.add("step", cap, who=who, window=window, n=s["step"], apps=apps, calls=calls, err=err, final=final,
                 line=trim(first_line(code), 90), result=output_line(out, err),
                 code=trim(code, 1400), output=trim(out, 1400), vars=new)
        if "Orchestrator note" in out:
            self.add("pagehint", "This call returned one full page of results, so there are probably more. "
                     "The orchestrator attaches a note: loop over page_index to get the rest.",
                     who=who, window=window, apps=apps)


def build_single(d, b):
    """Frontier alone: no orchestrator. Every call resends the whole conversation."""
    steps = list(d["steps"])
    who = "model"
    for i, call in enumerate(d["calls"]):
        p = (call.get("usage") or {}).get("prompt_tokens") or 0
        if call.get("note") == "compaction":
            b.tok(call)
            b.add("compact", f"The prompt passed the size limit, so the model summarizes its whole history. The summary "
                  f"replaces the conversation, and the next call starts small.", prompt=p, n=b.steps, call=i + 1)
            continue
        if b.mode == "compacting":
            b.add("history", f"Call {i + 1}. The conversation is sent again, with outputs older than 5 steps shortened "
                  f"to one line: {p:,} tokens.", prompt=p, n=b.steps, call=i + 1, masked=True)
        else:
            b.add("history", f"Call {i + 1}. With no orchestrator, the whole conversation so far is sent again: "
                  f"{p:,} tokens. It keeps growing with every step.", prompt=p, n=b.steps, call=i + 1)
        b.tok(call)
        if call.get("produced_code") and steps:
            b.step(steps.pop(0), who)


def build_orchestrated(d, b):
    steps = list(d["steps"])
    for i, call in enumerate(d["calls"]):
        p = (call.get("usage") or {}).get("prompt_tokens") or 0
        b.add("rebuild", f"The orchestrator builds a fresh prompt from scratch: notes, a one-line step log, "
              f"variables and the API reference. {p:,} tokens, not the whole history.",
              prompt=p, target="planner", parts=ROLE_PARTS["planner"], window=i + 1)
        b.tok(call)
        note = call.get("note") or ""
        if note.startswith("fetch:"):
            b.add("think", "The model asks the orchestrator for an older output in full.",
                  headline=f"Show me step {note[6:]} again", fetch=True)
            continue
        b.add("think", "The model decides its next step and rewrites its notes.",
              headline="Decides the next step and updates its notes")
        if call.get("produced_code") and steps:
            b.step(steps.pop(0), "planner")
            b.add("record", "The orchestrator records the step: a line in the step log, new variables, "
                  "and the docs of any API that was used.")


def build_score(d, b):
    steps = {s["step"]: s for s in d["steps"]}
    rej = {}
    for r in d.get("rejections") or []:
        rej.setdefault((r.get("role"), r.get("window")), []).append(r)
    calls_by_w = {}
    for c in d["calls"]:
        calls_by_w.setdefault(c.get("window"), []).append(c)

    for w in d["windows"]:
        win = w["window"]
        calls = calls_by_w.get(win, [])
        pcalls = [c for c in calls if c["role"] == "planner"]
        ecalls = [c for c in calls if c["role"] == "executor"]
        phase = w.get("phase") or ""
        instr = w.get("instructions") or ""
        if pcalls:
            p = pcalls[0]["usage"]["prompt_tokens"]
            phase_txt = {"investigate": " Phase: investigation (the planner may still run code).",
                         "delegate": " Phase: delegation (the planner may only plan)."}.get(phase, "")
            b.add("rebuild", f"Turn {win}. The orchestrator rebuilds the planner's view from scratch: "
                  f"{p:,} tokens.{phase_txt}", prompt=p, target="planner", parts=ROLE_PARTS["planner"],
                  window=win, phase=phase)
        pstep_done = False
        for c in pcalls:
            b.tok(c)
            note = c.get("note") or ""
            if note.startswith("fetch:"):
                b.add("think", "The planner asks for an older output in full.",
                      headline=f"Show me step {note[6:]} again", fetch=True, window=win)
                continue
            if "instructions_followup_failed" in note:
                b.add("followup", "The planner ran a step but didn't write the executor's instructions. The orchestrator "
                      "asks again, which costs one more frontier call, and still gets none.", window=win)
                b.add("think", "The planner still gives no instructions, so the executor works from the task and the "
                      "planner's notes, with the default step budget.", headline="(no instructions this turn)", window=win)
                continue
            if "instructions_followup" in note:
                b.add("followup", "The planner ran a step but forgot to write the executor's instructions. "
                      "The orchestrator asks again, which costs one more frontier call.", window=win)
                b.add("think", "The planner writes the executor's instructions.", headline=headline(instr),
                      instructions=trim(instr, 1600), k=w.get("declared_k"), window=win)
                continue
            if "delegated_code" in note:
                b.add("think", "The planner writes its plan, and also some code it wanted to run itself.",
                      headline=headline(instr), instructions=trim(instr, 1600), k=w.get("declared_k"),
                      window=win, wantsCode=True)
                b.add("enforce", "Delegation phase: the planner isn't allowed to run code now. "
                      "The orchestrator doesn't run it, and passes it to the executor as part of the task.",
                      window=win)
                continue
            if c.get("produced_code") and w.get("planner_step") and not pstep_done:
                s = steps.get(w["planner_step"])
                final = bool(s and "complete_task" in s["code"])
                if final:
                    b.add("think", "The planner reviews what the executor did and decides the task is done. "
                          "Only the planner is allowed to finish.", headline="Checks the results and finishes",
                          window=win, final=True)
                else:
                    has = "no_instructions" not in note and bool(instr)
                    b.add("think", "The planner runs a step itself" +
                          (" and writes the executor's next task." if has else ". Instructions come later."),
                          headline=headline(instr) if has else "Takes a step itself first",
                          instructions=trim(instr, 1600) if has else "", k=w.get("declared_k"), window=win)
                if s:
                    b.step(s, "planner", window=win)
                pstep_done = True
                continue
            b.add("think", "The planner only plans: it writes the next task for the executor and runs nothing.",
                  headline=headline(instr) or "(no instructions)", instructions=trim(instr, 1600),
                  k=w.get("declared_k"), window=win)
        if not instr and not ecalls:
            continue
        if w.get("lookup"):
            items = [x.strip() for x in re.split(r"[,;]", w["lookup"]) if x.strip()][:6]
            b.add("lookup", "The planner asked for documentation. The orchestrator copies it straight from the "
                  "API catalogue into the reference. No model call and no step.", items=items, window=win)
        k = w.get("granted_k")
        if w.get("k_source") == "lookup_only" or k == 0:
            b.add("budget", "This turn was only a documentation lookup, so the executor doesn't run.",
                  k=0, window=win)
            continue
        if k:
            dk = w.get("declared_k")
            b.add("budget", (f"The planner asked for {dk} executor steps. The orchestrator grants {k} (allowed range 2 to 8)."
                             if dk is not None else f"The planner didn't give a step count, so the orchestrator uses the default: {k}."),
                  k=k, declared=dk, window=win)
        if ecalls:
            p = ecalls[0]["usage"]["prompt_tokens"]
            b.add("rebuild", f"The orchestrator builds the executor's briefing: {p:,} tokens with the task, the "
                  "instructions, the notes and the variables. Nothing from earlier windows.",
                  prompt=p, target="exec", parts=ROLE_PARTS["exec"], window=win)
        exec_steps = [steps[n] for n in w.get("executor_steps", []) if n in steps]
        er = list(rej.get(("executor", win), []))
        for c in ecalls:
            b.tok(c)
            note = c.get("note") or ""
            if "rejected" in note:
                r = er.pop(0) if er else {"problem": "the checker found a problem"}
                b.add("reject", "Before running it, the orchestrator's checker catches a mistake in the executor's "
                      "code and sends back a correction. No step is wasted.",
                      problem=trim((r.get("problem") or "").lstrip("- "), 300), window=win)
                continue
            if note == "handback":
                break
            if c.get("produced_code") and exec_steps:
                b.step(exec_steps.pop(0), "exec", window=win)
        reason = (w.get("handback_reason") or "").replace("budget_exhausted", "step budget used up") \
            .replace("executor_handback:", "the executor handed back:")
        reason = re.sub(r"\s*\(k=\d+\)", "", reason)
        b.add("windowEnd", f"Window {win} ends ({trim(reason, 80) or 'done'}). The orchestrator logs the "
              "results for the planner's next turn.", window=win, count=len(w.get("executor_steps", [])))


def build_run(folder: Path, task: str, r: dict):
    d = json.loads((folder / f"{task}.json").read_text(encoding="utf-8"))
    mode = r.get("mode") or d.get("mode")
    b = Builder(mode)
    spec_task = None
    b.add("task", "A task arrives. Everything the agents do next is to get this done inside AppWorld.")
    if mode in ("frontier", "executor", "compacting"):
        build_single(d, b)
    elif mode == "orchestrated":
        build_orchestrated(d, b)
    else:
        build_score(d, b)
    grade = r.get("pass_percentage") or 0
    b.add("final", f"Finished. AppWorld's grader passed {grade:g}% of its checks.", grade=grade)
    label, blurb = KNOWN.get(folder.name, (folder.name, f"mode: {mode}" + (f", {r.get('planner_mode')}" if r.get("planner_mode") else "")))
    if mode == "compacting" and folder.name not in KNOWN:
        label, blurb = (f"Industry-style ({folder.name})", "One model, one growing conversation, with old outputs shortened "
                        "and the history summarized past a size limit, the way common agent frameworks manage context.")
    f_tok = (r.get("frontier_prompt_tokens") or 0) + (r.get("frontier_completion_tokens") or 0)
    c_tok = (r.get("cheap_prompt_tokens") or 0) + (r.get("cheap_completion_tokens") or 0)
    if mode == "executor":   # one cheap model on its own
        f_tok, c_tok = 0, f_tok + c_tok
    return {
        "key": f"{folder.name}/{task}", "folder": folder.name, "task": task, "label": label, "blurb": blurb,
        "mode": mode, "planner_mode": r.get("planner_mode"), "grade": grade, "steps": r.get("env_steps"),
        "by_actor": r.get("steps_by_actor") or {}, "f_calls": r.get("frontier_calls") or 0,
        "f_tokens": f_tok, "c_tokens": c_tok, "wall": r.get("wall_time_s") or 0,
        "featured": folder.name in FEATURED, "events": b.ev,
    }


def task_info(task: str, tasks_dir: Path):
    p = tasks_dir / task / "specs.json"
    if not p.exists():
        return {"instruction": "", "user": ""}
    s = json.loads(p.read_text(encoding="utf-8"))
    sup = s.get("supervisor") or {}
    return {"instruction": s.get("instruction", ""), "user": f"{sup.get('first_name', '')} {sup.get('last_name', '')}".strip()}


def models():
    try:
        import yaml
        cfg = yaml.safe_load((ROOT / "config.yaml").read_text(encoding="utf-8"))
        m = cfg["models"]
        return {"frontier": m["planner"]["model"].split("/")[-1], "frontier_active": m["planner"].get("active_params_b"),
                "cheap": m["executor"]["model"].split("/")[-1], "cheap_active": m["executor"].get("active_params_b")}
    except Exception:  # noqa: BLE001
        return {"frontier": "frontier model", "cheap": "cheap model"}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--runs", default=str(ROOT / "runs"))
    ap.add_argument("--tasks", default=str(ROOT / "data" / "tasks"))
    ap.add_argument("--out", default=str(Path(__file__).with_name("data.js")))
    a = ap.parse_args()
    runs_dir, tasks_dir = Path(a.runs), Path(a.tasks)
    runs, tasks = [], {}
    for folder in sorted(p for p in runs_dir.iterdir() if p.is_dir()):
        res = folder / "results.jsonl"
        if not res.exists():
            continue
        latest = {}
        for line in res.read_text(encoding="utf-8").splitlines():
            try:
                r = json.loads(line)
                latest[r["task_id"]] = r
            except Exception:  # noqa: BLE001
                pass
        for task, r in latest.items():
            if not (folder / f"{task}.json").exists():
                continue
            try:
                runs.append(build_run(folder, task, r))
                tasks.setdefault(task, task_info(task, tasks_dir))
            except Exception as e:  # noqa: BLE001
                print(f"  skipped {folder.name}/{task}: {type(e).__name__}: {e}", file=sys.stderr)
    order = {k: i for i, k in enumerate(FEATURED)}
    runs.sort(key=lambda r: (not r["featured"], order.get(r["folder"], 99), r["folder"], r["task"]))
    data = {"tasks": tasks, "models": models(), "runs": runs}
    Path(a.out).write_text("window.SCORE_DEMO = " + json.dumps(data, ensure_ascii=False) + ";\n", encoding="utf-8")
    print(f"wrote {a.out}: {len(runs)} runs over {len(tasks)} tasks")


if __name__ == "__main__":
    main()
