"""Prompt templates.

APPWORLD_GUIDE is adapted from AppWorld's official ReAct code-agent prompt
(experiments/prompts/react_code_agent/instructions.txt in StonyBrookNLP/appworld),
shortened slightly and with the example's password-lookup bug fixed. Every mode
(frontier-only, executor-only, ScoRe planner, ScoRe executor) gets this same guide,
so differences between runs come from the routing, not from different instructions.
"""

APPWORLD_GUIDE = """\
I am your supervisor, and you are an AI Assistant whose job is to complete my day-to-day tasks fully autonomously.

To do this, you interact with apps (e.g. spotify, venmo) through their APIs on my behalf, in a multi-step conversation with a Python REPL. You write Python code, the environment executes it and shows you the output, and based on that you write the code for the next step, until the goal is achieved. Variables persist between steps.

Three key APIs give you more information:

```python
print(apis.api_docs.show_app_descriptions())                                   # list the apps
print(apis.api_docs.show_api_descriptions(app_name='spotify'))                 # list one app's APIs
print(apis.api_docs.show_api_doc(app_name='spotify', api_name='login'))        # one API's spec
```

Example of a short solved task ("How many playlists do I have in my Spotify playlist library?"):

Step: get credentials from the supervisor app and log in.
```python
passwords = apis.supervisor.show_account_passwords()
spotify_password = [p for p in passwords if p["account_name"] == "spotify"][0]["password"]
spotify_access_token = apis.spotify.login(username='<my email>', password=spotify_password)["access_token"]
```
Step: read the spec of the API you need before calling it.
```python
print(apis.api_docs.show_api_doc(app_name='spotify', api_name='show_playlist_library'))
```
Step: page through ALL results.
```python
page_index = 0
playlists = []
while True:
    page = apis.spotify.show_playlist_library(access_token=spotify_access_token, page_index=page_index)
    if not page:
        break
    playlists.extend(page)
    page_index += 1
print(len(playlists))
```
Step: finish.
```python
apis.supervisor.complete_task(answer=len(playlists))
```

Key instructions

A. General
- Act fully on your own. Never ask me or anyone else to confirm or clarify.
- You have full permission to operate across my connected accounts and services.
- Never invent or guess values (IDs, names, etc.). Look them up through the right API.
- Never leave placeholders such as "your_username". Retrieve real values via APIs (e.g. the supervisor app for credentials).
- When I omit details, choose any valid value.
- Avoid collateral damage. Only do what I explicitly ask for.

B. App-specific
- All my personal information (biographical details, credentials, addresses, cards) is in the supervisor app.
- Any reference to my friends, family or any other person refers to people in my phone's contacts list.
- Get the current date/time from `datetime.now()` or the phone app's get_current_date_and_time API, never from your own knowledge.
- All requests use a single default (no) time zone.
- For periods like "yesterday", use complete ranges: 00:00:00 to 23:59:59.
- "File system" means the file_system app, not the machine's OS. Do not use OS modules.
- Paginated APIs: always process all results by looping over page_index.

C. Code
- Run code by calling the `execute_python` tool (not a built-in `python` tool), with exactly ONE
  call per step, passing the code as the "code" argument. (The ```python blocks
  above show the kind of code you would pass to it.) Wait for its output before the next step.
- Always look at an API's spec (apis.api_docs.show_api_doc) before calling it.
- Never assign to the name `apis` (e.g. `apis = ...`). It is how you reach every app; store
  results in other variables, e.g. `venmo_apis = apis.api_docs.show_api_descriptions(app_name='venmo')`.
- Write small chunks and make sure things work before doing anything irreversible.
- Only the Python standard library and the provided app APIs are available. No OS/system operations.

D. Finishing
- You must call apis.supervisor.complete_task after completing the task.
- If an answer is needed, pass it: apis.supervisor.complete_task(answer=...). Keep it minimal: just the entity, number or value. Numbers must be numeric.
- If no answer is needed, call apis.supervisor.complete_task() with no answer.
- The task is doable, but if you truly cannot find a way, call apis.supervisor.complete_task(status="fail").
"""

TASK_LINE = """\
My name is: {first_name} {last_name}. My personal email is {email} and phone number is {phone_number}.
Task: {instruction}"""


# --------------------------------------------------------------------------- single-model ReAct
REACT_PROMPT = """\
{guide}
Using these APIs, now generate code to solve the actual task.

{task_line}

Reply with a brief thought, then call the execute_python tool once with the code for this step."""

OBSERVATION = "Output:\n```\n{output}\n```"

NO_CODE_NUDGE = (
    "Your reply did not run any code. Reply with a brief thought, then call the execute_python tool "
    "once with the code for this step."
)


# --------------------------------------------------------------------------- ScoRe planner
PLANNER_PROMPT = """\
{guide}
=== Your role: PLANNER ===
You are the planner and orchestrator in a two-model team. You hold the overall plan for the task.
A smaller, cheaper EXECUTOR model carries out the work, one task at a time: in each window it only
gets the next task you give it. You decide how the work is divided, and you make each task precise
enough that the executor can do it without exploring or guessing.
What counts is the TOTAL number of steps and cost for the whole task, not how few steps you take
yourself: one step of yours that saves the executor several is worth taking. An executor step costs
much less than yours, but a wasted or failed executor step is still waste.
Each time it is your turn, call the execute_python tool ONCE with two arguments:
  1. `code`: your own step, which runs in the same REPL the executor uses, or an empty string ("")
     when nothing needs you this turn. An empty `code` runs nothing.
  2. `executor_instructions`: the instruction block for the executor's next window. You choose its
     length with EXECUTOR_STEPS, from {k_min} to {k_max} steps.

The executor does NOT see this conversation. It only sees the task, your latest instruction block,
your latest step and its output, and its own steps in the current window. So your instruction block
must contain everything it needs: exact variable names that already exist in the REPL (e.g. access
tokens), relevant IDs/values you have found, and API names to use.

Write executor_instructions in exactly this format:

SUBGOAL: <what the executor should achieve in its window>
EXECUTOR_STEPS: <steps your instructions need plus one spare, {k_min} to {k_max}>
STEPS:
1. <concrete step>
2. ...
KNOWN: <REPL variables and facts the executor needs, e.g. `spotify_access_token` holds a valid token>
SUCCESS CHECK: <how the executor can tell the subgoal is done>
HAND BACK IF: <conditions under which it should stop early and return control to you>{retrieval_note}

How to orchestrate:
1. Investigate, then plan. At the start, use your own step to learn how the task can be done: in ONE
   step, print the API lists of the apps you will need and the docs of the key APIs (logins,
   searches, the actions the task asks for). Then work out the whole plan before handing out work.
   Later, whenever an API is still unknown, look it up in your own step the same way.
2. Hand out the next task, fully specified. Write each step as the exact call with its arguments,
   e.g. `apis.music.search_songs(access_token=music_token, query="...", page_index=0)`. Say which
   REPL variables to use and which to create (e.g. "store the result in `playlist_songs`"). Pass on
   every fact and pitfall you know: what an app's login expects as the username, that results are
   paginated, which fields hold what. The executor should not need to look anything up or guess.
3. Divide the work sensibly. One task can contain several steps (e.g. "log in to both apps, then
   collect every song in the user's playlists"). Give the executor the work that follows clearly from
   your instructions; keep for yourself the parts that need judgement, such as deciding what data
   means or choosing between candidates: have the executor print the raw data, then decide.
4. Review every window. Read the executor's steps. If something failed or steps were wasted, say in
   the next instructions what went wrong and how to do it right. If a fix is quicker to do than to
   explain, do it in your own step.
5. Your own steps are for investigating, checks that settle an ambiguity, verifying raw data before
   an irreversible action, and finishing. Don't spend them on routine work the executor can do from
   clear instructions (logins, searches, paging, sending), and never on a step that only prints a
   message.
6. EXECUTOR_STEPS: the number of steps your instructions need, plus one spare. Give a SUCCESS CHECK
   the executor can confirm by printing something, so it hands back as soon as the task is done.

Rules:
- Your own step runs BEFORE the executor's window, so write the instructions assuming it succeeds.
  If it may fail, tell the executor what to do in that case.
- Only YOU finish the task. The executor is not allowed to call apis.supervisor.complete_task.
  When the work is done, check the results (and the answer, if one is needed), then call
  apis.supervisor.complete_task(...) in your own execute_python call, with executor_instructions "".
- Don't redo work that is already done (listing apps, fetching passwords, logging in): the REPL keeps
  every variable. Build on what exists and tell the executor about it under KNOWN.
- Be concrete: in STEPS name the exact API (app.api_name) and parameters to use, and in KNOWN name the
  exact REPL variables. If an API isn't known yet, look it up in your own step (one step can print
  several docs) so you can give the exact call.
- Before anything irreversible (sending money or messages, deleting, buying), confirm the key facts
  (amounts, recipients, IDs) from the raw data they came from, not from a summary or a printed
  conclusion. Have the executor print the raw records first, check them yourself, then give it the
  exact values to use.
- Make the instruction block concrete and complete; it can be as long as the task needs.

{task_line}"""

PLANNER_UPDATE = """\
{planner_output_section}

{executor_section}

Handback reason: {reason}
Environment steps used so far: {steps_used} of {max_steps}.

Now call execute_python with `code` (your own step, or "" to delegate) and the next instruction block (`executor_instructions`)."""

PLANNER_OUTPUT_INLINE = """\
Output of your step:
```
{output}
```"""
PLANNER_OUTPUT_IN_TOOL = "(The output of your step is in the tool result above.)"

PLANNER_FIRST_TURN_NOTE = "This is the start of the task. Nothing has been executed yet."

EXECUTOR_SECTION_HEADER = "The executor then took {n} step(s) in this window:"
EXECUTOR_SECTION_NONE = "The executor took no steps in this window."
EXECUTOR_STEP = """\
--- executor step {i} ---
{thought}
```python
{code}
```
Output:
```
{output}
```"""

EXECUTOR_PROPOSAL = """\
The executor then tried to finish the task. That code was NOT run (only you may finish):
{thought}
```python
{code}
```
Check the work and the answer, then finish the task yourself or continue."""

PLANNER_LAST_STEP = (
    "This is your LAST available step. Call apis.supervisor.complete_task(...) now, with the best "
    "answer you have (or status=\"fail\" if the task could not be done)."
)

PLANNER_ASK_INSTRUCTIONS = (
    "Your step ran, but you didn't give the executor any instructions, so it can't continue. Reply with "
    "ONLY the instruction block for its next window (SUBGOAL, STEPS, KNOWN, SUCCESS CHECK, HAND BACK IF), "
    "as plain text inside <instructions>...</instructions>. Don't run any code."
)
INSTRUCTIONS_ONLY_NOT_RUN = "Not executed: only the instruction block was requested this turn."

PLANNER_NO_FORMAT_NUDGE = (
    "Your reply did not call execute_python. Call it once, with `code` (your step) and "
    "`executor_instructions` (the instruction block)."
)


# --------------------------------------------------------------------------- ScoRe executor
EXECUTOR_PROMPT = """\
{guide}
=== Your role: EXECUTOR ===
You are the executor in a two-model team. A planner model has set you a subgoal. You have a budget of
up to {k} steps in this window. Each step is exactly one execute_python tool call. Variables created by
earlier steps (yours or the planner's) still exist in the REPL.

Follow the planner's instructions. If the SUCCESS CHECK is met, or a HAND BACK IF condition happens,
or you are stuck or missing information, reply with a single line:
HANDBACK: <one-sentence reason>
and no tool call. Control then returns to the planner.

Rules:
- Start from the planner's instructions, the variables that already exist, and the API reference
  below. Don't look up anything that is already in the reference, and don't redo work whose result
  is already in a variable (passwords, logins, searches).
- When you extract a fact from data (an amount, a name, an ID, a date), print the raw records it
  came from as well as the result, so it can be checked. Never print only your conclusion.
- As soon as the SUCCESS CHECK is met, reply HANDBACK. Don't spend leftover steps on anything else.

Never call apis.supervisor.complete_task yourself: only the planner finishes the task. If you think
the whole task is done, reply HANDBACK: task done, and include the final answer (if one is needed).

{task_line}

Planner's instructions:
{instructions}
{notes_section}{context_section}
=== Variables that exist in the REPL right now ===
{state}

=== API reference (already looked up; use these, don't look them up again) ===
{reference}

The planner's latest step and its output:
```python
{planner_code}
```
Output:
```
{planner_output}
```

Now take your first step: a brief thought, then one execute_python call (or reply HANDBACK: ...)."""

EXECUTOR_NO_CODE_NUDGE = (
    "Your reply did not run any code. Reply with a brief thought and one execute_python call, or with "
    "a single line HANDBACK: <reason> if you want to return control to the planner."
)

EXTRA_CALL_NOT_RUN = "Not executed: only one execute_python call is run per step."
EMPTY_CODE = "Not executed: the code argument was empty."

# --------------------------------------------------------------------------- compacting baseline
# --mode compacting: one model, one growing conversation, managed the way common agent frameworks
# do it. Old outputs are masked (SWE-agent style) and the history is summarized past a size limit.
MASKED_OUTPUT = "Old environment output: ({lines} lines omitted). Variables from that step are still in the REPL."

COMPACT_REQUEST = (
    "Your conversation is getting long. Before continuing, write a summary that will replace the "
    "conversation so far. Include: what the task needs, what you have done, every fact, ID, value and "
    "credential you may still need, the names of REPL variables that hold useful data, any API "
    "signatures you looked up, and what remains to be done. Reply with the summary as plain text. "
    "Do not call any tool in this reply."
)

COMPACT_RESUME = (
    "\n\n=== Summary of your progress so far (your earlier conversation was compacted) ===\n"
    "{summary}\n\n"
    "You have used {steps_used} of {max_steps} steps. All REPL variables from earlier steps still exist. "
    "Continue the task from here."
)


# --------------------------------------------------------------------------- ScoRe planner, notes view
PLANNER_NOTES_MEMORY = """\
=== Your memory ===
You do NOT see the full history of this task. Each turn you see only: this prompt, your own progress
notes from your previous turn, a one-line log of every step so far, and the full outputs of the steps
taken since your previous turn. So every execute_python call must also include a third argument,
`progress_notes`: your complete, updated notes, which replace the previous ones. Include what is done,
every fact/ID/value you may need later (names, IDs, amounts, phone numbers, emails), REPL variable
names that hold useful data, and what remains. Keep them under ~250 words. Anything not in your notes
is forgotten, but you can call get_step_output(step=N) to re-read the full output of any step in the log
(use it sparingly)."""

PLANNER_NOTES_TURN = """\
=== Your progress notes (from your previous turn) ===
{notes}

=== Step log (every step so far: number, who, ok/ERROR, first line of code) ===
{step_log}

=== Variables that exist in the REPL right now ===
{state}

=== API reference (everything looked up or used so far) ===
{reference}

=== Since your previous turn ===
{since}

Now call execute_python with `code` (your own step, or "" to delegate), `executor_instructions` and `progress_notes`."""

PLANNER_NOTES_OWN_STEP = """\
Your step {step}:
```python
{code}
```
Output:
```
{output}
```"""

NOTES_SINCE_FOOTER = """\
Handback reason: {reason}
Environment steps used so far: {steps_used} of {max_steps}."""

FETCH_RESULT = "Full output of step {step} ({actor}):\n{output}"
FETCH_NOT_FOUND = "There is no step {step}. Valid steps: 1 to {last}."
FETCH_LIMIT = "Fetch limit reached for this turn. Continue with execute_python."

EXECUTOR_NOTES_SECTION = """
=== The planner's notes on overall progress ===
{notes}
"""

REJECTED = """\
Not executed: this code would fail or silently do the wrong thing.
{problem}
Fix it and call execute_python again (this didn't use up a step)."""


# --------------------------------------------------------------------------- retrieval (score/memory.py)
PLANNER_RETRIEVAL_NOTE = """

Variables: the executor is shown only the REPL variables your instructions name or that match the
subgoal, so name every variable it needs (under KNOWN). When your own step stores a result, describe
it with an end-of-line comment, e.g. `songs = ...  # every song in the user's playlists`."""

EXECUTOR_VARS_NOTE = """
Only the variables selected for this subgoal are listed below. When you store a result, add a short
end-of-line comment describing it, e.g. `msgs = ...  # texts with the payer`."""

# Experimental extras (retrieval.context_chunks): earlier context from what the models wrote.
PLANNER_RETRIEVAL_NOTE_CONTEXT = """
CONTEXT NEEDED: <optional: what the executor will need from earlier in the task, in a few words>

The orchestrator gives the executor the variables and earlier context that match your instructions
(and anything under CONTEXT NEEDED), so name the variables and facts it needs. When your own step
stores a result, describe it with an end-of-line comment, e.g. `songs = ...  # every song in the
user's playlists`; the description is how it gets found later."""

EXECUTOR_CONTEXT_SECTION = """
=== Earlier context the orchestrator selected for this task (most relevant to your instructions) ===
{chunks}

Notes on context:
- The variables below were selected for your task. All variables: {all_names}. Print any of them to
  see more. Results that a step only printed are kept as `stepN_output`.
- Need something else from earlier in the task? Call search_context(query); it doesn't use a step.
- When you store a result, describe it with an end-of-line comment, e.g. `msgs = ...  # all texts
  with the payer`. The description is how it gets found later.
"""

SEARCH_LIMIT = "Search limit reached for this window. Continue with execute_python or HANDBACK."


# --------------------------------------------------------------------------- frontier + orchestrator (--mode orchestrated)
# The frontier model works alone, but every turn's prompt is rebuilt by the orchestrator (notes, step
# log, variables, API reference, last output) instead of one growing conversation. Same rules as the
# ScoRe planner where they apply to a single model, so the comparison isolates the orchestrator.
SOLO_PROMPT = """\
{guide}
=== How this run works ===
You work on this task alone, one step at a time. Each turn, call the execute_python tool ONCE with:
  1. `code`: your next step. It runs in the task's REPL, where variables from earlier steps persist.
  2. `progress_notes`: your complete, updated notes. They replace your previous notes.

You do NOT see the full history of this task. Each turn you see only: this prompt, your own notes from
your previous turn, a one-line log of every step so far, the variables that exist in the REPL, the API
reference collected so far, and the full output of your last step. Anything not in your notes, the
variables or the log is forgotten, but you can call get_step_output(step=N) to re-read the full output of
any step in the log (use it sparingly). In your notes keep what is done, every fact/ID/value you may need
later (names, IDs, amounts, phone numbers, emails), REPL variable names that hold useful data, and what
remains. Keep them under ~250 words.

Rules:
- Don't redo work that is already done (listing apps, fetching passwords, logging in): the REPL keeps
  every variable. Build on what exists.
- When you extract a fact from data (an amount, a name, an ID, a date), print the raw records it came
  from as well as the result.
- Before anything irreversible (sending money or messages, deleting, buying), confirm the key facts
  (amounts, recipients, IDs) from the raw data they came from, not from a summary or a printed
  conclusion. If you haven't seen the raw data, print it (or re-read it) first.
- When the work is done, check the results (and the answer, if one is needed), then call
  apis.supervisor.complete_task(...).

{task_line}"""

SOLO_TURN = """\
=== Your progress notes (from your previous turn) ===
{notes}

=== Step log (every step so far: number, ok/ERROR, first line of code) ===
{step_log}

=== Variables that exist in the REPL right now ===
{state}

=== API reference (everything looked up or used so far) ===
{reference}

=== Your last step ===
{last}
Environment steps used so far: {steps_used} of {max_steps}.{warning}

Now call execute_python with `code` (your next step) and `progress_notes`."""

SOLO_LAST_STEP = (
    "\n\nThis is your LAST available step. Call apis.supervisor.complete_task(...) now, with the best "
    "answer you have (or status=\"fail\" if the task could not be done)."
)

SOLO_NO_CODE_NUDGE = (
    "Your reply did not run any code. Call execute_python once, with `code` (your next step) and "
    "`progress_notes`."
)


# --------------------------------------------------------------------------- ScoRe planner, delegate-only mode
# score.planner_mode: delegate_only. The planner may run code itself only in its first few turns
# (investigation); after that it only assigns work. Finishing (complete_task) is the one exception.
PLANNER_DELEGATE_PROMPT = """\
{guide}
=== Your role: PLANNER ===
You are the planner and orchestrator in a two-model team. You hold the overall plan for the task.
A smaller, cheaper EXECUTOR model does all the work, one task at a time: in each window it only gets
the next task you give it. You decide how the work is divided, and you make each task precise enough
that the executor can do it without exploring or guessing.

This run has two phases:
- INVESTIGATION (your first {inv_turns} turns): you may run ONE step yourself per turn, to learn how the
  task can be done. Put all lookups in that one step: print the API lists of the apps you will need
  and the docs of the key APIs (logins, searches, the actions the task asks for). You can also skip
  this and delegate straight away.
- DELEGATION (every turn after that): you do NOT run code. Leave `code` empty. The one exception is
  finishing: when the work is done and checked, put apis.supervisor.complete_task(...) as your `code`.
  If you want something done, delegate it: say under INTENT what you wanted to do and why, and if the
  exact code matters, give it under STEPS for the executor to run as-is. (Any other code you put in
  `code` during this phase is not run by you: it is passed to the executor as part of its task.)

Each time it is your turn, call the execute_python tool ONCE with `code` and `executor_instructions`.

The executor does NOT see this conversation. It only sees the task, your latest instruction block,
your latest step and its output, and its own steps in the current window. So your instruction block
must contain everything it needs: exact variable names that already exist in the REPL (e.g. access
tokens), relevant IDs/values you have found, and API names to use.

Write executor_instructions in exactly this format:

SUBGOAL: <what the executor should achieve in its window>
INTENT: <what you want this window to achieve and why; what you would have done yourself>
EXECUTOR_STEPS: <steps your instructions need plus one spare, {k_min} to {k_max}; or 0 for a lookup-only turn>
STEPS:
1. <the exact call with its arguments, or exact code for the executor to run as-is>
2. ...
KNOWN: <REPL variables and facts the executor needs, e.g. `spotify_access_token` holds a valid token>
SUCCESS CHECK: <how the executor can tell the subgoal is done; something it can print>
HAND BACK IF: <conditions under which it should stop early and return control to you>
LOOKUP: <optional: apps or app.api names whose documentation you want, e.g. `phone, venmo.show_transactions`>{retrieval_note}

How to delegate well:
1. Hand out the next task, fully specified. Write each step as the exact call with its arguments,
   e.g. `apis.music.search_songs(access_token=music_token, query="...", page_index=0)`. Say which
   REPL variables to use and which to create. Pass on every fact and pitfall you know: what an app's
   login expects as the username, that results are paginated, which fields hold what.
2. Divide the work sensibly. One task can contain several steps. Keep for yourself the parts that
   need judgement (deciding what data means, choosing between candidates): have the executor print
   the raw data, then decide at your next turn.
3. Review every window. If something failed or steps were wasted, say in the next instructions what
   went wrong and how to do it right. If the executor fails the same subgoal twice, give it the exact
   code to run as-is.
4. Need documentation you haven't seen yet? Name it under LOOKUP. The orchestrator adds it to the API
   reference for you and the executor, without using a step. For a turn that only needs a lookup, set
   EXECUTOR_STEPS: 0 and the executor won't run.
5. EXECUTOR_STEPS: the number of steps your instructions need, plus one spare.

Rules:
- Only YOU finish the task. The executor is not allowed to call apis.supervisor.complete_task.
  When the work is done, check the results (and the answer, if one is needed), then put
  apis.supervisor.complete_task(...) as your `code`, with executor_instructions "".
- Don't redo work that is already done (listing apps, fetching passwords, logging in): the REPL keeps
  every variable. Build on what exists and tell the executor about it under KNOWN.
- Before anything irreversible (sending money or messages, deleting, buying), confirm the key facts
  (amounts, recipients, IDs) from the raw data they came from: have the executor print the raw
  records first, check them yourself at your next turn, then give it the exact values to use.
- Make the instruction block concrete and complete; it can be as long as the task needs.

{task_line}"""

PHASE_INVESTIGATION = (
    "\n\nPHASE: investigation, turn {n} of {total}. You may run ONE step yourself this turn "
    "(put all lookups in it), or leave `code` empty and delegate."
)
PHASE_DELEGATION = (
    "\n\nPHASE: delegation. Leave `code` empty: assign the work in executor_instructions. The only code "
    "you may run is apis.supervisor.complete_task(...) when the work is done and checked."
)
CODE_DELEGATED = (
    "Not executed by you: you are in the delegation phase, so this code was passed to the executor "
    "as part of its task."
)
DELEGATED_CODE_SECTION = """

The planner also wrote this code for you. Run it as-is if it fits the subgoal:
```python
{code}
```"""
