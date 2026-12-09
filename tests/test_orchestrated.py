"""Offline tests of --mode orchestrated (frontier model inside the orchestrator, no executor)."""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from score.agents import run_orchestrated  # noqa: E402
from test_mock_loop import CFG, FakeEnv, ScriptedLLM, ToolReply  # noqa: E402


def test_every_turn_is_a_fresh_prompt_with_notes_and_log():
    env = FakeEnv()
    llm = ScriptedLLM("frontier", [
        ToolReply("a = 1", notes="NOTE-1: a holds one"),
        ToolReply("b = 2", notes="NOTE-2: a and b set"),
        ToolReply("apis.supervisor.complete_task()", notes="done"),
    ])
    reason, traj, extra = run_orchestrated(env, llm, CFG, verbose=False)
    assert reason == "completed" and extra == {}
    assert [s.actor for s in traj.steps] == ["frontier"] * 3
    assert all(len(seen) == 1 for seen in llm.seen)              # one message per call: rebuilt, not growing
    second = llm.seen[1][0]["content"]
    assert "NOTE-1: a holds one" in second                         # its own notes come back
    assert "  1  frontier  ok     a = 1" in second                 # the step log
    assert "Your step 1" in second and "output of step 1" in second   # its last output
    assert "NOTE-1" not in llm.seen[2][0]["content"]               # notes replaced, not accumulated
    assert set(traj.usage) == {"frontier"}


def test_empty_code_is_nudged_and_counted():
    env = FakeEnv()
    llm = ScriptedLLM("frontier", [ToolReply("", notes="n"), ToolReply("apis.supervisor.complete_task()", notes="n")])
    reason, traj, _ = run_orchestrated(env, llm, CFG, verbose=False)
    assert reason == "completed" and len(llm.seen[1]) > 1          # the nudge continued the same turn


def test_safety_cap_stops_a_model_that_never_runs_code():
    env = FakeEnv()
    cfg = {**CFG, "run": {**CFG["run"], "max_no_code_retries": 100, "max_calls": 5}}
    llm = ScriptedLLM("frontier", [ToolReply("", notes="n")] * 10)
    reason, _, _ = run_orchestrated(env, llm, cfg, verbose=False)
    assert reason == "max_calls"


def test_last_step_warning():
    env = FakeEnv(max_steps=2)
    llm = ScriptedLLM("frontier", [ToolReply("a = 1", notes="n"), ToolReply("apis.supervisor.complete_task()", notes="n")])
    run_orchestrated(env, llm, {**CFG, "run": {**CFG["run"], "max_steps": 2}}, verbose=False)
    assert "LAST available step" in llm.seen[1][0]["content"]


def test_run_py_orchestrated_mode(tmp_path, monkeypatch):
    import json

    import run as runmod

    llm = ScriptedLLM("frontier", [ToolReply("a=1", notes="n"), ToolReply("apis.supervisor.complete_task()", notes="n")])
    monkeypatch.setattr(runmod, "ROOT", tmp_path)
    monkeypatch.setattr(runmod, "make_env", lambda task_id, run_name, max_steps, *a: FakeEnv(max_steps))
    monkeypatch.setattr(runmod, "build_client", lambda role, *a, **k: llm)
    (tmp_path / "config.yaml").write_text((ROOT / "config.yaml").read_text())
    monkeypatch.setattr(sys, "argv", ["run.py", "--mode", "orchestrated", "--run-name", "o", "--task-ids", "t1", "--quiet"])
    runmod.main()
    row = json.loads((tmp_path / "runs/o/results.jsonl").read_text().splitlines()[0])
    assert row["mode"] == "orchestrated" and row["success"]
    assert row["frontier_calls"] == 2 and row["cheap_calls"] == 0 and row["planner_view"] == "notes"


# --------------------------------------------------------------------------- delegate-only planner mode
from score.agents import run_score  # noqa: E402

DCFG = {**CFG, "score": {**CFG["score"], "planner_mode": "delegate_only", "investigation_turns": 1,
                         "planner_view": "notes", "k_min": 1}}
INSTR = "SUBGOAL: do it\nINTENT: get x\nEXECUTOR_STEPS: 1\nSTEPS:\n1. x = 1\nKNOWN: -\nSUCCESS CHECK: x\nHAND BACK IF: -"


def test_delegate_only_runs_code_only_while_investigating():
    env = FakeEnv()
    planner = ScriptedLLM("planner", [
        ToolReply("print('apps')", instructions=INSTR, notes="n"),            # turn 1: investigation, runs
        ToolReply("secret = 42", instructions=INSTR, notes="n"),              # turn 2: delegation, NOT run
        ToolReply("apis.supervisor.complete_task()", instructions="", notes="n"),  # finishing is allowed
    ])
    executor = ScriptedLLM("executor", [ToolReply("e1 = 1"), ToolReply("e2 = 2")])
    reason, traj, extra = run_score(env, planner, executor, DCFG, verbose=False)
    assert reason == "completed"
    assert [s.actor for s in traj.steps] == ["planner", "executor", "executor", "planner"]
    assert "secret = 42" not in env.codes                      # the planner's delegation-phase code never ran itself
    w = extra["windows"]
    assert [x["phase"] for x in w] == ["investigate", "delegate", "delegate"]
    assert w[1]["delegated_code"] and "secret = 42" in w[1]["instructions"]
    assert "secret = 42" in executor.seen[1][0]["content"]     # ...it was handed to the executor
    assert "PHASE: investigation, turn 1 of 1" in planner.seen[0][0]["content"]
    assert "PHASE: delegation" in planner.seen[1][0]["content"]


def test_delegate_only_lookup_only_turn_skips_the_executor():
    env = FakeEnv()
    look = "SUBGOAL: none\nINTENT: read docs\nEXECUTOR_STEPS: 0\nLOOKUP: phone, venmo.login"
    planner = ScriptedLLM("planner", [
        ToolReply("", instructions=look, notes="n"),
        ToolReply("apis.supervisor.complete_task()", instructions="", notes="n"),
    ])
    executor = ScriptedLLM("executor", [])
    reason, traj, extra = run_score(env, planner, executor, DCFG, verbose=False)
    assert reason == "completed" and executor.seen == []
    w = extra["windows"][0]
    assert w["k_source"] == "lookup_only" and w["handback_reason"].startswith("lookup only")
    assert w["lookup"] == "phone, venmo.login"


def test_default_mode_unchanged():
    env = FakeEnv()
    planner = ScriptedLLM("planner", [ToolReply("a = 1", instructions="SUBGOAL: x\nSTEPS:\n1. y"),
                                      ToolReply("apis.supervisor.complete_task()", instructions="")])
    executor = ScriptedLLM("executor", ["HANDBACK: done"])
    reason, traj, extra = run_score(env, planner, executor, CFG, verbose=False)
    assert reason == "completed" and "phase" not in extra["windows"][0]
    assert "PHASE:" not in planner.seen[0][0]["content"] and "INTENT:" not in planner.seen[0][0]["content"]


def test_lookup_line_adds_app_api_lists():
    from score.env import ApiCatalog, catalog_reference_for_text

    cat = ApiCatalog({"phone": {"login": {"parameters": []}, "search_contacts": {"parameters": []}},
                      "venmo": {"login": {"parameters": [{"name": "username", "type": "string", "required": True}]}}})
    keys = dict(catalog_reference_for_text("SUBGOAL: x\nLOOKUP: phone, venmo.login", cat))
    assert "phone APIs: login, search_contacts" in keys["apis:phone"] and "doc:venmo.login" in keys
