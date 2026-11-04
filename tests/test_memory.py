"""Offline tests of retrieval (score/memory.py) and its wiring into the ScoRe loop.

No API key, AppWorld data or embedding service needed: embeddings are off or faked here.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from score.agents import run_score  # noqa: E402
from score.memory import TaskMemory, _assignment_comments, build_memory  # noqa: E402
from test_mock_loop import CFG, FakeEnv, ScriptedLLM, ToolReply  # noqa: E402

from score.llm import ChatResult, Usage  # noqa: E402


class NsEnv(FakeEnv):
    """FakeEnv with a real namespace: code is exec'd, prints captured, and the retrieval hooks exist."""

    def __init__(self, max_steps: int = 30) -> None:
        super().__init__(max_steps)
        self.ns: dict = {}

    def execute(self, code: str) -> str:
        self.steps += 1
        self.codes.append(code)
        if "complete_task" in code:
            self.done = True
            return "Marked the active task complete."
        import contextlib
        import io

        buf = io.StringIO()
        try:
            with contextlib.redirect_stdout(buf):
                exec(code, self.ns)
        except Exception as e:  # noqa: BLE001
            return f"Execution failed. Traceback:\n{type(e).__name__}: {e}"
        return buf.getvalue() or "Execution successful."

    def state_items(self) -> dict:
        import types

        return {k: v for k, v in self.ns.items() if not k.startswith("_") and not isinstance(v, types.ModuleType)}

    def capture_output(self, name: str, value) -> None:
        self.ns[name] = value


# --------------------------------------------------------------------------- memory on its own
def test_descriptions_from_comments_and_auto():
    env = NsEnv()
    mem = TaskMemory()
    env.execute("msgs = [{'sender': 'Kristin', 'message': 'It was $54.'}]  # texts with the payer\ntok = 'abc'")
    mem.record_step(env, 1, "executor", 1, "", "msgs = [{'sender': 'Kristin', 'message': 'It was $54.'}]  # texts with the payer\ntok = 'abc'",
                    "Execution successful.", False)
    assert mem.vars["msgs"].description == "texts with the payer" and mem.vars["msgs"].origin == "model"
    assert mem.vars["tok"].origin == "auto" and "tok = 'abc'" in mem.vars["tok"].description


def test_changed_value_marks_model_description_stale():
    env = NsEnv()
    mem = TaskMemory()
    code = "pw = [1, 2, 3]  # all passwords"
    env.execute(code)
    mem.record_step(env, 1, "executor", 1, "", code, "", False)
    code2 = "pw = pw[0]"
    env.execute(code2)
    mem.record_step(env, 2, "executor", 1, "", code2, "", False)
    assert mem.vars["pw"].stale
    assert "may be outdated" in mem.render_vars(["pw"], env.state_items())


def test_print_only_output_is_captured_as_variable():
    env = NsEnv()
    mem = TaskMemory()
    code = "print(json.dumps([{'id': 7, 'amount': 54, 'note': 'groceries'}]))"
    env.ns["json"] = json
    out = env.execute(code)
    name = mem.record_step(env, 3, "executor", 1, "", code, out, False)
    assert name == "step3_output"
    assert env.ns["step3_output"] == [{"id": 7, "amount": 54, "note": "groceries"}]
    assert mem.vars["step3_output"].origin == "capture"


def test_errors_and_exact_identifiers_are_selected():
    env = NsEnv()
    mem = TaskMemory(context_chunks=True)
    env.ns.update({"kristin_phone": "6017026518", "playlists": ["a", "b"]})
    mem.record_step(env, 1, "executor", 1, "", "x = login(username='bob@x.com')",
                    "Execution failed. Traceback:\n401 Invalid credentials", True)
    mem.record_text("handback", "found Kristin's number 6017026518", 1, "executor")
    mem.record_text("thought", "unrelated musing about playlists and songs", 1, "executor")
    pk = mem.select("Send a text to 6017026518 using kristin_phone", env)
    kinds = {c.kind for c in pk.chunks}
    assert "error" in kinds and "handback" in kinds          # recent error always; exact number match
    assert "kristin_phone" in pk.var_names                    # named in the query
    assert "playlists" not in pk.var_names                    # nothing ties it to the query


def test_assignment_comment_parser():
    got = _assignment_comments("a = 1  # one\nb, c = 2, 3\nd = (\n  4\n)  # four\n")
    assert got["a"][0] == "one" and got["b"][0] == "" and got["d"][0] == "four"


def test_embeddings_failure_falls_back_to_keywords():
    class Broken:
        def embed(self, texts, input_type):
            return None

    env = NsEnv()
    mem = TaskMemory(embedder=Broken(), context_chunks=True)
    mem.record_text("handback", "the grocery amount is 54", 1, "executor")
    pk = mem.select("grocery amount owed", env)
    assert not pk.embeddings_used and pk.chunks


def test_build_memory_off_by_default():
    assert build_memory({"score": {}}) is None
    assert build_memory({"retrieval": {"enabled": True, "embed_model": None}}) is not None


# --------------------------------------------------------------------------- wired into the loop
RCFG = {**CFG, "retrieval": {"enabled": True, "embed_model": None}}
XCFG = {**CFG, "retrieval": {"enabled": True, "embed_model": None, "context_chunks": True, "search_tool": True}}


def test_loop_with_context_extras_search_and_logging():
    env = NsEnv()
    instr = "SUBGOAL: get the amount\nEXECUTOR_STEPS: 3\nSTEPS:\n1. read amount from msgs\nKNOWN: msgs\nSUCCESS CHECK: printed\nHAND BACK IF: -"
    planner = ScriptedLLM("planner", [
        ToolReply("msgs = ['It was $54.']  # texts with the payer", instructions=instr, notes="n"),
        ToolReply("apis.supervisor.complete_task()", instructions="", notes="n"),
    ])

    class SearchReply:
        pass

    executor = ScriptedLLM("executor", [ToolReply("amount = 54  # the grocery amount\nprint(msgs)"), "HANDBACK: done"])
    # insert a search_context call first
    orig_chat = executor.chat

    def chat(messages, tools=None):
        if not executor.seen:
            executor.seen.append([dict(m) for m in messages])
            assert [t["function"]["name"] for t in tools] == ["execute_python", "search_context"]
            assert "Earlier context the orchestrator selected" in messages[0]["content"]
            assert "texts with the payer" in messages[0]["content"]   # model-written description sent
            calls = [{"id": "s1", "type": "function", "function": {"name": "search_context", "arguments": json.dumps({"query": "payer texts"})}}]
            return ChatResult(content="", reasoning="", usage=Usage(calls=1), tool_calls=calls)
        return orig_chat(messages, tools)

    executor.chat = chat
    cfg = {**XCFG, "score": {**CFG["score"], "planner_view": "notes"}}
    reason, traj, extra = run_score(env, planner, executor, cfg, verbose=False)
    assert reason == "completed"
    w1 = extra["windows"][0]
    r = w1["retrieval"]
    assert "msgs" in r["vars_sent"] and r["searches"] == ["payer texts"]
    assert r["vars_used"] == ["msgs"]
    assert w1["executor_steps"] == [2]   # the search didn't use a step
    assert any(c.note.startswith("search:") for c in traj.calls)
    # the planner prompt mentions CONTEXT NEEDED only when retrieval is on
    assert "CONTEXT NEEDED" in planner.seen[0][0]["content"]


def test_prompts_unchanged_when_retrieval_off():
    env = NsEnv()
    planner = ScriptedLLM("planner", [ToolReply("a = 1", instructions="SUBGOAL: x\nSTEPS:\n1. y"),
                                      ToolReply("apis.supervisor.complete_task()", instructions="")])
    executor = ScriptedLLM("executor", ["HANDBACK: done"])
    run_score(env, planner, executor, CFG, verbose=False)
    assert "CONTEXT NEEDED" not in planner.seen[0][0]["content"]
    assert "Earlier context" not in executor.seen[0][0]["content"]


def test_no_duplicate_or_doc_lookup_chunks():
    env = NsEnv()
    mem = TaskMemory(context_chunks=True)
    mem.record_step(env, 1, "planner", 1, "", "print(apis.api_docs.show_api_doc(app_name='venmo', api_name='login'))", "{...}", False)
    mem.record_step(env, 2, "executor", 1, "", "tok = login(u='x')", "Execution failed. Traceback:\n401", True)
    kinds = [(c.step, c.kind) for c in mem.chunks]
    assert kinds == [(2, "error")]   # no doc-lookup code, and the failed step only once (as its error)


def test_relative_cutoff_limits_similar_chunks():
    class Fake:
        def embed(self, texts, input_type):
            # the query, then passages: one strong match, several weak ones
            if input_type == "query":
                return [[1.0, 0.0]]
            return [[0.95, 0.31] if "payments" in t else [0.3, 0.95] for t in texts]

    env = NsEnv()
    mem = TaskMemory(embedder=Fake(), relative_cutoff=0.6, context_chunks=True)
    mem.record_text("handback", "fetched all coworker payments", 1, "executor")
    for i in range(5):
        mem.record_text("thought", f"something about logins number {i}", 1, "executor")
    pk = mem.select("comment on the payments", env)
    assert [c.text for c in pk.chunks] == ["fetched all coworker payments"]


def test_default_retrieval_selects_variables_only():
    """Default mode: v7 briefing, but only the selected variables; notes complete; no extras."""
    env = NsEnv()
    env.ns.update({"playlists": ["a", "b", "c"], "spotify_token": "t1"})
    instr = ("SUBGOAL: send the text\nEXECUTOR_STEPS: 2\nSTEPS:\n1. use kristin_phone\n"
             "KNOWN: kristin_phone holds her number\nSUCCESS CHECK: sent\nHAND BACK IF: -")
    planner = ScriptedLLM("planner", [
        ToolReply("kristin_phone = '6017026518'  # Kristin's phone number", instructions=instr, notes="NOTES: all facts here"),
        ToolReply("apis.supervisor.complete_task()", instructions="", notes="n"),
    ])
    executor = ScriptedLLM("executor", ["HANDBACK: done"])
    cfg = {**RCFG, "score": {**CFG["score"], "planner_view": "notes"}}
    reason, traj, extra = run_score(env, planner, executor, cfg, verbose=False)
    assert reason == "completed"
    brief = executor.seen[0][0]["content"]
    var_section = brief.split("=== Variables that exist in the REPL right now ===")[1].split("=== API reference")[0]
    assert "kristin_phone" in var_section and "Kristin's phone number" in var_section   # selected, with description
    assert "playlists" not in var_section and "spotify_token" not in var_section         # not selected
    assert "NOTES: all facts here" in brief                                    # notes stay complete
    assert "Earlier context" not in brief and "search_context" not in brief    # no extras
    assert "Only the variables selected" in brief
    planner_prompt = planner.seen[0][0]["content"]
    assert "CONTEXT NEEDED" not in planner_prompt and "the executor is shown only the REPL variables" in planner_prompt
    r = extra["windows"][0]["retrieval"]
    assert r["vars_sent"] == ["kristin_phone"] and r["vars_available"] == 3 and r["chunks_sent"] == []
