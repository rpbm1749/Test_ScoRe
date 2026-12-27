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
        <div class="brand"><h1 class="score-title">ScoRe</h1><span class="score-subtitle">replay of real runs</span></div>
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
          <div class="orch-current" id="orch-current" hidden></div>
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
            <div class="bubble-who" id="msg-who"></div>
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

  // ---------- reading the planner's reply
  function parseReply(txt, headline) {
    const out = { goal: headline || "", why: "", steps: [], lookup: "", known: "", check: "", k: null };
    if (!txt) return out;
    const re = /^(SUBGOAL|INTENT|EXECUTOR_STEPS|STEPS|KNOWN|SUCCESS CHECK|HAND BACK IF|LOOKUP|NOTES)\s*:\s*/;
    let cur = null, buf = [];
    const flush = () => {
      if (!cur) return;
      const v = buf.join("\n").trim();
      if (cur === "SUBGOAL") out.goal = out.goal || v;
      else if (cur === "INTENT") out.why = v;
      else if (cur === "EXECUTOR_STEPS") out.k = v;
      else if (cur === "LOOKUP") out.lookup = v.split("\n")[0].trim();
      else if (cur === "KNOWN") out.known = v;
      else if (cur === "SUCCESS CHECK") out.check = v;
      else if (cur === "STEPS") {
        const items = []; let it = null;
        v.split("\n").forEach(l => {
          const m = l.match(/^\s*(\d+)[.)]\s*(.*)$/);
          if (m) { if (it) items.push(it); it = m[2]; } else if (it != null && l.trim()) it += " " + l.trim();
        });
        if (it) items.push(it);
        out.steps = items.length ? items : (v ? [v] : []);
      }
    };
    txt.split("\n").forEach(l => { const m = l.match(re); if (m) { flush(); cur = m[1]; buf = [l.replace(re, "")]; } else buf.push(l); });
    flush();
    return out;
  }
  const clip = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
  const stepSummary = e => {
    const what = (e.calls && e.calls.length) ? e.calls.slice(0, 2).join(", ") + (e.calls.length > 2 ? "…" : "") : clip(e.line, 40);
    const res = clip((e.result || "").split("\n")[0], 60);
    return `${what}${res ? " → " + res : ""}`;
  };
  const ol = items => `<ol class="mini-list">${items.map(x => `<li>${esc(x)}</li>`).join("")}</ol>`;
  const ul = items => `<ul class="mini-list log">${items.map(x => `<li>${x}</li>`).join("")}</ul>`;
  const mono = s => `<span class="mono">${esc(s)}</span>`;
  const WHO = {
    planner: () => `<b class="w-plan">${run.mode === "score" ? "Planner" : "The model"}</b> · one expensive call`,
    exec: () => `<b class="w-exec">Executor</b> · one cheap call`,
    orch: () => `<b class="w-orch">Orchestrator</b> · plain code, no model call, free`,
    world: () => `<b class="w-world">AppWorld</b> · the apps themselves`,
  };

  // cumulative context for every moment of the run
  function buildContext(r) {
    let task = null, docs = [], log = [], vars = [], lastPlanLog = 0, budget = null, turn = 0;
    r._ctx = r.events.map((e, i) => {
      let since = null;
      if (e.kind === "think" && e.instructions) task = { ...parseReply(e.instructions, e.headline), window: e.window, at: i };
      if (e.kind === "lookup") e.items.forEach(x => { if (!docs.includes(x)) docs.push(x); });
      if (e.kind === "budget") budget = { k: e.k, used: 0 };
      if (e.kind === "step") {
        log.push({ n: e.n, who: e.who, txt: stepSummary(e), err: e.err });
        (e.vars || []).forEach(v => { if (!vars.includes(v.name)) vars.push(v.name); });
        if (e.who === "exec" && budget) budget = { ...budget, used: budget.used + 1 };
      }
      if (e.kind === "rebuild" && e.target !== "exec") { since = log.slice(lastPlanLog); lastPlanLog = log.length; turn++; }
      return { task, docs: [...docs], log: [...log], vars: [...vars], since, budget: budget && { ...budget }, turn };
    });
  }
  const logLine = l => `<span class="mono">step ${l.n}</span> <span class="${l.who === "exec" ? "w-exec" : "w-plan"}">${l.who === "exec" ? "executor" : "planner"}</span>: ${esc(l.txt)}`;

  function message(e, i) {
    const single = run.mode === "frontier" || run.mode === "executor" || run.mode === "compacting";
    const score = run.mode === "score";
    const first = run._first[e.kind + (e.target || "") + (e.who || "")] === i;
    const g = ghost && run !== ghost.base ? ghost : null;
    const P = (k, v) => `<div class="payload-row"><span class="k">${esc(k)}</span><span class="v">${v}</span></div>`;
    const m = { from: "orch", to: "orch", type: "context", badge: "", text: e.caption, rows: "", code: "", why: "", action: "", who: "" };
    const cx = (run._ctx && run._ctx[i]) || { log: [], vars: [], docs: [] };

    switch (e.kind) {
      case "task": {
        const t = D.tasks[run.task] || {};
        Object.assign(m, { from: "task", to: "planner", type: "plan", badge: "NEW TASK", text: t.instruction || run.task, who: "the user, through AppWorld",
          rows: P("User", esc(t.user || "–")) + P("Graded by", "AppWorld's own checks of the apps' final state"),
          action: single ? "Not used in this run" : "Waiting for the planner",
          why: single ? "One model does everything here. Every call, it rereads the whole conversation so far."
            : score ? "The expensive model only plans. The cheap model does the work. The orchestrator, plain code, decides what each one sees."
              : "One model does every step, but the orchestrator controls what it sees on each call." });
        break;
      }
      case "compact":
        Object.assign(m, { from: "planner", to: "planner", type: "compact", badge: "HISTORY SUMMARIZED", who: `<b class="w-plan">The model</b> · one extra expensive call`,
          text: "The prompt passed the size limit, so the model writes a summary of everything so far. The summary replaces the conversation.",
          rows: P("Prompt before", `<b>${fmt(e.prompt)} tokens</b>`) + P("Costs", "one extra expensive call"),
          action: "No orchestrator: the model compacts its own history",
          why: first ? "This is how common agent frameworks keep the context bounded. The model spends a call on it, and details can be lost in the summary." : "" });
        break;
      case "history":
        if (e.masked) {
          Object.assign(m, { from: "hist", to: "planner", type: "history", badge: "HISTORY RESENT (SHORTENED)",
            text: `Call ${e.call}: the conversation goes back to the model, with old outputs cut to one line.`,
            rows: P("Prompt size", `<b>${fmt(e.prompt)} tokens</b>`) + P("Contains", e.n ? `the task + all ${e.n} step${e.n === 1 ? "" : "s"}; only the last 5 outputs in full` : "the task (no steps yet)"),
            who: `<b class="w-plan">The model</b> rereads it · one expensive call`,
            action: "No orchestrator: old outputs are masked",
            why: first ? "Masking old outputs is a common way agents keep prompts smaller (SWE-agent does this)." : "" });
          break;
        }
        Object.assign(m, { from: "orch", to: "planner", type: "history", badge: "WHOLE HISTORY RESENT",
          text: `Call ${e.call}: the entire conversation goes back to the model.`,
          rows: P("Prompt size", `<span class="bad">${fmt(e.prompt)} tokens</span>`) + P("Contains", e.n ? `the task + all ${e.n} step${e.n === 1 ? "" : "s"} so far, every output in full` : "the task (no steps yet)"),
          who: `<b class="w-plan">The model</b> rereads all of it · one expensive call`,
          action: "No orchestrator: nothing trims the history",
          why: first ? "Every step adds its code and output to the pile, so each call costs more than the one before."
            : e.call === run.events.filter(x => x.kind === "history").length ? `By the last call, a single prompt is ${fmt(e.prompt)} tokens. ${fmt(run.f_tokens)} expensive tokens in total.` : "" });
        break;
      case "rebuild":
        if (e.target === "exec") {
          const tk = cx.task;
          Object.assign(m, { from: "orch", to: "exec", type: "task", badge: "BRIEFING",
            text: "The orchestrator writes the executor's briefing for this window and sends it.",
            who: WHO.orch(),
            rows: (tk ? P("Task", `<b>${esc(clip(tk.goal, 160))}</b>`) + (tk.steps.length ? P("Planner's steps", ol(tk.steps.slice(0, 5).map(s => clip(s, 110)))) : "") : "")
              + P("Variables handed over", cx.vars.length ? mono(cx.vars.slice(-8).join(", ")) + (cx.vars.length > 8 ? ` (+${cx.vars.length - 8} more)` : "") : "none yet")
              + P("API docs included", cx.docs.length ? mono(clip(cx.docs.slice(-6).join(", "), 120)) : "none")
              + P("Left out", "everything said in earlier windows") + P("Briefing size", `<b>${fmt(e.prompt)} tokens</b>`),
            action: "⑤ Briefing the executor",
            why: first ? "The cheap model never sees the history. It gets the plan, the notes and the variables it needs, and nothing else." : "" });
        } else {
          const gp = g ? g.prompt(e.steps) : 0;
          const lg = cx.log, nw = cx.since || [];
          const older = lg.length - nw.length;
          Object.assign(m, { from: "orch", to: "planner", type: "compact", badge: "FRESH VIEW",
            text: (score ? `Turn ${cx.turn}: the orchestrator rebuilds the planner's view from saved state and sends it.` : `Turn ${cx.turn}: the orchestrator rebuilds the model's view from saved state and sends it.`)
              + (e.phase ? (e.phase === "investigate" ? " The planner may still run code this turn." : " From now on the planner may only plan.") : ""),
            who: WHO.orch(),
            rows: P("View size", `<b>${fmt(e.prompt)} tokens</b>` + (gp ? ` · frontier alone: <span class="bad">${fmt(gp)}</span>` : ""))
              + (older > 0 ? P("Step log", ul([...(older > 1 ? [`<span class="faint">… ${older - 1} earlier step${older - 1 === 1 ? "" : "s"}, one line each</span>`] : []), ...lg.slice(older - 1, older).map(logLine)])) : !lg.length ? P("Step log", "empty: nothing has run yet") : "")
              + (nw.length ? P("New since last turn", ul([...(nw.length > 3 ? [`<span class="faint">… ${nw.length - 3} more</span>`] : []), ...nw.slice(-3).map(logLine)]) + `<span class="faint">these come with their full outputs, this once</span>`) : "")
              + P("Variables · docs", (cx.vars.length ? mono(clip(cx.vars.slice(-6).join(", "), 70)) + (cx.vars.length > 6 ? ` (+${cx.vars.length - 6})` : "") : "no variables yet") + ` · ${cx.docs.length ? cx.docs.length + " API docs saved" : "no docs yet"}`),
            action: "① Rebuilding the view",
            why: gp && gp > e.prompt * 1.15 ? `Old outputs are summarized, not resent. The prompt is ${pct(e.prompt, gp)}% smaller than what frontier alone was sending after the same number of steps.`
              : first ? "Old outputs are summarized, not resent, so the prompt stays about the same size every turn." : "" });
        }
        break;
      case "think": {
        const isFinal = !!e.final;
        const pr = parseReply(e.instructions, e.headline);
        const nx = run.events[i + 1];
        const runsNow = nx && nx.kind === "step" && nx.who === "planner" && nx.window === e.window;
        const alsoParts = [];
        if (runsNow) alsoParts.push("code it runs itself right now (shown next)");
        if (e.wantsCode) alsoParts.push("code it wanted to run itself");
        if (pr.lookup) alsoParts.push("a request for API docs");
        Object.assign(m, { from: "planner", to: "orch", type: "plan",
          badge: isFinal ? "FINISH" : e.fetch ? "RE-READ" : e.instructions ? "PLANNER'S REPLY" : "PLAN",
          text: isFinal ? (e.headline || e.caption) : e.instructions ? `The planner decides the next job: ${clip(pr.goal, 160)}` : (e.headline || e.caption),
          who: WHO.planner(),
          rows: (e.instructions && !isFinal ? (pr.why ? P("Why", esc(clip(pr.why, 220))) : "")
              + (pr.steps.length ? P(e.k === 0 ? "Plan" : "Steps for the executor", ol(pr.steps.slice(0, 5).map(s => clip(s, 110))) + (pr.steps.length > 5 ? `<span class="faint">+${pr.steps.length - 5} more</span>` : "")) : "")
              + (alsoParts.length ? P("Also in the reply", esc(alsoParts.join(" · "))) : "")
              + (pr.lookup ? P("Docs requested", mono(clip(pr.lookup, 120))) : "")
              + P("Executor steps asked for", e.k ? `<b>${e.k}</b>` : "none this turn") : ""),
          code: "",
          action: "Reading the planner's reply",
          why: isFinal ? "Only the planner may finish the task, after checking the executor's work."
            : (score && e.instructions && first) ? "The planner writes the plan once. The cheap model carries it out step by step." : "" });
        if (!score) Object.assign(m, { badge: "NEXT STEP", text: "The model decides its next step and rewrites its notes.", why: "" });
        break;
      }
      case "followup":
        Object.assign(m, { from: "orch", to: "planner", type: "correction", badge: "ASKED AGAIN", who: WHO.orch(),
          text: "The planner ran a step but didn't write the executor's instructions, so the orchestrator asks again.",
          action: "② Asking for the missing instructions", why: first ? "This costs an extra expensive call. The delegate-only run removes it." : "" });
        break;
      case "enforce":
        Object.assign(m, { from: "orch", to: "orch", type: "correction", badge: "RULE ENFORCED",
          text: "The planner's reply also had code for it to run itself. It's the delegation phase, so the orchestrator doesn't run it; the code goes to the executor as part of its task.",
          who: WHO.orch(),
          action: "② Passing the planner's code to the executor",
          why: "This keeps the expensive model out of the busywork." });
        break;
      case "lookup":
        Object.assign(m, { badge: "DOCS FETCHED", text: "The orchestrator fetches the documentation the planner asked for, straight from the API catalogue.",
          who: WHO.orch(),
          rows: P("Added to the API reference", mono(clip(e.items.join(", "), 200))) + P("Will appear in", "the executor's briefing and the planner's next view"),
          action: "③ Fetching API docs", why: first ? "No model call and no step: documentation costs nothing." : "" });
        break;
      case "budget":
        if (e.k) Object.assign(m, { from: "orch", to: "exec", type: "task", badge: "STEP BUDGET",
          text: e.declared == null ? `The planner didn't say how many steps, so the orchestrator grants the default: ${e.k}.`
            : e.declared === e.k ? `The planner asked for ${e.k} executor steps. The orchestrator grants ${e.k}.`
            : `The planner asked for ${e.declared} executor step${e.declared === 1 ? "" : "s"}. The orchestrator ${e.declared < e.k ? "raises" : "caps"} it to ${e.k}, the ${e.declared < e.k ? "minimum" : "maximum"} allowed.`,
          who: WHO.orch(),
          rows: P("Allowed range", "2 to 8 steps per window"), action: `④ Granting ${e.k} steps`,
          why: first ? "The planner sizes the job. The orchestrator holds the executor to it, so it can't wander off." : "" });
        else Object.assign(m, { badge: "NO EXECUTOR", who: WHO.orch(), text: "The planner asked for no executor steps this turn (it only wanted docs), so the executor doesn't run. Next: the planner's view is rebuilt.", action: "④ No steps this turn" });
        break;
      case "step": {
        const who = e.who === "exec" ? "exec" : "planner";
        const bd = cx.budget;
        const stepText = !score ? `Step ${e.n}: the model's code runs in AppWorld.`
          : who === "exec" ? `Executor step ${e.n}${bd && bd.k ? ` (${bd.used} of ${bd.k} in this window)` : ""}: ${clip(stepSummary(e), 120)}`
          : e.final ? "The planner submits the finished task."
          : run.planner_mode === "delegate_only" ? `Step ${e.n}, by the planner: its own code runs in AppWorld. It's still investigating, learning the apps before it delegates.`
          : `Step ${e.n}, by the planner: its own code runs in AppWorld (in v7 the planner may act in any window, which costs expensive tokens).`;
        Object.assign(m, { from: who, to: "orch", type: e.err ? "error" : who === "exec" ? "result" : "plan",
          badge: e.final ? "SUBMIT" : e.err ? "STEP FAILED" : `STEP ${e.n}`,
          text: stepText,
          who: `Written by ${who === "exec" ? "<b class=\"w-exec\">the executor</b> (one cheap call)" : score ? "<b class=\"w-plan\">the planner</b> (in its reply above)" : "<b class=\"w-plan\">the model</b> (one expensive call)"} · run in <b class="w-world">AppWorld</b>${single ? "" : ` by <b class="w-orch">the orchestrator</b>`}`,
          code: lines(e.code, 6), rows: (who === "exec" && cx.task && score ? P("Working on", esc(clip(cx.task.goal, 140))) : "")
            + P("Output", `<span class="clamp3${e.err ? " bad" : ""}">${esc(e.result)}</span>`)
            + (who === "planner" && score && !e.final ? P("Output goes to", "the planner's next view (one log line plus the full output, once)") : "")
            + (e.vars?.length && !e.err ? P("Kept in memory", `<span style="font-family:var(--f-mono)" class="good">${esc(e.vars.map(v => v.name).join(", "))}</span>`) : ""),
          action: "⑥ Running it in AppWorld and logging it",
          why: e.err ? "The error goes back as the output, and the next step fixes it."
            : who === "exec" && run._firstExecStep === i ? "This step was written by the cheap model, so it cost cheap tokens, not expensive ones."
              : who === "planner" && score && !e.final && run._firstPlanStep === i ? "Steps the planner runs itself cost expensive tokens. Delegate-only keeps them to the first two turns." : "" });
        if (!score) m.why = e.err ? m.why : "";
        break;
      }
      case "pagehint":
        Object.assign(m, { type: "correction", badge: "PAGINATION HINT", who: WHO.orch(), text: "That call returned one full page of results, so there are probably more. The orchestrator adds a note: loop over page_index.",
          action: "⑥ Adding a pagination hint", why: "Missed pages were the most common reason runs failed. This one note fixed it." });
        break;
      case "reject":
        Object.assign(m, { from: "exec", to: "orch", type: "error", badge: "STOPPED BEFORE RUNNING", who: WHO.orch() + " (its code checker)", text: "The orchestrator's checker found a mistake in the code before it ran, so it isn't run; the reason goes back to be fixed.",
          rows: P("Problem", esc(e.problem)), action: "⑥ Checker blocked the call", why: "No AppWorld step is wasted on a call that would fail." });
        break;
      case "record":
        Object.assign(m, { badge: "LOGGED", who: WHO.orch(), text: "The orchestrator saves the step as one line in the step log, and updates the variables and API docs.", action: "⑥ Recording the step" });
        break;
      case "windowEnd":
        const wl = cx.log.filter(l => l.who === "exec").slice(-e.count);
        Object.assign(m, { from: "exec", to: "orch", type: "result", badge: "HANDBACK",
          text: `The executor hands control back after ${e.count} step${e.count === 1 ? "" : "s"}. The orchestrator saves one line per step for the planner.`,
          who: WHO.orch(),
          rows: P("Why it stopped", esc(e.caption.replace(/^Window \d+ ends \(|\)\..*$/g, ""))) + (wl.length ? P("Saved to the step log", ul(wl.map(logLine))) : ""),
          action: "⑥ Logging results for the planner", why: first ? "The planner will see one line per step, not the raw outputs." : "" });
        break;
      case "final":
        Object.assign(m, { from: "orch", to: "planner", type: e.grade >= 100 ? "success" : "error", badge: "GRADED",
          text: `AppWorld's grader passed ${e.grade}% of its checks.`, who: `<b class="w-world">AppWorld's grader</b> · checks the apps' final state`,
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

    // current executor task
    const cxr = run._ctx[idx], cur = $("orch-current");
    if (run.mode === "score" && cxr.task && cxr.task.steps) {
      const bd = cxr.budget;
      cur.hidden = false;
      cur.innerHTML = `<span class="k">Executor's current task</span><span class="v">${esc(clip(cxr.task.goal, 120))}</span>`;
    } else cur.hidden = true;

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
      : '<span class="budget-note">no variables yet</span>';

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
      gf && S.steps ? `frontier alone after ${Math.min(S.steps, ghost.maxS)} step${Math.min(S.steps, ghost.maxS) === 1 ? "" : "s"}: <b>${fmt(gf)}</b>` : "";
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
    $("msg-who").innerHTML = !m.who ? "" : /^(Written|the user)/.test(m.who) ? m.who.replace(/^the user/, "From the user") : "Done by " + m.who;
    $("msg-who").hidden = !m.who;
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

    const laneTop = $("lane").getBoundingClientRect().top + window.scrollY;
    const room = Math.max(240, window.innerHeight - laneTop - 92);
    const bub = w.querySelector(".traveling-bubble");
    bub.style.maxHeight = room + "px";
    bub.scrollTop = 0;
    $("lane").style.minHeight = Math.max(200, w.offsetHeight + 12) + "px";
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
    nav.innerHTML = feat.map((r, k) => `<button class="run-pill" data-key="${esc(r.key)}" title="${esc(r.blurb)} · ${esc(r.task)}"><span class="n">${k + 1}</span><b>${esc(r.label)}</b></button>`).join("");
    const others = D.runs.filter(r => !r.featured);
    if (others.length) nav.insertAdjacentHTML("beforeend", `<select class="run-select" id="run-select" aria-label="Other runs"><option value="">Dev runs (${others.length})</option>${others.map(r => `<option value="${esc(r.key)}">${esc(r.folder)} · ${esc(r.task)}</option>`).join("")}</select>`);
    nav.querySelectorAll(".run-pill").forEach(b => { b.onclick = () => select(b.dataset.key); });
    const s = $("run-select"); if (s) s.onchange = () => s.value && select(s.value);
  }

  function select(key) {
    pause();
    run = D.runs.find(r => r.key === key) || D.runs[0];
    idx = 0;
    ghost = ghostOf(baselineFor(run.task));
    buildContext(run);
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
    if (run.events[idx].kind === "final" && animate && idx === was + 1) { pause(); setTimeout(() => showFinale("replay"), RM ? 0 : 1400 / speed); }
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
  // controlled evaluation: 8 unseen tasks x 3 repeats x 5 setups, one frozen code version (runs/eval_summary.md)
  const EVAL = [
    { label: "Frontier alone", f: 170568, c: 0, grade: 81.8, calls: 18.7, steps: 17.3 },
    { label: "Industry-style baseline", f: 119667, c: 0, grade: 85.6, calls: 21.1, steps: 18.2 },
    { label: "Frontier + orchestrator", f: 71408, c: 0, grade: 78.8, calls: 16.1, steps: 15.0 },
    { label: "ScoRe v7", f: 80429, c: 108901, grade: 80.2, calls: 9.4, steps: 21.9 },
    { label: "ScoRe delegate-only", f: 53732, c: 97117, grade: 73.7, calls: 7.8, steps: 17.5, best: true },
  ];
  let finTab = "eval";

  function evalView() {
    const max = Math.max(...EVAL.map(r => Math.max(r.f, r.c)));
    const base = EVAL[0].f;
    return `
      <div class="ov-eyebrow">The results · controlled evaluation</div>
      <h2>Across 120 runs, the expensive model did 68.5% less work</h2>
      <div class="pillars">
        <div class="pillar"><b>The orchestrator alone</b><span class="num plan">−58.1%</span><p>Expensive tokens per run (median), with the same single model doing every step. Significant, p = 0.002.</p></div>
        <div class="pillar"><b>Plus delegation</b><span class="num exec">−68.5%</span><p>ScoRe delegate-only. Significant, p = 0.001, and cheaper than frontier alone in 22 of 24 paired runs.</p></div>
        <div class="pillar"><b>Who did the work</b><span class="num cyan">79%</span><p>of steps were run by the cheap model. The planner was called 7.8 times per run, against 18.7.</p></div>
      </div>
      <div class="cmp">
        <div class="cmp-keys"><span><i style="background:var(--plan)"></i>expensive-model tokens (median per run)</span><span><i style="background:var(--exec)"></i>cheap-model tokens</span><span class="dim-key">chip: mean grade</span></div>
        ${EVAL.map(r => `<div class="cmp-row static${r.best ? " cur" : ""}">
          <div class="nm"><b>${esc(r.label)}</b><span>${r.f === base ? "baseline" : `−${((1 - r.f / base) * 100).toFixed(1)}% expensive tokens`}</span></div>
          <span class="grade-chip mean">${r.grade}%</span>
          <div class="cmp-bars"><div class="cmp-line"><div class="cmp-track"><i class="p" data-w="${r.f / max * 100}"></i></div><span>${fmt(r.f)}</span></div>
            ${r.c ? `<div class="cmp-line"><div class="cmp-track"><i class="e" data-w="${r.c / max * 100}"></i></div><span>${fmt(r.c)}</span></div>` : ""}</div>
        </div>`).join("")}
      </div>
      <p class="foot">8 unseen AppWorld tasks × 3 repeats × 5 setups, all on one frozen version of the code; no run was rerun or excluded. No difference in grade was statistically significant: delegate-only averaged 8 points lower, traced to four failure modes with specific fixes.</p>`;
  }

  function replayView() {
    const rows = featuredFor(run.task).length ? featuredFor(run.task) : D.runs.filter(r => r.task === run.task).slice(0, 6);
    const max = Math.max(...rows.map(r => Math.max(r.f_tokens, r.c_tokens)), 1);
    return `
      <div class="ov-eyebrow">This replay · ${esc(run.task)}</div>
      <h2>One task, one run per setup</h2>
      <div class="cmp">
        <div class="cmp-keys"><span><i style="background:var(--plan)"></i>expensive-model tokens</span><span><i style="background:var(--exec)"></i>cheap-model tokens</span></div>
        ${rows.map(r => `<button class="cmp-row${r.key === run.key ? " cur" : ""}" data-key="${esc(r.key)}">
          <div class="nm"><b>${esc(r.label)}</b><span>${r.steps} steps · ${r.f_calls} expensive calls</span></div>
          <span class="grade-chip ${r.grade >= 100 ? "full" : "part"}">${r.grade}%</span>
          <div class="cmp-bars"><div class="cmp-line"><div class="cmp-track"><i class="p" data-w="${r.f_tokens / max * 100}"></i></div><span>${fmt(r.f_tokens)}</span></div>
            <div class="cmp-line"><div class="cmp-track"><i class="e" data-w="${r.c_tokens / max * 100}"></i></div><span>${r.c_tokens ? fmt(r.c_tokens) : "–"}</span></div></div>
        </button>`).join("")}
      </div>
      <p class="foot">Single runs of a development task, recorded on an earlier version of the code. They show how the system works; the evaluation tab has the controlled results. Click a row to replay it.</p>`;
  }

  function showFinale(tab) {
    pause();
    if (tab) finTab = tab;
    const ov = $("finale");
    ov.innerHTML = `<div class="ov-card">
      <div class="fin-tabs" role="tablist">
        <button role="tab" class="fin-tab" data-tab="eval" aria-selected="${finTab === "eval"}">Evaluation · 120 runs</button>
        <button role="tab" class="fin-tab" data-tab="replay" aria-selected="${finTab === "replay"}">This replay · 1 run each</button>
      </div>
      ${finTab === "eval" ? evalView() : replayView()}
      <div class="ov-actions"><button class="big-btn primary" id="fin-close">Back to the replay</button><button class="big-btn" id="fin-replay">Replay from the start</button></div>
    </div>`;
    ov.hidden = false;
    requestAnimationFrame(() => requestAnimationFrame(() => ov.querySelectorAll("i[data-w]").forEach((i, k) => { i.style.transitionDelay = (RM ? 0 : k * 100) + "ms"; i.style.width = i.dataset.w + "%"; })));
    ov.querySelectorAll("button.cmp-row").forEach(b => { b.onclick = () => { closeOverlays(); select(b.dataset.key); }; });
    ov.querySelectorAll(".fin-tab").forEach(b => { b.onclick = () => showFinale(b.dataset.tab); });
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
  $("btn-results").onclick = () => showFinale("eval");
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
