"""State objects for ScoRe and the trajectory log shared by every mode.

GlobalState  - what the planner (frontier model) sees: its own running conversation,
               which holds the task, every instruction block it wrote, and every step
               (its own and the executor's) with outputs truncated by the same rule the
               single-model baseline uses.
LocalState   - what the executor (cheap model) sees in one window: the task, the planner's
               latest instruction block, the planner's latest step + output, and only its
               own steps in this window. It is rebuilt from scratch for every window.
Trajectory   - the full log of every LLM call and every environment step, saved to JSON.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Any

from . import clock
from .context import SharedContext
from .llm import Usage


@dataclass
class StepRecord:
    step: int                 # environment step number (1-based)
    actor: str                # "agent" (single-model), "planner" or "executor"
    window: int | None        # ScoRe window index (None for single-model runs)
    thought: str
    code: str
    output: str               # raw output from AppWorld
    output_shown: str         # what the models saw (after truncation)
    error: bool


@dataclass
class CallRecord:
    role: str
    window: int | None
    produced_code: bool
    note: str
    usage: dict[str, Any]
    reasoning: str = ""       # the model's reasoning text, when the provider returns it
    cache_prefix_est: int | None = None   # compacting mode: estimated prompt tokens shared with the previous call


@dataclass
class WindowRecord:
    window: int
    instructions: str | None
    planner_step: int | None
    executor_steps: list[int] = field(default_factory=list)
    handback_reason: str = ""
    notes: str | None = None          # the planner's progress notes after this turn (notes view)
    # Dynamic-k bookkeeping (also the training data for a learned router)
    granted_k: int | None = None      # executor budget actually used for this window
    declared_k: int | None = None     # raw EXECUTOR_STEPS the planner wrote (before clamping), if any
    k_source: str = ""                # "declared" | "default" (planner gave none) | "static" (dynamic off)
    stale_instructions: bool = False  # planner gave no new instructions; the previous block was reused
    # Retrieval (score/memory.py), when enabled: what the executor was given and what it used
    retrieval: dict[str, Any] | None = None
    # Delegate-only planner mode
    phase: str = ""                   # "investigate" | "delegate" ("" in the default mode)
    delegated_code: bool = False      # the planner wrote code in the delegation phase; passed to the executor
    lookup: str = ""                  # the planner's LOOKUP line, if any


@dataclass
class GlobalState:
    task_line: str
    planner_messages: list[dict[str, str]] = field(default_factory=list)
    windows: list[WindowRecord] = field(default_factory=list)
    # "full": the planner keeps one growing conversation with every step's output.
    # "notes": each planner call is rebuilt from the planner's own progress notes, a one-line log
    #          of every step, and the full outputs of only the steps since its last turn.
    view: str = "full"
    notes: str = ""
    since_last_turn: str = ""         # notes view: what happened since the planner's last turn
    shared: SharedContext = field(default_factory=SharedContext)   # state + reference built by the orchestrator
    memory: Any = None                # TaskMemory when retrieval is enabled (one per task, never saved)
    planner_mode: str = "act"         # "act" (v7: a step every turn) | "delegate_only" (see run_score)
    investigation_turns: int = 2      # delegate_only: turns at the start in which the planner may run code
    pending_delegated_code: str = ""  # delegate_only: code the planner wrote this turn, for the executor


@dataclass
class LocalState:
    window: int
    instructions: str
    planner_code: str
    planner_output: str
    messages: list[dict[str, str]] = field(default_factory=list)
    steps_taken: int = 0
    consecutive_errors: int = 0
    step_records: list[StepRecord] = field(default_factory=list)
    proposed_final_code: str = ""       # executor's complete_task call, passed to the planner unexecuted
    proposed_final_thought: str = ""
    retrieval: dict[str, Any] | None = None   # retrieval log for this window (vars/chunks sent, searches)


class Trajectory:
    def __init__(self, task_id: str, mode: str, k: int | None) -> None:
        self.task_id = task_id
        self.mode = mode
        self.k = k
        self.steps: list[StepRecord] = []
        self.calls: list[CallRecord] = []
        self.usage: dict[str, Usage] = {}
        self.rejections: list[dict[str, Any]] = []   # steps the pre-execution check stopped
        self.t0 = clock.now()

    def add_call(
        self, role: str, usage: Usage, window: int | None, produced_code: bool, note: str = "", reasoning: str = ""
    ) -> None:
        self.calls.append(CallRecord(role, window, produced_code, note, usage.to_dict(), reasoning[:4000]))
        self.usage.setdefault(role, Usage()).add(usage)

    def add_step(self, rec: StepRecord) -> None:
        self.steps.append(rec)

    def steps_by_actor(self) -> dict[str, int]:
        out: dict[str, int] = {}
        for s in self.steps:
            out[s.actor] = out.get(s.actor, 0) + 1
        return out

    def to_dict(self) -> dict[str, Any]:
        return {
            "task_id": self.task_id,
            "mode": self.mode,
            "k": self.k,
            "wall_time_s": round(clock.now() - self.t0, 1),
            "usage": {r: u.to_dict() for r, u in self.usage.items()},
            "steps_by_actor": self.steps_by_actor(),
            "steps": [asdict(s) for s in self.steps],
            "calls": [asdict(c) for c in self.calls],
            "rejections": self.rejections,
        }