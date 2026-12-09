/**
 * ScoRe Pure Visual Execution Animation Engine
 * 
 * An interactive visual story of three entities communicating:
 * 🧠 Planner (Frontier LLM)
 * ⚙️ Orchestrator (Deterministic Python State & Context Engine - Larger Visual Space)
 * ⚡ Executor (Cheap Fast LLM)
 * 
 * The conversation IS the execution trace.
 */

(() => {
  "use strict";

  // Real conversational execution trace from AppWorld task afc0fce_1
  const TRACE = [
    {
      id: 1,
      from: "planner",
      to: "orchestrator",
      text: "We need to find recent payments from coworkers. First, let's get the Venmo login credentials from Supervisor.",
      type: "plan",
      orchAction: "Analyzing task intent & inspecting API catalog",
      stateAdded: null,
      budgetK: null,
      budgetUsed: 0,
      isCompaction: false,
      isShield: false,
      contextTokens: "1.4K",
    },
    {
      id: 2,
      from: "orchestrator",
      to: "executor",
      text: "Fetch Supervisor account passwords and log into the Venmo API.",
      type: "task",
      orchAction: "Auto-injected supervisor schema · Granted k=2 step budget",
      stateAdded: "supervisor_creds",
      budgetK: 2,
      budgetUsed: 0,
      isCompaction: false,
      isShield: false,
      contextTokens: "1.8K",
    },
    {
      id: 3,
      from: "executor",
      to: "orchestrator",
      text: "Retrieved Venmo credentials and logged in. Stored access token in session.",
      type: "result",
      orchAction: "Docked venmo_token into persistent session heap",
      stateAdded: "venmo_token",
      budgetK: 2,
      budgetUsed: 1,
      isCompaction: false,
      isShield: false,
      contextTokens: "2.1K",
    },
    {
      id: 4,
      from: "orchestrator",
      to: "planner",
      text: "Venmo session active. Access token cached in shared REPL state.",
      type: "context",
      orchAction: "Compacted history into 1-line log · Kept prompt lean (2.1K tok)",
      stateAdded: null,
      budgetK: null,
      budgetUsed: 0,
      isCompaction: true,
      isShield: false,
      contextTokens: "2.1K",
    },
    {
      id: 5,
      from: "planner",
      to: "orchestrator",
      text: "Calculate the date range for the last 5 days and pull all received Venmo transactions.",
      type: "plan",
      orchAction: "Parsing time constraints (last 5 days = 2023-05-31 to 2023-06-04)",
      stateAdded: null,
      budgetK: null,
      budgetUsed: 0,
      isCompaction: false,
      isShield: false,
      contextTokens: "2.3K",
    },
    {
      id: 6,
      from: "orchestrator",
      to: "executor",
      text: "Compute date window (2023-05-31 to 2023-06-04) and fetch received transactions.",
      type: "task",
      orchAction: "Injected venmo.show_transactions signature · Granted k=2 budget",
      stateAdded: "date_window",
      budgetK: 2,
      budgetUsed: 0,
      isCompaction: false,
      isShield: false,
      contextTokens: "2.4K",
    },
    {
      id: 7,
      from: "executor",
      to: "orchestrator",
      text: "First page returned 20 transactions. Detected pagination.",
      type: "result",
      orchAction: "Pagination Sentinel triggered: full page detected",
      stateAdded: "page_0",
      budgetK: 2,
      budgetUsed: 1,
      isCompaction: false,
      isShield: false,
      contextTokens: "2.6K",
    },
    {
      id: 8,
      from: "orchestrator",
      to: "executor",
      text: "Loop over page indices to collect the full dataset.",
      type: "task",
      orchAction: "Enforcing pagination protocol across all remaining pages",
      stateAdded: "pagination_loop",
      budgetK: 2,
      budgetUsed: 2,
      isCompaction: false,
      isShield: false,
      contextTokens: "2.7K",
    },
    {
      id: 9,
      from: "executor",
      to: "orchestrator",
      text: "All 25 received transactions retrieved and stored in memory.",
      type: "result",
      orchAction: "Docked all_transactions (25) into memory heap",
      stateAdded: "all_transactions (25)",
      budgetK: 2,
      budgetUsed: 2,
      isCompaction: false,
      isShield: false,
      contextTokens: "2.9K",
    },
    {
      id: 10,
      from: "orchestrator",
      to: "planner",
      text: "25 transactions loaded. Now we need to determine which senders are coworkers.",
      type: "context",
      orchAction: "Pruned multi-step trace into 1-line log · Reset prompt to 2.8K tok",
      stateAdded: null,
      budgetK: null,
      budgetUsed: 0,
      isCompaction: true,
      isShield: false,
      contextTokens: "2.8K",
    },
    {
      id: 11,
      from: "planner",
      to: "orchestrator",
      text: "Query Phone contacts to find everyone labeled with relationship 'coworker'.",
      type: "plan",
      orchAction: "Scanning task catalog for Phone app relationship endpoints",
      stateAdded: null,
      budgetK: null,
      budgetUsed: 0,
      isCompaction: false,
      isShield: false,
      contextTokens: "2.9K",
    },
    {
      id: 12,
      from: "orchestrator",
      to: "executor",
      text: "Authenticate with Phone app and search contacts for relationship 'coworker'.",
      type: "task",
      orchAction: "Injected phone credentials & endpoint doc · Granted k=5 budget",
      stateAdded: "phone_token",
      budgetK: 5,
      budgetUsed: 0,
      isCompaction: false,
      isShield: false,
      contextTokens: "3.1K",
    },
    {
      id: 13,
      from: "executor",
      to: "orchestrator",
      text: "Attempted search with invalid relationship parameter.",
      type: "error",
      orchAction: "🛡️ AST Shield Active: Intercepted invalid parameter before execution",
      stateAdded: null,
      budgetK: 5,
      budgetUsed: 1,
      isCompaction: false,
      isShield: true,
      contextTokens: "3.2K",
    },
    {
      id: 14,
      from: "orchestrator",
      to: "executor",
      text: "Pre-execution check caught the parameter error. Use the verified schema query.",
      type: "correction",
      orchAction: "Delivered correction inline · Saved environment step from failure",
      stateAdded: "ast_correction",
      budgetK: 5,
      budgetUsed: 1,
      isCompaction: false,
      isShield: true,
      contextTokens: "3.2K",
    },
    {
      id: 15,
      from: "executor",
      to: "orchestrator",
      text: "Found 6 coworkers: Alexander, Brenda, Jack, Jared, Joyce, and Sherry.",
      type: "result",
      orchAction: "Docked coworkers (6) into persistent memory heap",
      stateAdded: "coworkers (6)",
      budgetK: 5,
      budgetUsed: 2,
      isCompaction: false,
      isShield: false,
      contextTokens: "3.4K",
    },
    {
      id: 16,
      from: "orchestrator",
      to: "planner",
      text: "Identified 6 coworkers and extracted their verified email addresses.",
      type: "context",
      orchAction: "Compacted phone history into 1-line log · Generated coworker_emails",
      stateAdded: "coworker_emails",
      budgetK: null,
      budgetUsed: 0,
      isCompaction: true,
      isShield: false,
      contextTokens: "3.3K",
    },
    {
      id: 17,
      from: "planner",
      to: "orchestrator",
      text: "Cross-reference the 25 transactions against the 6 coworker emails.",
      type: "plan",
      orchAction: "Cross-matching REPL variables: transactions × coworker_emails",
      stateAdded: null,
      budgetK: null,
      budgetUsed: 0,
      isCompaction: false,
      isShield: false,
      contextTokens: "3.4K",
    },
    {
      id: 18,
      from: "orchestrator",
      to: "planner",
      text: "9 matching coworker payments identified across the 5-day window.",
      type: "context",
      orchAction: "Docked 9_matched_payments · Prompt volume remains tight",
      stateAdded: "9_matched_payments",
      budgetK: null,
      budgetUsed: 0,
      isCompaction: false,
      isShield: false,
      contextTokens: "3.4K",
    },
    {
      id: 19,
      from: "planner",
      to: "orchestrator",
      text: "For all 9 payments: like the transaction and post comment 'Thank you!'.",
      type: "plan",
      orchAction: "Validating idempotent like & comment permissions on Venmo API",
      stateAdded: null,
      budgetK: null,
      budgetUsed: 0,
      isCompaction: false,
      isShield: false,
      contextTokens: "3.5K",
    },
    {
      id: 20,
      from: "orchestrator",
      to: "executor",
      text: "Execute likes and comments on transaction IDs: 8246, 8247, 8248, 8251, 8252, 8263, 8264, 8266, 8267.",
      type: "task",
      orchAction: "Allocated k=3 budget for batch execution",
      stateAdded: null,
      budgetK: 3,
      budgetUsed: 0,
      isCompaction: false,
      isShield: false,
      contextTokens: "3.6K",
    },
    {
      id: 21,
      from: "executor",
      to: "orchestrator",
      text: "Successfully liked all 9 payments and created 9 'Thank you!' comments.",
      type: "result",
      orchAction: "Verified 9 likes and 9 comments in Venmo state",
      stateAdded: "9_comments_posted",
      budgetK: 3,
      budgetUsed: 1,
      isCompaction: false,
      isShield: false,
      contextTokens: "3.7K",
    },
    {
      id: 22,
      from: "orchestrator",
      to: "planner",
      text: "All 9 actions verified in environment state. Ready for final check.",
      type: "context",
      orchAction: "Pruned batch logs · Reserved final step exclusively for Planner",
      stateAdded: "state_verified",
      budgetK: null,
      budgetUsed: 0,
      isCompaction: true,
      isShield: false,
      contextTokens: "3.6K",
    },
    {
      id: 23,
      from: "planner",
      to: "orchestrator",
      text: "Verified all 9 payments received likes and comments. Calling supervisor.complete_task().",
      type: "plan",
      orchAction: "Planner invoked complete_task() · Locking environment state",
      stateAdded: null,
      budgetK: null,
      budgetUsed: 0,
      isCompaction: false,
      isShield: false,
      contextTokens: "3.7K",
    },
    {
      id: 24,
      from: "orchestrator",
      to: "planner",
      text: "Task completed. Evaluator passed 100% of checks.",
      type: "success",
      orchAction: "Evaluation complete: 100% checks passed · Final state archived",
      stateAdded: "task_complete_100%",
      budgetK: null,
      budgetUsed: 0,
      isCompaction: false,
      isShield: false,
      contextTokens: "3.7K",
    },
  ];

  // State
  let currentIndex = 0;
  let isPlaying = true;
  let speed = 1.0;
  let playTimer = null;
  let motionTimers = [];

  // DOM Elements
  const $ = (id) => document.getElementById(id);
  const elPlanner = $("planner-entity");
  const elOrchestrator = $("orchestrator-entity");
  const elExecutor = $("executor-entity");
  const elTravelingMsg = $("traveling-msg");
  const elSender = $("msg-sender");
  const elReceiver = $("msg-receiver");
  const elText = $("msg-text");
  const elBubbleTag = $("bubble-tag");
  const elAtmosphere = $("orch-atmosphere");
  const elConduitPO = $("conduit-po-line");
  const elConduitOE = $("conduit-oe-line");
  const elSparkPO = $("spark-po");
  const elSparkOE = $("spark-oe");
  const elBtnPlay = $("btn-play");
  const elBtnSpeed = $("btn-speed");
  const elProgress = $("progress-indicator");
  const elCapsuleTokens = $("capsule-tokens");
  const elCapsuleBar = $("capsule-bar");
  const elCapsuleSubtext = $("capsule-subtext");
  const elShieldRing = $("shield-ring");
  const elOrchActionText = $("orch-action-text");
  const elBudgetLabel = $("budget-label");
  const elBudgetPipsRow = $("budget-pips-row");

  function init() {
    setupControls();
    renderStep(0, false);
    startPlayLoop();
  }

  function renderStep(idx, animate = true) {
    currentIndex = idx;
    const msg = TRACE[idx];
    if (!msg) return;

    // Update Progress Indicator
    elProgress.textContent = `${idx + 1} / ${TRACE.length}`;

    // Clear previous motion timers
    motionTimers.forEach(clearTimeout);
    motionTimers = [];

    // Accumulate subtle persistent state tags inside the Orchestrator
    renderOrchestratorState(idx);

    // Update Orchestrator Context Capsule (History Shortening & Pruning)
    elCapsuleTokens.textContent = `${msg.contextTokens} tokens`;
    const tokenVal = parseFloat(msg.contextTokens);
    const barPct = Math.min(100, (tokenVal / 4.5) * 100);
    elCapsuleBar.style.width = `${barPct}%`;
    elCapsuleBar.classList.toggle("bar-compacting", msg.isCompaction);
    elCapsuleSubtext.textContent = msg.isCompaction
      ? "⚡ Pruned & Compacted (Kept Flat)"
      : "Bounded History · Notes View";

    // Update Orchestrator Active Operation Badge
    elOrchActionText.textContent = msg.orchAction;

    // Update Orchestrator Dynamic Step Budget (k) Pips
    if (msg.budgetK) {
      elBudgetLabel.textContent = `Step Budget (k=${msg.budgetK})`;
      let pipsHtml = "";
      for (let i = 0; i < msg.budgetK; i++) {
        pipsHtml += `<span class="budget-pip ${i < msg.budgetUsed ? "pip-used" : "pip-available"}" title="Step ${i + 1} of ${msg.budgetK}"></span>`;
      }
      elBudgetPipsRow.innerHTML = pipsHtml;
    } else {
      elBudgetLabel.textContent = "Budget Standby";
      elBudgetPipsRow.innerHTML = '<span class="budget-idle-line"></span>';
    }

    // Shield status
    elShieldRing.style.display = msg.isShield ? "block" : "none";
    elOrchestrator.classList.toggle("shield-active", msg.isShield);
    elOrchestrator.classList.toggle("compaction-active", msg.isCompaction);

    // Populate message content
    elSender.textContent = msg.from.toUpperCase();
    elReceiver.textContent = msg.to.toUpperCase();
    elText.textContent = msg.text;

    // Optional error / shield tag on bubble
    if (msg.type === "error") {
      elBubbleTag.style.display = "inline-block";
      elBubbleTag.textContent = "ERROR";
      elBubbleTag.className = "bubble-tag tag-error";
    } else if (msg.type === "correction") {
      elBubbleTag.style.display = "inline-block";
      elBubbleTag.textContent = "AST SHIELD";
      elBubbleTag.className = "bubble-tag tag-shield";
    } else {
      elBubbleTag.style.display = "none";
    }

    // Set bubble type styling
    elTravelingMsg.className = `traveling-message-wrapper ${msg.from}-to-${msg.to} type-${msg.type}`;

    const isPO = (msg.from === "planner" && msg.to === "orchestrator") || (msg.from === "orchestrator" && msg.to === "planner");
    const isOE = (msg.from === "orchestrator" && msg.to === "executor") || (msg.from === "executor" && msg.to === "orchestrator");

    // Conduit sparks
    elConduitPO.classList.toggle("conduit-active", isPO);
    elConduitOE.classList.toggle("conduit-active", isOE);

    elSparkPO.className = "conduit-spark";
    elSparkOE.className = "conduit-spark";

    if (msg.from === "planner" && msg.to === "orchestrator") elSparkPO.classList.add("spark-east");
    if (msg.from === "orchestrator" && msg.to === "planner") elSparkPO.classList.add("spark-west");
    if (msg.from === "orchestrator" && msg.to === "executor") elSparkOE.classList.add("spark-east");
    if (msg.from === "executor" && msg.to === "orchestrator") elSparkOE.classList.add("spark-west");

    if (animate) {
      // Step 1: Sender is active (departing)
      setActiveEntity(msg.from);
      elTravelingMsg.classList.add("phase-departing");

      // Step 2: Message glides toward receiver
      motionTimers.push(
        setTimeout(() => {
          elTravelingMsg.classList.remove("phase-departing");
          elTravelingMsg.classList.add("phase-traveling");
        }, 120)
      );

      // Step 3: Message arrives at receiver, receiver becomes active
      motionTimers.push(
        setTimeout(() => {
          elTravelingMsg.classList.remove("phase-traveling");
          elTravelingMsg.classList.add("phase-arrived");
          setActiveEntity(msg.to);
        }, 650 / speed)
      );
    } else {
      // Direct jump (no transition lag)
      elTravelingMsg.classList.add("phase-arrived");
      setActiveEntity(msg.to);
    }
  }

  function setActiveEntity(role) {
    elPlanner.classList.toggle("active", role === "planner");
    elOrchestrator.classList.toggle("active", role === "orchestrator");
    elExecutor.classList.toggle("active", role === "executor");
  }

  function renderOrchestratorState(targetIdx) {
    const stateItems = [];
    for (let i = 0; i <= targetIdx; i++) {
      if (TRACE[i].stateAdded && !stateItems.includes(TRACE[i].stateAdded)) {
        stateItems.push(TRACE[i].stateAdded);
      }
    }

    elAtmosphere.innerHTML = stateItems
      .map(
        (st, i) =>
          `<span class="subtle-state-tag" style="animation-delay: ${(i * 0.15) % 2}s">${escapeHtml(st)}</span>`
      )
      .join("");
  }

  // Playback Loop
  function startPlayLoop() {
    clearTimeout(playTimer);
    if (!isPlaying) return;

    const baseDelay = 2900 / speed;
    playTimer = setTimeout(() => {
      if (currentIndex < TRACE.length - 1) {
        renderStep(currentIndex + 1, true);
        startPlayLoop();
      } else {
        pause();
      }
    }, baseDelay);
  }

  function play() {
    if (currentIndex >= TRACE.length - 1) {
      currentIndex = 0;
    }
    isPlaying = true;
    elBtnPlay.textContent = "⏸";
    renderStep(currentIndex, true);
    startPlayLoop();
  }

  function pause() {
    isPlaying = false;
    clearTimeout(playTimer);
    elBtnPlay.textContent = "▶";
  }

  function togglePlay() {
    if (isPlaying) pause();
    else play();
  }

  function stepNext() {
    pause();
    if (currentIndex < TRACE.length - 1) {
      renderStep(currentIndex + 1, false);
    }
  }

  function stepPrev() {
    pause();
    if (currentIndex > 0) {
      renderStep(currentIndex - 1, false);
    }
  }

  function restart() {
    pause();
    renderStep(0, false);
    play();
  }

  function toggleSpeed() {
    if (speed === 1.0) speed = 1.5;
    else if (speed === 1.5) speed = 2.0;
    else if (speed === 2.0) speed = 0.75;
    else speed = 1.0;

    elBtnSpeed.textContent = `${speed.toFixed(speed === 1.0 || speed === 2.0 ? 1 : 2)}×`;
    if (isPlaying) {
      startPlayLoop();
    }
  }

  function setupControls() {
    $("btn-play").onclick = togglePlay;
    $("btn-next").onclick = stepNext;
    $("btn-prev").onclick = stepPrev;
    $("btn-restart").onclick = restart;
    $("btn-speed").onclick = toggleSpeed;

    window.addEventListener("keydown", (e) => {
      if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
      } else if (e.code === "ArrowRight") {
        e.preventDefault();
        stepNext();
      } else if (e.code === "ArrowLeft") {
        e.preventDefault();
        stepPrev();
      } else if (e.code === "Home") {
        e.preventDefault();
        restart();
      }
    });
  }

  function escapeHtml(str) {
    if (!str) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
