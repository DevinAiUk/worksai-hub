/**
 * Async Composio MCP Bridge (`https://connect.composio.dev/mcp`)
 * Implements session-correlated discovery, schema loading, explicit connection status
 * verification, PKCE OAuth linking, idempotency, and approval-gated write execution.
 */

import {
  b64uEncodeBytes,
  b64uEncodeJson,
  b64uDecodeBytes,
  bytesToHex,
  getR2Bucket,
  hmacSignB64u,
  hmacVerifyB64u,
  recordUsageTelemetry,
  sha256HexAsync
} from "./downloads-and-telemetry.mjs";
import { sanitizePayloadDeep, sanitizeText } from "./sanitizer.mjs";

export const COMPOSIO_HOSTED_MCP_URL = "https://connect.composio.dev/mcp";
export const COMPOSIO_SUGGESTED_TOOLKITS = Object.freeze([
  "gmail",
  "googlecalendar",
  "slack",
  "notion",
  "github",
  "googledrive",
  "linear",
  "jira",
  "resend",
  "outlook"
]);

const READ_ONLY_TOOL_VERB = /_(GET|LIST|SEARCH|FETCH|FIND|READ|RETRIEVE|QUERY|DESCRIBE|LOOKUP|VIEW|CHECK|COUNT)(_|$)/i;

function randomHex(byteLen = 16) {
  const arr = new Uint8Array(byteLen);
  if (globalThis.crypto && typeof globalThis.crypto.getRandomValues === "function") {
    globalThis.crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < byteLen; i++) arr[i] = Math.floor(Math.random() * 256);
  }
  return bytesToHex(arr);
}

function ensureComposioStore(store) {
  if (!store.composioSessionsByUser) store.composioSessionsByUser = new Map();
  if (!store.composioIdempotencyMap) store.composioIdempotencyMap = new Map();
  if (!store.composioCircuitState) {
    store.composioCircuitState = { consecutiveFailures: 0, openUntilMs: 0 };
  }
  return store;
}

export function isReadOnlyComposioSlug(toolSlug = "") {
  const upper = String(toolSlug || "").trim().toUpperCase();
  if (!upper) return false;
  return READ_ONLY_TOOL_VERB.test(upper);
}

export function classifyComposioBatchDecision(tools = []) {
  if (!Array.isArray(tools) || tools.length === 0) return "ask";
  return tools.every((t) => isReadOnlyComposioSlug(t?.tool_slug || t?.name || "")) ? "allow" : "ask";
}

export function scrubComposioResultText(rawText = "") {
  return sanitizeText(String(rawText || ""), { redactPii: false, redactClientIds: true }).sanitizedText;
}

async function loadUserComposioRecord(userId, store, env = {}) {
  ensureComposioStore(store);
  if (store.composioSessionsByUser.has(userId)) {
    return store.composioSessionsByUser.get(userId);
  }
  const bucket = getR2Bucket(env);
  if (bucket && typeof bucket.get === "function") {
    const obj = await bucket.get(`composio_accounts/${userId}.json`).catch(() => null);
    if (obj && typeof obj.text === "function") {
      try {
        const rec = JSON.parse(await obj.text());
        store.composioSessionsByUser.set(userId, rec);
        return rec;
      } catch {}
    }
  }
  const empty = {
    userId,
    signedIn: false,
    mcpSessionId: null,
    workflowSessionId: null,
    connectedToolkits: [],
    accountsByToolkit: {},
    updatedAt: new Date().toISOString()
  };
  store.composioSessionsByUser.set(userId, empty);
  return empty;
}

async function saveUserComposioRecord(userId, record, store, env = {}) {
  ensureComposioStore(store);
  record.updatedAt = new Date().toISOString();
  store.composioSessionsByUser.set(userId, record);
  const bucket = getR2Bucket(env);
  if (bucket && typeof bucket.put === "function") {
    const { accessToken: _omitAccess, refreshToken: _omitRefresh, ...safeMetadata } = record;
    const sanitizedMetadata = sanitizePayloadDeep(safeMetadata, { redactPii: false, redactClientIds: true }).sanitized;
    await bucket.put(`composio_accounts/${userId}.json`, JSON.stringify(sanitizedMetadata)).catch(() => {});
  }
  return record;
}

/**
 * Low-level Streamable HTTP JSON-RPC 2.0 call to `https://connect.composio.dev/mcp`
 * Supports custom `env.COMPOSIO_MCP_FETCH` mock injection for deterministic automated testing.
 */
export async function callComposioHostedMcp({
  userId,
  toolName,
  toolArguments = {},
  accessToken = null,
  mcpSessionId = null,
  timeoutMs = 20000,
  env = {},
  store = {}
}) {
  ensureComposioStore(store);
  if (Date.now() < store.composioCircuitState.openUntilMs) {
    return {
      ok: false,
      status: 503,
      errorCode: "COMPOSIO_CIRCUIT_OPEN",
      error: "Composio MCP circuit breaker is temporarily open after repeated upstream errors."
    };
  }

  const endpoint = env?.COMPOSIO_MCP_URL || COMPOSIO_HOSTED_MCP_URL;
  const fetcher = (env && typeof env.COMPOSIO_MCP_FETCH === "function") ? env.COMPOSIO_MCP_FETCH : globalThis.fetch;
  const bearer = accessToken || env?.COMPOSIO_MCP_BEARER_TOKEN || env?.COMPOSIO_API_KEY || "";

  if (!bearer && typeof env?.COMPOSIO_MCP_FETCH !== "function") {
    return {
      ok: false,
      status: 401,
      errorCode: "COMPOSIO_AUTH_REQUIRED",
      error: "Composio MCP authorization is required. Sign in to Composio from Connections first."
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(60000, Math.max(1000, Number(timeoutMs || 20000))));

  try {
    const headers = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
      ...(mcpSessionId ? { "Mcp-Session-Id": mcpSessionId } : {})
    };
    if (env?.COMPOSIO_API_KEY && !bearer.startsWith("ey")) {
      headers["x-api-key"] = env.COMPOSIO_API_KEY;
    }

    const rpcPayload = {
      jsonrpc: "2.0",
      id: "cmp_" + randomHex(6),
      method: "tools/call",
      params: {
        name: toolName,
        arguments: toolArguments
      }
    };

    const resp = await fetcher(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(rpcPayload),
      signal: controller.signal
    });

    const returnedSession = resp.headers?.get?.("mcp-session-id") || mcpSessionId || null;
    if (resp.status === 429) {
      const retryAfter = Number(resp.headers?.get?.("retry-after") || 30);
      return {
        ok: false,
        status: 429,
        retryAfterSeconds: retryAfter,
        errorCode: "COMPOSIO_RATE_LIMITED",
        error: `Composio MCP rate limit reached. Retry after ${retryAfter}s.`
      };
    }

    const rawText = await resp.text();
    let parsedJson = null;
    const trimmed = rawText.trim();
    if (trimmed.startsWith("{")) {
      parsedJson = JSON.parse(trimmed);
    } else {
      const dataLines = trimmed
        .split(/\r?\n/)
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).trim())
        .filter((l) => l && l !== "[DONE]");
      if (dataLines.length > 0) {
        parsedJson = JSON.parse(dataLines[dataLines.length - 1]);
      }
    }

    if (!resp.ok || (parsedJson && parsedJson.error)) {
      store.composioCircuitState.consecutiveFailures += 1;
      if (store.composioCircuitState.consecutiveFailures >= 5) {
        store.composioCircuitState.openUntilMs = Date.now() + 30000;
      }
      return {
        ok: false,
        status: resp.status || 502,
        errorCode: "COMPOSIO_UPSTREAM_ERROR",
        error: scrubComposioResultText(parsedJson?.error?.message || rawText.slice(0, 240) || "Composio MCP request failed.")
      };
    }

    store.composioCircuitState.consecutiveFailures = 0;
    const contentArr = Array.isArray(parsedJson?.result?.content) ? parsedJson.result.content : [];
    const joinedText = contentArr
      .map((c) => (c?.type === "text" ? String(c.text || "") : ""))
      .filter(Boolean)
      .join("\n");
    let structured = parsedJson?.result?.structuredContent || null;
    if (!structured && joinedText.trim().startsWith("{")) {
      try { structured = JSON.parse(joinedText.trim()); } catch {}
    }
    if (structured) {
      structured = sanitizePayloadDeep(structured, { redactPii: false, redactClientIds: true }).sanitized;
    }

    return {
      ok: !parsedJson?.result?.isError,
      status: 200,
      mcpSessionId: returnedSession,
      text: scrubComposioResultText(joinedText),
      structured,
      isError: Boolean(parsedJson?.result?.isError)
    };
  } catch (err) {
    store.composioCircuitState.consecutiveFailures += 1;
    if (store.composioCircuitState.consecutiveFailures >= 5) {
      store.composioCircuitState.openUntilMs = Date.now() + 30000;
    }
    return {
      ok: false,
      status: 504,
      errorCode: "COMPOSIO_NETWORK_TIMEOUT",
      error: scrubComposioResultText(err instanceof Error ? err.message : String(err))
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Step 1 of Composio Workflow Orchestration:
 * Discover tools via `COMPOSIO_SEARCH_TOOLS` with atomic app-scoped queries and session correlation.
 */
export async function discoverComposioTools({
  userId,
  dotId = "pip",
  queries = [],
  sessionId = null,
  generateNewSession = false,
  searchStrategy = "auto",
  surface = "it.worksai.org",
  env = {},
  store = {}
}) {
  if (!userId) {
    return { ok: false, status: 401, errorCode: "AUTH_REQUIRED", error: "Sign in to discover Composio MCP tools." };
  }
  const normalizedQueries = (Array.isArray(queries) ? queries : [])
    .map((q) => (typeof q === "string" ? { use_case: q.trim() } : {
      use_case: String(q?.use_case || "").trim(),
      ...(q?.known_fields ? { known_fields: String(q.known_fields).trim() } : {})
    }))
    .filter((q) => q.use_case.length > 0);

  if (normalizedQueries.length === 0) {
    return { ok: false, status: 400, errorCode: "EMPTY_SEARCH_QUERIES", error: "At least one atomic use_case query is required." };
  }

  const userRec = await loadUserComposioRecord(userId, store, env);
  const activeSessionId = (!generateNewSession && (sessionId || userRec.workflowSessionId)) || null;
  const sessionParam = activeSessionId ? { id: activeSessionId } : { generate_id: true };

  await recordUsageTelemetry(store, env, {
    type: "composio_discovery",
    dotId,
    surface,
    detail: normalizedQueries[0].use_case.slice(0, 80)
  });

  let res = await callComposioHostedMcp({
    userId,
    toolName: "COMPOSIO_SEARCH_TOOLS",
    toolArguments: {
      queries: normalizedQueries,
      search_strategy: searchStrategy === "tool_search" ? "tool_search" : "auto",
      session: sessionParam
    },
    accessToken: userRec.accessToken,
    mcpSessionId: userRec.mcpSessionId,
    env,
    store
  });

  if (!res.ok) return res;

  let data = res.structured?.data || res.structured || {};
  const returnedWorkflowSessionId = data?.session?.id || activeSessionId || ("cmp_ses_" + randomHex(6));

  // Retry once with search_strategy="tool_search" on the SAME session if auto planning returned no tool slugs
  const primaryCount = (data?.results || []).reduce((acc, r) => acc + ((r?.primary_tool_slugs || []).length), 0);
  if (primaryCount === 0 && searchStrategy === "auto") {
    const retryRes = await callComposioHostedMcp({
      userId,
      toolName: "COMPOSIO_SEARCH_TOOLS",
      toolArguments: {
        queries: normalizedQueries,
        search_strategy: "tool_search",
        session: { id: returnedWorkflowSessionId }
      },
      accessToken: userRec.accessToken,
      mcpSessionId: res.mcpSessionId || userRec.mcpSessionId,
      env,
      store
    });
    if (retryRes.ok && retryRes.structured) {
      res = retryRes;
      data = retryRes.structured?.data || retryRes.structured || data;
    }
  }

  userRec.workflowSessionId = returnedWorkflowSessionId;
  if (res.mcpSessionId) userRec.mcpSessionId = res.mcpSessionId;

  const connStatuses = Array.isArray(data?.toolkit_connection_statuses) ? data.toolkit_connection_statuses : [];
  for (const cs of connStatuses) {
    if (cs?.toolkit && cs.has_active_connection) {
      const slug = String(cs.toolkit).toLowerCase();
      if (!userRec.connectedToolkits.includes(slug)) userRec.connectedToolkits.push(slug);
      userRec.accountsByToolkit[slug] = cs.accounts || [];
    }
  }
  await saveUserComposioRecord(userId, userRec, store, env);

  const toolSchemas = data?.tool_schemas || {};
  const schemaRefsNeeded = Object.values(toolSchemas)
    .filter((ts) => ts && ts.hasFullSchema === false && ts.tool_slug)
    .map((ts) => ts.tool_slug);

  return {
    ok: true,
    status: 200,
    sessionId: returnedWorkflowSessionId,
    results: data?.results || [],
    toolkitConnectionStatuses: connStatuses,
    toolSchemas,
    schemaRefsNeeded,
    retrievedAt: new Date().toISOString()
  };
}

/**
 * Step 2: Load full input schemas via `COMPOSIO_GET_TOOL_SCHEMAS` for any tool with `schemaRef`.
 */
export async function loadComposioToolSchemas({
  userId,
  toolSlugs = [],
  sessionId = null,
  env = {},
  store = {}
}) {
  if (!userId) return { ok: false, status: 401, errorCode: "AUTH_REQUIRED", error: "Authentication required." };
  const slugs = Array.from(new Set((Array.isArray(toolSlugs) ? toolSlugs : []).map((s) => String(s).trim()).filter(Boolean)));
  if (slugs.length === 0) return { ok: true, status: 200, schemas: {} };

  const userRec = await loadUserComposioRecord(userId, store, env);
  const res = await callComposioHostedMcp({
    userId,
    toolName: "COMPOSIO_GET_TOOL_SCHEMAS",
    toolArguments: {
      tool_slugs: slugs,
      ...(sessionId || userRec.workflowSessionId ? { session_id: sessionId || userRec.workflowSessionId } : {})
    },
    accessToken: userRec.accessToken,
    mcpSessionId: userRec.mcpSessionId,
    env,
    store
  });
  if (!res.ok) return res;
  return {
    ok: true,
    status: 200,
    sessionId: sessionId || userRec.workflowSessionId,
    schemas: res.structured?.data || res.structured || {},
    rawText: res.text
  };
}

/**
 * Step 3: Manage connections with explicit `action: "list"` first.
 * Never initiates `action: "add"` unless `consentToConnect === true`.
 */
export async function checkOrInitiateComposioConnection({
  userId,
  toolkit,
  accountId = null,
  consentToConnect = false,
  sessionId = null,
  env = {},
  store = {}
}) {
  if (!userId) return { ok: false, status: 401, errorCode: "AUTH_REQUIRED", error: "Authentication required." };
  const cleanToolkit = String(toolkit || "").trim().toLowerCase();
  if (!cleanToolkit || !/^[a-z0-9_-]{2,64}$/.test(cleanToolkit)) {
    return { ok: false, status: 400, errorCode: "INVALID_TOOLKIT_SLUG", error: "Valid discovered toolkit slug is required." };
  }

  const userRec = await loadUserComposioRecord(userId, store, env);
  const wfSession = sessionId || userRec.workflowSessionId || undefined;

  // Always call action="list" explicitly (since default in Composio is "add")
  const listRes = await callComposioHostedMcp({
    userId,
    toolName: "COMPOSIO_MANAGE_CONNECTIONS",
    toolArguments: {
      toolkits: [{ name: cleanToolkit, action: "list" }],
      ...(wfSession ? { session_id: wfSession } : {})
    },
    accessToken: userRec.accessToken,
    mcpSessionId: userRec.mcpSessionId,
    env,
    store
  });

  if (!listRes.ok) return listRes;

  const rawCheck = JSON.stringify(listRes.structured || listRes.text || "");
  const isActive = /"status"\s*:\s*"ACTIVE"/i.test(rawCheck);
  const accounts = listRes.structured?.data?.accounts || listRes.structured?.accounts || [];

  if (isActive) {
    if (!userRec.connectedToolkits.includes(cleanToolkit)) userRec.connectedToolkits.push(cleanToolkit);
    userRec.accountsByToolkit[cleanToolkit] = accounts;
    await saveUserComposioRecord(userId, userRec, store, env);
    return {
      ok: true,
      status: 200,
      toolkit: cleanToolkit,
      active: true,
      accounts,
      selectedAccountId: accountId || accounts[0]?.id || null
    };
  }

  if (!consentToConnect) {
    return {
      ok: true,
      status: 200,
      toolkit: cleanToolkit,
      active: false,
      requiresUserConsent: true,
      message: `Connection for '${cleanToolkit}' is not active. Confirm connection consent to generate an authorization link.`
    };
  }

  const addRes = await callComposioHostedMcp({
    userId,
    toolName: "COMPOSIO_MANAGE_CONNECTIONS",
    toolArguments: {
      toolkits: [{ name: cleanToolkit, action: "add" }],
      ...(wfSession ? { session_id: wfSession } : {})
    },
    accessToken: userRec.accessToken,
    mcpSessionId: userRec.mcpSessionId,
    env,
    store
  });

  if (!addRes.ok) return addRes;

  const addRaw = JSON.stringify(addRes.structured || "") + "\n" + String(addRes.text || "");
  const redirectUrl =
    addRaw.match(/"redirect_url"\s*:\s*"([^"]+)"/i)?.[1] ||
    addRaw.match(/https:\/\/[^\s"')\]]+/i)?.[0] ||
    null;

  return {
    ok: Boolean(redirectUrl),
    status: redirectUrl ? 200 : 502,
    toolkit: cleanToolkit,
    active: false,
    initiated: Boolean(redirectUrl),
    redirectUrl,
    error: redirectUrl ? null : "Composio did not return an authorization redirect URL."
  };
}

/**
 * Step 4: Execute discovered tools via `COMPOSIO_MULTI_EXECUTE_TOOL`.
 * Enforces:
 * - ACTIVE connection verification before execution
 * - Read-only dryRun preview mode
 * - Automatic execution for read verbs; mandatory exact approval for write verbs
 * - Idempotency deduplication so retries never double-write
 */
export async function executeComposioTools({
  userId,
  dotId = "pip",
  tools = [],
  thought = "",
  accountId = null,
  sessionId = null,
  idempotencyKey = null,
  dryRun = false,
  approvalVerified = false,
  surface = "it.worksai.org",
  env = {},
  store = {}
}) {
  if (!userId) return { ok: false, status: 401, errorCode: "AUTH_REQUIRED", error: "Authentication required." };
  if (!Array.isArray(tools) || tools.length === 0) {
    return { ok: false, status: 400, errorCode: "EMPTY_TOOLS_BATCH", error: "At least one tool invocation is required." };
  }

  ensureComposioStore(store);
  const normalizedTools = tools.map((t) => ({
    tool_slug: String(t?.tool_slug || t?.name || "").trim().toUpperCase(),
    arguments: (t?.arguments && typeof t.arguments === "object" && !Array.isArray(t.arguments)) ? t.arguments : {},
    ...(accountId || t?.account ? { account: String(accountId || t.account) } : {})
  }));

  for (const item of normalizedTools) {
    if (!item.tool_slug || !/^[A-Z0-9_]{3,120}$/.test(item.tool_slug)) {
      return { ok: false, status: 400, errorCode: "INVALID_TOOL_SLUG", error: `Invalid tool_slug '${item.tool_slug}'.` };
    }
  }

  const decision = classifyComposioBatchDecision(normalizedTools);
  const isWriteBatch = decision !== "allow";

  // Dry-run mode renders proposed actions without calling external write APIs
  if (dryRun) {
    return {
      ok: true,
      status: 200,
      dryRun: true,
      writeExecuted: false,
      requiresApprovalForLiveRun: isWriteBatch,
      proposedActions: normalizedTools,
      provenance: {
        userId,
        dotId,
        sessionId,
        evaluatedAt: new Date().toISOString()
      }
    };
  }

  // Verify every referenced toolkit has an ACTIVE connection before executing!
  const toolkits = Array.from(new Set(normalizedTools.map((t) => t.tool_slug.split("_")[0].toLowerCase())));
  for (const tk of toolkits) {
    const connCheck = await checkOrInitiateComposioConnection({
      userId,
      toolkit: tk,
      consentToConnect: false,
      sessionId,
      env,
      store
    });
    if (!connCheck.ok) return connCheck;
    if (!connCheck.active) {
      return {
        ok: false,
        status: 409,
        errorCode: "COMPOSIO_CONNECTION_INACTIVE",
        toolkit: tk,
        requiresConnectionCard: true,
        error: `Toolkit '${tk}' does not have an ACTIVE connection for this account.`
      };
    }
  }

  // Consequential write batch MUST have verified human approval
  if (isWriteBatch && !approvalVerified) {
    await recordUsageTelemetry(store, env, {
      type: "composio_write_approval",
      dotId,
      surface,
      detail: normalizedTools.map((t) => t.tool_slug).join(",")
    });
    return {
      ok: true,
      status: 202,
      pausedForApproval: true,
      writeExecuted: false,
      decision: "ask",
      proposedActions: normalizedTools,
      message: "Action modifies external state and is paused awaiting your approval."
    };
  }

  // Idempotency guard for write executions
  const idemHash = idempotencyKey
    ? await sha256HexAsync(`${userId}:${idempotencyKey}:${JSON.stringify(normalizedTools)}`)
    : null;
  if (idemHash && store.composioIdempotencyMap.has(idemHash)) {
    return {
      ...store.composioIdempotencyMap.get(idemHash),
      idempotentReplay: true
    };
  }

  const userRec = await loadUserComposioRecord(userId, store, env);
  const wfSession = sessionId || userRec.workflowSessionId || undefined;

  await recordUsageTelemetry(store, env, {
    type: "composio_mcp_call",
    dotId,
    surface,
    detail: normalizedTools.map((t) => t.tool_slug).join(",")
  });

  const execRes = await callComposioHostedMcp({
    userId,
    toolName: "COMPOSIO_MULTI_EXECUTE_TOOL",
    toolArguments: {
      tools: normalizedTools,
      sync_response_to_workbench: true,
      ...(thought ? { thought: String(thought).slice(0, 300) } : {}),
      ...(wfSession ? { session_id: wfSession } : {})
    },
    accessToken: userRec.accessToken,
    mcpSessionId: userRec.mcpSessionId,
    env,
    store
  });

  if (!execRes.ok) return execRes;

  const rawResults = execRes.structured?.data || execRes.structured || { text: execRes.text };
  const sanitizedResults = sanitizePayloadDeep(rawResults, { redactPii: false, redactClientIds: true }).sanitized;
  const outcome = {
    ok: true,
    status: 200,
    dryRun: false,
    writeExecuted: isWriteBatch,
    decision,
    sessionId: wfSession || null,
    results: sanitizedResults,
    provenance: {
      dotId,
      toolkits,
      toolSlugs: normalizedTools.map((t) => t.tool_slug),
      idempotencyKey: idempotencyKey || null,
      executedAt: new Date().toISOString()
    }
  };

  if (idemHash) {
    store.composioIdempotencyMap.set(idemHash, outcome);
  }
  return outcome;
}

export async function getUserComposioSummary(userId, store, env = {}) {
  if (!userId) {
    return {
      authenticated: false,
      mcpEndpoint: COMPOSIO_HOSTED_MCP_URL,
      connectedToolkits: [],
      suggestedToolkits: COMPOSIO_SUGGESTED_TOOLKITS
    };
  }
  const rec = await loadUserComposioRecord(userId, store, env);
  return {
    authenticated: true,
    userId,
    mcpEndpoint: COMPOSIO_HOSTED_MCP_URL,
    signedIn: Boolean(rec.signedIn || rec.connectedToolkits.length > 0 || env?.COMPOSIO_API_KEY),
    workflowSessionId: rec.workflowSessionId,
    connectedToolkits: rec.connectedToolkits,
    suggestedToolkits: COMPOSIO_SUGGESTED_TOOLKITS,
    updatedAt: rec.updatedAt
  };
}

export async function signCompositeOAuthState(payload, secret) {
  const b64 = b64uEncodeJson(payload);
  const sig = await hmacSignB64u(b64, secret);
  return `${b64}.${sig}`;
}

export async function verifyCompositeOAuthState(tokenStr, secret) {
  const [b64, sig] = String(tokenStr || "").split(".");
  if (!b64 || !sig) return null;
  if (!(await hmacVerifyB64u(b64, sig, secret))) return null;
  try {
    return JSON.parse(new TextDecoder().decode(b64uDecodeBytes(b64)));
  } catch {
    return null;
  }
}
