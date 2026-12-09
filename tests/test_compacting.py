"""Offline tests of --mode compacting (the industry-style baseline): masking and summarizing."""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from score.agents import run_compacting  # noqa: E402
from test_mock_loop import CFG, FakeEnv, ScriptedLLM, ToolReply  # noqa: E402


def _cfg(**c):
    return {**CFG, "compacting": c}


def test_old_outputs_are_masked_and_prefix_estimated():
    env = FakeEnv()
    llm = ScriptedLLM("m", [ToolReply(f"x{i} = {i}") for i in range(4)] + [ToolReply("apis.supervisor.complete_task()")])
    reason, traj, extra = run_compacting(env, llm, _cfg(keep_last_outputs=2, compact_at_tokens=10**6), verbose=False)
    assert reason == "completed" and extra["compactions"] == 0
    last = llm.seen[-1]
    tool_msgs = [m["content"] for m in last if m["role"] == "tool"]
    assert len(tool_msgs) == 4
    assert all(c.startswith("Old environment output") for c in tool_msgs[:2])     # older ones masked
    assert not any(c.startswith("Old environment output") for c in tool_msgs[2:])  # last 2 in full
    ests = [c.cache_prefix_est for c in traj.calls]
    assert ests[0] == 0 and ests[1] > 0                                       # first call has nothing to reuse
    assert all(e < 100 for e in ests)                                         # never more than the prompt


def test_history_is_summarized_past_the_limit():
    env = FakeEnv()
    # ScriptedLLM reports 100 prompt tokens per call, so a limit of 50 triggers after the first step
    llm = ScriptedLLM("m", [ToolReply("a = 1"), "SUMMARY: a is set", ToolReply("b = 2"), "SUMMARY 2",
                            ToolReply("apis.supervisor.complete_task()")])
    reason, traj, extra = run_compacting(env, llm, _cfg(keep_last_outputs=5, compact_at_tokens=50), verbose=False)
    assert reason == "completed" and extra["compactions"] == 2
    assert [c.note for c in traj.calls].count("compaction") == 2
    after = llm.seen[2]                                    # the call right after the first compaction
    assert len(after) == 1 and "SUMMARY: a is set" in after[0]["content"] and "compacted" in after[0]["content"]
    assert env.steps == 3
