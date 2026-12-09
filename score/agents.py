"""The three ways of running a task.

run_single   - ReAct with one model. Used for both baselines:
               frontier-only (frontier model every step) and executor-only (cheap model every step).
run_orchestrated - the frontier model alone, but inside the orchestrator: every turn's prompt is rebuilt
               (its notes, a step log, the variables, the API reference, its last output) instead of
               one growing conversation. Isolates what the orchestrator adds, without the executor.
run_compacting - the frontier model alone in one growing conversation, managed the way common agent
               frameworks do it: old tool outputs are masked (only the last few stay in full) and the
               history is summarized once a call's prompt passes a size limit. The "industry-style"
               baseline to compare the orchestrator against.
run_score    - ScoRe: the planner takes one step and writes an instruction block,
               then the executor takes up to k steps, then control returns to the planner.
               k is either fixed (score.dynamic_k: false) or declared by the planner per window.
               score.planner_mode: act (default, v7) lets the planner run a step every turn;
               delegate_only lets it run code only in its first score.investigation_turns turns, then
               only assign work (finishing with complete_task is the one exception).

All three return (end_reason, Trajectory, extra_info). Evaluation happens in run.py.
"""

from __future__ import annotations

from typing import Any

from . import prompts as P
from .actions import (
    SOLO_TOOLS,
    EXECUTOR_RETRIEVAL_TOOLS,
    FETCH_TOOL_NAME,
    SEARCH_TOOL_NAME,
    PLANNER_NOTES_TOOLS,
    PLANNER_TOOLS,
    TOOLS,
    nudge_messages,
    observation_messages,
    parse_action,
    planner_instructions,
    planner_notes,
)
from .context import validate_step
from .llm import LLMClient
from .memory import build_memory, names_loaded
from .parsing import (
    calls_complete_task,
    declared_k,
    lookup_line,
    extract_handback,
    is_error_output,
    truncate,
)
from .state import GlobalState, LocalState, StepRecord, Trajectory, WindowRecord


def _task_line(env: Any) -> str:
    sup = env.supervisor
    return P.TASK_LINE.format(
        first_name=sup.get("first_name", ""),
        last_name=sup.get("last_name", ""),
        email=sup.get("email", ""),
        phone_number=sup.get("phone_number", ""),
        instruction=env.instruction,
    )


def _attach(e: BaseException, traj: Trajectory) -> BaseException:
    if not hasattr(e, "traj"):
        e.traj = traj  # type: ignore[attr-defined]
    return e


def _log(verbose: bool, msg: str) -> None:
    if verbose:
        print(msg, flush=True)


def _rejected(env: Any, code: str, act: Any, messages: list, traj: Trajectory, role: str,
              window: int | None, rejects: int, max_rejects: int, verbose: bool) -> bool:
    """Run the environment's pre-execution check. If the code would fail, don't run it: send the
    problem back to the model instead and return True. After `max_rejects` rejections in a row the
    code is run anyway, so a wrong check can never block a run."""
    if rejects >= max_rejects:
        return False
    problem = validate_step(env, code)
    if not problem:
        return False
    if traj.calls:
        traj.calls[-1].note = (traj.calls[-1].note + " rejected").strip()
    traj.rejections.append({"role": role, "window": window, "code": code, "problem": problem})
    first = problem.splitlines()[0][:110]
    _log(verbose, f"  [{role}{'  w' + str(window) if window else ''}] rejected before running: {first}")
    messages.extend(observation_messages(act, P.REJECTED.format(problem=problem)))
    return True


def _call_note(res: Any, act: Any) -> str:
    if res.usage.estimated_calls:
        return "recovered_malformed_tool_call: " + str(res.raw.get("recovered_from", ""))[:500]
    if act.code and not act.via_tool:
        return "code_block_fallback"
    return ""


def _short(code: str, n: int = 90) -> str:
    first = code.strip().splitlines()[0] if code.strip() else ""
    return first[:n] + ("..." if len(first) > n or len(code.strip().splitlines()) > 1 else "")


# =============================================================================== single model
def run_single(env: Any, llm: LLMClient, cfg: dict[str, Any], role: str, verbose: bool = True) -> tuple[str, Trajectory, dict]:
    run_cfg = cfg["run"]
    max_chars = run_cfg["max_output_chars"]
    max_no_code = run_cfg["max_no_code_retries"]

    traj = Trajectory(env.task_id, mode=f"{role}_only", k=None)
    messages = [{"role": "user", "content": P.REACT_PROMPT.format(guide=P.APPWORLD_GUIDE, task_line=_task_line(env))}]
    try:
        return _single_loop(env, llm, role, messages, traj, max_chars, max_no_code, verbose,
                            int(run_cfg.get("max_rejections_in_a_row", 3)))
    except Exception as e:
        raise _attach(e, traj)


def _single_loop(env, llm, role, messages, traj, max_chars, max_no_code, verbose, max_rejects=3):
    no_code = rejects = 0
    while True:
        if env.completed():
            return "completed", traj, {}
        if env.out_of_steps:
            return "max_steps", traj, {}
        res = llm.chat(messages, tools=TOOLS)
        act = parse_action(res)
        code = act.code
        traj.add_call(role, res.usage, None, produced_code=bool(code), note=_call_note(res, act), reasoning=res.reasoning)
        messages.append(act.assistant_message)
        if not code:
            no_code += 1
            _log(verbose, f"  [{role}] no code ({no_code}/{max_no_code})")
            if no_code >= max_no_code:
                return "no_code", traj, {}
            messages.extend(nudge_messages(act, P.NO_CODE_NUDGE))
            continue
        no_code = 0
        if _rejected(env, code, act, messages, traj, role, None, rejects, max_rejects, verbose):
            rejects += 1
            continue
        rejects = 0
        output = env.execute(code)
        shown = truncate(output, max_chars)
        traj.add_step(StepRecord(env.steps, role, None, act.thought, code, output, shown, is_error_output(output)))
        _log(verbose, f"  step {env.steps:>2} [{role}] {_short(code)}{'  -> ERROR' if is_error_output(output) else ''}")
        messages.extend(observation_messages(act, shown))


# =============================================================================== compacting baseline
def run_compacting(env: Any, llm: LLMClient, cfg: dict[str, Any], verbose: bool = True) -> tuple[str, Trajectory, dict]:
    run_cfg = cfg["run"]
    ccfg = cfg.get("compacting") or {}
    traj = Trajectory(env.task_id, mode="compacting", k=None)
    first = P.REACT_PROMPT.format(guide=P.APPWORLD_GUIDE, task_line=_task_line(env))
    try:
        return _compacting_loop(
            env, llm, traj, first, run_cfg["max_output_chars"], run_cfg["max_no_code_retries"],
            int(run_cfg.get("max_rejections_in_a_row", 3)), int(ccfg.get("keep_last_outputs", 5)),
            int(ccfg.get("compact_at_tokens", 8000)), int(run_cfg.get("max_calls", 4 * run_cfg["max_steps"])), verbose)
    except Exception as e:
        raise _attach(e, traj)


def _masked(messages: list[dict], obs_idx: list[int], keep_last: int) -> list[dict]:
    """What is sent: the full conversation, except outputs older than the last `keep_last` steps are
    replaced by a one-line note (the stored conversation keeps them, for the summary)."""
    old = set(obs_idx[:-keep_last]) if keep_last > 0 else set(obs_idx)
    out = []
    for i, m in enumerate(messages):
        if i in old:
            n = len(str(m.get("content", "")).splitlines())
            out.append({**m, "content": P.MASKED_OUTPUT.format(lines=n)})
        else:
            out.append(m)
    return out


def _prefix_estimate(sent: list[dict], prev: list[dict] | None, prompt_tokens: int) -> int:
    """Prompt tokens a provider's prefix cache could reuse: the messages identical to the previous
    request, from the start, as a share of this prompt (by characters)."""
    if not prev or not prompt_tokens:
        return 0
    import json as _json
    sizes = [len(_json.dumps(m, sort_keys=True, default=str)) for m in sent]
    same = 0
    for a, b in zip(sent, prev):
        if _json.dumps(a, sort_keys=True, default=str) != _json.dumps(b, sort_keys=True, default=str):
            break
        same += 1
    total = sum(sizes) or 1
    return round(prompt_tokens * sum(sizes[:same]) / total)


def _compacting_loop(env, llm, traj, first, max_chars, max_no_code, max_rejects, keep_last, compact_at, max_calls, verbose):
    messages: list[dict] = [{"role": "user", "content": first}]
    obs_idx: list[int] = []          # positions of step outputs in `messages`
    prev_sent: list[dict] | None = None
    no_code = rejects = calls = 0
    steps_at_compaction = -1
    compactions = 0
    while True:
        if env.completed():
            return "completed", traj, {"compactions": compactions}
        if env.out_of_steps:
            return "max_steps", traj, {"compactions": compactions}
        if calls >= max_calls:
            return "max_calls", traj, {"compactions": compactions}
        # compaction: the last prompt passed the limit, and something happened since the last compaction
        last_prompt = traj.calls[-1].usage.get("prompt_tokens", 0) if traj.calls else 0
        if last_prompt > compact_at and env.steps > steps_at_compaction and messages[-1]["role"] != "assistant":
            sent = _masked(messages, obs_idx, keep_last) + [{"role": "user", "content": P.COMPACT_REQUEST}]
            res = llm.chat(sent, tools=TOOLS)
            calls += 1
            traj.add_call("frontier", res.usage, None, produced_code=False, note="compaction", reasoning=res.reasoning)
            traj.calls[-1].cache_prefix_est = _prefix_estimate(sent, prev_sent, res.usage.prompt_tokens)
            summary = (res.content or "").strip() or (res.reasoning or "").strip() or _step_log(traj)
            messages = [{"role": "user", "content": first + P.COMPACT_RESUME.format(
                summary=summary, steps_used=env.steps, max_steps=env.max_steps)}]
            obs_idx = []
            prev_sent = None             # the new conversation shares only the first message's prefix
            steps_at_compaction = env.steps
            compactions += 1
            _log(verbose, f"  [frontier] compacted the history ({last_prompt} prompt tokens > {compact_at})")
            continue
        sent = _masked(messages, obs_idx, keep_last)
        res = llm.chat(sent, tools=TOOLS)
        calls += 1
        act = parse_action(res)
        code = act.code
        traj.add_call("frontier", res.usage, None, produced_code=bool(code), note=_call_note(res, act), reasoning=res.reasoning)
        traj.calls[-1].cache_prefix_est = _prefix_estimate(sent, prev_sent, res.usage.prompt_tokens)
        prev_sent = sent + [act.assistant_message]
        messages.append(act.assistant_message)
        if not code:
            no_code += 1
            _log(verbose, f"  [frontier] no code ({no_code}/{max_no_code})")
            if no_code >= max_no_code:
                return "no_code", traj, {"compactions": compactions}
            messages.extend(nudge_messages(act, P.NO_CODE_NUDGE))
            continue
        no_code = 0
        if _rejected(env, code, act, messages, traj, "frontier", None, rejects, max_rejects, verbose):
            rejects += 1
            continue
        rejects = 0
        output = env.execute(code)
        shown = truncate(output, max_chars)
        traj.add_step(StepRecord(env.steps, "frontier", None, act.thought, code, output, shown, is_error_output(output)))
        _log(verbose, f"  step {env.steps:>2} [frontier+compact] {_short(code)}{'  -> ERROR' if is_error_output(output) else ''}")
        obs = observation_messages(act, shown)
        obs_idx.append(len(messages))
        messages.extend(obs)


# =============================================================================== frontier + orchestrator
def run_orchestrated(env: Any, llm: LLMClient, cfg: dict[str, Any], verbose: bool = True) -> tuple[str, Trajectory, dict]:
    traj = Trajectory(env.task_id, mode="orchestrated", k=None)
    gstate = GlobalState(task_line=_task_line(env))
    gstate.view = "notes"
    try:
        return _orchestrated_loop(env, llm, cfg, traj, gstate, verbose)
    except Exception as e:
        raise _attach(e, traj)


def _orchestrated_loop(env, llm, cfg, traj, gstate, verbose):
    run_cfg = cfg["run"]
    max_chars = run_cfg["max_output_chars"]
    max_no_code = run_cfg["max_no_code_retries"]
    max_rejects = int(run_cfg.get("max_rejections_in_a_row", 3))
    max_fetches = int(cfg.get("score", {}).get("max_fetches_per_turn", 3))
    max_calls = int(run_cfg.get("max_calls", 4 * run_cfg["max_steps"]))   # safety net: never loop forever
    last = P.PLANNER_FIRST_TURN_NOTE
    messages: list | None = None
    no_code = rejects = fetches = calls = 0
    while True:
        if env.completed():
            return "completed", traj, {}
        if env.out_of_steps:
            return "max_steps", traj, {}
        if calls >= max_calls:
            return "max_calls", traj, {}
        if messages is None:   # a new turn: rebuild the whole prompt
            warning = P.SOLO_LAST_STEP if env.steps >= env.max_steps - 1 else ""
            turn = P.SOLO_TURN.format(
                notes=gstate.notes or "(none yet)",
                step_log=_step_log(traj),
                state=gstate.shared.state_text(env),
                reference=gstate.shared.reference_text(),
                last=last,
                steps_used=env.steps,
                max_steps=env.max_steps,
                warning=warning,
            )
            messages = [{"role": "user", "content": P.SOLO_PROMPT.format(guide=P.APPWORLD_GUIDE, task_line=gstate.task_line)
                         + "\n\n" + turn}]
            fetches = 0
        res = llm.chat(messages, tools=SOLO_TOOLS)
        calls += 1
        act = parse_action(res)
        if act.via_tool and act.tool_name == FETCH_TOOL_NAME:
            fetches += 1
            reply = _fetch(traj, act, max_chars) if fetches <= max_fetches else P.FETCH_LIMIT
            traj.add_call("frontier", res.usage, None, produced_code=False,
                          note=f"fetch:{act.arguments.get('step')}", reasoning=res.reasoning)
            messages.append(act.assistant_message)
            messages.extend(observation_messages(act, reply))
            continue
        code = act.code
        notes = planner_notes(act)
        if notes:
            gstate.notes = notes
        note = _call_note(res, act) or ("" if (notes or not code) else "no_notes")
        traj.add_call("frontier", res.usage, None, produced_code=bool(code), note=note, reasoning=res.reasoning)
        messages.append(act.assistant_message)
        if not code:
            no_code += 1
            _log(verbose, f"  [frontier] no code ({no_code}/{max_no_code})")
            if no_code >= max_no_code:
                return "no_code", traj, {}
            messages.extend(nudge_messages(act, P.SOLO_NO_CODE_NUDGE))
            continue
        no_code = 0
        if _rejected(env, code, act, messages, traj, "frontier", None, rejects, max_rejects, verbose):
            rejects += 1
            continue
        rejects = 0
        output = env.execute(code)
        gstate.shared.record_step(env, code, output)
        shown = truncate(output, max_chars)
        traj.add_step(StepRecord(env.steps, "frontier", None, act.thought, code, output, shown, is_error_output(output)))
        _log(verbose, f"  step {env.steps:>2} [frontier+orch] {_short(code)}{'  -> ERROR' if is_error_output(output) else ''}")
        last = P.PLANNER_NOTES_OWN_STEP.format(step=env.steps, code=code, output=shown)
        messages = None   # next turn starts from a fresh prompt


# =============================================================================== ScoRe
def _planner_turn(
    env: Any, planner: LLMClient, gstate: GlobalState, traj: Trajectory, window: int, cfg: dict[str, Any], verbose: bool
) -> tuple[str | None, str, str, bool, str | None]:
    """Ask the planner for an instruction block + one step.

    Returns (instructions, code, shown_output, output_already_in_tool_message, end_reason)."""
    max_no_code = cfg["run"]["max_no_code_retries"]
    max_chars = cfg["run"]["max_output_chars"]
    max_fetches = int(cfg["score"].get("max_fetches_per_turn", 3))
    tools = _planner_tools(gstate)
    max_rejects = int(cfg["run"].get("max_rejections_in_a_row", 3))
    failures = fetches = rejects = 0
    kept_instructions: str | None = None
    while True:
        res = planner.chat(gstate.planner_messages, tools=tools)
        act = parse_action(res, text_has_instructions=True)
        if act.via_tool and act.tool_name == FETCH_TOOL_NAME:
            fetches += 1
            reply = _fetch(traj, act, max_chars) if fetches <= max_fetches else P.FETCH_LIMIT
            traj.add_call("planner", res.usage, window, produced_code=False,
                          note=f"fetch:{act.arguments.get('step')}", reasoning=res.reasoning)
            _log(verbose, f"  [planner  w{window}] fetched output of step {act.arguments.get('step')}")
            gstate.planner_messages.append(act.assistant_message)
            gstate.planner_messages.extend(observation_messages(act, reply))
            if fetches > max_fetches + 2:  # it keeps fetching after the limit: treat as a format failure
                return None, "", "", False, "no_code"
            continue
        instructions = planner_instructions(res, act) or kept_instructions
        kept_instructions = instructions
        code = act.code or ""
        new_notes = planner_notes(act) if gstate.view == "notes" else None
        if new_notes:
            gstate.notes = new_notes
        note = _call_note(res, act) or ("" if instructions else "no_instructions")
        if gstate.view == "notes" and code and not new_notes:
            note = (note + " no_notes").strip()
        traj.add_call("planner", res.usage, window, produced_code=bool(code), note=note, reasoning=res.reasoning)
        gstate.planner_messages.append(act.assistant_message)
        if code and _in_delegation_phase(gstate, window) and not calls_complete_task(code):
            # Delegation phase: the planner doesn't run code; it becomes part of the executor's task.
            gstate.pending_delegated_code = code
            traj.calls[-1].note = (traj.calls[-1].note + " delegated_code").strip()
            _log(verbose, f"  [planner  w{window}] code passed to the executor (delegation phase): {_short(code)}")
            code = ""
        if code and not env.out_of_steps and _rejected(
            env, code, act, gstate.planner_messages, traj, "planner", window, rejects, max_rejects, verbose
        ):
            rejects += 1
            continue
        if instructions or code or gstate.pending_delegated_code:
            break
        failures += 1
        _log(verbose, f"  [planner] reply had no instructions or code ({failures}/{max_no_code})")
        if failures >= max_no_code:
            return None, "", "", False, "no_code"
        gstate.planner_messages.extend(nudge_messages(act, P.PLANNER_NO_FORMAT_NUDGE))

    if not code:
        if act.via_tool:  # a tool call with empty code still needs an answer
            gstate.planner_messages.extend(observation_messages(
                act, P.CODE_DELEGATED if gstate.pending_delegated_code else P.EMPTY_CODE))
        return instructions, "", "(the planner took no step this turn)", False, None
    if env.out_of_steps:
        return instructions, code, "", False, "max_steps"
    output = env.execute(code)
    gstate.shared.record_step(env, code, output)
    shown = truncate(output, max_chars)
    traj.add_step(StepRecord(env.steps, "planner", window, act.thought, code, output, shown, is_error_output(output)))
    _remember_step(gstate, env, "planner", window, act.thought, code, output)
    _log(verbose, f"  step {env.steps:>2} [planner  w{window}] {_short(code)}{'  -> ERROR' if is_error_output(output) else ''}")
    in_tool = act.via_tool
    if in_tool:
        gstate.planner_messages.extend(observation_messages(act, shown))
    if not instructions and not env.completed() and not env.out_of_steps:
        instructions = _ask_for_instructions(planner, gstate, traj, window, in_tool, shown, verbose)
        in_tool = True  # the step's output is now earlier in the conversation either way
    return instructions, code, shown, in_tool, None


def _remember_step(gstate: GlobalState, env: Any, actor: str, window: int | None, thought: str, code: str, output: str) -> None:
    """Retrieval: store what this step wrote and keep variable descriptions current."""
    if gstate.memory is None:
        return
    gstate.memory.record_step(env, env.steps, actor, window, thought, code, output, is_error_output(output))


def _planner_head(gstate: GlobalState, k: int, k_min: int, k_max: int) -> str:
    template = P.PLANNER_DELEGATE_PROMPT if gstate.planner_mode == "delegate_only" else P.PLANNER_PROMPT
    return template.format(guide=P.APPWORLD_GUIDE, k=k, k_min=k_min, k_max=k_max, task_line=gstate.task_line,
                           retrieval_note=_retrieval_note(gstate), inv_turns=gstate.investigation_turns)


def _in_delegation_phase(gstate: GlobalState, window: int) -> bool:
    return gstate.planner_mode == "delegate_only" and window > gstate.investigation_turns


def _retrieval_note(gstate: GlobalState) -> str:
    if gstate.memory is None:
        return ""
    return P.PLANNER_RETRIEVAL_NOTE_CONTEXT if gstate.memory.context_chunks else P.PLANNER_RETRIEVAL_NOTE


def _planner_tools(gstate: GlobalState) -> list[dict[str, Any]]:
    return PLANNER_NOTES_TOOLS if gstate.view == "notes" else PLANNER_TOOLS


def _fetch(traj: Trajectory, act: Any, max_chars: int) -> str:
    try:
        n = int(act.arguments.get("step"))
    except (TypeError, ValueError):
        n = -1
    for s in traj.steps:
        if s.step == n:
            return P.FETCH_RESULT.format(step=n, actor=s.actor, output=truncate(s.output, max_chars))
    return P.FETCH_NOT_FOUND.format(step=n, last=len(traj.steps))


def _step_log(traj: Trajectory) -> str:
    if not traj.steps:
        return "(no steps yet)"
    lines = []
    for s in traj.steps:
        first = (s.code.strip().splitlines() or [""])[0][:90]
        lines.append(f"{s.step:>3}  {s.actor:<8}  {'ERROR' if s.error else 'ok   '}  {first}")
    return "\n".join(lines)


def _ask_for_instructions(planner, gstate, traj, window, output_in_tool, shown, verbose) -> str | None:
    """The planner stepped but gave no instructions: ask once for just the instruction block."""
    _log(verbose, f"  [planner  w{window}] no executor instructions -> asking for them")
    ask = P.PLANNER_ASK_INSTRUCTIONS
    if not output_in_tool:
        ask = P.PLANNER_OUTPUT_INLINE.format(output=shown) + "\n\n" + ask
    gstate.planner_messages.append({"role": "user", "content": ask})
    res = planner.chat(gstate.planner_messages, tools=_planner_tools(gstate))
    act = parse_action(res, text_has_instructions=True)
    instructions = planner_instructions(res, act) or (res.content or "").strip() or None
    if gstate.view == "notes" and planner_notes(act):
        gstate.notes = planner_notes(act)
    traj.add_call("planner", res.usage, window, produced_code=False,
                  note="instructions_followup" if instructions else "instructions_followup_failed", reasoning=res.reasoning)
    gstate.planner_messages.append(act.assistant_message)
    if act.via_tool:  # it tried to run code again; answer the call without running it
        gstate.planner_messages.extend(observation_messages(act, P.INSTRUCTIONS_ONLY_NOT_RUN))
    return instructions


def _executor_window(
    env: Any, executor: LLMClient, gstate: GlobalState, lstate: LocalState, traj: Trajectory, k: int, cfg: dict[str, Any], verbose: bool
) -> str:
    """Run up to k executor steps. Returns the handback reason."""
    score_cfg = cfg["score"]
    max_chars = cfg["run"]["max_output_chars"]
    max_no_code = cfg["run"]["max_no_code_retries"]
    err_limit = score_cfg.get("handback_on_consecutive_errors") or 0
    allow_early = score_cfg.get("allow_early_handback", True)
    max_rejects = int(cfg["run"].get("max_rejections_in_a_row", 3))
    rejects = searches = 0
    memory = gstate.memory
    max_searches = int((cfg.get("retrieval") or {}).get("max_searches_per_window", 3))

    state_text, context_section = gstate.shared.state_text(env), ""
    if memory is not None:
        pk = memory.select(lstate.instructions, env, exclude_text=lstate.instructions)
        state_text = pk.var_text
        names = memory.all_var_names(env)
        if memory.context_chunks:
            context_section = P.EXECUTOR_CONTEXT_SECTION.format(chunks=pk.chunk_text, all_names=", ".join(names) or "(none yet)")
        else:
            context_section = P.EXECUTOR_VARS_NOTE
        lstate.retrieval = {**pk.log(), "searches": [], "vars_existing": names}
        _log(verbose, f"  [retrieval w{lstate.window}] sent {len(pk.var_names)} of {len(names)} variables"
                      f"{f', {len(pk.chunks)} context chunks' if memory.context_chunks else ''}"
                      f"{'' if pk.embeddings_used else ' (keyword matching only)'}")
    lstate.messages = [{
        "role": "user",
        "content": P.EXECUTOR_PROMPT.format(
            guide=P.APPWORLD_GUIDE,
            k=k,
            task_line=gstate.task_line,
            instructions=lstate.instructions,
            planner_code=lstate.planner_code or "# (no step)",
            planner_output=lstate.planner_output,
            notes_section=(P.EXECUTOR_NOTES_SECTION.format(notes=gstate.notes) if gstate.notes else ""),
            context_section=context_section,
            state=state_text,
            reference=gstate.shared.reference_text(),
        ),
    }]
    tools = EXECUTOR_RETRIEVAL_TOOLS if (memory is not None and memory.search_tool) else TOOLS
    no_code = 0
    while lstate.steps_taken < k:
        if env.completed():
            return "task_completed"
        if env.steps >= env.max_steps - 1:
            # The last environment step is always kept for the planner.
            return "step_budget_reserved_for_planner"
        res = executor.chat(lstate.messages, tools=tools)
        act = parse_action(res)
        if memory is not None and memory.search_tool and act.via_tool and act.tool_name == SEARCH_TOOL_NAME:
            # A search doesn't use an environment step. (Check this before reading code: the
            # search query would otherwise be taken for code.)
            searches += 1
            query = str(act.arguments.get("query", "")).strip()
            reply = memory.search(query, env) if searches <= max_searches and query else P.SEARCH_LIMIT
            traj.add_call("executor", res.usage, lstate.window, produced_code=False, note=f"search:{query[:80]}",
                          reasoning=res.reasoning)
            lstate.messages.append(act.assistant_message)
            lstate.messages.extend(observation_messages(act, reply))
            if lstate.retrieval is not None:
                lstate.retrieval["searches"].append(query)
            _log(verbose, f"  [executor w{lstate.window}] searched context: {query[:80]}")
            if searches > max_searches + 2:
                return "executor_no_code"
            continue
        code = act.code
        handback = extract_handback(res.content) if (allow_early and not code) else None
        traj.add_call("executor", res.usage, lstate.window, produced_code=bool(code),
                      note="handback" if handback else _call_note(res, act), reasoning=res.reasoning)
        lstate.messages.append(act.assistant_message)
        if handback:
            _log(verbose, f"  [executor w{lstate.window}] HANDBACK: {handback}")
            return f"executor_handback: {handback}"
        if not code:
            no_code += 1
            if no_code >= max_no_code:
                return "executor_no_code"
            lstate.messages.extend(nudge_messages(act, P.EXECUTOR_NO_CODE_NUDGE))
            continue
        no_code = 0
        if calls_complete_task(code):
            # Only the planner may finish the task. Don't run this; pass it to the planner as a proposal.
            lstate.proposed_final_code = code
            lstate.proposed_final_thought = act.thought
            _log(verbose, f"  [executor w{lstate.window}] proposed finishing the task -> handing back")
            return "executor_ready_to_finish"
        if _rejected(env, code, act, lstate.messages, traj, "executor", lstate.window, rejects, max_rejects, verbose):
            rejects += 1
            continue
        rejects = 0
        output = env.execute(code)
        gstate.shared.record_step(env, code, output)
        shown = truncate(output, max_chars)
        err = is_error_output(output)
        rec = StepRecord(env.steps, "executor", lstate.window, act.thought, code, output, shown, err)
        traj.add_step(rec)
        _remember_step(gstate, env, "executor", lstate.window, act.thought, code, output)
        lstate.step_records.append(rec)
        lstate.steps_taken += 1
        _log(verbose, f"  step {env.steps:>2} [executor w{lstate.window}] {_short(code)}{'  -> ERROR' if err else ''}")
        lstate.consecutive_errors = lstate.consecutive_errors + 1 if err else 0
        if err_limit and lstate.consecutive_errors >= err_limit:
            return f"consecutive_errors ({err_limit})"
        lstate.messages.extend(observation_messages(act, shown))
    if env.completed():
        return "task_completed"
    return f"budget_exhausted (k={k})"


def _planner_update_message(lstate: LocalState | None, planner_output: str, output_in_tool: bool, reason: str, env: Any) -> str:
    if lstate is None or not lstate.step_records:
        section = P.EXECUTOR_SECTION_NONE
    else:
        parts = [P.EXECUTOR_SECTION_HEADER.format(n=len(lstate.step_records))]
        for i, s in enumerate(lstate.step_records, 1):
            parts.append(P.EXECUTOR_STEP.format(i=i, thought=s.thought or "(no thought)", code=s.code, output=s.output_shown))
        section = "\n\n".join(parts)
    if lstate is not None and lstate.proposed_final_code:
        section += "\n\n" + P.EXECUTOR_PROPOSAL.format(
            thought=lstate.proposed_final_thought or "(no thought)", code=lstate.proposed_final_code
        )
    msg = P.PLANNER_UPDATE.format(
        planner_output_section=P.PLANNER_OUTPUT_IN_TOOL if output_in_tool else P.PLANNER_OUTPUT_INLINE.format(output=planner_output),
        executor_section=section,
        reason=reason,
        steps_used=env.steps,
        max_steps=env.max_steps,
    )
    if env.steps >= env.max_steps - 1:
        msg += "\n\n" + P.PLANNER_LAST_STEP
    return msg


def _since_last_turn(lstate: LocalState, planner_step: int | None, reason: str, env: Any) -> str:
    """Notes view: the full outputs of only the steps taken since the planner's last turn."""
    parts = []
    if lstate.planner_code:
        parts.append(P.PLANNER_NOTES_OWN_STEP.format(step=planner_step, code=lstate.planner_code, output=lstate.planner_output))
    if lstate.step_records:
        parts.append(P.EXECUTOR_SECTION_HEADER.format(n=len(lstate.step_records)))
        for s in lstate.step_records:
            parts.append(P.EXECUTOR_STEP.format(i=f"{s.step}", thought=s.thought or "(no thought)", code=s.code, output=s.output_shown))
    else:
        parts.append(P.EXECUTOR_SECTION_NONE)
    if lstate.proposed_final_code:
        parts.append(P.EXECUTOR_PROPOSAL.format(thought=lstate.proposed_final_thought or "(no thought)", code=lstate.proposed_final_code))
    parts.append(P.NOTES_SINCE_FOOTER.format(reason=reason, steps_used=env.steps, max_steps=env.max_steps))
    if env.steps >= env.max_steps - 1:
        parts.append(P.PLANNER_LAST_STEP)
    return "\n\n".join(parts)


def _notes_view_messages(gstate: GlobalState, traj: Trajectory, k: int, k_min: int, k_max: int, env: Any) -> list[dict[str, str]]:
    """Notes view: build the planner's whole prompt from scratch for this turn."""
    head = _planner_head(gstate, k, k_min, k_max)
    turn = P.PLANNER_NOTES_TURN.format(
        notes=gstate.notes or "(none yet)",
        step_log=_step_log(traj),
        state=gstate.shared.state_text(env),
        reference=gstate.shared.reference_text(),
        since=gstate.since_last_turn or P.PLANNER_FIRST_TURN_NOTE,
    )
    return [{"role": "user", "content": head + "\n\n" + P.PLANNER_NOTES_MEMORY + "\n\n" + turn}]


def run_score(env: Any, planner: LLMClient, executor: LLMClient, cfg: dict[str, Any], verbose: bool = True) -> tuple[str, Trajectory, dict]:
    score_cfg = cfg["score"]
    # Legacy key 'k' still accepted as k_default.
    k_default = int(score_cfg.get("k_default", score_cfg.get("k", 3)))
    k_min = int(score_cfg.get("k_min", 1))
    k_max = int(score_cfg.get("k_max", 8))
    dynamic = bool(score_cfg.get("dynamic_k", True))
    traj = Trajectory(env.task_id, mode="score", k=k_default)
    gstate = GlobalState(task_line=_task_line(env))
    gstate.view = str(score_cfg.get("planner_view", "full"))
    if gstate.view not in ("full", "notes"):
        raise ValueError(f"score.planner_view must be 'full' or 'notes', not {gstate.view!r}")
    gstate.planner_mode = str(score_cfg.get("planner_mode", "act"))
    if gstate.planner_mode not in ("act", "delegate_only"):
        raise ValueError(f"score.planner_mode must be 'act' or 'delegate_only', not {gstate.planner_mode!r}")
    gstate.investigation_turns = int(score_cfg.get("investigation_turns", 2))
    # Retrieval: a fresh memory for this task only (nothing is kept between tasks).
    gstate.memory = build_memory(cfg, on_usage=lambda u: traj.add_call("embedder", u, None, False, "embed"))
    gstate.planner_messages = [{
        "role": "user",
        "content": _planner_head(gstate, k_default, k_min, k_max) + "\n\n" + P.PLANNER_FIRST_TURN_NOTE,
    }]

    try:
        end_reason = _score_loop(env, planner, executor, cfg, verbose, k_default, k_min, k_max, dynamic, traj, gstate)
    except Exception as e:
        raise _attach(e, traj)
    return end_reason, traj, _windows_info(gstate)


def _windows_info(gstate: GlobalState) -> dict:
    return {
        "windows": [
            {
                "window": w.window,
                "planner_step": w.planner_step,
                "executor_steps": w.executor_steps,
                "handback_reason": w.handback_reason,
                "instructions": w.instructions,
                "notes": w.notes,
                "granted_k": w.granted_k,
                "declared_k": w.declared_k,
                "k_source": w.k_source,
                "stale_instructions": w.stale_instructions,
                **({"retrieval": w.retrieval} if w.retrieval is not None else {}),
                **({"phase": w.phase, "delegated_code": w.delegated_code, "lookup": w.lookup} if w.phase else {}),
            }
            for w in gstate.windows
        ]
    }


def _score_loop(env, planner, executor, cfg, verbose, k_default, k_min, k_max, dynamic, traj, gstate) -> str:
    window = 0
    last_instructions = "(none yet)"
    end_reason = ""
    max_windows = int(cfg["run"].get("max_windows", 2 * cfg["run"]["max_steps"]))   # safety net
    while True:
        if env.completed():
            end_reason = "completed"
            break
        if env.out_of_steps:
            end_reason = "max_steps"
            break
        if window >= max_windows:
            end_reason = "max_windows"
            break
        window += 1
        if gstate.view == "notes":
            gstate.planner_messages = _notes_view_messages(gstate, traj, k_default, k_min, k_max, env)
        phase = ""
        if gstate.planner_mode == "delegate_only":
            phase = "delegate" if _in_delegation_phase(gstate, window) else "investigate"
            note = (P.PHASE_DELEGATION if phase == "delegate"
                    else P.PHASE_INVESTIGATION.format(n=window, total=gstate.investigation_turns))
            gstate.planner_messages[-1] = {**gstate.planner_messages[-1],
                                           "content": gstate.planner_messages[-1]["content"] + note}
        gstate.pending_delegated_code = ""
        instructions, code, p_output, in_tool, stop = _planner_turn(env, planner, gstate, traj, window, cfg, verbose)
        if gstate.pending_delegated_code:
            instructions = (instructions or "SUBGOAL: run the planner's code below and print its results") + \
                P.DELEGATED_CODE_SECTION.format(code=gstate.pending_delegated_code)
        wrec = WindowRecord(window=window, instructions=instructions, planner_step=env.steps if code else None,
                            notes=gstate.notes if gstate.view == "notes" else None, phase=phase,
                            delegated_code=bool(gstate.pending_delegated_code), lookup=lookup_line(instructions))
        gstate.pending_delegated_code = ""
        gstate.windows.append(wrec)
        if stop:
            end_reason = stop
            break
        wrec.stale_instructions = not instructions
        if instructions:
            last_instructions = instructions
        elif verbose:
            _log(verbose, f"  [planner  w{window}] no new instructions: reusing the previous block")
        if env.completed():
            end_reason = "completed"
            break

        gstate.shared.record_text(env, last_instructions)   # look up every API the instructions name
        if gstate.memory is not None and instructions:
            gstate.memory.record_text("instructions", instructions, window, "planner")

        # Resolve this window's executor budget.
        raw_k = declared_k(last_instructions)
        wrec.declared_k = raw_k
        if gstate.planner_mode == "delegate_only" and raw_k == 0:
            window_k = 0                      # a lookup-only turn: the executor doesn't run
            wrec.k_source = "lookup_only"
        elif dynamic and raw_k is not None:
            window_k = max(k_min, min(k_max, raw_k))
            wrec.k_source = "declared"
        else:
            window_k = k_default
            wrec.k_source = "default" if dynamic else "static"
        wrec.granted_k = window_k

        lstate = LocalState(window=window, instructions=last_instructions, planner_code=code, planner_output=p_output)
        if window_k > 0:
            reason = _executor_window(env, executor, gstate, lstate, traj, window_k, cfg, verbose)
        else:
            reason = "lookup only (no executor window)" if wrec.k_source == "lookup_only" else "k=0 (no executor)"
        wrec.executor_steps = [s.step for s in lstate.step_records]
        wrec.handback_reason = reason
        if gstate.memory is not None:
            if reason.startswith("executor_handback:"):
                gstate.memory.record_text("handback", reason.split(":", 1)[1], window, "executor")
            if lstate.retrieval is not None:
                used: set[str] = set()
                for s in lstate.step_records:
                    used |= names_loaded(s.code)
                existing = set(lstate.retrieval.pop("vars_existing", []))   # variables that existed when it started
                sent = set(lstate.retrieval["vars_sent"])
                lstate.retrieval["vars_available"] = len(existing)
                lstate.retrieval["vars_used"] = sorted(used & existing)
                lstate.retrieval["vars_used_not_sent"] = sorted((used & existing) - sent)
                wrec.retrieval = lstate.retrieval
        if gstate.view == "notes":
            gstate.since_last_turn = _since_last_turn(lstate, wrec.planner_step, reason, env)
        else:
            gstate.planner_messages.append({"role": "user", "content": _planner_update_message(lstate, p_output, in_tool, reason, env)})

    return end_reason