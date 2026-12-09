import React, { useState, useEffect, useCallback } from "react";

/**
 * ScoReExecutionAnimation
 * 
 * A pure visual animation representing ScoRe's execution as an interactive,
 * rich message exchange between three distinct entities:
 * 
 * 1. 🧠 Planner (Frontier LLM - Strategic Reasoning)
 * 2. ⚙️ Orchestrator (Deterministic Python Core - Active State & Context Engine - Larger Space)
 * 3. ⚡ Executor (Cheap Fast LLM - Tool Actions)
 * 
 * The traveling messages carry rich, structured execution payloads:
 * - Specific tools & API signatures called
 * - Injected variables & parameters
 * - REPL stdout & return values
 * - Context compaction & pruning actions
 * - AST pre-validation checks & corrections
 */

export const VENMO_EXECUTION_TRACE = [
  {
    id: 1,
    from: "planner",
    to: "orchestrator",
    badge: "SUBGOAL DIRECTIVE",
    headline: "We need to find recent payments from coworkers. First, let's get the Venmo login credentials from Supervisor.",
    payload: [
      { key: "Target Apps", val: "apis.supervisor, apis.venmo" },
      { key: "Objective", val: "Credential discovery & authentication" },
      { key: "Proposed Budget", val: "k = 2 executor steps" },
    ],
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
    badge: "WINDOW BRIEFING",
    headline: "Fetch Supervisor account passwords and log into the Venmo API.",
    payload: [
      { key: "Injected Schemas", val: "supervisor.show_account_passwords, venmo.login" },
      { key: "Session Target", val: "username='jepowell@gmail.com'" },
      { key: "Step Budget", val: "k = 2 steps (isolated window)" },
    ],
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
    badge: "EXECUTION RETURN",
    headline: "Retrieved Venmo credentials and logged in. Stored access token in session.",
    payload: [
      { key: "Executed Code", val: "apis.venmo.login(username, password)" },
      { key: "REPL Stdout", val: "HTTP 200 OK · Bearer access token received" },
      { key: "New Memory", val: "$venmo_access_token (persisted in heap)" },
    ],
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
    badge: "COMPACTED CHECKPOINT",
    headline: "Venmo session active. Access token cached in shared REPL state.",
    payload: [
      { key: "History Pruned", val: "2 executor steps compressed into 1-line log" },
      { key: "Prompt Size", val: "Kept lean at 2.1K tokens (never accumulated)" },
      { key: "Handback Status", val: "Subgoal achieved · control returned" },
    ],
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
    badge: "SUBGOAL DIRECTIVE",
    headline: "Calculate the date range for the last 5 days and pull all received Venmo transactions.",
    payload: [
      { key: "Time Constraints", val: "Last 5 days (2023-05-31 to 2023-06-04 inclusive)" },
      { key: "Target Endpoint", val: "apis.venmo.show_transactions(direction='received')" },
      { key: "Proposed Budget", val: "k = 2 executor steps" },
    ],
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
    badge: "WINDOW BRIEFING",
    headline: "Compute date window (2023-05-31 to 2023-06-04) and fetch received transactions.",
    payload: [
      { key: "Injected Vars", val: "venmo_access_token, now (from shared heap)" },
      { key: "API Signature", val: "show_transactions(access_token, direction, min_created_at)" },
      { key: "Step Budget", val: "k = 2 steps (strict window)" },
    ],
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
    badge: "EXECUTION RETURN",
    headline: "First page returned 20 transactions. Detected pagination.",
    payload: [
      { key: "Executed Code", val: "apis.venmo.show_transactions(page_index=0, page_limit=20)" },
      { key: "REPL Output", val: "20 transaction records · page full" },
      { key: "State Flag", val: "More pages remain in environment database" },
    ],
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
    badge: "DIRECTIVE UPDATE",
    headline: "Loop over page indices to collect the full dataset.",
    payload: [
      { key: "Protocol", val: "Loop over page_index until page returns empty" },
      { key: "Target Var", val: "Accumulate into $all_transactions" },
      { key: "Budget Update", val: "k = 2 steps total (handling remaining pages)" },
    ],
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
    badge: "EXECUTION RETURN",
    headline: "All 25 received transactions retrieved and stored in memory.",
    payload: [
      { key: "Executed Code", val: "apis.venmo.show_transactions(page_index=1) → 5 items" },
      { key: "Total Collected", val: "25 transactions across the 5-day window" },
      { key: "New Memory", val: "$all_transactions (list of 25 records)" },
    ],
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
    badge: "COMPACTED CHECKPOINT",
    headline: "25 transactions loaded. Now we need to determine which senders are coworkers.",
    payload: [
      { key: "History Pruned", val: "3 raw transaction queries collapsed into 1-line log" },
      { key: "Prompt Size", val: "Reset to 2.8K tokens (kept flat and bounded)" },
      { key: "Active State", val: "$all_transactions (ready for filtering)" },
    ],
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
    badge: "SUBGOAL DIRECTIVE",
    headline: "Query Phone contacts to find everyone labeled with relationship 'coworker'.",
    payload: [
      { key: "Required App", val: "apis.phone" },
      { key: "Filter Criteria", val: "relationship == 'coworker'" },
      { key: "Proposed Budget", val: "k = 5 executor steps" },
    ],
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
    badge: "WINDOW BRIEFING",
    headline: "Authenticate with Phone app and search contacts for relationship 'coworker'.",
    payload: [
      { key: "Injected Schemas", val: "phone.login, phone.search_contacts" },
      { key: "Injected Password", val: "phone_password from supervisor_creds" },
      { key: "Budget Granted", val: "k = 5 steps allocated" },
    ],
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
    badge: "VALIDATION INTERCEPT",
    headline: "Attempted search with invalid relationship parameter.",
    payload: [
      { key: "Attempted Code", val: "phone.search_contacts(relationship_type='coworker')" },
      { key: "AST Intercept", val: "Unknown parameter 'relationship_type' rejected" },
      { key: "Environment Status", val: "Blocked before execution (0 steps wasted)" },
    ],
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
    badge: "INLINE CORRECTION",
    headline: "Pre-execution check caught the parameter error. Use the verified schema query.",
    payload: [
      { key: "Catalog Schema", val: "phone.search_contacts(access_token, relationship, ...)" },
      { key: "Correction", val: "Rename 'relationship_type' → 'relationship'" },
      { key: "Execution Shield", val: "Delivered inline · Task step preserved" },
    ],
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
    badge: "EXECUTION RETURN",
    headline: "Found 6 coworkers: Alexander, Brenda, Jack, Jared, Joyce, and Sherry.",
    payload: [
      { key: "Executed Code", val: "apis.phone.search_contacts(relationship='coworker')" },
      { key: "Identified People", val: "6 coworker profiles matched in contact book" },
      { key: "New Memory", val: "$coworkers (persisted in heap with emails & phones)" },
    ],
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
    badge: "COMPACTED CHECKPOINT",
    headline: "Identified 6 coworkers and extracted their verified email addresses.",
    payload: [
      { key: "History Pruned", val: "Phone auth & contact queries collapsed into 1-line log" },
      { key: "New State Heap", val: "$coworker_emails (set of 6 email strings)" },
      { key: "Prompt Volume", val: "Compacted to 3.3K tokens (flat)" },
    ],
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
    badge: "SUBGOAL DIRECTIVE",
    headline: "Cross-reference the 25 transactions against the 6 coworker emails.",
    payload: [
      { key: "Filter Logic", val: "[t for t in all_transactions if t.sender in coworker_emails]" },
      { key: "Required State", val: "$all_transactions, $coworker_emails (from heap)" },
      { key: "Target Output", val: "$coworker_transactions subset" },
    ],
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
    badge: "COMPACTED CHECKPOINT",
    headline: "9 matching coworker payments identified across the 5-day window.",
    payload: [
      { key: "Match Results", val: "9 of 25 transactions confirmed from coworkers" },
      { key: "New Memory", val: "$coworker_transactions (9 records docked in heap)" },
      { key: "Next Operation", val: "Awaiting instruction to like and post comments" },
    ],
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
    badge: "SUBGOAL DIRECTIVE",
    headline: "For all 9 payments: like the transaction and post comment 'Thank you!'.",
    payload: [
      { key: "Target APIs", val: "venmo.like_transaction, venmo.create_transaction_comment" },
      { key: "Action Scope", val: "9 transactions (IDs: 8246, 8247, 8248, 8251, ...)" },
      { key: "Proposed Budget", val: "k = 3 executor steps (batch execution)" },
    ],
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
    badge: "WINDOW BRIEFING",
    headline: "Execute likes and comments on transaction IDs: 8246, 8247, 8248, 8251, 8252, 8263, 8264, 8266, 8267.",
    payload: [
      { key: "Injected Signatures", val: "like_transaction(id), create_transaction_comment(id, comment)" },
      { key: "Parameters", val: "comment='Thank you!', access_token=venmo_access_token" },
      { key: "Step Budget", val: "k = 3 steps (batch execution loop)" },
    ],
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
    badge: "EXECUTION RETURN",
    headline: "Successfully liked all 9 payments and created 9 'Thank you!' comments.",
    payload: [
      { key: "Executed Batch", val: "9× like_transaction + 9× create_transaction_comment" },
      { key: "API Status", val: "All 18 requests returned HTTP 200 OK" },
      { key: "New Memory", val: "$9_comments_posted (verified in session)" },
    ],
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
    badge: "COMPACTED CHECKPOINT",
    headline: "All 9 actions verified in environment state. Ready for final check.",
    payload: [
      { key: "History Pruned", val: "18 API executions compressed into 1-line log" },
      { key: "Final Handback", val: "Reserved last step exclusively for Planner" },
      { key: "State Verified", val: "All 9 comments and likes confirmed in database" },
    ],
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
    badge: "TASK COMPLETION",
    headline: "Verified all 9 payments received likes and comments. Calling supervisor.complete_task().",
    payload: [
      { key: "Final Action", val: "apis.supervisor.complete_task(answer='...')" },
      { key: "Authority Rule", val: "Only Planner is authorized to complete tasks" },
      { key: "System Status", val: "Submitting state for AppWorld evaluation" },
    ],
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
    badge: "EVALUATION COMPLETE",
    headline: "Task completed. Evaluator passed 100% of checks.",
    payload: [
      { key: "AppWorld Grader", val: "100.0% validation checks passed" },
      { key: "Task Status", val: "Completed successfully" },
      { key: "Token Metric", val: "Prompt stayed bounded (~3.7K tokens) across all 36 steps" },
    ],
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

export default function ScoreExecutionAnimation({
  taskTitle = "ScoRe",
  taskSubtitle = "Semantic Caching & Cost-Aware Routing for Agentic LLM Systems",
  taskPrompt = "“Add a comment, 'Thank you!', to all the Venmo payments I received from my coworkers in the last 5 days.”",
  trace = VENMO_EXECUTION_TRACE,
  autoPlay = true,
}) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(autoPlay);
  const [speed, setSpeed] = useState(1);
  const [accumulatedState, setAccumulatedState] = useState([]);
  
  const [motionPhase, setMotionPhase] = useState("arrived");

  const currentMsg = trace[currentIndex];

  useEffect(() => {
    const items = [];
    for (let i = 0; i <= currentIndex; i++) {
      if (trace[i].stateAdded && !items.includes(trace[i].stateAdded)) {
        items.push(trace[i].stateAdded);
      }
    }
    setAccumulatedState(items);
  }, [currentIndex, trace]);

  useEffect(() => {
    setMotionPhase("departing");
    
    const travelTimer = setTimeout(() => {
      setMotionPhase("traveling");
    }, 130);

    const arriveTimer = setTimeout(() => {
      setMotionPhase("arrived");
    }, 650 / speed);

    return () => {
      clearTimeout(travelTimer);
      clearTimeout(arriveTimer);
    };
  }, [currentIndex, speed]);

  useEffect(() => {
    if (!isPlaying) return;

    const baseDelay = 3200 / speed;
    const timer = setTimeout(() => {
      if (currentIndex < trace.length - 1) {
        setCurrentIndex((prev) => prev + 1);
      } else {
        setIsPlaying(false);
      }
    }, baseDelay);

    return () => clearTimeout(timer);
  }, [isPlaying, currentIndex, speed, trace.length]);

  const handlePrev = useCallback(() => {
    setIsPlaying(false);
    setCurrentIndex((prev) => Math.max(0, prev - 1));
  }, []);

  const handleNext = useCallback(() => {
    setIsPlaying(false);
    setCurrentIndex((prev) => Math.min(trace.length - 1, prev + 1));
  }, [trace.length]);

  const handleRestart = useCallback(() => {
    setCurrentIndex(0);
    setIsPlaying(true);
  }, []);

  const togglePlay = useCallback(() => {
    if (currentIndex >= trace.length - 1 && !isPlaying) {
      setCurrentIndex(0);
      setIsPlaying(true);
    } else {
      setIsPlaying((prev) => !prev);
    }
  }, [currentIndex, isPlaying, trace.length]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
      } else if (e.code === "ArrowRight") {
        e.preventDefault();
        handleNext();
      } else if (e.code === "ArrowLeft") {
        e.preventDefault();
        handlePrev();
      } else if (e.code === "Home") {
        e.preventDefault();
        handleRestart();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [togglePlay, handleNext, handlePrev, handleRestart]);

  const isPlannerActive =
    (currentMsg.from === "planner" && motionPhase !== "arrived") ||
    (currentMsg.to === "planner" && motionPhase === "arrived");

  const isOrchestratorActive =
    (currentMsg.from === "orchestrator" && motionPhase !== "arrived") ||
    (currentMsg.to === "orchestrator" && motionPhase === "arrived");

  const isExecutorActive =
    (currentMsg.from === "executor" && motionPhase !== "arrived") ||
    (currentMsg.to === "executor" && motionPhase === "arrived");

  return (
    <div className="score-page-container">
      {/* 1. Clean Minimal Header */}
      <header className="score-header">
        <h1 className="score-title">{taskTitle}</h1>
        {taskSubtitle && <p className="score-subtitle">{taskSubtitle}</p>}
        <div className="score-task-query">
          <span>{taskPrompt}</span>
        </div>
      </header>

      {/* 2. Main Stage: Three Visual Entities in Shared Space */}
      <main className="score-stage">
        
        {/* Left Entity: PLANNER (Smaller, Expensive LLM) */}
        <section className={`entity-box entity-planner ${isPlannerActive ? "active" : ""}`}>
          <div className="entity-avatar planner-glow">
            <span className="entity-icon">🧠</span>
            <div className="entity-pulse-ring" />
          </div>
          <div className="entity-name">Planner</div>
          <div className="entity-desc">Frontier Model</div>
          <div className="entity-role">Strategic Planning</div>
        </section>

        {/* Conduit 1: Planner <-> Orchestrator */}
        <div className="conduit conduit-po">
          <div className={`conduit-line ${currentMsg.from === "planner" || currentMsg.to === "planner" ? "conduit-active" : ""}`}>
            <div className={`conduit-spark ${currentMsg.from === "planner" ? "spark-east" : "spark-west"}`} />
          </div>
        </div>

        {/* Center Entity: ORCHESTRATOR (Larger Space, Active Engine) */}
        <section
          className={`entity-box entity-orchestrator ${isOrchestratorActive ? "active" : ""} ${
            currentMsg.isShield ? "shield-active" : ""
          } ${currentMsg.isCompaction ? "compaction-active" : ""}`}
        >
          {/* Top Context Capsule (History Shortening & Pruning) */}
          <div className="orch-context-capsule">
            <div className="capsule-label-row">
              <span className="capsule-title">Working Context</span>
              <span className="capsule-tokens">{currentMsg.contextTokens} tokens</span>
            </div>
            <div className="capsule-track">
              <div
                className={`capsule-bar ${currentMsg.isCompaction ? "bar-compacting" : ""}`}
                style={{ width: `${Math.min(100, (parseFloat(currentMsg.contextTokens) / 4.5) * 100)}%` }}
              />
            </div>
            <span className="capsule-subtext">
              {currentMsg.isCompaction ? "⚡ Pruned & Compacted (Kept Flat)" : "Bounded History · Notes View"}
            </span>
          </div>

          {/* Central Avatar Core */}
          <div className="entity-avatar orch-glow">
            <span className="entity-icon">⚙️</span>
            <div className="entity-pulse-ring" />
            {currentMsg.isShield && <div className="shield-ring" />}
          </div>
          <div className="entity-name">Orchestrator</div>
          <div className="entity-desc">Deterministic Runtime</div>

          {/* Active Internal Operation Indicator */}
          <div className="orch-action-badge">
            <span className="action-pulse-dot" />
            <span className="action-text">{currentMsg.orchAction}</span>
          </div>

          {/* Dynamic Step Budget (k) Pips */}
          <div className="orch-budget-indicator">
            <span className="budget-label">
              {currentMsg.budgetK ? `Step Budget (k=${currentMsg.budgetK})` : "Budget Standby"}
            </span>
            <div className="budget-pips-row">
              {currentMsg.budgetK ? (
                Array.from({ length: currentMsg.budgetK }).map((_, i) => (
                  <span
                    key={i}
                    className={`budget-pip ${i < currentMsg.budgetUsed ? "pip-used" : "pip-available"}`}
                    title={`Step ${i + 1} of ${currentMsg.budgetK}`}
                  />
                ))
              ) : (
                <span className="budget-idle-line" />
              )}
            </div>
          </div>

          {/* Persistent Memory Heap (Living Docked Variables) */}
          <div className="orchestrator-state-atmosphere">
            {accumulatedState.map((st, i) => (
              <span
                key={st}
                className="subtle-state-tag"
                style={{ animationDelay: `${(i * 0.15) % 2}s` }}
              >
                {st}
              </span>
            ))}
          </div>
        </section>

        {/* Conduit 2: Orchestrator <-> Executor */}
        <div className="conduit conduit-oe">
          <div className={`conduit-line ${currentMsg.from === "executor" || currentMsg.to === "executor" ? "conduit-active" : ""}`}>
            <div className={`conduit-spark ${currentMsg.from === "orchestrator" ? "spark-east" : "spark-west"}`} />
          </div>
        </div>

        {/* Right Entity: EXECUTOR (Smaller, Cheap LLM) */}
        <section className={`entity-box entity-executor ${isExecutorActive ? "active" : ""}`}>
          <div className="entity-avatar exec-glow">
            <span className="entity-icon">⚡</span>
            <div className="entity-pulse-ring" />
          </div>
          <div className="entity-name">Executor</div>
          <div className="entity-desc">Cheap Model</div>
          <div className="entity-role">Tool Execution</div>
        </section>

        {/* 3. The Traveling Message (Visual Focal Point with Rich Payload) */}
        <div
          className={`traveling-message-wrapper ${currentMsg.from}-to-${currentMsg.to} phase-${motionPhase} type-${currentMsg.type}`}
        >
          <div className="traveling-bubble">
            <div className="bubble-header">
              <span className="bubble-sender">{currentMsg.from.toUpperCase()}</span>
              <span className="bubble-arrow">→</span>
              <span className="bubble-receiver">{currentMsg.to.toUpperCase()}</span>
              <span className="bubble-badge">{currentMsg.badge}</span>
            </div>
            
            <div className="bubble-text">{currentMsg.headline}</div>

            {/* Rich Execution Payload Card */}
            {currentMsg.payload && currentMsg.payload.length > 0 && (
              <div className="bubble-payload-card">
                {currentMsg.payload.map((row, idx) => (
                  <div key={idx} className="payload-row">
                    <span className="payload-key">{row.key}</span>
                    <span className="payload-val">{row.val}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

      </main>

      {/* 4. Minimal, Unobtrusive Floating Controls Bar */}
      <footer className="score-controls-bar">
        <div className="controls-pill">
          <button className="ctrl-btn" onClick={handleRestart} title="Restart (Home)">⏮</button>
          <button className="ctrl-btn" onClick={handlePrev} title="Previous (←)">◀</button>
          <button className="ctrl-btn play-btn" onClick={togglePlay} title="Play / Pause (Space)">
            {isPlaying ? "⏸" : "▶"}
          </button>
          <button className="ctrl-btn" onClick={handleNext} title="Next (→)">▶</button>
          <div className="controls-divider" />
          <button
            className="speed-pill-btn"
            onClick={() => setSpeed((s) => (s === 1 ? 1.5 : s === 1.5 ? 2 : s === 2 ? 0.75 : 1))}
            title="Toggle Speed"
          >
            {speed}×
          </button>
          <span className="progress-label">{currentIndex + 1} / {trace.length}</span>
        </div>
      </footer>

      {/* Embedded Component Styles */}
      <style>{`
        .score-page-container {
          min-height: 100vh;
          height: 100vh;
          background: #07090f;
          background-image: 
            radial-gradient(ellipse 80% 50% at 50% -20%, rgba(139, 92, 246, 0.12), transparent),
            radial-gradient(circle at 50% 50%, rgba(20, 28, 48, 0.35), transparent);
          color: #f1f5f9;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          padding: 24px 36px 18px;
          box-sizing: border-box;
          user-select: none;
          position: relative;
          overflow: hidden;
        }

        /* Header */
        .score-header {
          text-align: center;
          margin-bottom: 6px;
          animation: scoreFadeIn 0.8s ease-out;
          flex: none;
        }

        .score-title {
          font-size: 38px;
          font-weight: 800;
          letter-spacing: -0.035em;
          margin: 0;
          background: linear-gradient(135deg, #ffffff 40%, #94a3b8 100%);
          -webkit-background-clip: text;
          -webkit-text-fill-color: transparent;
        }

        .score-subtitle {
          font-size: 13.5px;
          color: #64748b;
          font-weight: 500;
          margin: 4px 0 10px;
          letter-spacing: 0.02em;
        }

        .score-task-query {
          display: inline-block;
          max-width: 660px;
          margin: 0 auto;
          padding: 6px 18px;
          background: rgba(255, 255, 255, 0.025);
          border: 1px solid rgba(255, 255, 255, 0.06);
          border-radius: 999px;
          font-size: 13px;
          color: #94a3b8;
          font-style: italic;
          line-height: 1.45;
          box-shadow: 0 4px 20px rgba(0, 0, 0, 0.3);
        }

        /* Main Stage Layout */
        .score-stage {
          display: flex;
          align-items: center;
          justify-content: center;
          position: relative;
          width: 100%;
          max-width: 1240px;
          margin: 0 auto;
          flex: 1;
          min-height: 520px;
        }

        /* The Three Entities */
        .entity-box {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          border-radius: 26px;
          background: rgba(18, 24, 38, 0.5);
          backdrop-filter: blur(14px);
          border: 1px solid rgba(255, 255, 255, 0.07);
          box-shadow: 0 16px 45px rgba(0, 0, 0, 0.45);
          transition: all 0.5s cubic-bezier(0.16, 1, 0.3, 1);
          position: relative;
          z-index: 2;
        }

        .entity-planner, .entity-executor {
          width: 220px;
          height: 280px;
          flex: none;
        }

        .entity-orchestrator {
          width: 440px;
          height: 360px;
          flex: none;
          background: rgba(21, 28, 46, 0.6);
          border: 1px solid rgba(255, 255, 255, 0.09);
          padding: 16px 20px;
          box-sizing: border-box;
          justify-content: space-between;
        }

        .entity-planner.active {
          border-color: rgba(139, 92, 246, 0.6);
          box-shadow: 0 0 60px rgba(139, 92, 246, 0.28), inset 0 0 25px rgba(139, 92, 246, 0.1);
          transform: translateY(-4px) scale(1.02);
        }

        .entity-orchestrator.active {
          border-color: rgba(245, 158, 11, 0.6);
          box-shadow: 0 0 70px rgba(245, 158, 11, 0.25), inset 0 0 35px rgba(245, 158, 11, 0.1);
          transform: translateY(-4px) scale(1.02);
        }

        .entity-orchestrator.shield-active {
          border-color: rgba(239, 68, 68, 0.7);
          box-shadow: 0 0 80px rgba(239, 68, 68, 0.35), inset 0 0 40px rgba(239, 68, 68, 0.15);
        }

        .entity-orchestrator.compaction-active {
          border-color: rgba(56, 189, 248, 0.7);
          box-shadow: 0 0 80px rgba(56, 189, 248, 0.35), inset 0 0 40px rgba(56, 189, 248, 0.15);
        }

        .entity-executor.active {
          border-color: rgba(16, 185, 129, 0.6);
          box-shadow: 0 0 60px rgba(16, 185, 129, 0.28), inset 0 0 25px rgba(16, 185, 129, 0.1);
          transform: translateY(-4px) scale(1.02);
        }

        .entity-avatar {
          width: 66px;
          height: 66px;
          border-radius: 50%;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 28px;
          position: relative;
          background: rgba(255, 255, 255, 0.04);
          border: 1px solid rgba(255, 255, 255, 0.1);
        }

        .entity-orchestrator .entity-avatar {
          width: 64px;
          height: 64px;
          font-size: 28px;
          margin-top: 4px;
        }

        .entity-pulse-ring {
          position: absolute;
          inset: -6px;
          border-radius: 50%;
          border: 1.5px solid transparent;
          opacity: 0;
          transition: opacity 0.4s ease;
        }

        .entity-box.active .entity-pulse-ring {
          opacity: 1;
          animation: ringPulse 2s infinite ease-out;
        }

        .shield-ring {
          position: absolute;
          inset: -10px;
          border-radius: 50%;
          border: 2px solid #ef4444;
          animation: shieldPulse 1s infinite ease-out;
        }

        .planner-glow .entity-pulse-ring { border-color: rgba(139, 92, 246, 0.7); }
        .orch-glow .entity-pulse-ring    { border-color: rgba(245, 158, 11, 0.7); }
        .exec-glow .entity-pulse-ring    { border-color: rgba(16, 185, 129, 0.7); }

        .entity-name {
          font-size: 18px;
          font-weight: 700;
          letter-spacing: -0.015em;
          color: #ffffff;
          margin-top: 6px;
        }

        .entity-orchestrator .entity-name {
          font-size: 19px;
          margin-top: 2px;
        }

        .entity-desc {
          font-size: 12px;
          color: #94a3b8;
          margin-top: 2px;
        }

        .entity-role {
          font-size: 11px;
          color: #64748b;
          text-transform: uppercase;
          letter-spacing: 0.07em;
          margin-top: 8px;
        }

        /* Orchestrator Internals */
        .orch-context-capsule {
          width: 100%;
          background: rgba(0, 0, 0, 0.3);
          border: 1px solid rgba(255, 255, 255, 0.06);
          border-radius: 12px;
          padding: 8px 12px;
          display: flex;
          flex-direction: column;
          gap: 4px;
        }

        .capsule-label-row {
          display: flex;
          justify-content: space-between;
          font-size: 11px;
          font-weight: 600;
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        }

        .capsule-title { color: #94a3b8; }
        .capsule-tokens { color: #fcd34d; }

        .capsule-track {
          width: 100%;
          height: 5px;
          background: rgba(255, 255, 255, 0.08);
          border-radius: 3px;
          overflow: hidden;
        }

        .capsule-bar {
          height: 100%;
          background: #f59e0b;
          border-radius: 3px;
          transition: width 0.4s ease;
        }

        .bar-compacting {
          background: #38bdf8;
          box-shadow: 0 0 10px #38bdf8;
          animation: compactFlash 0.8s ease;
        }

        .capsule-subtext {
          font-size: 10px;
          color: #64748b;
          font-style: italic;
          text-align: right;
        }

        .orch-action-badge {
          display: flex;
          align-items: center;
          gap: 7px;
          background: rgba(245, 158, 11, 0.08);
          border: 1px solid rgba(245, 158, 11, 0.2);
          padding: 4px 12px;
          border-radius: 999px;
          font-size: 11px;
          color: #fde68a;
          max-width: 90%;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        .action-pulse-dot {
          width: 6px;
          height: 6px;
          border-radius: 50%;
          background: #f59e0b;
          box-shadow: 0 0 6px #f59e0b;
          flex: none;
        }

        .action-text {
          overflow: hidden;
          text-overflow: ellipsis;
        }

        .orch-budget-indicator {
          display: flex;
          align-items: center;
          justify-content: space-between;
          width: 100%;
          padding: 0 4px;
        }

        .budget-label {
          font-size: 11px;
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          color: #94a3b8;
        }

        .budget-pips-row {
          display: flex;
          gap: 5px;
          align-items: center;
        }

        .budget-pip {
          width: 14px;
          height: 8px;
          border-radius: 2px;
          transition: all 0.3s ease;
        }

        .pip-available {
          background: #f59e0b;
          box-shadow: 0 0 6px rgba(245, 158, 11, 0.5);
        }

        .pip-used {
          background: rgba(255, 255, 255, 0.1);
          border: 1px solid rgba(255, 255, 255, 0.15);
        }

        .budget-idle-line {
          width: 40px;
          height: 2px;
          background: rgba(255, 255, 255, 0.1);
        }

        .orchestrator-state-atmosphere {
          display: flex;
          flex-wrap: wrap;
          gap: 5px;
          justify-content: center;
          max-height: 48px;
          overflow: hidden;
          width: 100%;
        }

        .subtle-state-tag {
          font-size: 9.5px;
          font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
          background: rgba(245, 158, 11, 0.08);
          border: 1px solid rgba(245, 158, 11, 0.2);
          color: rgba(254, 215, 170, 0.75);
          padding: 2px 7px;
          border-radius: 5px;
          animation: tagFloat 4s infinite alternate ease-in-out;
          white-space: nowrap;
        }

        /* Conduits */
        .conduit {
          flex: 1;
          height: 2px;
          position: relative;
          margin: 0 16px;
          min-width: 60px;
          max-width: 140px;
        }

        .conduit-line {
          width: 100%;
          height: 100%;
          background: rgba(255, 255, 255, 0.08);
          position: relative;
          transition: background 0.4s ease;
        }

        .conduit-active {
          background: linear-gradient(90deg, rgba(139, 92, 246, 0.4), rgba(245, 158, 11, 0.5), rgba(16, 185, 129, 0.4));
        }

        .conduit-spark {
          position: absolute;
          top: -2px;
          width: 28px;
          height: 6px;
          border-radius: 3px;
          opacity: 0;
        }

        .spark-east {
          background: #f59e0b;
          box-shadow: 0 0 12px #f59e0b;
          animation: sparkEast 0.7s infinite linear;
          opacity: 1;
        }

        .spark-west {
          background: #8b5cf6;
          box-shadow: 0 0 12px #8b5cf6;
          animation: sparkWest 0.7s infinite linear;
          opacity: 1;
        }

        /* =========================================================
           Traveling Message Bubble with Rich Payload Card
           ========================================================= */
        .traveling-message-wrapper {
          position: absolute;
          z-index: 10;
          pointer-events: none;
          max-width: 520px;
          width: 92%;
          transition: transform 0.65s cubic-bezier(0.2, 0.9, 0.3, 1), opacity 0.4s ease;
        }

        .traveling-bubble {
          background: rgba(14, 18, 28, 0.96);
          backdrop-filter: blur(20px);
          border: 1px solid rgba(255, 255, 255, 0.12);
          border-radius: 20px;
          padding: 16px 20px;
          box-shadow: 0 20px 60px rgba(0, 0, 0, 0.7);
        }

        .type-plan .traveling-bubble {
          border-color: rgba(139, 92, 246, 0.45);
          box-shadow: 0 16px 50px rgba(139, 92, 246, 0.22);
        }

        .type-task .traveling-bubble {
          border-color: rgba(245, 158, 11, 0.45);
          box-shadow: 0 16px 50px rgba(245, 158, 11, 0.22);
        }

        .type-result .traveling-bubble, .type-success .traveling-bubble {
          border-color: rgba(16, 185, 129, 0.45);
          box-shadow: 0 16px 50px rgba(16, 185, 129, 0.22);
        }

        .type-error .traveling-bubble {
          border-color: rgba(239, 68, 68, 0.6);
          box-shadow: 0 16px 50px rgba(239, 68, 68, 0.3);
        }

        .type-correction .traveling-bubble {
          border-color: rgba(245, 158, 11, 0.6);
          box-shadow: 0 16px 50px rgba(245, 158, 11, 0.3);
        }

        .bubble-header {
          display: flex;
          align-items: center;
          gap: 7px;
          font-size: 11px;
          font-weight: 700;
          letter-spacing: 0.08em;
          color: #64748b;
          margin-bottom: 8px;
        }

        .bubble-sender { color: #94a3b8; }
        .bubble-arrow { color: #f59e0b; }
        .bubble-receiver { color: #ffffff; }

        .bubble-badge {
          margin-left: auto;
          font-size: 9px;
          padding: 2px 7px;
          border-radius: 4px;
          background: rgba(255, 255, 255, 0.07);
          color: #cbd5e1;
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          letter-spacing: 0.05em;
        }

        .type-error .bubble-badge {
          background: rgba(239, 68, 68, 0.2);
          color: #ef4444;
          border: 1px solid rgba(239, 68, 68, 0.3);
        }

        .type-correction .bubble-badge {
          background: rgba(245, 158, 11, 0.2);
          color: #f59e0b;
          border: 1px solid rgba(245, 158, 11, 0.3);
        }

        .bubble-text {
          font-size: 14.5px;
          line-height: 1.45;
          color: #f8fafc;
          font-weight: 500;
          margin-bottom: 10px;
        }

        /* Rich Execution Payload Sub-Card */
        .bubble-payload-card {
          background: rgba(0, 0, 0, 0.35);
          border: 1px solid rgba(255, 255, 255, 0.06);
          border-radius: 10px;
          padding: 8px 12px;
          display: flex;
          flex-direction: column;
          gap: 5px;
        }

        .payload-row {
          display: flex;
          align-items: baseline;
          gap: 8px;
          font-size: 11px;
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          line-height: 1.35;
        }

        .payload-key {
          color: #64748b;
          flex: none;
          min-width: 105px;
          font-weight: 600;
        }

        .payload-val {
          color: #e2e8f0;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .type-plan .payload-val { color: #ddd6fe; }
        .type-task .payload-val { color: #fde68a; }
        .type-result .payload-val { color: #a7f3d0; }
        .type-error .payload-val { color: #fca5a5; }
        .type-correction .payload-val { color: #fde68a; }

        /* Movement Positions */
        .planner-to-orchestrator.phase-departing {
          transform: translate(-300px, 160px) scale(0.95);
          opacity: 0.7;
        }
        .planner-to-orchestrator.phase-traveling {
          transform: translate(-150px, 160px) scale(1);
          opacity: 1;
        }
        .planner-to-orchestrator.phase-arrived {
          transform: translate(0px, 160px) scale(1);
          opacity: 1;
        }

        .orchestrator-to-executor.phase-departing {
          transform: translate(0px, 160px) scale(0.95);
          opacity: 0.7;
        }
        .orchestrator-to-executor.phase-traveling {
          transform: translate(150px, 160px) scale(1);
          opacity: 1;
        }
        .orchestrator-to-executor.phase-arrived {
          transform: translate(300px, 160px) scale(1);
          opacity: 1;
        }

        .executor-to-orchestrator.phase-departing {
          transform: translate(300px, 160px) scale(0.95);
          opacity: 0.7;
        }
        .executor-to-orchestrator.phase-traveling {
          transform: translate(150px, 160px) scale(1);
          opacity: 1;
        }
        .executor-to-orchestrator.phase-arrived {
          transform: translate(0px, 160px) scale(1);
          opacity: 1;
        }

        .orchestrator-to-planner.phase-departing {
          transform: translate(0px, 160px) scale(0.95);
          opacity: 0.7;
        }
        .orchestrator-to-planner.phase-traveling {
          transform: translate(-150px, 160px) scale(1);
          opacity: 1;
        }
        .orchestrator-to-planner.phase-arrived {
          transform: translate(-300px, 160px) scale(1);
          opacity: 1;
        }

        /* Controls Footer */
        .score-controls-bar {
          display: flex;
          justify-content: center;
          margin-top: 10px;
          z-index: 20;
          flex: none;
        }

        .controls-pill {
          display: flex;
          align-items: center;
          gap: 12px;
          background: rgba(18, 24, 38, 0.75);
          backdrop-filter: blur(20px);
          border: 1px solid rgba(255, 255, 255, 0.09);
          border-radius: 999px;
          padding: 8px 20px;
          box-shadow: 0 10px 30px rgba(0, 0, 0, 0.45);
        }

        .ctrl-btn {
          background: transparent;
          border: none;
          color: #94a3b8;
          font-size: 15px;
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          width: 32px;
          height: 32px;
          border-radius: 50%;
          transition: all 0.2s ease;
        }

        .ctrl-btn:hover {
          color: #ffffff;
          background: rgba(255, 255, 255, 0.08);
        }

        .play-btn {
          background: rgba(255, 255, 255, 0.1);
          color: #ffffff;
        }

        .play-btn:hover {
          background: rgba(255, 255, 255, 0.2);
          transform: scale(1.06);
        }

        .controls-divider {
          width: 1px;
          height: 18px;
          background: rgba(255, 255, 255, 0.1);
        }

        .speed-pill-btn {
          background: transparent;
          border: 1px solid rgba(255, 255, 255, 0.1);
          color: #94a3b8;
          font-size: 11.5px;
          font-weight: 700;
          padding: 3px 8px;
          border-radius: 6px;
          cursor: pointer;
          transition: all 0.2s ease;
        }

        .speed-pill-btn:hover {
          color: #ffffff;
          border-color: rgba(255, 255, 255, 0.3);
        }

        .progress-label {
          font-size: 12px;
          color: #64748b;
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          font-variant-numeric: tabular-nums;
        }

        @keyframes scoreFadeIn {
          from { opacity: 0; transform: translateY(-8px); }
          to { opacity: 1; transform: translateY(0); }
        }

        @keyframes ringPulse {
          0% { transform: scale(1); opacity: 0.8; }
          50% { transform: scale(1.18); opacity: 0.2; }
          100% { transform: scale(1.24); opacity: 0; }
        }

        @keyframes shieldPulse {
          0% { transform: scale(0.9); opacity: 1; }
          50% { transform: scale(1.25); opacity: 0.4; }
          100% { transform: scale(1.4); opacity: 0; }
        }

        @keyframes compactFlash {
          0% { filter: brightness(1); }
          50% { filter: brightness(2) drop-shadow(0 0 8px #38bdf8); }
          100% { filter: brightness(1); }
        }

        @keyframes tagFloat {
          0% { transform: translateY(0px); }
          100% { transform: translateY(-3px); }
        }

        @keyframes sparkEast {
          0% { left: 0%; opacity: 0; }
          20% { opacity: 1; }
          80% { opacity: 1; }
          100% { left: 100%; opacity: 0; }
        }

        @keyframes sparkWest {
          0% { right: 0%; opacity: 0; }
          20% { opacity: 1; }
          80% { opacity: 1; }
          100% { right: 100%; opacity: 0; }
        }
      `}</style>
    </div>
  );
}
