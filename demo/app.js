/**
 * ScoRe Orchestrator Replay
 *
 * Three entities talking: Planner (frontier model), Orchestrator (plain Python), Executor (cheap model).
 * Every message is built from a real run log (data.js, written by demo/build_data.py), and the
 * numbers on screen are the run's real numbers. The frontier-alone run of the same task is used
 * as the baseline in the comparison strip, the prompt gauge and the closing results.
 */
(() => {
  "use strict";
  const D = window.SCORE_DEMO;
  const root = document.getElementById("root");
  if (!D || !D.runs || !D.runs.length) {
    root.innerHTML = '<p style="padding:40px;color:#cbd5e1">No run data found. Run <code>python demo/run_demo.py</code>.</p>';
    return;
  }

  // ------------------------------------------------------------------ helpers
  const $ = id => document.getElementById(id);
  const fmt = n => Number(n || 0).toLocaleString("en-US");
  const k1 = n => (n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, "") + "K" : String(Math.round(n || 0)));
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[c]));
  const pct = (a, b) => (b ? Math.round((1 - a / b) * 100) : 0);
  const hue = s => { let x = 7; for (const c of s) x = (x * 31 + c.charCodeAt(0)) % 360; return x; };
  const RM = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const NAMES = { planner: "PLANNER", orch: "ORCHESTRATOR", exec: "EXECUTOR", task: "USER", world: "APPWORLD", hist: "WHOLE HISTORY" };
  const prettyModel = (id, active) => {
    if (!id) return "";
    const m = id.match(/nemotron-([\d.]+)-(super|lightning|nano|ultra)/i);
    const size = (id.match(/(\d+)b/i) || [])[1];
    const name = m ? `Nemotron ${m[1]} ${m[2][0].toUpperCase()}${m[2].slice(1)}` : id;
    return `${name}${size ? ` · ${size}B` : ""}${active ? ` (${active}B active)` : ""}`;
  };
  const lines = (s, n, w = 96) => {
    const ls = String(s || "").split("\n").filter(l => l.trim());
    const out = ls.slice(0, n).map(l => (l.length > w ? l.slice(0, w - 1) + "…" : l));
    if (ls.length > n) out.push(`… ${ls.length - n} more lines`);
    return out.join("\n");
  };

  // ------------------------------------------------------------------ markup
  root.className = "score-page-container";
  root.innerHTML = `
    <header class="score-header">
      <div class="header-row">
        <div><h1 class="score-title">ScoRe</h1>
          <p class="score-subtitle">A big model plans, a cheap model does the work, and plain code keeps both on track.</p></div>
        <nav class="run-pills" id="run-pills" aria-label="Choose a run"></nav>
      </div>
      <div class="score-task-query" id="task-text"></div>
    </header>
    <footer class="score-controls-bar">
      <div class="controls-pill">
        <button class="speed-pill-btn" id="btn-intro" title="Why ScoRe exists">The problem</button>
        <div class="controls-divider"></div>
        <button class="ctrl-btn" id="btn-restart" title="Restart (Home)" aria-label="Restart">⏮</button>
        <button class="ctrl-btn" id="btn-prev" title="Previous (←)" aria-label="Previous">◀</button>
        <button class="ctrl-btn play-btn" id="btn-play" title="Play / Pause (Space)" aria-label="Play">▶</button>
        <button class="ctrl-btn" id="btn-next" title="Next (→)" aria-label="Next">⏭</button>
        <div class="controls-divider"></div>
        <button class="speed-pill-btn" id="btn-speed" title="Change speed">1.0×</button>
        <span class="progress-label" id="progress"></span>
        <button class="speed-pill-btn" id="btn-results" title="Results (End)">Results</button>
      </div>
      <div class="progress-track" id="track"></div>
    </footer>
    <section class="hud" aria-label="Live numbers">
      <div class="hud-cell"><span class="hud-label">Expensive-model tokens</span><span class="hud-value plan" id="hud-f">0</span><span class="hud-ghost" id="hud-f-ghost"></span></div>
      <div class="hud-cell"><span class="hud-label">Cheap-model tokens</span><span class="hud-value exec" id="hud-c">0</span><span class="hud-ghost" id="hud-c-note"></span></div>
      <div class="hud-cell"><span class="hud-label">Steps run in AppWorld</span><div class="split-bar"><i class="p" id="split-p"></i><i class="e" id="split-e"></i></div><span class="hud-ghost" id="split-text"></span><span class="hud-ghost" id="calls-text"></span></div>
      <div class="hud-cell"><span class="hud-label">AppWorld grade</span><span class="hud-value" id="hud-grade">…</span><span class="hud-ghost" id="hud-grade-note">shown when the task ends</span></div>
    </section>
    <main class="score-stage" id="stage">
      <div class="entity-row" id="entity-row">
        <section class="entity-box entity-planner" id="E-planner">
          <div class="entity-avatar planner-glow"><span class="entity-icon">🧠</span><div class="entity-pulse-ring"></div></div>
          <div class="entity-name" id="planner-name">Planner</div>
          <div class="entity-desc" id="planner-model"></div>
          <div class="entity-price expensive">expensive per token</div>
          <div class="entity-status" id="planner-status"></div>
        </section>
        <div class="conduit" id="conduit-po"><div class="conduit-line" id="conduit-po-line"><div class="conduit-spark" id="spark-po"></div></div></div>
        <section class="entity-box entity-orchestrator" id="E-orch">
          <div class="orch-context-capsule">
            <div class="capsule-label-row"><span class="capsule-title" id="capsule-title">Prompt it just built</span><span class="capsule-tokens" id="capsule-tokens">–</span></div>
            <div class="capsule-track"><div class="capsule-bar" id="capsule-bar"></div><div class="capsule-ghost" id="capsule-ghost" hidden></div></div>
            <span class="capsule-subtext" id="capsule-subtext"></span>
          </div>
          <div class="orch-core">
            <div class="entity-avatar orch-glow"><span class="entity-icon">⚙️</span><div class="entity-pulse-ring"></div><div class="shield-ring" id="shield-ring" hidden></div></div>
            <div><div class="entity-name" id="orch-name">Orchestrator</div><div class="entity-desc" id="orch-desc">Plain Python · costs no tokens</div></div>
          </div>
          <div class="orch-action-badge" id="orch-badge"><span class="action-pulse-dot"></span><span class="action-text" id="orch-action"></span></div>
          <div class="orch-budget-indicator"><span class="budget-label">Executor step budget</span><div class="budget-pips-row" id="pips"></div></div>
          <div class="orch-memory"><span class="budget-label">Variables kept in memory</span><div class="orchestrator-state-atmosphere" id="atmo"></div></div>
        </section>
        <div class="conduit" id="conduit-oe"><div class="conduit-line" id="conduit-oe-line"><div class="conduit-spark" id="spark-oe"></div></div></div>
        <section class="entity-box entity-executor" id="E-exec">
          <div class="entity-avatar exec-glow"><span class="entity-icon">⚡</span><div class="entity-pulse-ring"></div></div>
          <div class="entity-name">Executor</div>
          <div class="entity-desc" id="exec-model"></div>
          <div class="entity-price cheap">cheap per token</div>
          <div class="entity-status" id="exec-status"></div>
        </section>
      </div>
      <div class="message-lane" id="lane">
        <div class="traveling-message-wrapper" id="msg">
          <div class="traveling-bubble">
            <div class="bubble-header"><span class="bubble-sender" id="msg-from"></span><span class="bubble-arrow">→</span><span class="bubble-receiver" id="msg-to"></span><span class="bubble-badge" id="msg-badge"></span></div>
            <div class="bubble-text" id="msg-text"></div>
            <div class="bubble-payload-card" id="msg-payload"></div>
            <div class="bubble-why" id="msg-why" hidden></div>
          </div>
        </div>
      </div>
      <div class="app-dock"><span class="dock-label">AppWorld</span><div class="dock-apps" id="dock"></div></div>
    </main>
    <div class="overlay" id="intro" hidden></div>
    <div class="overlay" id="finale" hidden></div>`;

  // ------------------------------------------------------------------ state
  let run = null, idx = 0, playing = false, timer = null, speed = 1;
  const SPEEDS = [1, 1.5, 2, 0.75];

  // baseline: the frontier-alone run of the same task
  const baselineFor = task => D.runs.find(r => r.task === task && r.folder === "B_frontier")
    || D.runs.find(r => r.task === task && r.mode === "frontier");
  function ghostOf(base) {
    if (!base) return null;
    const prompt = {}, ftok = {};
    base.events.forEach(e => {
      if (e.kind === "history") prompt[e.n] = e.prompt;
      if (e.kind === "step") ftok[e.steps] = e.ftok;
    });
    const maxS = Math.max(0, ...Object.keys(ftok).map(Number));
    const at = (table, s) => { for (let k = Math.min(s, maxS); k >= 0; k--) if (table[k] != null) return table[k]; return 0; };
    return { prompt: s => at(prompt, s), ftok: s => at(ftok, s), maxS, base,
      maxPrompt: Math.max(0, ...base.events.map(e => e.prompt || 0)) };
  }
  let ghost = null, maxPrompt = 16000;

  // ------------------------------------------------------------------ event → message
  function message(e, i) {
    const single = run.mode === "frontier" || run.mode === "executor" || run.mode === "compacting";
    const score = run.mode === "score";
    const first = run._first[e.kind + (e.target || "") + (e.who || "")] === i;
    const g = ghost && run !== ghost.base ? ghost : null;
    const P = (k, v) => `<div class="payload-row"><span class="k">${esc(k)}</span><span class="v">${v}</span></div>`;
    const m = { from: "orch", to: "orch", type: "context", badge: "", text: e.caption, rows: "", code: "", why: "", action: "" };

    switch (e.kind) {
      case "task": {
        const t = D.tasks[run.task] || {};
        Object.assign(m, { from: "task", to: "planner", type: "plan", badge: "NEW TASK", text: t.instruction || run.task,
          rows: P("User", esc(t.user || "–")) + P("Graded by", "AppWorld's own checks of the apps' final state"),
          action: single ? "Not used in this run" : "Waiting for the planner",
          why: single ? "One model does everything here. Every call, it rereads the whole conversation so far."
            : score ? "The expensive model only plans. The cheap model does the work. The orchestrator, plain code, decides what each one sees."
              : "One model does every step, but the orchestrator controls what it sees on each call." });
        break;
      }
      case "compact":
        Object.assign(m, { from: "planner", to: "planner", type: "compact", badge: "HISTORY SUMMARIZED",
          text: "The prompt passed the size limit, so the model writes a summary of everything so far. The summary replaces the conversation.",
          rows: P("Prompt before", `<b>${fmt(e.prompt)} tokens</b>`) + P("Costs", "one extra expensive call"),
          action: "No orchestrator: the model compacts its own history",
          why: first ? "This is how common agent frameworks keep the context bounded. The model spends a call on it, and details can be lost in the summary." : "" });
        break;
      case "history":
        if (e.masked) {
          Object.assign(m, { from: "hist", to: "planner", type: "history", badge: "HISTORY RESENT (SHORTENED)",
            text: `Call ${e.call}: the conversation goes back to the model, with old outputs cut to one line.`,
            rows: P("Prompt size", `<b>${fmt(e.prompt)} tokens</b>`) + P("Contains", `the task + all ${e.n} steps; only the last 5 outputs in full`),
            action: "No orchestrator: old outputs are masked",
            why: first ? "Masking old outputs is a common way agents keep prompts smaller (SWE-agent does this)." : "" });
          break;
        }
        Object.assign(m, { from: "orch", to: "planner", type: "history", badge: "WHOLE HISTORY RESENT",
          text: `Call ${e.call}: the entire conversation goes back to the model.`,
          rows: P("Prompt size", `<span class="bad">${fmt(e.prompt)} tokens</span>`) + P("Contains", `the task + all ${e.n} steps so far, every output in full`),
          action: "No orchestrator: nothing trims the history",
          why: first ? "Every step adds its code and output to the pile, so each call costs more than the one before."
            : e.call === run.events.filter(x => x.kind === "history").length ? `By the last call, a single prompt is ${fmt(e.prompt)} tokens. ${fmt(run.f_tokens)} expensive tokens in total.` : "" });
        break;
      case "rebuild":
        if (e.target === "exec") {
          Object.assign(m, { from: "orch", to: "exec", type: "task", badge: "BRIEFING",
            text: "A fresh briefing for the cheap model: just this window's job.",
            rows: P("Prompt size", `<b>${fmt(e.prompt)} tokens</b>`) + P("Contains", esc(e.parts.join(" · "))) + P("Leaves out", "everything from earlier windows"),
            action: "⑤ Briefing the executor",
            why: first ? "The cheap model never sees the history. It gets the plan, the notes and the variables it needs, and nothing else." : "" });
        } else {
          const gp = g ? g.prompt(e.steps) : 0;
          Object.assign(m, { from: "orch", to: "planner", type: "compact", badge: "FRESH VIEW",
            text: score ? `Turn ${e.window}: the planner's view is rebuilt from scratch.` : `Turn ${e.window}: the model's view is rebuilt from scratch.`,
            rows: P("Prompt size", `<b>${fmt(e.prompt)} tokens</b>`) + (gp ? P("Frontier alone", `<span class="bad">${fmt(gp)} tokens</span> at this point`) : "")
              + P("Contains", "notes · one-line step log · variables · API docs · what changed since last turn")
              + (e.phase ? P("Phase", e.phase === "investigate" ? "investigation (the planner may run code)" : "delegation (the planner may only plan)") : ""),
            action: "① Rebuilding the view",
            why: gp && gp > e.prompt * 1.15 ? `Old outputs are summarized, not resent. The prompt is ${pct(e.prompt, gp)}% smaller than what frontier alone was sending after the same number of steps.`
              : first ? "Old outputs are summarized, not resent, so the prompt stays about the same size every turn." : "" });
        }
        break;
      case "think": {
        const isFinal = !!e.final;
        Object.assign(m, { from: "planner", to: "orch", type: "plan",
          badge: isFinal ? "FINISH" : e.fetch ? "RE-READ" : e.instructions ? "NEXT TASK" : "PLAN",
          text: e.headline || e.caption,
          rows: (e.k ? P("Executor steps", `asks for <b>${e.k}</b>`) : ""),
          code: e.instructions ? lines(e.instructions.replace(/^(SUBGOAL|INTENT)\s*:.*$/im, ""), 6) : "",
          action: "Reading the planner's reply",
          why: isFinal ? "Only the planner may finish the task, after checking the executor's work."
            : (score && e.instructions && first) ? "The planner writes the plan once. The cheap model carries it out step by step." : "" });
        if (!score) Object.assign(m, { badge: "NEXT STEP", text: "The model decides its next step and rewrites its notes.", why: "" });
        break;
      }
      case "followup":
        Object.assign(m, { from: "orch", to: "planner", type: "correction", badge: "ASKED AGAIN",
          text: "The planner ran a step but didn't write the executor's instructions, so the orchestrator asks again.",
          action: "② Asking for the missing instructions", why: first ? "This costs an extra expensive call. The delegate-only run removes it." : "" });
        break;
      case "enforce":
        Object.assign(m, { from: "planner", to: "orch", type: "correction", badge: "RULE ENFORCED",
          text: "The planner tried to run code itself. In the delegation phase that isn't allowed, so the code goes to the executor instead.",
          action: "② Passing the planner's code to the executor",
          why: "This keeps the expensive model out of the busywork." });
        break;
      case "lookup":
        Object.assign(m, { badge: "DOCS FETCHED", text: "The planner asked for documentation. The orchestrator copies it from the API catalogue.",
          rows: P("Looked up", `<span style="font-family:var(--f-mono)">${esc(e.items.join(", "))}</span>`),
          action: "③ Fetching API docs", why: first ? "No model call and no step: documentation costs nothing." : "" });
        break;
      case "budget":
        if (e.k) Object.assign(m, { from: "orch", to: "exec", type: "task", badge: "STEP BUDGET", text: `${e.k} steps for the executor this window.`,
          rows: P("Planner asked for", e.declared != null ? esc(String(e.declared)) : "nothing (default used)") + P("Allowed range", "2 to 8 steps"), action: `④ Granting ${e.k} steps`,
          why: first ? "The planner sizes the job. The orchestrator holds the executor to it, so it can't wander off." : "" });
        else Object.assign(m, { badge: "NO EXECUTOR", text: "This turn was only a documentation lookup, so the executor doesn't run.", action: "④ No steps this turn" });
        break;
      case "step": {
        const who = e.who === "exec" ? "exec" : "planner";
        Object.assign(m, { from: who, to: "orch", type: e.err ? "error" : who === "exec" ? "result" : "plan",
          badge: e.final ? "SUBMIT" : e.err ? "STEP FAILED" : `STEP ${e.n}`,
          text: e.caption,
          code: lines(e.code, 6), rows: P("Output", e.err ? `<span class="bad">${esc(e.result)}</span>` : esc(e.result))
            + (e.vars?.length && !e.err ? P("Kept in memory", `<span style="font-family:var(--f-mono)" class="good">${esc(e.vars.map(v => v.name).join(", "))}</span>`) : ""),
          action: "⑥ Running it in AppWorld and logging it",
          why: e.err ? "The error goes back as the output, and the next step fixes it."
            : who === "exec" && run._firstExecStep === i ? "This step was written by the cheap model, so it cost cheap tokens, not expensive ones."
              : who === "planner" && score && !e.final && run._firstPlanStep === i ? "Steps the planner runs itself cost expensive tokens. Delegate-only keeps them to the first two turns." : "" });
        if (!score) m.why = e.err ? m.why : "";
        break;
      }
      case "pagehint":
        Object.assign(m, { type: "correction", badge: "PAGINATION HINT", text: "That call returned one full page of results, so there are probably more. The orchestrator adds a note: loop over page_index.",
          action: "⑥ Adding a pagination hint", why: "Missed pages were the most common reason runs failed. This one note fixed it." });
        break;
      case "reject":
        Object.assign(m, { from: "exec", to: "orch", type: "error", badge: "STOPPED BEFORE RUNNING", text: "The checker found a mistake in the executor's code and sent it back with a correction.",
          rows: P("Problem", esc(e.problem)), action: "⑥ Checker blocked the call", why: "No AppWorld step is wasted on a call that would fail." });
        break;
      case "record":
        Object.assign(m, { badge: "LOGGED", text: "Step logged in one line. Variables and API docs updated.", action: "⑥ Recording the step" });
        break;
      case "windowEnd":
        Object.assign(m, { from: "exec", to: "orch", type: "result", badge: "HANDBACK", text: `Window ${e.window} done: ${e.count} executor steps.`,
          rows: P("Why it stopped", esc(e.caption.replace(/^Window \d+ ends \(|\)\..*$/g, ""))),
          action: "⑥ Logging results for the planner", why: first ? "The planner will see one line per step, not the raw outputs." : "" });
        break;
      case "final":
        Object.assign(m, { from: "orch", to: "planner", type: e.grade >= 100 ? "success" : "error", badge: "GRADED",
          text: `AppWorld's grader passed ${e.grade}% of its checks.`,
          rows: P("Expensive tokens", `<b>${fmt(run.f_tokens)}</b>`) + P("Cheap tokens", run.c_tokens ? `<b>${fmt(run.c_tokens)}</b>` : "none"),
          action: "Task finished", why: "" });
        break;
    }
    if (single && m.from === "orch" && m.to === "planner") m.from = "hist";
    if (single && m.to === "orch") m.to = "world";
    return m;
  }

  // ------------------------------------------------------------------ state at an index
  function stateAt(n) {
    const S = { planner: "Waiting for a task", exec: run.mode === "score" ? "Waiting for a briefing" : "Not used in this run",
      prompt: null, budget: null, vars: [], apps: {}, hit: null, splitP: 0, splitE: 0, ftok: 0, ctok: 0, steps: 0, grade: null };
    for (let k = 0; k <= n; k++) {
      const e = run.events[k];
      S.ftok = e.ftok; S.ctok = e.ctok; S.steps = e.steps; S.hit = null;
      switch (e.kind) {
        case "task": S.planner = "Reading the task"; break;
        case "history": S.prompt = { t: e.prompt, kind: "history" }; S.planner = `Rereading all ${e.n} steps`; break;
        case "compact": S.prompt = { t: e.prompt, kind: "history" }; S.planner = "Summarizing its history"; break;
        case "rebuild":
          S.prompt = { t: e.prompt, kind: e.target === "exec" ? "exec" : "compact" };
          if (e.target === "exec") S.exec = "Reading its briefing"; else S.planner = "Reading its fresh view";
          break;
        case "think": S.planner = e.final ? "Checking the results" : e.instructions ? "Writing the next task" : "Deciding the next step"; break;
        case "enforce": S.planner = "Only allowed to plan now"; break;
        case "budget": S.budget = { k: e.k, used: 0, fresh: k }; S.exec = e.k ? `Ready: ${e.k} steps` : "Not needed this turn"; break;
        case "step":
          if (e.who === "exec") { S.splitE++; if (S.budget) S.budget = { ...S.budget, used: S.budget.used + 1 }; S.exec = e.err ? `Step ${e.n} failed, retrying` : `Ran step ${e.n}`; }
          else { S.splitP++; S.planner = e.final ? "Submitted the task" : `Ran step ${e.n} itself`; }
          (e.apps || []).forEach(a => { S.apps[a] = { call: (e.calls || [])[0] || e.line, err: e.err }; });
          S.hit = { apps: e.apps || [], err: e.err };
          e.vars.forEach(v => S.vars.push({ ...v, at: k }));
          break;
        case "reject": S.exec = "Fixing a blocked call"; break;
        case "windowEnd": S.exec = "Handed back"; if (S.budget) S.budget = { ...S.budget, done: true }; break;
        case "final": S.grade = e.grade; S.planner = "Done"; if (run.mode === "score") S.exec = "Done"; break;
      }
    }
    return S;
  }

  // ------------------------------------------------------------------ render
  function render(animate) {
    const e = run.events[idx];
    const m = message(e, idx);
    const S = stateAt(idx);
    const single = run.mode === "frontier" || run.mode === "executor" || run.mode === "compacting";

    // entities
    ["planner", "orch", "exec"].forEach(z => $("E-" + z).classList.remove("active"));
    const active = m.to === "orch" && m.from !== "orch" ? m.from : m.to;
    $("E-" + (active === "task" || active === "hist" ? "planner" : active === "world" ? (single ? "planner" : "orch") : active)).classList.add("active");
    $("E-orch").classList.toggle("dim", single);
    $("E-exec").classList.toggle("dim", run.mode !== "score");
    $("planner-status").textContent = S.planner;
    $("exec-status").textContent = S.exec;
    $("E-orch").classList.toggle("shield-active", e.kind === "reject" || e.kind === "enforce");
    $("E-orch").classList.toggle("compaction-active", e.kind === "rebuild" && e.target !== "exec");
    $("shield-ring").hidden = !(e.kind === "reject" || e.kind === "enforce");
    const act = $("orch-action");
    act.textContent = m.action || (single ? "Not used in this run" : "Waiting");
    if (animate) { const b = $("orch-badge"); b.classList.remove("flash"); void b.offsetWidth; b.classList.add("flash"); }

    // prompt capsule
    const bar = $("capsule-bar"), gEl = $("capsule-ghost");
    if (S.prompt) {
      bar.style.width = Math.min(100, S.prompt.t / maxPrompt * 100) + "%";
      bar.className = "capsule-bar" + (S.prompt.kind === "history" ? " history" : S.prompt.kind === "compact" && e.kind === "rebuild" ? " compact" : "");
      $("capsule-tokens").textContent = `${fmt(S.prompt.t)} tokens`;
      $("capsule-title").textContent = S.prompt.kind === "history" ? "Prompt resent to the model" : S.prompt.kind === "exec" ? "Briefing it just built" : "View it just built";
    } else { bar.style.width = "0"; $("capsule-tokens").textContent = "–"; }
    const gp = ghost && run !== ghost.base ? ghost.prompt(S.steps) : 0;
    gEl.hidden = !gp || !S.prompt;
    if (gp) gEl.style.left = Math.min(100, gp / maxPrompt * 100) + "%";
    $("capsule-subtext").innerHTML = single ? (S.prompt ? `Grows every call · biggest so far: <b>${fmt(S.prompt.t)}</b>` : "Nothing trims the history in this run")
      : gp && S.prompt ? `Frontier alone was sending <b>${fmt(gp)}</b> per call by this point` : "Rebuilt from notes every turn, so it stays small";

    // budget pips
    const pips = $("pips");
    if (run.mode !== "score") pips.innerHTML = '<span class="budget-note">no executor</span>';
    else if (!S.budget) pips.innerHTML = '<span class="budget-idle-line"></span>';
    else if (!S.budget.k) pips.innerHTML = '<span class="budget-note">0 · lookup only</span>';
    else pips.innerHTML = Array.from({ length: S.budget.k }, (_, k) =>
      `<span class="budget-pip ${k < S.budget.used || S.budget.done ? "pip-used" : "pip-available"}${animate && S.budget.fresh === idx ? " pip-new" : ""}" style="animation-delay:${k * 70}ms"></span>`).join("")
      + `<span class="budget-note">${S.budget.done ? "done" : `${S.budget.k - S.budget.used} left`}</span>`;

    // variables
    const MAXV = 9, vs = S.vars.slice(-MAXV);
    $("atmo").innerHTML = S.vars.length
      ? (S.vars.length > MAXV ? `<span class="subtle-state-tag more">+${S.vars.length - MAXV}</span>` : "") +
        vs.map(v => `<span class="subtle-state-tag ${v.who === "exec" ? "exec" : "plan"}${animate && v.at === idx ? " new" : ""}" title="${esc(v.src)}">${esc(v.name)}</span>`).join("")
      : '<span class="budget-note">empty</span>';

    // AppWorld dock
    document.querySelectorAll(".dock-app").forEach(el => {
      const a = S.apps[el.dataset.app];
      el.classList.toggle("used", !!a);
      el.classList.remove("hit", "hit-err");
      el.querySelector(".call").textContent = a ? a.call : "";
      if (S.hit && S.hit.apps.includes(el.dataset.app)) { void el.offsetWidth; el.classList.add(S.hit.err ? "hit-err" : "hit"); }
    });

    // HUD
    $("hud-f").textContent = fmt(S.ftok);
    $("hud-c").textContent = fmt(S.ctok);
    const gf = ghost && run !== ghost.base ? ghost.ftok(Math.max(S.steps, 1)) : 0;
    $("hud-f-ghost").innerHTML = run === ghost?.base ? "no orchestrator, no executor" :
      gf && S.steps ? `frontier alone after ${Math.min(S.steps, ghost.maxS)} steps: <b>${fmt(gf)}</b>` : "";
    $("hud-c-note").textContent = run.mode === "score" ? "the executor's share of the work" : "no cheap model in this run";
    const tot = S.splitP + S.splitE || 1;
    $("split-p").style.width = (S.splitP / tot * 100) + "%";
    $("split-e").style.width = (S.splitE / tot * 100) + "%";
    $("split-text").innerHTML = S.splitP + S.splitE ? (run.mode === "score"
      ? `<span style="color:var(--plan-ink)">${S.splitP} by planner</span> · <span class="good">${S.splitE} by executor</span>`
      : `${S.splitP} by the frontier model`) : "no steps yet";
    const ev = run.events[idx];
    $("calls-text").innerHTML = ev.fcalls != null ? (run.mode === "score"
      ? `model calls: <span style="color:var(--plan-ink)">${ev.fcalls} planner</span> · <span class="good">${ev.ccalls} executor</span>`
      : `model calls: ${ev.fcalls}`) : "";
    const gr = $("hud-grade");
    if (S.grade != null) { gr.textContent = S.grade + "%"; gr.className = "hud-value " + (S.grade >= 100 ? "ok" : "bad"); $("hud-grade-note").textContent = "share of AppWorld's checks passed"; }
    else { gr.textContent = "…"; gr.className = "hud-value"; $("hud-grade-note").textContent = "shown when the task ends"; }

    // controls
    $("progress").textContent = `${idx + 1} / ${run.events.length}`;
    $("btn-prev").disabled = $("btn-restart").disabled = idx === 0;
    $("btn-next").disabled = idx >= run.events.length - 1;
    [...$("track").children].forEach((t, k) => { t.classList.toggle("cur", k === idx); t.classList.toggle("past", k < idx); });

    renderMessage(m, animate);
  }

  function center(id) {
    const lane = $("lane").getBoundingClientRect();
    if (id === "task" || id === "hist") return id === "hist" ? center("orch") : lane.width / 2;
    const r = $("E-" + (id === "world" ? "orch" : id)).getBoundingClientRect();
    return r.left - lane.left + r.width / 2;
  }

  function renderMessage(m, animate) {
    const w = $("msg");
    w.className = `traveling-message-wrapper type-${m.type}`;
    const nm = id => (id === "planner" && run.mode !== "score" ? "MODEL" : NAMES[id]);
    $("msg-from").textContent = nm(m.from);
    $("msg-to").textContent = m.from === m.to ? "" : nm(m.to);
    w.querySelector(".bubble-arrow").hidden = m.from === m.to;
    if (m.from === m.to) $("msg-from").textContent = nm(m.from) + " (internal)";
    $("msg-badge").textContent = m.badge;
    $("msg-text").textContent = m.text;
    $("msg-payload").innerHTML = (m.code ? `<pre class="payload-code${m.type === "error" ? " err" : ""}">${esc(m.code)}</pre>` : "") + m.rows;
    const why = $("msg-why");
    why.hidden = !m.why;
    why.textContent = m.why;
    if (m.why) { why.style.animation = "none"; void why.offsetWidth; why.style.animation = ""; }

    // conduits
    const pair = [m.from, m.to].sort().join("-");
    const po = pair === "orch-planner" || (m.from === "task" && m.to === "planner" && run.mode === "frontier");
    const oe = pair === "exec-orch";
    $("conduit-po-line").classList.toggle("conduit-active", po);
    $("conduit-oe-line").classList.toggle("conduit-active", oe);
    $("conduit-po").classList.toggle("cut", ["frontier", "executor", "compacting"].includes(run.mode));
    $("conduit-oe").classList.toggle("cut", run.mode !== "score");
    $("spark-po").className = "conduit-spark" + (po ? (m.to === "planner" ? " spark-west" : " spark-east") : "");
    $("spark-oe").className = "conduit-spark" + (oe ? (m.to === "exec" ? " spark-east" : " spark-west") : "");

    // position: travel from sender to receiver under the entities
    if (window.matchMedia("(max-width: 900px)").matches) { w.style.transform = "none"; return; }
    const laneW = $("lane").clientWidth, bw = w.offsetWidth;
    const xTo = center(m.to), xFrom = center(m.from);
    const clampX = x => Math.max(0, Math.min(laneW - bw, x - bw / 2));
    const to = clampX(xTo), from = clampX(xFrom);
    w.style.setProperty("--tail", Math.max(24, Math.min(bw - 24, xTo - to)) + "px");
    w.getAnimations().forEach(a => a.cancel());
    w.style.transform = `translateX(${to}px)`;
    if (animate && !RM) {
      if (m.from === m.to) w.animate([{ transform: `translateX(${to}px) scale(.94)`, opacity: .2 }, { transform: `translateX(${to}px) scale(1)`, opacity: 1 }], { duration: 380, easing: "cubic-bezier(.3,1.4,.5,1)" });
      else w.animate([{ transform: `translateX(${from}px) scale(.95)`, opacity: .55 }, { transform: `translateX(${to}px) scale(1)`, opacity: 1 }], { duration: 650 / speed, easing: "cubic-bezier(.2,.9,.3,1)" });
    }
  }

  // ------------------------------------------------------------------ run selection
  function featuredFor(task) { return D.runs.filter(r => r.task === task && r.featured); }

  function buildPills() {
    const nav = $("run-pills");
    const feat = D.runs.filter(r => r.featured);
    nav.innerHTML = feat.map((r, k) => `<button class="run-pill" data-key="${esc(r.key)}" title="${esc(r.blurb)}"><span class="n">${k + 1}</span><b>${esc(r.label)}</b><span>${esc(r.task)}</span></button>`).join("");
    const others = D.runs.filter(r => !r.featured);
    if (others.length) nav.insertAdjacentHTML("beforeend", `<select class="run-select" id="run-select" aria-label="Other runs"><option value="">Other runs (${others.length})</option>${others.map(r => `<option value="${esc(r.key)}">${esc(r.folder)} · ${esc(r.task)}</option>`).join("")}</select>`);
    nav.querySelectorAll(".run-pill").forEach(b => { b.onclick = () => select(b.dataset.key); });
    const s = $("run-select"); if (s) s.onchange = () => s.value && select(s.value);
  }

  function select(key) {
    pause();
    run = D.runs.find(r => r.key === key) || D.runs[0];
    idx = 0;
    ghost = ghostOf(baselineFor(run.task));
    // first occurrence of each message kind, for one-time explanations
    run._first = {}; run.events.forEach((e, i) => { const k = e.kind + (e.target || "") + (e.who || ""); if (run._first[k] == null) run._first[k] = i; });
    run._firstExecStep = run.events.findIndex(e => e.kind === "step" && e.who === "exec" && !e.err);
    run._firstPlanStep = run.events.findIndex((e, i) => e.kind === "step" && e.who === "planner" && i > 2 && !e.err);
    maxPrompt = Math.max(6000, ...D.runs.filter(r => r.task === run.task).flatMap(r => r.events.map(e => e.prompt || 0))) * 1.05;

    document.querySelectorAll(".run-pill").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.key === run.key)));
    const s = $("run-select"); if (s) s.value = run.featured ? "" : run.key;
    const t = D.tasks[run.task] || {};
    $("task-text").innerHTML = `“${esc(t.instruction || run.task)}”<small>${esc(run.label)} · ${esc(run.blurb)}</small>`;
    $("planner-name").textContent = run.mode === "score" ? "Planner" : "The model";
    $("planner-model").textContent = prettyModel(run.mode === "executor" ? D.models.cheap : D.models.frontier, run.mode === "executor" ? D.models.cheap_active : D.models.frontier_active);
    $("exec-model").textContent = prettyModel(D.models.cheap, D.models.cheap_active);
    const single = run.mode === "frontier" || run.mode === "executor" || run.mode === "compacting";
    $("orch-name").textContent = single ? "No orchestrator" : "Orchestrator";
    $("orch-desc").textContent = single ? "Nothing manages the context in this run" : "Plain Python · costs no tokens";

    const apps = []; run.events.forEach(e => (e.apps || []).forEach(a => { if (!apps.includes(a)) apps.push(a); }));
    $("dock").innerHTML = apps.map(a => `<span class="dock-app" data-app="${esc(a)}"><span class="m" style="background:hsl(${hue(a)} 55% 42%)">${esc(a[0].toUpperCase())}</span>${esc(a.replace(/_/g, " "))}<span class="call"></span></span>`).join("");

    $("track").innerHTML = run.events.map((e, k) => {
      const c = e.kind === "final" ? "ok" : (e.kind === "reject" || e.err || e.kind === "history") ? "err" : e.kind === "step" ? (e.who === "exec" ? "exec" : "plan") : e.kind === "think" || e.kind === "task" ? "plan" : "orch";
      return `<button class="ptick ${c}" data-k="${k}" title="${esc(e.caption)}" aria-label="Go to moment ${k + 1}"></button>`;
    }).join("");
    $("track").querySelectorAll(".ptick").forEach(b => { b.onclick = () => { pause(); go(+b.dataset.k, false); }; });
    render(false);
  }

  // ------------------------------------------------------------------ navigation
  function go(n, animate = true) {
    const was = idx;
    idx = Math.max(0, Math.min(run.events.length - 1, n));
    render(animate && idx === was + 1);
    if (run.events[idx].kind === "final" && animate && idx === was + 1) { pause(); setTimeout(() => showFinale(), RM ? 0 : 1400 / speed); }
  }
  function next() { pause(); go(idx + 1, true); }
  function prev() { pause(); go(idx - 1, false); }
  function play() {
    if (idx >= run.events.length - 1) go(0, false);
    playing = true; $("btn-play").textContent = "⏸";
    const tick = () => {
      if (!playing) return;
      if (idx >= run.events.length - 1) { pause(); return; }
      go(idx + 1, true);
      const e = run.events[idx];
      timer = setTimeout(tick, (e.kind === "record" || e.kind === "lookup" ? 1500 : 2600) / speed + ($("msg-why").hidden ? 0 : 900 / speed));
    };
    timer = setTimeout(tick, 300);
  }
  function pause() { playing = false; clearTimeout(timer); const b = $("btn-play"); if (b) b.textContent = "▶"; }

  // ------------------------------------------------------------------ intro: the problem
  function showIntro() {
    pause();
    const base = baselineFor(run.task);
    const score = featuredFor(run.task).find(r => r.folder === "D_delegate") || D.runs.find(r => r.task === run.task && r.mode === "score");
    const ov = $("intro");
    if (!base) {
      ov.innerHTML = `<div class="ov-card"><div class="ov-eyebrow">ScoRe</div><h2>Watch how the work is split</h2>
        <p class="lede">A big model plans, a cheap model does the work, and an orchestrator in plain code decides what each one sees.</p>
        <div class="ov-actions"><button class="big-btn primary" id="intro-go">Start the replay →</button></div></div>`;
    } else {
      const bp = base.events.filter(e => e.kind === "history").map(e => e.prompt);
      const sp = score ? score.events.filter(e => e.kind === "rebuild" && e.target !== "exec").map(e => e.prompt) : [];
      const top = Math.max(...bp, ...sp) * 1.1;
      const grid = [5000, 10000, 15000, 20000].filter(v => v < top).map(v => `<div class="gl" style="bottom:${v / top * 100}%"><span>${k1(v)}</span></div>`).join("");
      ov.innerHTML = `<div class="ov-card">
        <div class="ov-eyebrow">The problem</div>
        <h2>An agent rereads its whole history on every call</h2>
        <p class="lede">With one model and no help, every call resends the task plus <b>every step and every output so far</b>. Each step makes the next call bigger. On this task the frontier model alone used <b>${fmt(base.f_tokens)} expensive tokens</b> over ${bp.length} calls and still scored <b>${base.grade}%</b>.</p>
        <div class="chart-pair">
          <div class="mini-chart"><h3>Frontier alone <span>prompt per call</span></h3><div class="bars red" id="bars-a">${grid}${bp.map(() => "<i></i>").join("")}</div>
            <div class="cap">Grows from <b>${k1(bp[0])}</b> to <b>${k1(bp[bp.length - 1])}</b> tokens per call</div></div>
          ${score ? `<div class="mini-chart"><h3>${esc(score.label)} <span>planner prompt per turn</span></h3><div class="bars blue" id="bars-b">${grid}${sp.map(() => "<i></i>").join("")}</div>
            <div class="cap">Stays between <b>${k1(Math.min(...sp))}</b> and <b>${k1(Math.max(...sp))}</b> tokens per turn, over only ${sp.length} turns</div></div>` : ""}
        </div>
        <div class="pillars">
          <div class="pillar"><span class="ic">⚙️</span><b>An orchestrator in plain code</b><p>Rebuilds a small, fresh prompt every turn from notes, a one-line step log and the variables, so the history never piles up. It costs no tokens.</p></div>
          <div class="pillar"><span class="ic">🧠</span><b>The big model only plans</b><p>It writes the next task and checks the results. It reads a short summary, not every raw output.</p></div>
          <div class="pillar"><span class="ic">⚡</span><b>A cheap model does the work</b><p>It writes and runs the code from a short briefing, inside a step budget the planner sets.</p></div>
        </div>
        <div class="ov-actions"><button class="big-btn primary" id="intro-go">Watch ${esc(score ? score.label : run.label)} →</button><button class="big-btn" id="intro-base">Watch frontier alone first</button></div>
      </div>`;
      requestAnimationFrame(() => requestAnimationFrame(() => {
        [...ov.querySelectorAll("#bars-a i")].forEach((b, k) => { b.style.transitionDelay = (RM ? 0 : k * 90) + "ms"; b.style.height = (bp[k] / top * 100) + "%"; });
        [...ov.querySelectorAll("#bars-b i")].forEach((b, k) => { b.style.transitionDelay = (RM ? 0 : k * 90 + 300) + "ms"; b.style.height = (sp[k] / top * 100) + "%"; });
      }));
      $("intro-base").onclick = () => { closeOverlays(); select(base.key); };
    }
    $("intro-go").onclick = () => { closeOverlays(); if (score) select(score.key); };
    ov.hidden = false;
  }

  // ------------------------------------------------------------------ finale: the results
  function showFinale() {
    pause();
    const rows = featuredFor(run.task).length ? featuredFor(run.task) : D.runs.filter(r => r.task === run.task).slice(0, 6);
    const base = baselineFor(run.task);
    const orch = rows.find(r => r.mode === "orchestrated");
    const ind = rows.find(r => r.mode === "compacting");
    const best = rows.filter(r => r.mode === "score" && r.grade >= 100).sort((a, b) => a.f_tokens - b.f_tokens)[0];
    const max = Math.max(...rows.map(r => Math.max(r.f_tokens, r.c_tokens)), 1);
    const maxP = r => Math.max(0, ...r.events.filter(e => e.kind === "history" || (e.kind === "rebuild" && e.target !== "exec")).map(e => e.prompt));
    const pillars = [];
    if (base && orch) pillars.push(`<div class="pillar"><b>The orchestrator alone</b><span class="num plan">−${pct(orch.f_tokens, base.f_tokens)}%</span><p>Expensive tokens fell from ${fmt(base.f_tokens)} to ${fmt(orch.f_tokens)}, with the same single model. The grade went from ${base.grade}% to ${orch.grade}%.${ind ? ` That is also ${pct(orch.f_tokens, ind.f_tokens)}% fewer than the industry-style baseline (${fmt(ind.f_tokens)}).` : ""}</p></div>`);
    if (base && best) pillars.push(`<div class="pillar"><b>Splitting the work</b><span class="num exec">${best.by_actor.executor || 0} of ${best.steps}</span><p>steps in ${esc(best.label)} were done by the cheap model. Expensive tokens: ${fmt(best.f_tokens)}, ${pct(best.f_tokens, base.f_tokens)}% less than frontier alone, at ${best.grade}%.</p></div>`);
    if (base && best) pillars.push(`<div class="pillar"><b>Prompts stay small</b><span class="num cyan">${k1(maxP(best))}</span><p>The planner's biggest prompt in ${esc(best.label)}. Frontier alone reached ${k1(maxP(base))} on a single call.</p></div>`);
    const ov = $("finale");
    ov.innerHTML = `<div class="ov-card">
      <div class="ov-eyebrow">The results · ${esc(run.task)}</div>
      <h2>Same task, same models. Less expensive work.</h2>
      ${pillars.length ? `<div class="pillars">${pillars.join("")}</div>` : ""}
      <div class="cmp">
        <div class="cmp-keys"><span><i style="background:var(--plan)"></i>expensive-model tokens</span><span><i style="background:var(--exec)"></i>cheap-model tokens</span></div>
        ${rows.map(r => `<button class="cmp-row${r.key === run.key ? " cur" : ""}" data-key="${esc(r.key)}">
          <div class="nm"><b>${esc(r.label)}</b><span>${r.steps} steps · ${r.f_calls} expensive calls</span></div>
          <span class="grade-chip ${r.grade >= 100 ? "full" : "part"}">${r.grade}%</span>
          <div class="cmp-bars"><div class="cmp-line"><div class="cmp-track"><i class="p" data-w="${r.f_tokens / max * 100}"></i></div><span>${fmt(r.f_tokens)}</span></div>
            <div class="cmp-line"><div class="cmp-track"><i class="e" data-w="${r.c_tokens / max * 100}"></i></div><span>${r.c_tokens ? fmt(r.c_tokens) : "–"}</span></div></div>
        </button>`).join("")}
      </div>
      <p class="foot">The cheap model's tokens cost much less per token, so moving work to it saves money even when the total token count goes up. Against frontier + orchestrator, ScoRe comes out cheaper once the frontier model costs roughly 8× (counting every token the same) to 20× (with output priced at 4× input) more per token than the cheap one. These are single runs, and results vary between runs.</p>
      <div class="ov-actions"><button class="big-btn primary" id="fin-replay">Replay this run</button><button class="big-btn" id="fin-close">Close</button></div>
    </div>`;
    ov.hidden = false;
    requestAnimationFrame(() => requestAnimationFrame(() => ov.querySelectorAll("i[data-w]").forEach((i, k) => { i.style.transitionDelay = (RM ? 0 : k * 120) + "ms"; i.style.width = i.dataset.w + "%"; })));
    ov.querySelectorAll(".cmp-row").forEach(b => { b.onclick = () => { closeOverlays(); select(b.dataset.key); }; });
    $("fin-replay").onclick = () => { closeOverlays(); go(0, false); };
    $("fin-close").onclick = closeOverlays;
  }
  function closeOverlays() { $("intro").hidden = true; $("finale").hidden = true; }

  // ------------------------------------------------------------------ controls
  $("btn-next").onclick = next;
  $("btn-prev").onclick = prev;
  $("btn-restart").onclick = () => { pause(); go(0, false); };
  $("btn-play").onclick = () => (playing ? pause() : play());
  $("btn-speed").onclick = () => { speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]; $("btn-speed").textContent = speed.toFixed(speed % 1 ? 2 : 1).replace(/0$/, "") + "×"; };
  $("btn-intro").onclick = showIntro;
  $("btn-results").onclick = () => { go(run.events.length - 1, false); showFinale(); };
  window.addEventListener("keydown", ev => {
    if (ev.target.closest && ev.target.closest("select, input, textarea")) return;
    const overlay = !$("intro").hidden || !$("finale").hidden;
    if (ev.key === "Escape") { closeOverlays(); return; }
    if (overlay) { if (ev.key === "Enter" || ev.key === "ArrowRight") { ev.preventDefault(); const b = document.querySelector(".overlay:not([hidden]) .big-btn.primary"); b && b.click(); } return; }
    if (ev.code === "Space") { ev.preventDefault(); playing ? pause() : play(); }
    else if (ev.key === "ArrowRight") { ev.preventDefault(); next(); }
    else if (ev.key === "ArrowLeft") { ev.preventDefault(); prev(); }
    else if (ev.key === "Home") { ev.preventDefault(); pause(); go(0, false); }
    else if (ev.key === "End") { ev.preventDefault(); $("btn-results").click(); }
    else if (/^[1-9]$/.test(ev.key)) { const f = D.runs.filter(r => r.featured)[+ev.key - 1]; if (f) select(f.key); }
  });
  window.addEventListener("resize", () => render(false));

  // ------------------------------------------------------------------ start
  buildPills();
  const start = D.runs.find(r => r.folder === "D_delegate") || D.runs[0];
  select(start.key);
  showIntro();
})();
