/**
 * Async IT Dots Runtime & Desktop Sync Engine
 * Models IT assistants (`Pip`, `Scout`, `Mira`, `Patch`, `Sage` + custom dots)
 * on `apps/open-dot/src/server/agent/runtime.ts`, with
 * Composio MCP discovery/execution, rules (`allow` | `ask` | `never`), routines,
 * dot-to-dot delegation, and atomic R2 CAS human approval cards.
 */

import {
  checkOrInitiateComposioConnection,
  discoverComposioTools,
  executeComposioTools,
  loadComposioToolSchemas
} from "./composio-mcp-bridge.mjs";
import {
  bytesToHex,
  getR2Bucket,
  recordUsageTelemetry,
  sha256HexAsync
} from "./downloads-and-telemetry.mjs";
import { sanitizePayloadDeep, sanitizeText } from "./sanitizer.mjs";

function randomId(prefix) {
  const arr = new Uint8Array(8);
  if (globalThis.crypto && typeof globalThis.crypto.getRandomValues === "function") {
    globalThis.crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < 8; i++) arr[i] = Math.floor(Math.random() * 256);
  }
  return `${prefix}_${bytesToHex(arr)}`;
}

export const DEFAULT_IT_DOTS = Object.freeze([
  {
    id: "pip",
    name: "Pip",
    role: "Coordinator",
    purpose: "Breaks down tasks, coordinates schedules, and tracks team follow-ups.",
    allowedToolkits: ["gmail", "googlecalendar", "googledrive", "slack", "notion"]
  },
  {
    id: "scout",
    name: "Scout",
    role: "Researcher",
    purpose: "Investigates repositories, tickets, and workspace documents with cited summaries.",
    allowedToolkits: ["github", "googledrive", "jira", "linear", "notion"]
  },
  {
    id: "mira",
    name: "Mira",
    role: "Creative & Spatial",
    purpose: "Organizes brand assets, decks, and workspace review boards.",
    allowedToolkits: ["googledrive", "slack", "figma", "notion", "resend"]
  },
  {
    id: "patch",
    name: "Patch",
    role: "Builder",
    purpose: "Audits pull requests, API contracts, and engineering issue queues.",
    allowedToolkits: ["github", "jira", "linear", "slack"]
  },
  {
    id: "sage",
    name: "Sage",
    role: "Support Assistant",
    purpose: "Triages customer queues, checks SLAs, and drafts grounded replies for approval.",
    allowedToolkits: ["gmail", "slack", "resend", "jira"]
  }
]);

export function ensureDotsRuntimeStore(store) {
  if (!store.dotsByUser) store.dotsByUser = new Map();
  if (!store.dotRunsById) store.dotRunsById = new Map();
  if (!store.dotRulesByUser) store.dotRulesByUser = new Map();
  if (!store.desktopClientsByUser) store.desktopClientsByUser = new Map();
  return store;
}

export function getOrInitUserDots(userId, store) {
  ensureDotsRuntimeStore(store);
  const key = userId || "visitor";
  if (!store.dotsByUser.has(key)) {
    const seeded = DEFAULT_IT_DOTS.map((d) => ({
      ...d,
      allowedToolkits: [...d.allowedToolkits],
      status: "idle",
      activity: null,
      localAccess: false,
      memories: [],
      routines: [],
      updatedAt: new Date().toISOString()
    }));
    store.dotsByUser.set(key, seeded);
  }
  return store.dotsByUser.get(key);
}

export function listUserDotRules(userId, dotId, store) {
  ensureDotsRuntimeStore(store);
  const all = store.dotRulesByUser.get(userId) || [];
  return dotId ? all.filter((r) => !r.dotId || r.dotId === dotId) : all;
}

export function addUserDotRule(userId, { dotId = null, action, decision = "ask" }, store) {
  ensureDotsRuntimeStore(store);
  const validDecision = ["allow", "ask", "never"].includes(decision) ? decision : "ask";
  const list = store.dotRulesByUser.get(userId) || [];
  const rule = {
    id: randomId("rule"),
    dotId: dotId ? String(dotId).toLowerCase() : null,
    action: String(action || "").trim().slice(0, 160),
    decision: validDecision,
    createdAt: new Date().toISOString()
  };
  list.push(rule);
  store.dotRulesByUser.set(userId, list);
  return rule;
}

function matchUserRuleDecision(userId, dotId, description, defaultDecision, store) {
  const rules = listUserDotRules(userId, dotId, store);
  const descLower = String(description || "").toLowerCase();
  for (const r of rules) {
    if (r.action && descLower.includes(r.action.toLowerCase())) {
      return { decision: r.decision, matchedRule: r };
    }
  }
  return { decision: defaultDecision, matchedRule: null };
}

async function persistRunToR2(run, env = {}) {
  const bucket = getR2Bucket(env);
  if (bucket && typeof bucket.put === "function") {
    const sanitizedRun = sanitizePayloadDeep(run, { redactPii: false, redactClientIds: true }).sanitized;
    await bucket.put(`dot_runs/${run.userId}/${run.runId}.json`, JSON.stringify(sanitizedRun)).catch(() => { });
  }
}

export async function getDotAsyncRun(runId, userId, store, env = {}) {
  ensureDotsRuntimeStore(store);
  let run = store.dotRunsById.get(runId) || null;
  if (!run && userId) {
    const bucket = getR2Bucket(env);
    if (bucket && typeof bucket.get === "function") {
      const obj = await bucket.get(`dot_runs/${userId}/${runId}.json`).catch(() => null);
      if (obj && typeof obj.text === "function") {
        try {
          run = JSON.parse(await obj.text());
          store.dotRunsById.set(runId, run);
        } catch { }
      }
    }
  }
  if (!run) return { ok: false, status: 404, errorCode: "DOT_RUN_NOT_FOUND", error: "Async dot run not found." };
  if (userId && run.userId !== userId) {
    return { ok: false, status: 403, errorCode: "CROSS_USER_RUN_FORBIDDEN", error: "Cannot access another user's dot run." };
  }
  return { ok: true, status: 200, run };
}

/**
 * Start an async IT Dot run (`POST /api/dots/runs`).
 * Supports Composio MCP discovery, connection checks, read auto-execution,
 * rule checking, and atomic R2 CAS pause/resume on approval or app-connect cards.
 */
export async function startDotAsyncRun({
  userId,
  tenantId = "tenant-worksai-prod",
  dotId = "pip",
  task,
  composioQueries = null,
  composioTools = null,
  dryRun = false,
  idempotencyKey = null,
  surface = "it.worksai.org",
  env = {},
  store = {}
}) {
  if (!userId) {
    return { ok: false, status: 401, errorCode: "AUTH_REQUIRED", error: "Sign in to start an async dot task." };
  }
  const cleanTask = sanitizeText(String(task || "").trim(), { redactPii: false, redactClientIds: true }).sanitizedText;
  if (!cleanTask) {
    return { ok: false, status: 400, errorCode: "TASK_REQUIRED", error: "Task instruction is required." };
  }

  ensureDotsRuntimeStore(store);
  const dots = getOrInitUserDots(userId, store);
  const dot = dots.find((d) => d.id === String(dotId).toLowerCase()) || dots[0];

  if (dot.status === "paused") {
    return {
      ok: false,
      status: 409,
      errorCode: "DOT_PAUSED",
      error: `${dot.name} is currently paused. Resume ${dot.name} to run background tasks.`
    };
  }

  const runId = randomId("run");
  const nowIso = new Date().toISOString();
  const run = {
    runId,
    dotId: dot.id,
    dotName: dot.name,
    userId,
    tenantId,
    task: cleanTask.slice(0, 2000),
    status: "working",
    composioSessionId: null,
    steps: [],
    pendingCard: null,
    resultSummary: null,
    createdAt: nowIso,
    updatedAt: nowIso
  };

  dot.status = "working";
  dot.activity = "Working on task";
  store.dotRunsById.set(runId, run);

  await recordUsageTelemetry(store, env, {
    type: "dot_run_started",
    dotId: dot.id,
    surface,
    detail: cleanTask.slice(0, 80)
  });

  // 1. Optional Composio MCP discovery phase
  if (Array.isArray(composioQueries) && composioQueries.length > 0) {
    dot.activity = "Finding app tools";
    const disc = await discoverComposioTools({
      userId,
      dotId: dot.id,
      queries: composioQueries,
      generateNewSession: true,
      surface,
      env,
      store
    });
    if (!disc.ok) {
      run.status = "failed";
      run.resultSummary = disc.error;
      dot.status = "idle";
      dot.activity = null;
      await persistRunToR2(run, env);
      return { ok: false, status: disc.status || 502, errorCode: disc.errorCode, error: disc.error, run };
    }
    run.composioSessionId = disc.sessionId;
    run.steps.push({
      step: "composio_discovery",
      sessionId: disc.sessionId,
      schemaRefsNeeded: disc.schemaRefsNeeded,
      completedAt: new Date().toISOString()
    });

    if (disc.schemaRefsNeeded && disc.schemaRefsNeeded.length > 0) {
      const loaded = await loadComposioToolSchemas({
        userId,
        toolSlugs: disc.schemaRefsNeeded,
        sessionId: disc.sessionId,
        env,
        store
      });
      run.steps.push({
        step: "composio_load_schemas",
        toolSlugs: disc.schemaRefsNeeded,
        ok: loaded.ok,
        completedAt: new Date().toISOString()
      });
    }
  }

  // 2. Optional Composio MCP tool execution phase (with per-dot allowlist + user rules + approval/connect cards)
  if (Array.isArray(composioTools) && composioTools.length > 0) {
    for (const item of composioTools) {
      const slug = String(item?.tool_slug || item?.name || "").toUpperCase();
      const toolkit = slug.split("_")[0].toLowerCase();
      if (dot.allowedToolkits && dot.allowedToolkits.length > 0 && !dot.allowedToolkits.includes(toolkit)) {
        run.status = "failed";
        run.resultSummary = `Toolkit '${toolkit}' is not enabled for ${dot.name}. Enable it in Connections first.`;
        dot.status = "idle";
        dot.activity = null;
        await persistRunToR2(run, env);
        return {
          ok: false,
          status: 403,
          errorCode: "TOOLKIT_NOT_ALLOWED_FOR_DOT",
          error: run.resultSummary,
          run
        };
      }
    }

    const actionDesc = `use ${composioTools.map((t) => String(t.tool_slug || t.name)).join(", ")}`;
    const ruleEval = matchUserRuleDecision(userId, dot.id, actionDesc, "allow", store);
    if (ruleEval.decision === "never") {
      run.status = "failed";
      run.resultSummary = `Blocked by workspace rule: never ${ruleEval.matchedRule.action}.`;
      dot.status = "idle";
      dot.activity = null;
      await persistRunToR2(run, env);
      return { ok: false, status: 403, errorCode: "BLOCKED_BY_USER_RULE", error: run.resultSummary, run };
    }

    const execRes = await executeComposioTools({
      userId,
      dotId: dot.id,
      tools: composioTools,
      thought: cleanTask.slice(0, 200),
      sessionId: run.composioSessionId,
      idempotencyKey: idempotencyKey || `${runId}:step1`,
      dryRun,
      approvalVerified: false,
      surface,
      env,
      store
    });

    if (!execRes.ok && execRes.requiresConnectionCard) {
      const cardId = randomId("card");
      run.status = "waiting_connection";
      run.pendingCard = {
        cardId,
        kind: "connect",
        status: "pending",
        toolkit: execRes.toolkit,
        title: `Connect ${execRes.toolkit} in Composio`,
        detail: `${dot.name} needs an active ${execRes.toolkit} connection before running this task.`,
        pendingTools: composioTools,
        createdAt: new Date().toISOString()
      };
      dot.status = "waiting";
      dot.activity = `Waiting to connect ${execRes.toolkit}`;
      await persistRunToR2(run, env);
      return { ok: true, status: 202, run };
    }

    if (!execRes.ok) {
      run.status = "failed";
      run.resultSummary = execRes.error || "Composio tool execution failed.";
      dot.status = "idle";
      dot.activity = null;
      await persistRunToR2(run, env);
      return { ok: false, status: execRes.status || 502, errorCode: execRes.errorCode, error: run.resultSummary, run };
    }

    if (execRes.pausedForApproval || ruleEval.decision === "ask") {
      const bucket = getR2Bucket(env);
      const cardId = randomId("card");
      const canonicalTools = JSON.stringify(execRes.proposedActions || composioTools);
      const payloadHash = await sha256HexAsync(`${userId}:${dot.id}:${canonicalTools}`);

      const card = {
        cardId,
        kind: "approval",
        status: "pending",
        title: `Approve ${dot.name} action`,
        detail: canonicalTools.slice(0, 800),
        payloadHash,
        proposedTools: execRes.proposedActions || composioTools,
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 15 * 60_000).toISOString()
      };

      if (bucket && typeof bucket.put === "function") {
        await bucket.put(`dot_approvals/${cardId}.json`, JSON.stringify({ ...card, userId, runId }), {
          onlyIf: { etagDoesNotMatch: "*" }
        }).catch(() => { });
      }

      run.status = "waiting_approval";
      run.pendingCard = card;
      dot.status = "waiting";
      dot.activity = "Waiting for your approval";
      await recordUsageTelemetry(store, env, { type: "dot_approval_pending", dotId: dot.id, surface, detail: cardId });
      await persistRunToR2(run, env);
      return { ok: true, status: 202, run };
    }

    run.steps.push({
      step: "composio_execute",
      dryRun: Boolean(execRes.dryRun),
      results: execRes.results || execRes.proposedActions,
      completedAt: new Date().toISOString()
    });
  }

  run.status = "completed";
  run.updatedAt = new Date().toISOString();
  run.resultSummary = dryRun
    ? `${dot.name} prepared a verified dry-run preview without modifying external state.`
    : `${dot.name} completed the async task (${run.steps.length} tool stage${run.steps.length === 1 ? "" : "s"}).`;
  dot.status = "idle";
  dot.activity = null;

  await recordUsageTelemetry(store, env, { type: "dot_run_completed", dotId: dot.id, surface, detail: runId });
  await persistRunToR2(run, env);
  return { ok: true, status: 200, run };
}

/**
 * Resolve a paused approval or connection card (`POST /api/dots/runs/:id/resolve`)
 * with atomic R2 CAS replay protection (`approve` | `always` | `deny` | `connect`).
 */
export async function resolveDotAsyncCard({
  runId,
  userId,
  choice,
  surface = "it.worksai.org",
  env = {},
  store = {}
}) {
  const found = await getDotAsyncRun(runId, userId, store, env);
  if (!found.ok) return found;
  const run = found.run;
  const card = run.pendingCard;

  if (!card || card.status !== "pending") {
    return { ok: false, status: 409, errorCode: "NO_PENDING_CARD", error: "Run does not have a pending card to resolve." };
  }

  const dots = getOrInitUserDots(userId, store);
  const dot = dots.find((d) => d.id === run.dotId) || dots[0];

  if (card.kind === "connect") {
    if (choice === "deny") {
      card.status = "denied";
      run.status = "completed";
      run.resultSummary = `Skipped connecting ${card.toolkit} per user choice.`;
      run.pendingCard = card;
      dot.status = "idle";
      dot.activity = null;
      await persistRunToR2(run, env);
      return { ok: true, status: 200, run };
    }
    const conn = await checkOrInitiateComposioConnection({
      userId,
      toolkit: card.toolkit,
      consentToConnect: true,
      sessionId: run.composioSessionId,
      env,
      store
    });
    return { ok: conn.ok, status: conn.status, connection: conn, run };
  }

  // Approval card resolution with atomic R2 ETag CAS
  const bucket = getR2Bucket(env);
  if (bucket && typeof bucket.get === "function" && typeof bucket.put === "function") {
    const existingObj = await bucket.get(`dot_approvals/${card.cardId}.json`).catch(() => null);
    if (existingObj) {
      const storedCard = JSON.parse(await existingObj.text());
      if (storedCard.status !== "pending") {
        return { ok: false, status: 409, errorCode: "CARD_ALREADY_RESOLVED", error: "Approval card was already consumed." };
      }
      const nextStatus = (choice === "approve" || choice === "always") ? "approved" : "denied";
      const casOk = await bucket.put(
        `dot_approvals/${card.cardId}.json`,
        JSON.stringify({ ...storedCard, status: nextStatus, resolvedAt: new Date().toISOString() }),
        existingObj.etag ? { onlyIf: { etagMatches: existingObj.etag } } : undefined
      );
      if (casOk === null) {
        return { ok: false, status: 409, errorCode: "CARD_CONCURRENT_CONFLICT", error: "Concurrent approval conflict detected." };
      }
    }
  }

  if (choice === "always") {
    addUserDotRule(userId, { dotId: dot.id, action: card.title, decision: "allow" }, store);
  }

  await recordUsageTelemetry(store, env, { type: "dot_approval_resolved", dotId: dot.id, surface, detail: `${card.cardId}:${choice}` });

  if (choice !== "approve" && choice !== "always") {
    card.status = "denied";
    run.status = "completed";
    run.pendingCard = card;
    run.resultSummary = "Action denied by user; external state was not modified.";
    run.updatedAt = new Date().toISOString();
    dot.status = "idle";
    dot.activity = null;
    await persistRunToR2(run, env);
    return { ok: true, status: 200, run };
  }

  card.status = "approved";
  const execRes = await executeComposioTools({
    userId,
    dotId: dot.id,
    tools: card.proposedTools,
    thought: run.task.slice(0, 200),
    sessionId: run.composioSessionId,
    idempotencyKey: `${run.runId}:${card.cardId}:approved`,
    dryRun: false,
    approvalVerified: true,
    surface,
    env,
    store
  });

  if (!execRes.ok) {
    run.status = "failed";
    run.resultSummary = execRes.error || "Approved execution failed.";
    dot.status = "idle";
    dot.activity = null;
    await persistRunToR2(run, env);
    return { ok: false, status: execRes.status || 502, errorCode: execRes.errorCode, error: run.resultSummary, run };
  }

  run.steps.push({
    step: "composio_execute_approved",
    results: execRes.results,
    completedAt: new Date().toISOString()
  });
  run.status = "completed";
  run.pendingCard = card;
  run.resultSummary = `${dot.name} executed the approved action via Composio MCP.`;
  run.updatedAt = new Date().toISOString();
  dot.status = "idle";
  dot.activity = null;

  await recordUsageTelemetry(store, env, { type: "dot_run_completed", dotId: dot.id, surface, detail: run.runId });
  await persistRunToR2(run, env);
  return { ok: true, status: 200, run };
}

/**
 * Sync state between the Works AI Apple Silicon Desktop App (`open-dot`) and the Hub (`POST /api/desktop/sync`).
 */
export async function syncDesktopDots({
  userId,
  desktopVersion = "0.2.0",
  arch = "arm64",
  localDots = [],
  composioConnected = [],
  surface = "desktop-dmg-arm64",
  env = {},
  store = {}
}) {
  if (!userId) {
    return { ok: false, status: 401, errorCode: "AUTH_REQUIRED", error: "Valid session or Scoped API Key required to sync desktop dots." };
  }
  ensureDotsRuntimeStore(store);
  const hubDots = getOrInitUserDots(userId, store);

  if (Array.isArray(localDots)) {
    for (const ld of localDots.slice(0, 20)) {
      const cleanId = sanitizeText(String(ld?.id || "").trim().toLowerCase(), { redactPii: true, redactClientIds: true }).sanitizedText;
      if (!cleanId) continue;
      const cleanName = ld.name ? sanitizeText(String(ld.name).trim().slice(0, 60), { redactPii: true, redactClientIds: true }).sanitizedText : "";
      const cleanPurpose = ld.purpose ? sanitizeText(String(ld.purpose).trim().slice(0, 240), { redactPii: true, redactClientIds: true }).sanitizedText : "";
      const existing = hubDots.find((d) => d.id === cleanId);
      if (existing) {
        if (cleanName) existing.name = cleanName;
        if (cleanPurpose) existing.purpose = cleanPurpose;
        existing.updatedAt = new Date().toISOString();
      } else if (cleanName) {
        hubDots.push({
          id: cleanId,
          name: cleanName,
          role: "Custom Work",
          purpose: cleanPurpose,
          allowedToolkits: ["gmail", "googlecalendar", "slack", "notion", "github"],
          status: "idle",
          activity: null,
          localAccess: Boolean(ld.localAccess),
          memories: [],
          routines: [],
          updatedAt: new Date().toISOString()
        });
      }
    }
  }

  const clientMeta = {
    userId,
    desktopVersion: String(desktopVersion).slice(0, 24),
    arch: String(arch).slice(0, 16),
    composioConnectedCount: Array.isArray(composioConnected) ? composioConnected.length : 0,
    lastSyncedAt: new Date().toISOString()
  };
  store.desktopClientsByUser.set(userId, clientMeta);

  await recordUsageTelemetry(store, env, {
    type: "desktop_sync",
    surface,
    detail: `v${clientMeta.desktopVersion}-${clientMeta.arch} (${hubDots.length} dots)`
  });

  return {
    ok: true,
    status: 200,
    userId,
    composioMcpEndpoint: "https://connect.composio.dev/mcp",
    dots: hubDots,
    rules: listUserDotRules(userId, null, store),
    desktopClient: clientMeta
  };
}
