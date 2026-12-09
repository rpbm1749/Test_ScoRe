/* ScoRe Orchestrator Replay: animated step-by-step view of a run log.
   Data comes from data.js (window.SCORE_DEMO), built by demo/build_data.py. */
(() => {
  "use strict";
  const D = window.SCORE_DEMO;
  const app = document.getElementById("app");
  if (!D || !D.runs || !D.runs.length) {
    app.innerHTML = '<p style="padding:24px">No run data found. Run <code>python demo/build_data.py</code> first.</p>';
    return;
  }

  // ------------------------------------------------------------------ constants
  const ICON = {
    planner: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.6.5 1 1.2 1.1 2V16h5v-.2c.1-.8.5-1.5 1.1-2A6 6 0 0 0 12 3z"/></svg>',
    orch: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/><circle cx="12" cy="12" r="6.6"/></svg>',
    exec: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2 4 14h7l-1 8 9-12h-7z"/></svg>',
    world: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/></svg>',
    flag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 21V4M5 4h11l-2 4 2 4H5"/></svg>',
  };
  const JOBS = [
    ["Build a fresh view", "Rebuilds the planner's prompt each turn from notes, a step log and variables, so history never piles up."],
    ["Enforce the rules", "Keeps each model in its role, and asks again when a reply is missing a part."],
    ["Fetch documentation", "Answers the planner's LOOKUP requests from the API catalogue. No model call, no step."],
    ["Set the step budget", "Turns the planner's EXECUTOR_STEPS into a budget of 2 to 8 executor steps."],
    ["Brief the executor", "Builds a short, fresh briefing for the cheap model, with nothing from earlier windows."],
    ["Check and record", "Stops broken code before it runs, adds hints to outputs, and logs every step."],
  ];
  const ACT_OF = { rebuild: e => (e.target === "exec" ? 5 : 1), enforce: () => 2, followup: () => 2, lookup: () => 3,
    budget: () => 4, reject: () => 6, pagehint: () => 6, record: () => 6, windowEnd: () => 6 };
  const REF_TOKENS = (D.runs.find(r => r.folder === "B_frontier") || {}).f_tokens || 0;
  const SPEEDS = { slow: 1.7, normal: 1, fast: 0.55 };
  const RM = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const prettyModel = (id, active) => {
    if (!id) return "";
    let n = id.replace(/^nvidia\//, "");
    const m = n.match(/nemotron-([\d.]+)-(super|lightning|nano|ultra)/i);
    if (m) n = `Nemotron ${m[1]} ${m[2][0].toUpperCase()}${m[2].slice(1)}`;
    const size = (id.match(/(\d+)b/i) || [])[1];
    return n + (size ? ` · ${size}B` : "") + (active ? `, ${active}B active` : "");
  };
  const fmt = n => Number(n || 0).toLocaleString("en-US");
  const kfmt = n => (n >= 1000 ? (n / 1000).toFixed(n >= 100000 ? 0 : 1).replace(/\.0$/, "") + "K" : String(n));
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const sleep = ms => new Promise(r => setTimeout(r, ms * speed));
  const h = (tag, cls, html) => { const el = document.createElement(tag); if (cls) el.className = cls; if (html != null) el.innerHTML = html; return el; };
  const hue = s => { let x = 0; for (const c of s) x = (x * 31 + c.charCodeAt(0)) % 360; return x; };

  // ------------------------------------------------------------------ state
  let run = null, idx = 0, speed = 1, playing = false, gen = 0;
  let maxPrompt = 16000;

  // ------------------------------------------------------------------ static markup
  app.className = "app";
  app.innerHTML = `
    <header class="hdr">
      <div><h1>ScoRe Orchestrator Replay</h1>
        <p class="sub">Watch how a big planner, a cheap executor and an orchestrator written in plain code share one AppWorld task, one step at a time.</p></div>
      <div class="picker" id="picker" role="group" aria-label="Choose a run"></div>
    </header>
    <section class="taskbar"><span class="tag">Task</span><div class="txt" id="task"></div></section>
    <section class="controls">
      <div class="ctrlrow">
        <button class="btn" id="b-first" aria-label="Back to the start" title="Start (Home)">⏮</button>
        <button class="btn" id="b-prev" aria-label="Previous" title="Previous (←)">◀ Back</button>
        <button class="btn primary" id="b-next" aria-label="Next" title="Next (→)">Next ▶</button>
        <button class="btn" id="b-play" title="Play or pause (Space)">▶ Play</button>
        <select class="speed" id="speed" aria-label="Animation speed"><option value="slow">Slow</option><option value="normal" selected>Normal</option><option value="fast">Fast</option></select>
        <span class="count" id="count"></span>
        <span class="hint">← → step · Space play · 1–4 switch run</span>
      </div>
      <div class="timeline" id="timeline" aria-label="Timeline"></div>
    </section>
    <section class="narr" id="narr" aria-live="polite"><div class="who" id="n-icon"></div><div><div class="label" id="n-label"></div><div class="text" id="n-text"></div></div></section>
    <div class="layout">
      <div class="stage" id="stage">
        <section class="zone zone-planner" id="Z-planner">
          <div class="who-row"><div class="avatar" id="av-planner">${ICON.planner}</div>
            <div><div class="role" id="planner-role">Planner</div><div class="model" id="planner-model"></div><span class="price">frontier · expensive</span></div></div>
          <div class="status" id="st-planner"></div>
          <div class="bubble" id="bub-planner"></div>
          <div id="pl-code"></div>
        </section>
        <section class="zone zone-orch" id="Z-orch">
          <div class="who-row"><div class="avatar" id="av-orch">${ICON.orch}</div>
            <div><div class="role" id="orch-role">Orchestrator</div><div class="model" id="orch-model">Plain Python. No model, so no tokens.</div></div></div>
          <div class="acts" id="acts"></div>
          <div class="bench"><div class="scale" id="scale"></div><div class="stackcol" id="stackcol"><div class="stack" id="stack"></div></div></div>
          <div class="stacklbl" id="stacklbl"></div>
          <div class="lookups" id="lookups"></div>
        </section>
        <section class="zone zone-exec" id="Z-exec">
          <div class="who-row"><div class="avatar" id="av-exec">${ICON.exec}</div>
            <div><div class="role">Executor</div><div class="model" id="exec-model"></div><span class="price">cheap</span></div></div>
          <div class="status" id="st-exec"></div>
          <div class="budget"><span class="lbl">Step budget this window</span><div class="pips" id="pips"></div></div>
          <div class="bubble" id="bub-exec"></div>
        </section>
        <section class="zone zone-world" id="Z-world">
          <div class="zhead"><span class="role">AppWorld</span><span class="model">The apps the code calls. Every step runs here, and its output goes back.</span></div>
          <div class="tiles" id="tiles"></div>
          <div class="outline" id="outline"></div>
        </section>
        <section class="zone zone-memory" id="Z-memory">
          <div class="zhead"><span class="role">REPL memory</span><span class="model">Variables stay alive between steps, so later steps reuse them instead of fetching again.</span></div>
          <div class="chips" id="chips"></div>
        </section>
        <div class="fx" id="fx"></div>
      </div>
      <aside class="side">
        <div class="box">
          <h2>Tokens so far</h2>
          <div class="gauge"><div class="top"><span>Frontier model</span><b id="g-f">0</b></div><div class="gbar"><i id="g-fb" style="background:var(--plan)"></i><span class="ref" id="g-ref"></span></div>
            <div class="gref" id="g-reftxt"></div></div>
          <div class="gauge"><div class="top"><span>Cheap model</span><b id="g-c">0</b></div><div class="gbar"><i id="g-cb" style="background:var(--exec)"></i></div></div>
          <div class="gauge"><div class="top"><span>Steps run in AppWorld</span><b id="g-s">0</b></div></div>
        </div>
        <div class="box"><h2>The orchestrator's jobs</h2><ul class="jobs" id="jobs"></ul></div>
        <details class="box detail" id="detail"><summary>Code and output for this moment</summary><div id="detail-body"></div></details>
      </aside>
    </div>
    <section class="board" id="board"></section>`;

  const $ = id => document.getElementById(id);
  const stage = $("stage"), fx = $("fx");

  // ------------------------------------------------------------------ run picker
  function buildPicker() {
    const picker = $("picker");
    picker.innerHTML = "";
    D.runs.filter(r => r.featured).forEach(r => {
      const b = h("button", "runcard");
      const dots = [r.mode !== "executor", r.mode !== "frontier" && r.mode !== "executor", r.mode === "score"];
      b.innerHTML = `<b>${esc(r.label)}</b><span>${esc(r.task)}</span><div class="dots" aria-hidden="true">
        <i style="${dots[0] ? "background:var(--plan)" : ""}"></i><i style="${dots[1] ? "background:var(--orch)" : ""}"></i><i style="${dots[2] ? "background:var(--exec)" : ""}"></i></div>`;
      b.dataset.key = r.key;
      b.title = r.blurb;
      b.onclick = () => select(r.key);
      picker.appendChild(b);
    });
    const others = D.runs.filter(r => !r.featured);
    if (others.length) {
      const s = h("select", "more");
      s.id = "more";
      s.setAttribute("aria-label", "Other runs");
      s.innerHTML = `<option value="">Other runs (${others.length})…</option>` +
        others.map(r => `<option value="${esc(r.key)}">${esc(r.folder)} · ${esc(r.task)}</option>`).join("");
      s.onchange = () => s.value && select(s.value);
      picker.appendChild(s);
    }
  }

  function select(key) {
    stop();
    run = D.runs.find(r => r.key === key) || D.runs[0];
    idx = 0;
    document.querySelectorAll(".runcard").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.key === run.key)));
    const more = $("more");
    if (more) more.value = run.featured ? "" : run.key;
    const t = D.tasks[run.task] || {};
    $("task").innerHTML = `<q>${esc(t.instruction || run.task)}</q><small>${esc(run.task)}${t.user ? " · user: " + esc(t.user) : ""} · ${esc(run.blurb)}</small>`;

    const single = run.mode === "frontier" || run.mode === "executor";
    const score = run.mode === "score";
    $("planner-role").textContent = score ? "Planner" : "The model";
    $("planner-model").textContent = prettyModel(run.mode === "executor" ? D.models.cheap : D.models.frontier,
      run.mode === "executor" ? D.models.cheap_active : D.models.frontier_active);
    $("exec-model").textContent = prettyModel(D.models.cheap, D.models.cheap_active);
    $("orch-role").textContent = single ? "No orchestrator" : "Orchestrator";
    $("orch-model").textContent = single ? "Nothing manages the context. The whole conversation is resent on every call." : "Plain Python. No model, so no tokens.";
    $("Z-orch").classList.toggle("off", false);
    $("Z-exec").classList.toggle("off", !score);

    // jobs this run uses
    const used = new Set(run.events.map(e => ACT_OF[e.kind] && ACT_OF[e.kind](e)).filter(Boolean));
    $("acts").innerHTML = single ? "" : JOBS.map((j, k) => used.has(k + 1) ? `<span class="act" data-n="${k + 1}"><span class="n">${k + 1}</span>${esc(j[0])}</span>` : "").join("");
    $("jobs").innerHTML = single ? "" : JOBS.map((j, k) => `<li data-n="${k + 1}" class="${used.has(k + 1) ? "" : "unused"}"><span class="n">${k + 1}</span><div><b>${esc(j[0])}</b><span>${esc(j[1])}</span></div></li>`).join("")
      + (single ? '<li><span class="n">–</span><div><b>None in this run</b><span>Without an orchestrator, the model gets the full history every time.</span></div></li>' : "");

    // stack scale from the largest prompt in this task's runs
    const prompts = D.runs.filter(r => r.task === run.task).flatMap(r => r.events.map(e => e.prompt || 0));
    maxPrompt = Math.max(8000, Math.ceil((Math.max(...prompts) * 1.08) / 2000) * 2000);
    drawScale();

    // apps
    const apps = [];
    run.events.forEach(e => (e.apps || []).forEach(a => { if (!apps.includes(a)) apps.push(a); }));
    $("tiles").innerHTML = apps.length ? apps.map(a => `<div class="tile" data-app="${esc(a)}"><div class="mono" style="background:hsl(${hue(a)} 55% 45%)">${esc(a[0].toUpperCase())}</div>
      <div><div class="nm">${esc(a.replace(/_/g, " "))}</div><div class="lc">not called yet</div></div></div>`).join("") : '<span class="empty">No app calls in this run.</span>';

    // timeline
    const tl = $("timeline");
    tl.innerHTML = "";
    let lastW = null;
    run.events.forEach((e, k) => {
      const b = h("button", "tick k-" + tickKind(e));
      if (e.window && lastW !== null && e.window !== lastW) b.classList.add("gap");
      if (e.window) lastW = e.window;
      b.title = `${k + 1}. ${e.caption}`;
      b.setAttribute("aria-label", `Go to moment ${k + 1}`);
      b.onclick = () => { stop(); go(k, false); };
      tl.appendChild(b);
    });

    buildBoard();
    go(0, false);
  }

  function tickKind(e) {
    if (e.kind === "final") return "ok";
    if (e.kind === "reject" || (e.kind === "step" && e.err)) return "err";
    if (e.kind === "step") return e.who === "exec" ? "exec" : "plan";
    if (e.kind === "think" || e.kind === "history" || e.kind === "task") return "plan";
    return "orch";
  }

  function drawScale() {
    const col = $("stackcol");
    const H = col.clientHeight || 230;
    const step = maxPrompt > 12000 ? 5000 : 2000;
    col.style.setProperty("--k5", (H * step / maxPrompt) + "px");
    let s = "";
    for (let t = step; t < maxPrompt; t += step) s += `<span style="bottom:${(t / maxPrompt) * 100}%">${kfmt(t)}</span>`;
    $("scale").innerHTML = s + '<span style="bottom:0">0</span>';
  }

  // ------------------------------------------------------------------ state reducer
  function stateAt(n) {
    const S = { planner: { status: "Waiting for the task", busy: false, bubble: null, code: null },
      exec: { status: "Idle", busy: false, line: null, err: false, result: null },
      act: null, stack: null, budget: null, vars: [], apps: {}, lookups: [], last: null, hint: null, done: false, grade: 0,
      ftok: 0, ctok: 0, steps: 0, lane: null };
    for (let k = 0; k <= n; k++) {
      const e = run.events[k];
      S.act = ACT_OF[e.kind] ? ACT_OF[e.kind](e) : null;
      S.ftok = e.ftok; S.ctok = e.ctok; S.steps = e.steps;
      S.planner.busy = false; S.exec.busy = false; S.lane = null; S.hint = null;
      switch (e.kind) {
        case "task":
          S.planner.status = "Reading the task"; S.planner.busy = true; S.lane = "planner";
          S.planner.bubble = { k: "The task", t: (D.tasks[run.task] || {}).instruction || run.task };
          break;
        case "history": {
          const parts = ["Task"]; for (let s = 1; s <= e.n; s++) parts.push("Step " + s);
          S.stack = { tokens: e.prompt, parts, cls: "history", label: `Whole conversation, call ${e.call}` };
          S.planner.status = "Reading the entire history"; S.planner.busy = true; S.lane = "orch";
          break;
        }
        case "rebuild":
          S.stack = { tokens: e.prompt, parts: e.parts, cls: e.target === "exec" ? "to-exec" : "to-planner",
            label: e.target === "exec" ? "Briefing for the executor" : (run.mode === "score" ? "Fresh view for the planner" : "Fresh view for the model") };
          if (e.target === "exec") { S.exec.status = "Reading its briefing"; S.exec.busy = true; }
          else { S.planner.status = "Reading its fresh view"; S.planner.busy = true; }
          S.lane = "orch";
          break;
        case "think":
          S.planner.status = e.final ? "Checking the results" : e.fetch ? "Asking for an old output" : "Thinking";
          S.planner.busy = true; S.lane = "planner";
          S.planner.bubble = { k: e.final ? "Decision" : e.instructions ? "Next task for the executor" : "Plan", t: e.headline || "", steps: e.k };
          S.planner.code = null;
          break;
        case "followup": S.lane = "orch"; break;
        case "enforce": S.lane = "orch"; S.planner.code = null; break;
        case "lookup": S.lookups = [...S.lookups, ...e.items.filter(x => !S.lookups.includes(x))]; S.lane = "orch"; break;
        case "budget":
          S.budget = { k: e.k, used: 0 }; S.lane = "orch";
          S.exec.status = e.k ? `Ready with ${e.k} steps` : "Not needed this turn"; S.exec.line = null; S.exec.result = null;
          break;
        case "step": {
          (e.apps || []).forEach(a => { S.apps[a] = { err: e.err, call: (e.calls || [])[0] || e.line, n: e.n }; });
          S.vars = [...S.vars, ...e.vars.map(v => ({ ...v, at: k }))];
          S.last = { line: e.line, result: e.result, err: e.err, n: e.n, who: e.who };
          if (e.who === "exec") {
            if (S.budget) S.budget = { ...S.budget, used: S.budget.used + 1 };
            S.exec.status = e.err ? "Step failed" : `Ran step ${e.n}`; S.exec.busy = true;
            S.exec.line = e.line; S.exec.err = e.err; S.exec.result = e.result; S.lane = "exec";
          } else {
            S.planner.status = e.final ? "Finishing the task" : e.err ? "Step failed" : `Ran step ${e.n}`; S.planner.busy = true;
            S.planner.code = { line: e.line, err: e.err, result: e.result }; S.lane = "planner";
          }
          break;
        }
        case "pagehint": S.hint = e.apps || []; S.lane = "orch"; break;
        case "reject": S.exec.status = "Corrected before running"; S.lane = "orch"; break;
        case "record": S.lane = "orch"; break;
        case "windowEnd":
          S.exec.status = "Handed back to the planner"; S.lane = "orch";
          if (S.budget) S.budget = { ...S.budget, done: true };
          break;
        case "final": S.done = true; S.grade = e.grade; S.planner.status = "Done"; S.exec.status = run.mode === "score" ? "Done" : S.exec.status; break;
      }
    }
    return S;
  }

  // ------------------------------------------------------------------ render
  function renderNarr(e) {
    const who = { plan: ["Planner", "plan", "planner"], exec: ["Executor", "exec", "exec"], orch: ["Orchestrator", "orch", "orch"],
      err: ["Orchestrator", "orch", "orch"], ok: ["Result", "ok", "flag"] }[tickKind(e)] || ["", "plan", "planner"];
    let [label, c, icon] = who;
    if (e.kind === "step") {
      label = e.who === "exec" ? "Executor runs code in AppWorld" : (run.mode === "score" ? "Planner runs code in AppWorld" : "The model runs code in AppWorld");
      c = e.err ? "err" : e.who === "exec" ? "exec" : "plan"; icon = e.who === "exec" ? "exec" : "planner";
    }
    if (e.kind === "history") { label = "No orchestrator"; c = "err"; icon = "orch"; }
    if (e.kind === "think" && run.mode !== "score") label = "The model";
    if (e.kind === "task") label = "The task arrives";
    const n = $("narr");
    n.style.setProperty("--c", `var(--${c})`);
    n.style.setProperty("--c-soft", `var(--${c}-soft, var(--soft))`);
    $("n-icon").innerHTML = ICON[icon];
    $("n-label").textContent = label + (e.window ? ` · turn ${e.window}` : "");
    const t = $("n-text");
    t.textContent = e.caption;
    t.classList.remove("in"); void t.offsetWidth; t.classList.add("in");
  }

  function renderStage(S, fresh) {
    // live zone
    ["planner", "orch", "exec", "world", "memory"].forEach(z => $("Z-" + z).classList.remove("live"));
    if (S.lane) $("Z-" + S.lane).classList.add("live");
    const e = run.events[idx];
    if (e.kind === "step") $("Z-world").classList.add("live");

    // planner
    $("av-planner").classList.toggle("busy", S.planner.busy);
    const sp = $("st-planner"); sp.textContent = S.planner.status; sp.classList.toggle("on", S.planner.busy);
    const bp = $("bub-planner");
    if (S.planner.bubble) {
      bp.className = "bubble" + (fresh && (e.kind === "think" || e.kind === "task") ? " pop" : "");
      bp.innerHTML = `<span class="k">${esc(S.planner.bubble.k)}</span>${esc(S.planner.bubble.t)}` +
        (S.planner.bubble.steps ? `<div class="result" style="margin-top:4px">asks for <b style="color:var(--plan)">${S.planner.bubble.steps} executor steps</b></div>` : "");
    } else { bp.className = "bubble empty"; bp.textContent = "Nothing yet."; }
    $("pl-code").innerHTML = S.planner.code ? codeBlock(S.planner.code) : "";

    // orchestrator
    $("av-orch").classList.toggle("busy", S.lane === "orch");
    document.querySelectorAll(".act").forEach(a => a.classList.toggle("on", +a.dataset.n === S.act));
    document.querySelectorAll("#jobs li[data-n]").forEach(li => li.classList.toggle("on", +li.dataset.n === S.act));
    const st = $("stack"), lbl = $("stacklbl");
    if (S.stack) {
      const pct = Math.min(1, S.stack.tokens / maxPrompt);
      st.className = "stack " + S.stack.cls + (fresh && (e.kind === "rebuild" || e.kind === "history") ? " grow" : "");
      st.style.height = (pct * 100) + "%";
      const colH = $("stackcol").clientHeight || 230;
      const sliceH = (pct * colH) / S.stack.parts.length;
      st.innerHTML = S.stack.parts.map(p => `<div class="slice">${sliceH >= 15 ? esc(p) : ""}</div>`).join("");
      lbl.className = "stacklbl" + (S.stack.cls === "history" ? " history" : "");
      lbl.innerHTML = `<b>${fmt(S.stack.tokens)} tokens</b>${esc(S.stack.label)}` +
        `<small class="parts">${S.stack.cls === "history" ? `the task + all ${S.stack.parts.length - 1} steps so far, in full` : "made of: " + S.stack.parts.map(esc).join(" · ")}</small>`;
    } else {
      st.style.height = "0"; st.innerHTML = "";
      lbl.className = "stacklbl"; lbl.innerHTML = '<span class="empty">The prompt being sent will appear here, drawn to scale.</span>';
    }
    const lk = S.lookups.slice(-6);
    $("lookups").innerHTML = S.lookups.length ? `<span class="sec-lbl" style="width:100%">Docs fetched for free (${S.lookups.length})</span>` + lk.map(x => `<span>${esc(x)}</span>`).join("") + (S.lookups.length > 6 ? `<span>+${S.lookups.length - 6} more</span>` : "") : "";

    // executor
    $("av-exec").classList.toggle("busy", S.exec.busy);
    const se = $("st-exec"); se.textContent = run.mode === "score" ? S.exec.status : "Not used in this run"; se.classList.toggle("on", S.exec.busy);
    const pips = $("pips");
    if (run.mode !== "score") pips.innerHTML = '<span class="none">No executor in this run.</span>';
    else if (!S.budget) pips.innerHTML = '<span class="none">No budget yet.</span>';
    else if (!S.budget.k) pips.innerHTML = '<span class="none">0 steps: documentation lookup only.</span>';
    else pips.innerHTML = Array.from({ length: S.budget.k }, (_, k) =>
      `<span class="pip${k < S.budget.used || S.budget.done ? " used" : ""}${fresh && e.kind === "budget" ? " fill" : ""}" style="animation-delay:${k * 70}ms"></span>`).join("") +
      `<span class="none">${S.budget.done ? "window over" : `${S.budget.k - S.budget.used} left`}</span>`;
    const be = $("bub-exec");
    if (run.mode !== "score") { be.className = "bubble empty"; be.textContent = "The frontier model does every step itself."; }
    else if (S.exec.line) { be.className = "bubble" + (fresh && e.kind === "step" && e.who === "exec" ? " pop" : ""); be.innerHTML = `<span class="k">Latest step</span>` + codeBlock({ line: S.exec.line, err: S.exec.err, result: S.exec.result }); }
    else { be.className = "bubble empty"; be.textContent = "Waiting for a briefing."; }

    // AppWorld
    document.querySelectorAll(".tile").forEach(t => {
      const a = S.apps[t.dataset.app];
      t.classList.toggle("hit", !!a);
      t.querySelector(".lc").textContent = a ? a.call : "not called yet";
      t.querySelectorAll(".mark,.note").forEach(x => x.remove());
      if (a && a.n === S.last?.n && e.kind !== "final") t.insertAdjacentHTML("beforeend", `<span class="mark ${a.err ? "x" : "ok"}">${a.err ? "✗" : "✓"}</span>`);
      if (S.hint && S.hint.includes(t.dataset.app)) t.insertAdjacentHTML("beforeend", '<span class="note">More pages! Loop over page_index</span>');
      if (fresh && e.kind === "step" && (e.apps || []).includes(t.dataset.app)) { t.classList.remove("flash", "shake"); void t.offsetWidth; t.classList.add(e.err ? "shake" : "flash"); }
    });
    $("outline").innerHTML = S.last ? `<div class="outline${S.last.err ? " err" : ""}">step ${S.last.n} output → <b>${esc(S.last.result)}</b></div>` : "";

    // memory
    const chips = $("chips");
    chips.innerHTML = S.vars.length ? S.vars.map(v => `<span class="chip${fresh && v.at === idx ? " new" : ""}" title="${esc(v.src)}"><i class="${v.who}">${v.who === "exec" ? "E" : "P"}</i>${esc(v.name)}<small>step ${v.step}</small></span>`).join("")
      : '<span class="empty">Empty. Variables created by a step will appear here.</span>';

    // gauges
    const gmax = Math.max(REF_TOKENS, ...D.runs.filter(r => r.task === run.task).map(r => Math.max(r.f_tokens, r.c_tokens)), 1) * 1.05;
    $("g-f").textContent = fmt(S.ftok); $("g-c").textContent = fmt(S.ctok); $("g-s").textContent = S.steps;
    $("g-fb").style.width = (S.ftok / gmax * 100) + "%"; $("g-cb").style.width = (S.ctok / gmax * 100) + "%";
    $("g-ref").hidden = !REF_TOKENS; $("g-ref").style.left = (REF_TOKENS / gmax * 100) + "%";
    $("g-reftxt").textContent = REF_TOKENS ? `Red line: frontier alone used ${fmt(REF_TOKENS)}` : "";

    // finish card
    stage.querySelectorAll(".finish").forEach(x => x.remove());
    if (S.done) stage.appendChild(finishCard(fresh));
  }

  function codeBlock(c) {
    return `<div class="codeline${c.err ? " err" : ""}">${esc(c.line)}</div>` +
      (c.result ? `<div class="result">${c.err ? '<b class="x">✗ error</b>' : "<b>✓</b>"}<span>${esc(c.result)}</span></div>` : "");
  }

  function finishCard(fresh) {
    const wrap = h("div", "finish");
    const R = 50, C = 2 * Math.PI * R, g = run.grade;
    const col = g >= 100 ? "var(--ok)" : "var(--err)";
    wrap.innerHTML = `<div class="card">
      <svg class="ring" viewBox="0 0 120 120" role="img" aria-label="Grade ${g}%"><circle class="bg" cx="60" cy="60" r="${R}"/>
        <circle class="fg" cx="60" cy="60" r="${R}" style="stroke:${col};stroke-dasharray:${C};stroke-dashoffset:${fresh ? C : C * (1 - g / 100)}"/><text x="60" y="60">${g}%</text></svg>
      <dl><dt>Run</dt><dd>${esc(run.label)}</dd>
        <dt>Frontier tokens</dt><dd>${fmt(run.f_tokens)}</dd>
        <dt>Cheap tokens</dt><dd>${run.c_tokens ? fmt(run.c_tokens) : "–"}</dd>
        <dt>Steps in AppWorld</dt><dd>${run.steps}</dd>
        ${REF_TOKENS && run.folder !== "B_frontier" ? `<dt>Frontier tokens vs frontier alone</dt><dd style="color:var(--ok)">${Math.round((1 - run.f_tokens / REF_TOKENS) * 100)}% fewer</dd>` : ""}
        <dd class="close"><button class="btn" id="b-again">Watch again</button> <button class="btn" id="b-board">Compare all runs</button></dd></dl></div>`;
    if (fresh) requestAnimationFrame(() => requestAnimationFrame(() => { const fg = wrap.querySelector(".fg"); if (fg) fg.style.strokeDashoffset = C * (1 - g / 100); }));
    wrap.querySelector("#b-again").onclick = () => go(0, false);
    wrap.querySelector("#b-board").onclick = () => $("board").scrollIntoView({ behavior: RM ? "auto" : "smooth" });
    return wrap;
  }

  function renderDetail(e) {
    let s = "";
    if (e.instructions) s += `<span class="sec-lbl">Planner's instructions</span><pre>${esc(e.instructions)}</pre>`;
    if (e.code) s += `<span class="sec-lbl">Code (step ${e.n})</span><pre>${esc(e.code)}</pre><span class="sec-lbl">Output</span><pre>${esc(e.output || "(no output)")}</pre>`;
    if (e.problem) s += `<span class="sec-lbl">What the checker found</span><pre>${esc(e.problem)}</pre>`;
    if (e.items) s += `<span class="sec-lbl">LOOKUP</span><pre>${esc(e.items.join("\n"))}</pre>`;
    if (e.prompt) s += `<span class="sec-lbl">Prompt size</span><pre>${fmt(e.prompt)} tokens</pre>`;
    $("detail-body").innerHTML = s || '<p class="empty">Nothing extra at this moment.</p>';
  }

  function renderControls() {
    $("count").textContent = `${idx + 1} / ${run.events.length}`;
    $("b-prev").disabled = $("b-first").disabled = idx === 0;
    $("b-next").disabled = idx >= run.events.length - 1;
    const ticks = $("timeline").children;
    for (let k = 0; k < ticks.length; k++) { ticks[k].classList.toggle("cur", k === idx); ticks[k].classList.toggle("past", k < idx); }
    ticks[idx]?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  // ------------------------------------------------------------------ animation
  function center(el) {
    const s = stage.getBoundingClientRect(), r = el.getBoundingClientRect();
    return { x: r.left - s.left + r.width / 2, y: r.top - s.top + r.height / 2 };
  }
  function fly(from, to, html, cls, dur = 750, opt = {}) {
    if (RM || !from || !to) return Promise.resolve();
    const a = center(from), b = center(to);
    const d = h("div", "pkt " + cls, html);
    fx.appendChild(d);
    const arc = opt.arc ?? -40;
    const mx = (a.x + b.x) / 2, my = Math.min(a.y, b.y) + arc;
    const T = (x, y, s) => `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${s})`;
    const an = d.animate([
      { transform: T(a.x, a.y, 0.5), opacity: 0 },
      { transform: T(a.x + (mx - a.x) * 0.3, a.y + (my - a.y) * 0.3, 1), opacity: 1, offset: 0.15 },
      { transform: T(mx, my, 1.05), opacity: 1, offset: 0.5 },
      { transform: T(b.x, b.y, 1), opacity: 1, offset: 0.9 },
      { transform: T(b.x, b.y, 0.6), opacity: 0 },
    ], { duration: dur * speed, delay: (opt.delay || 0) * speed, easing: "cubic-bezier(.45,.05,.3,1)", fill: "both" });
    return an.finished.then(() => d.remove(), () => d.remove());
  }
  function stamp(at, text, cls = "") {
    if (RM) return Promise.resolve();
    const p = center(at);
    const d = h("div", "stamp " + cls, esc(text));
    fx.appendChild(d);
    const T = (s, r) => `translate(${p.x}px, ${p.y}px) translate(-50%, -50%) rotate(${r}deg) scale(${s})`;
    return d.animate([{ transform: T(2.2, -14), opacity: 0 }, { transform: T(1, -8), opacity: 1, offset: 0.25 }, { transform: T(1, -8), opacity: 1, offset: 0.8 }, { transform: T(1, -8), opacity: 0 }],
      { duration: 1300 * speed, easing: "ease-out", fill: "both" }).finished.then(() => d.remove(), () => d.remove());
  }
  const avatar = who => $(who === "exec" ? "av-exec" : who === "orch" ? "av-orch" : "av-planner");
  const tile = app => document.querySelector(`.tile[data-app="${CSS.escape(app)}"]`) || $("tiles");

  async function animate(e, g) {
    const alive = () => g === gen;
    switch (e.kind) {
      case "task":
        await fly($("task"), avatar("planner"), "the task", "world", 900, { arc: 0 });
        break;
      case "history": {
        const n = Math.min(e.n + 1, 8);
        const ps = [];
        for (let k = 0; k < n; k++) ps.push(fly($("Z-memory"), $("stackcol"), k === 0 ? "task" : `step ${Math.max(1, e.n - n + 1 + k)}`, "err block", 520, { delay: k * 70, arc: -10 }));
        await Promise.all(ps); if (!alive()) return;
        await fly($("stackcol"), avatar("planner"), `resend all · ${kfmt(e.prompt)} tokens`, "err", 800);
        break;
      }
      case "rebuild": {
        const ps = e.parts.map((p, k) => fly(avatar("orch"), $("stackcol"), esc(p), (e.target === "exec" ? "exec" : "plan") + " block", 520, { delay: k * 90, arc: -20 }));
        await Promise.all(ps); if (!alive()) return;
        await fly($("stackcol"), avatar(e.target === "exec" ? "exec" : "planner"), `prompt · ${kfmt(e.prompt)} tokens`, e.target === "exec" ? "exec" : "plan", 800);
        break;
      }
      case "think":
        if (e.instructions || e.final) await fly(avatar("planner"), avatar("orch"), e.final ? "done?" : `next task${e.k ? " · " + e.k + " steps" : ""}`, "plan", 750);
        if (e.fetch) await fly(avatar("planner"), avatar("orch"), "get_step_output", "plan", 700);
        break;
      case "followup":
        await fly(avatar("orch"), avatar("planner"), "instructions missing, ask again", "orch", 800);
        break;
      case "enforce":
        await fly(avatar("planner"), avatar("orch"), "planner's code", "plan mono", 650); if (!alive()) return;
        await stamp(avatar("orch"), "Not your job now", "orch"); if (!alive()) return;
        await fly(avatar("orch"), avatar("exec"), "passed to the executor", "orch", 750);
        break;
      case "lookup": {
        const ps = e.items.map((it, k) => fly($("tiles"), $("lookups").parentElement, esc(it), "orch block mono", 650, { delay: k * 110, arc: -30 }));
        await Promise.all(ps);
        break;
      }
      case "budget":
        if (e.k) await fly(avatar("orch"), $("pips"), `${e.k} steps`, "orch", 700);
        break;
      case "step": {
        const from = avatar(e.who === "exec" ? "exec" : "planner");
        const to = e.apps?.length ? tile(e.apps[0]) : $("Z-world");
        await fly(from, to, esc(e.calls?.[0] ? e.calls[0] + "(…)" : e.line), (e.who === "exec" ? "exec" : "plan") + " mono", 750, { arc: 0 }); if (!alive()) return;
        await fly(to, from, e.err ? "✗ error" : "✓ output", e.err ? "err" : "ok", 600, { arc: 0 }); if (!alive()) return;
        if (e.vars?.length && !e.err) await Promise.all(e.vars.slice(0, 5).map((v, k) => fly(to, $("chips"), esc(v.name), "world block mono", 550, { delay: k * 80, arc: 10 })));
        break;
      }
      case "pagehint":
        await fly(avatar("orch"), e.apps?.length ? tile(e.apps[0]) : $("tiles"), "hint: more pages", "orch", 700);
        break;
      case "reject":
        await fly(avatar("exec"), avatar("orch"), "executor's code", "exec mono", 650); if (!alive()) return;
        await stamp(avatar("orch"), "Stopped before running"); if (!alive()) return;
        await fly(avatar("orch"), avatar("exec"), "correction", "orch", 700);
        break;
      case "record":
        await fly($("Z-world"), avatar("orch"), "log step + variables", "orch", 650);
        break;
      case "windowEnd":
        await fly(avatar("exec"), avatar("orch"), `${e.count} steps done`, "exec", 700); if (!alive()) return;
        await fly(avatar("orch"), $("Z-planner"), "results logged", "orch", 650);
        break;
      default:
    }
  }

  // ------------------------------------------------------------------ navigation
  async function go(n, anim = true) {
    if (!run) return;
    const g = ++gen;
    fx.innerHTML = "";
    idx = Math.max(0, Math.min(run.events.length - 1, n));
    const e = run.events[idx];
    renderNarr(e); renderControls(); renderDetail(e);
    if (anim && !RM && idx > 0) {
      renderStage(stateAt(idx - 1), false);
      ["planner", "orch", "exec", "world", "memory"].forEach(z => $("Z-" + z).classList.remove("live"));
      await animate(e, g);
      if (g !== gen) return;
    }
    renderStage(stateAt(idx), anim);
  }

  async function play() {
    if (playing) { stop(); return; }
    if (idx >= run.events.length - 1) await go(0, false);
    playing = true; $("b-play").textContent = "❚❚ Pause";
    const g0 = gen;
    while (playing && idx < run.events.length - 1) {
      await go(idx + 1, true);
      if (!playing) break;
      await sleep(run.events[idx].kind === "step" ? 900 : 1100);
    }
    if (g0 !== null) stop();
  }
  function stop() { playing = false; const b = $("b-play"); if (b) b.textContent = "▶ Play"; }

  $("b-next").onclick = () => { stop(); go(idx + 1, true); };
  $("b-prev").onclick = () => { stop(); go(idx - 1, false); };
  $("b-first").onclick = () => { stop(); go(0, false); };
  $("b-play").onclick = play;
  $("speed").onchange = ev => { speed = SPEEDS[ev.target.value] || 1; };
  document.addEventListener("keydown", ev => {
    if (ev.target.closest && ev.target.closest("select, input, textarea")) return;
    if (ev.key === "ArrowRight") { ev.preventDefault(); stop(); go(idx + 1, true); }
    else if (ev.key === "ArrowLeft") { ev.preventDefault(); stop(); go(idx - 1, false); }
    else if (ev.key === " ") { ev.preventDefault(); play(); }
    else if (ev.key === "Home") { ev.preventDefault(); stop(); go(0, false); }
    else if (ev.key === "End") { ev.preventDefault(); stop(); go(run.events.length - 1, false); }
    else if (/^[1-9]$/.test(ev.key)) { const f = D.runs.filter(r => r.featured && r.task === run.task); if (f[+ev.key - 1]) select(f[+ev.key - 1].key); }
  });
  window.addEventListener("resize", () => { drawScale(); renderStage(stateAt(idx), false); });

  // ------------------------------------------------------------------ scoreboard
  function buildBoard() {
    const rows = D.runs.filter(r => r.task === run.task);
    const max = Math.max(REF_TOKENS, ...rows.map(r => Math.max(r.f_tokens, r.c_tokens)), 1) * 1.05;
    const b = $("board");
    b.innerHTML = `<h2>Every run on this task</h2>
      <p class="lede">Same task, same models. The orchestrator alone cuts frontier tokens by more than half and fixes the grade. Delegate-only ScoRe cuts them further by handing the work to the cheap model. Compared with frontier + orchestrator, ScoRe saves money once the frontier model costs more than about 8× the cheap one per token.</p>
      <div class="keys"><span><i style="background:var(--plan)"></i>frontier tokens</span><span><i style="background:var(--exec)"></i>cheap tokens</span><span><i style="background:var(--err)"></i>frontier alone</span></div>
      <div id="brows"></div>`;
    const wrap = $("brows");
    rows.forEach(r => {
      const row = h("button", "brow" + (r.key === run.key ? " cur" : ""));
      const steps = r.mode === "score" ? `${r.steps} steps (${r.by_actor.planner || 0} planner, ${r.by_actor.executor || 0} executor)` : `${r.steps} steps`;
      row.innerHTML = `<div class="nm">${esc(r.label)}<small>${esc(steps)} · ${r.f_calls} frontier calls</small></div>
        <span class="grade ${r.grade >= 100 ? "full" : "part"}">${r.grade}%</span>
        <div class="bars">
          <div class="bline"><div class="btrack"><i style="width:0;background:var(--plan)" data-w="${r.f_tokens / max * 100}"></i>${REF_TOKENS ? `<span class="ref" style="left:${REF_TOKENS / max * 100}%"></span>` : ""}</div><span>${fmt(r.f_tokens)}</span></div>
          <div class="bline"><div class="btrack"><i style="width:0;background:var(--exec)" data-w="${r.c_tokens / max * 100}"></i></div><span>${r.c_tokens ? fmt(r.c_tokens) : "none"}</span></div>
        </div>`;
      row.onclick = () => { select(r.key); window.scrollTo({ top: 0, behavior: RM ? "auto" : "smooth" }); };
      wrap.appendChild(row);
    });
    requestAnimationFrame(() => requestAnimationFrame(() => wrap.querySelectorAll("i[data-w]").forEach(i => { i.style.width = i.dataset.w + "%"; })));
  }

  // ------------------------------------------------------------------ start
  buildPicker();
  const start = D.runs.find(r => r.folder === "D_delegate") || D.runs[0];
  select(start.key);
})();
