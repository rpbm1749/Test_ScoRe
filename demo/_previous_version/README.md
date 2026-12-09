# ScoRe Distributed Agent System Telemetry & Replay

A real-time distributed systems telemetry and execution replay interface for ScoRe:
visualizing multi-agent subgoal routing across **PLANNER**, **ORCHESTRATOR**, and **EXECUTOR**.

```powershell
python demo/run_demo.py
```

This compiles every run in `runs/` into `demo/data.js` and opens `demo/index.html` directly in your default browser.
It requires **no web server or Node.js dependencies** and runs completely offline.

---

### Core Distributed Architecture Displayed:

The interface visualizes ScoRe as a distributed multi-agent system executing across three persistent lanes:

1. **PLANNER LANE (`Nemotron 3.5 Super VL · 120B`)**:
   - High-level intent, reasoning, and subgoal directive buffer.
   - Dynamic step budget requests ($k$).
   - Direct execution terminal during investigation or task completion (`apis.supervisor.complete_task()`).

2. **CONDUIT BUS 1 (Planner ⇄ Orchestrator)**:
   - **Eastbound Track**: `PLANNER → ORCHESTRATOR` (Subgoal intent, $k$-step proposals, API doc requests).
   - **Westbound Track**: `ORCHESTRATOR → PLANNER` (Compact rebuilt context briefing, previous window execution results).

3. **ORCHESTRATOR LANE (Deterministic Python Runtime)**:
   - Dynamic step budget gauge with visual $k$-pip allocation and consumption.
   - Active sub-engines: **Context Rebuilder**, **AST Pre-Validator**, **API Auto-Catalog**, and **Error Sentinel**.
   - Working memory & context composition breakdown (Notes, Log, Variables, Documentation).

4. **CONDUIT BUS 2 (Orchestrator ⇄ Executor)**:
   - **Eastbound Track**: `ORCHESTRATOR → EXECUTOR` (Window task briefing, injected variables, granted $k$ steps).
   - **Westbound Track**: `EXECUTOR → ORCHESTRATOR` (Step outputs, REPL stdout, return values, handback signals).

5. **EXECUTOR LANE (`Nemotron 3.5 Lightning · 30B`)**:
   - Active subgoal execution stream.
   - Live Python REPL code terminal with syntax highlighting and stdout diagnostics.
   - Real-time handback monitoring (`budget_exhausted`, `executor_handback`, etc.).

6. **ENVIRONMENT & MEMORY TIER**:
   - **AppWorld Simulated Microservices Grid**: Real-time signal routing to simulated apps (`supervisor`, `venmo`, `phone`, `gmail`, `spotify`, `amazon`, `file_system`, `api_docs`).
   - **Shared REPL Memory (Heap)**: Live chips tracking variables persisting across windows.

7. **TELEMETRY TRANSMISSION LOG**:
   - High-density monospace stream displaying all inter-node packet transmissions with timestamps and routing labels.

---

### Controls & Keybindings:

| Action | Shortcut |
|---|---|
| **Play / Pause** | `Space` |
| **Step Forward / Backward** | `→` / `←` |
| **Jump to Start / End** | `Home` / `End` |
| **Switch Featured Runs** | `1`–`4` |
| **Playback Speed** | Buttons `0.5×`, `1.0×`, `2.0×`, `4.0×` |
| **Scrub Timeline** | Click any tick on the timeline bar |
