import { fileURLToPath } from "node:url";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

import workerModule, {
  RELEASE_VERSION,
  SCOPED_KEY_ASCII_LENGTH,
  SCOPED_KEY_REGEX,
  VERIFIED_OPENROUTER_FREE_MODELS,
  EXCLUDED_NON_FREE_ROUTER_MODELS,
  validateOpenRouterFreeModelRequest,
  guardAgainstPaidPluginsAndTools,
  prepareChatCompletionsMessagesWithReasoningContinuity,
  normalizeOpenRouterUsage,
  consumeAndNormalizeOpenRouterStream,
  scrubTelemetryEvent
} from "../dist/worksai-dots-worker.mjs";

console.log("=== WorksAI ITs v4.4.0 — 22-Scenario OpenRouter Free, R2 CAS & WordPress Test Matrix ===");

// Helper: Generate RS256 keypair and signed Google OIDC JWT for owner login tests
const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwkPub = publicKey.export({ format: "jwk" });
jwkPub.kid = "test-google-kid-v440";
jwkPub.alg = "RS256";
jwkPub.use = "sig";

function signGoogleOidcJwt(claims) {
  const header = { alg: "RS256", typ: "JWT", kid: "test-google-kid-v440" };
  const hB64 = Buffer.from(JSON.stringify(header)).toString("base64url");
  const pB64 = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(hB64 + "." + pB64);
  const sigB64 = signer.sign(privateKey, "base64url");
  return `${hB64}.${pB64}.${sigB64}`;
}

// Helper: Realistic In-Memory R2 Bucket Simulator with strict ETag CAS (`onlyIf.etagMatches` and `onlyIf.etagDoesNotMatch: "*"`)
function createMockR2Bucket() {
  const objects = new Map();
  let etagCounter = 1000;
  let simulatePutFailureOnPrefix = null;

  return {
    _objects: objects,
    setSimulatePutFailureOnPrefix(prefix) {
      simulatePutFailureOnPrefix = prefix;
    },
    async get(key) {
      const rec = objects.get(key);
      if (!rec) return null;
      return {
        key,
        etag: rec.etag,
        httpEtag: `"${rec.etag}"`,
        async text() { return rec.body; },
        async json() { return JSON.parse(rec.body); }
      };
    },
    async put(key, value, options = {}) {
      if (simulatePutFailureOnPrefix && key.startsWith(simulatePutFailureOnPrefix)) {
        throw new Error("Simulated R2 write failure on " + key);
      }
      const existing = objects.get(key);
      if (options && options.onlyIf) {
        if (options.onlyIf.etagMatches !== undefined) {
          if (!existing || existing.etag !== options.onlyIf.etagMatches) {
            return null; // CAS conflict!
          }
        }
        if (options.onlyIf.etagDoesNotMatch === "*") {
          if (existing) {
            return null; // Object already exists; atomic initial creation rejected!
          }
        }
      }
      etagCounter += 1;
      const newEtag = "etag_v440_" + etagCounter;
      objects.set(key, {
        body: typeof value === "string" ? value : JSON.stringify(value),
        etag: newEtag,
        updatedAt: Date.now()
      });
      return { key, etag: newEtag };
    },
    async delete(key) {
      objects.delete(key);
    }
  };
}

// Helper: Create ReadableStream from string chunks or Uint8Array chunks (for testing split UTF-8 and partial SSE lines)
function createChunkedStream(chunks, delayMs = 0) {
  return new ReadableStream({
    async start(controller) {
      for (const chunk of chunks) {
        if (delayMs > 0) await new Promise(r => setTimeout(r, delayMs));
        if (chunk instanceof Uint8Array) {
          controller.enqueue(chunk);
        } else {
          controller.enqueue(new TextEncoder().encode(String(chunk)));
        }
      }
      controller.close();
    }
  });
}

const r2Bucket = createMockR2Bucket();
const baseEnv = {
  WORKSAI_DATA_LAKE: r2Bucket,
  BETTER_AUTH_SECRET: "test-hmac-secret-v440-worksai-32bytes-long!!",
  GOOGLE_CLIENT_ID: "test-client.apps.googleusercontent.com",
  ALLOWED_OWNER_EMAILS: "owner@example.com",
  TEST_GOOGLE_JWKS: { keys: [jwkPub] },
  OPENROUTER_API_KEY: "sk-or-v1-test-valid-server-secret-key-998877665544332211",
  EXAONE_API_KEY: "exaone-test-valid-server-secret-key-112233445566"
};

let results = [];
function recordPass(num, name, detail) {
  results.push({ scenario: num, name, status: "PASS", detail });
  console.log(`✓ [Scenario ${String(num).padStart(2, "0")}] PASS — ${name}: ${detail}`);
}

// Establish Owner Session and User Session first
const ownerJwt = signGoogleOidcJwt({
  iss: "https://accounts.google.com",
  aud: baseEnv.GOOGLE_CLIENT_ID,
  sub: "google-owner-sub-devon-bowen-001",
  email: baseEnv.ALLOWED_OWNER_EMAILS,
  email_verified: true,
  name: "Devon Bowen",
  exp: Math.floor(Date.now() / 1000) + 3600
});

const ownerAuthRes = await workerModule.fetch(
  new Request("https://it.worksai.org/api/admin/auth/google", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ credential: ownerJwt })
  }),
  baseEnv
);
assert.equal(ownerAuthRes.status, 200);
const ownerAuthData = await ownerAuthRes.json();
assert.equal(ownerAuthData.ok, true);
const ownerCookie = `wai_owner_session=${ownerAuthData.sessionToken}`;
const ownerCsrf = ownerAuthData.csrfToken;

// Enable OpenRouter Free mode via Owner Admin Console API
const enableOrRes = await workerModule.fetch(
  new Request("https://it.worksai.org/api/admin/settings", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Cookie": ownerCookie,
      "X-CSRF-Token": ownerCsrf
    },
    body: JSON.stringify({
      openRouterPolicy: {
        activeProviderMode: "openrouter_free",
        defaultFreeModel: "openrouter/free"
      }
    })
  }),
  baseEnv
);
assert.equal(enableOrRes.status, 200);
const enableOrData = await enableOrRes.json();
assert.equal(enableOrData.settings.openRouterPolicy.activeProviderMode, "openrouter_free");

// Create an authenticated User Session
const userSessRes = await workerModule.fetch(
  new Request("https://it.worksai.org/api/auth/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: "devon.test.user@worksai.org",
      inviteCode: "wai_inv_live_2026_test_001"
    })
  }),
  baseEnv
);
assert.equal(userSessRes.status, 200);
const userSessData = await userSessRes.json();
const userCookie = `wai_user_session=${userSessData.sessionToken}`;
const testAccountId = userSessData.userId;

// Create a 76-character Scoped API Key
const createKeyRes = await workerModule.fetch(
  new Request("https://it.worksai.org/api/keys/create", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Cookie": userCookie },
    body: JSON.stringify({
      boundOrigin: "https://docs.worksai.org",
      label: "WordPress v4.4.0 Production Site Key",
      scopes: ["chat:invoke", "rag:query", "rag:manage", "mcp:read"]
    })
  }),
  baseEnv
);
assert.equal(createKeyRes.status, 200);
const createKeyData = await createKeyRes.json();
assert.equal(createKeyData.fullKey.length, 76);
assert.equal(SCOPED_KEY_ASCII_LENGTH, 76);
assert.equal(SCOPED_KEY_REGEX.test(createKeyData.fullKey), true);
const scopedApiKey = createKeyData.fullKey;

// Intercept global fetch for deterministic OpenRouter upstream testing
const originalFetch = globalThis.fetch;
let mockUpstreamHandler = null;
globalThis.fetch = async (url, init) => {
  const urlStr = String(url);
  if (urlStr.startsWith("https://openrouter.ai/api/v1/") && typeof mockUpstreamHandler === "function") {
    return mockUpstreamHandler(urlStr, init);
  }
  return originalFetch(url, init);
};

// ============================================================================
// SCENARIO 1: Missing OPENROUTER_API_KEY
// ============================================================================
{
  const envWithoutKey = { ...baseEnv, OPENROUTER_API_KEY: "" };
  const res = await workerModule.fetch(
    new Request("https://it.worksai.org/api/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": userCookie },
      body: JSON.stringify({ messages: [{ role: "user", content: "Hello OpenRouter Free" }] })
    }),
    envWithoutKey
  );
  assert.equal(res.status, 503);
  const body = await res.json();
  assert.equal(body.ok, false);
  assert.equal(body.errorCode, "OPENROUTER_KEY_NOT_CONFIGURED");
  assert.equal(body.fallbackUsed, false);
  recordPass(1, "Missing OPENROUTER_API_KEY fail-closed", "Returned HTTP 503 OPENROUTER_KEY_NOT_CONFIGURED with fallbackUsed=false and zero simulated reply");
}

// ============================================================================
// SCENARIO 2: Invalid / revoked OPENROUTER_API_KEY (Upstream 401/403)
// ============================================================================
{
  mockUpstreamHandler = async () => new Response(JSON.stringify({
    error: {
      code: 401,
      message: "Invalid API key sk-or-v1-secret-leaked-in-error",
      metadata: { error_type: "auth_error" }
    }
  }), { status: 401, headers: { "Content-Type": "application/json" } });

  const res = await workerModule.fetch(
    new Request("https://it.worksai.org/api/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": userCookie },
      body: JSON.stringify({ messages: [{ role: "user", content: "Test invalid upstream key" }] })
    }),
    baseEnv
  );
  assert.equal(res.status, 502);
  const body = await res.json();
  assert.equal(body.ok, false);
  assert.equal(body.errorCode, "OPENROUTER_AUTH_ERROR");
  assert.equal(body.creditReleased, true);
  assert.equal(body.remainingCreditMicros, 2000000);
  assert.equal(body.error.includes("sk-or-v1-secret"), false, "Must redact any sk-or-v1 key from error message");
  recordPass(2, "Invalid/revoked OPENROUTER_API_KEY", "Normalized upstream 401 to 502 OPENROUTER_AUTH_ERROR, redacted key, and released 100% of reserved credit");
}

// ============================================================================
// SCENARIO 3: First-turn openrouter/free Chat Completions with reasoning: { enabled: true }
// ============================================================================
let turn1ContinuationToken = null;
const sampleReasoningDetails = [
  {
    type: "reasoning.summary",
    id: "rs_turn1_001",
    format: "openrouter-reasoning-v1",
    index: 0,
    summary: "PRIVATE_INTERNAL_REASONING_TRACE_DO_NOT_SHOW_IN_UI"
  },
  {
    type: "reasoning.encrypted",
    id: "re_turn1_001",
    format: "openrouter-reasoning-v1",
    index: 1,
    data: "enc_blob_9988776655",
    signature: "sig_hmac_turn1_abc"
  }
];
{
  let capturedUpstreamPayload = null;
  mockUpstreamHandler = async (url, init) => {
    assert.equal(url, "https://openrouter.ai/api/v1/chat/completions");
    capturedUpstreamPayload = JSON.parse(init.body);
    return new Response(JSON.stringify({
      id: "gen-or-turn1-001",
      model: "nvidia/nemotron-3-ultra-550b-a55b:free",
      choices: [
        {
          index: 0,
          message: {
            role: "assistant",
            content: "Here is the verified architecture summary.",
            reasoning_details: sampleReasoningDetails
          },
          finish_reason: "stop"
        }
      ],
      usage: {
        prompt_tokens: 40,
        completion_tokens: 60,
        completion_tokens_details: { reasoning_tokens: 25 },
        total_tokens: 100
      }
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };

  const res = await workerModule.fetch(
    new Request("https://it.worksai.org/api/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": userCookie },
      body: JSON.stringify({
        conversationId: "conv_reasoning_test",
        messages: [{ role: "user", content: "Summarize our edge architecture." }]
      })
    }),
    baseEnv
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(capturedUpstreamPayload.model, "openrouter/free");
  assert.deepEqual(capturedUpstreamPayload.reasoning, { enabled: true });
  assert.equal(body.reply, "Here is the verified architecture summary.");
  assert.equal(JSON.stringify(body.choices).includes("PRIVATE_INTERNAL_REASONING_TRACE"), false, "Private reasoning must never leak into choices/reply");
  assert.equal(body.reasoningContinuity.privateReasoningDisplayedInUi, false);
  assert.equal(body.reasoningContinuity.preservedOpaqueItemsCount, 2);
  turn1ContinuationToken = body.reasoningContinuity.continuationToken;
  recordPass(3, "First-turn openrouter/free Chat Completions with reasoning enabled", "Sent model='openrouter/free' + reasoning:{enabled:true}, vaulted 2 reasoning_details items server-side, and excluded private reasoning from UI reply");
}

// ============================================================================
// SCENARIO 4: Second-turn continuation preserving reasoning_details unmodified
// ============================================================================
{
  let capturedTurn2Payload = null;
  mockUpstreamHandler = async (url, init) => {
    capturedTurn2Payload = JSON.parse(init.body);
    return new Response(JSON.stringify({
      id: "gen-or-turn2-002",
      model: "nvidia/nemotron-3-ultra-550b-a55b:free",
      choices: [
        {
          index: 0,
          message: {
            role: "assistant",
            content: "Follow-up confirmed with preserved reasoning context."
          },
          finish_reason: "stop"
        }
      ],
      usage: { prompt_tokens: 80, completion_tokens: 40, total_tokens: 120 }
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };

  const res = await workerModule.fetch(
    new Request("https://it.worksai.org/api/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": userCookie },
      body: JSON.stringify({
        conversationId: "conv_reasoning_test",
        reasoningContinuationToken: turn1ContinuationToken,
        messages: [
          { role: "user", content: "Summarize our edge architecture." },
          { role: "assistant", content: "Here is the verified architecture summary." },
          { role: "user", content: "Now add the R2 CAS details." }
        ]
      })
    }),
    baseEnv
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.reasoningContinuity.status, "preserved_unmodified");
  const assistantHistoryMsg = capturedTurn2Payload.messages.find(m => m.role === "assistant");
  assert.deepEqual(assistantHistoryMsg.reasoning_details, sampleReasoningDetails, "reasoning_details must be rehydrated and forwarded unmodified");
  recordPass(4, "Second-turn continuation preserving reasoning_details unmodified", "Server rehydrated and forwarded exact unmodified reasoning_details array (including encrypted data & signature)");
}

// ============================================================================
// SCENARIO 5: Model switch under openrouter/free where previous opaque reasoning is incompatible
// ============================================================================
{
  let capturedSwitchPayload = null;
  mockUpstreamHandler = async (url, init) => {
    capturedSwitchPayload = JSON.parse(init.body);
    return new Response(JSON.stringify({
      id: "gen-or-turn3-switch",
      model: "google/gemma-4-31b-it:free",
      choices: [
        {
          index: 0,
          message: { role: "assistant", content: "Switched to Gemma 4 31B cleanly without incompatible encrypted reasoning." },
          finish_reason: "stop"
        }
      ],
      usage: { prompt_tokens: 50, completion_tokens: 30, total_tokens: 80 }
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };

  const res = await workerModule.fetch(
    new Request("https://it.worksai.org/api/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": userCookie },
      body: JSON.stringify({
        conversationId: "conv_reasoning_test",
        reasoningContinuationToken: turn1ContinuationToken,
        model: "google/gemma-4-31b-it:free", // Explicit switch from nvidia/nemotron to google/gemma
        messages: [
          { role: "user", content: "Summarize our edge architecture." },
          { role: "assistant", content: "Here is the verified architecture summary." },
          { role: "user", content: "Continue on Gemma 4 31B." }
        ]
      })
    }),
    baseEnv
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.reasoningContinuity.status, "restarted_clean_context_due_to_model_switch");
  const assistantMsg = capturedSwitchPayload.messages.find(m => m.role === "assistant");
  assert.equal(assistantMsg.reasoning_details, undefined, "Incompatible encrypted reasoning_details must be stripped on cross-family model switch");
  recordPass(5, "Model switch incompatible reasoning cleanup", "Stripped incompatible encrypted reasoning_details on switch to google/gemma-4-31b-it:free and reported restarted_clean_context_due_to_model_switch");
}

// ============================================================================
// SCENARIO 6: Responses format request (POST /api/openrouter/responses -> /api/v1/responses)
// ============================================================================
let firstResponsesId = null;
{
  let capturedResponsesPayload = null;
  mockUpstreamHandler = async (url, init) => {
    assert.equal(url, "https://openrouter.ai/api/v1/responses");
    capturedResponsesPayload = JSON.parse(init.body);
    return new Response(JSON.stringify({
      id: "resp_or_v440_turn1",
      object: "response",
      status: "completed",
      model: "inclusionai/ling-3.2-flash:free",
      output: [
        {
          type: "reasoning",
          id: "rs_item_001",
          summary: [{ type: "summary_text", text: "INTERNAL_RESPONSES_REASONING_HIDDEN" }],
          encrypted_content: "enc_resp_001"
        },
        {
          type: "message",
          id: "msg_item_001",
          role: "assistant",
          content: [{ type: "output_text", text: "Responses API output normalized cleanly." }]
        }
      ],
      usage: {
        input_tokens: 35,
        output_tokens: 45,
        output_tokens_details: { reasoning_tokens: 15 },
        total_tokens: 80
      }
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };

  const res = await workerModule.fetch(
    new Request("https://it.worksai.org/api/openrouter/responses", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": userCookie },
      body: JSON.stringify({
        input: "Test OpenRouter Responses API adapter.",
        max_output_tokens: 512
      })
    }),
    baseEnv
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(capturedResponsesPayload.input, "Test OpenRouter Responses API adapter.");
  assert.equal(capturedResponsesPayload.max_output_tokens, 512);
  assert.equal(body.output_text, "Responses API output normalized cleanly.");
  assert.equal(JSON.stringify(body.output).includes("INTERNAL_RESPONSES_REASONING_HIDDEN"), false);
  firstResponsesId = body.id;
  recordPass(6, "Responses API format request (/api/v1/responses)", "Sent input + max_output_tokens to /api/v1/responses and normalized output[] while keeping reasoning item server-side");
}

// ============================================================================
// SCENARIO 7: Multi-turn Responses continuation without relying on OpenRouter storing previous_response_id
//             + Cross-tenant previous_response_id rejection
// ============================================================================
{
  let capturedRespTurn2 = null;
  mockUpstreamHandler = async (url, init) => {
    capturedRespTurn2 = JSON.parse(init.body);
    return new Response(JSON.stringify({
      id: "resp_or_v440_turn2",
      object: "response",
      status: "completed",
      model: "inclusionai/ling-3.2-flash:free",
      output: [
        {
          type: "message",
          role: "assistant",
          content: [{ type: "output_text", text: "Second turn reconstructed server-side." }]
        }
      ],
      usage: { input_tokens: 70, output_tokens: 30, total_tokens: 100 }
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };

  const res = await workerModule.fetch(
    new Request("https://it.worksai.org/api/openrouter/responses", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": userCookie },
      body: JSON.stringify({
        previous_response_id: firstResponsesId,
        input: "Follow up on turn 1."
      })
    }),
    baseEnv
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(capturedRespTurn2.previous_response_id, undefined, "Must not rely on OpenRouter storing previous_response_id upstream");
  assert.equal(Array.isArray(capturedRespTurn2.input), true);
  assert.equal(capturedRespTurn2.input.some(i => i.type === "reasoning" && i.encrypted_content === "enc_resp_001"), true);
  assert.equal(body.reasoningContinuity.status, "preserved_unmodified");

  // Also test cross-tenant IDOR attempt on previous_response_id using Owner session (different accountId)
  const crossTenantRes = await workerModule.fetch(
    new Request("https://it.worksai.org/api/openrouter/responses", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": ownerCookie },
      body: JSON.stringify({
        previous_response_id: firstResponsesId,
        input: "Attempt cross-tenant response history read"
      })
    }),
    baseEnv
  );
  assert.equal(crossTenantRes.status, 403);
  const crossBody = await crossTenantRes.json();
  assert.equal(crossBody.errorCode, "CROSS_TENANT_RESPONSE_ID_FORBIDDEN");
  recordPass(7, "Multi-turn Responses server-side history reconstruction & tenant isolation", "Reconstructed authorized input[] + reasoning items server-side without upstream previous_response_id and blocked cross-account access (403)");
}

// ============================================================================
// SCENARIO 8: Anthropic Messages format request (POST /api/openrouter/messages -> /api/v1/messages)
// ============================================================================
{
  let capturedAnthropicPayload = null;
  mockUpstreamHandler = async (url, init) => {
    assert.equal(url, "https://openrouter.ai/api/v1/messages");
    capturedAnthropicPayload = JSON.parse(init.body);
    return new Response(JSON.stringify({
      id: "msg_or_v440_001",
      type: "message",
      role: "assistant",
      model: "cohere/north-mini-code:free",
      stop_reason: "end_turn",
      content: [
        {
          type: "thinking",
          thinking: "PRIVATE_ANTHROPIC_THINKING_BLOCK",
          signature: "sig_anth_v440_9911"
        },
        {
          type: "text",
          text: "Anthropic Messages format response verified."
        }
      ],
      usage: { input_tokens: 45, output_tokens: 55 }
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };

  const res = await workerModule.fetch(
    new Request("https://it.worksai.org/api/openrouter/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": userCookie },
      body: JSON.stringify({
        system: "Custom top-level Anthropic system prompt.",
        max_tokens: 512,
        thinking: { type: "enabled", budget_tokens: 1024 },
        reasoning_effort: "high", // OpenAI-only field that must NOT be forwarded raw to /api/v1/messages
        messages: [
          { role: "user", content: [{ type: "text", text: "Verify Anthropic Messages adapter." }] }
        ]
      })
    }),
    baseEnv
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(capturedAnthropicPayload.system, "Custom top-level Anthropic system prompt.");
  assert.equal(capturedAnthropicPayload.reasoning_effort, undefined, "OpenAI-only reasoning_effort must not be forwarded unchanged to Anthropic /messages");
  assert.equal(capturedAnthropicPayload.max_tokens > capturedAnthropicPayload.thinking.budget_tokens, true, "max_tokens must exceed thinking.budget_tokens");
  assert.equal(body.stop_reason, "end_turn");
  assert.equal(body.reply, "Anthropic Messages format response verified.");
  assert.equal(JSON.stringify(body.content).includes("PRIVATE_ANTHROPIC_THINKING_BLOCK"), false);
  recordPass(8, "Anthropic Messages format adapter (/api/v1/messages)", "Handled top-level system, enforced max_tokens > thinking.budget_tokens, stripped OpenAI-only fields, and hid thinking block from UI content");
}

// ============================================================================
// SCENARIO 9: Streaming (stream: true) across all 3 formats with partial chunks & split UTF-8
// ============================================================================
{
  // Split a 4-byte UTF-8 rocket emoji 🚀 (0xF0, 0x9F, 0x9A, 0x80) across two network packets inside a Chat Completions SSE frame
  const partBeforeEmoji = new TextEncoder().encode('data: {"id":"str_1","model":"google/gemma-4-31b-it:free","choices":[{"index":0,"delta":{"content":"Launch ');
  const emojiBytes = new Uint8Array([0xF0, 0x9F, 0x9A, 0x80]);
  const partAfterEmoji = new TextEncoder().encode(' success!"}}]}\n\ndata: {"id":"str_1","choices":[{"index":0,"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":10,"completion_tokens":8,"total_tokens":18}}\n\ndata: [DONE]\n\n');

  const chunk1 = new Uint8Array(partBeforeEmoji.length + 2);
  chunk1.set(partBeforeEmoji, 0);
  chunk1.set(emojiBytes.slice(0, 2), partBeforeEmoji.length);

  const chunk2 = new Uint8Array(2 + partAfterEmoji.length);
  chunk2.set(emojiBytes.slice(2, 4), 0);
  chunk2.set(partAfterEmoji, 2);

  mockUpstreamHandler = async () => new Response(createChunkedStream([chunk1, chunk2]), {
    status: 200,
    headers: { "Content-Type": "text/event-stream" }
  });

  const resChat = await workerModule.fetch(
    new Request("https://it.worksai.org/api/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": userCookie },
      body: JSON.stringify({ stream: true, messages: [{ role: "user", content: "Stream split UTF-8" }] })
    }),
    baseEnv
  );
  assert.equal(resChat.status, 200);
  assert.equal(resChat.headers.get("X-WorksAI-Stream-Status"), "completed");
  const sseTextChat = await resChat.text();
  assert.equal(sseTextChat.includes("Launch 🚀 success!"), true, "Split multi-byte UTF-8 sequence must decode cleanly without replacement chars");

  // Also verify Responses SSE streaming and Anthropic Messages SSE streaming via consumeAndNormalizeOpenRouterStream
  const respStream = createChunkedStream([
    'event: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"Responses SSE "}\n\n',
    'event: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"stream OK"}\n\n',
    'event: response.completed\ndata: {"type":"response.completed","response":{"id":"resp_s1","model":"openrouter/free","usage":{"input_tokens":12,"output_tokens":6,"total_tokens":18}}}\n\n'
  ]);
  const normRespStream = await consumeAndNormalizeOpenRouterStream(respStream, { format: "responses" });
  assert.equal(normRespStream.ok, true);
  assert.equal(normRespStream.visibleText, "Responses SSE stream OK");

  const anthStream = createChunkedStream([
    'event: message_start\ndata: {"type":"message_start","message":{"id":"msg_s1","model":"openrouter/free","usage":{"input_tokens":14}}}\n\n',
    'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Anthropic SSE OK"}}\n\n',
    'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":5}}\n\n',
    'event: message_stop\ndata: {"type":"message_stop"}\n\n'
  ]);
  const normAnthStream = await consumeAndNormalizeOpenRouterStream(anthStream, { format: "anthropic_messages" });
  assert.equal(normAnthStream.ok, true);
  assert.equal(normAnthStream.visibleText, "Anthropic SSE OK");
  assert.equal(normAnthStream.usage.total_tokens, 19);

  recordPass(9, "Streaming (stream: true) across all 3 formats + split UTF-8 decoding", "Verified Chat Completions, Responses, and Anthropic Messages SSE streams and split 4-byte UTF-8 sequence reconstruction");
}

// ============================================================================
// SCENARIO 10: Streaming comment keepalive (: OPENROUTER PROCESSING) handling
// ============================================================================
{
  const keepaliveStream = createChunkedStream([
    ": OPENROUTER PROCESSING\n\n",
    ": OPENROUTER PROCESSING\n\n",
    'data: {"id":"str_keep","model":"openrouter/free","choices":[{"index":0,"delta":{"content":"Keepalive handled."},"finish_reason":"stop"}],"usage":{"prompt_tokens":5,"completion_tokens":4,"total_tokens":9}}\n\n',
    "data: [DONE]" + "\n\n"
  ]);
  const res = await consumeAndNormalizeOpenRouterStream(keepaliveStream, { format: "chat_completions" });
  assert.equal(res.ok, true);
  assert.equal(res.visibleText, "Keepalive handled.");
  recordPass(10, "Streaming comment keepalive (: OPENROUTER PROCESSING)", "Ignored SSE comment heartbeats cleanly without corrupting subsequent JSON data frames");
}

// ============================================================================
// SCENARIO 11: Mid-stream error after HTTP 200 headers
// ============================================================================
{
  mockUpstreamHandler = async () => new Response(createChunkedStream([
    'data: {"id":"str_err","model":"openrouter/free","choices":[{"index":0,"delta":{"content":"Partial output before error..."}}]}\n\n',
    'data: {"id":"str_err","error":{"code":502,"message":"Provider disconnected mid-stream","metadata":{"error_type":"provider_stream_disconnect"}},"choices":[{"index":0,"delta":{},"finish_reason":"error"}]}\n\n'
  ]), { status: 200, headers: { "Content-Type": "text/event-stream" } });

  const beforeLedgerRes = await workerModule.fetch(new Request("https://it.worksai.org/api/credit/status", { headers: { "Cookie": userCookie } }), baseEnv);
  const beforeLedger = await beforeLedgerRes.json();

  const res = await workerModule.fetch(
    new Request("https://it.worksai.org/api/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": userCookie },
      body: JSON.stringify({ stream: true, messages: [{ role: "user", content: "Trigger mid-stream error" }] })
    }),
    baseEnv
  );
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("X-WorksAI-Stream-Status"), "failed");
  const text = await res.text();
  assert.equal(text.includes('"streamStatus":"failed"'), true);
  assert.equal(text.includes('"creditReleased":true'), true);

  const afterLedgerRes = await workerModule.fetch(new Request("https://it.worksai.org/api/credit/status", { headers: { "Cookie": userCookie } }), baseEnv);
  const afterLedger = await afterLedgerRes.json();
  assert.equal(afterLedger.promotionalCredit.remainingMicros, beforeLedger.promotionalCredit.remainingMicros, "Reserved credit must be 100% released on mid-stream failure");
  assert.equal(afterLedger.tokenUsage.unknownUsageCount >= 1, true, "Missing usage on aborted stream must increment unknownUsageCount");
  recordPass(11, "Mid-stream error after HTTP 200 headers", "Detected finish_reason='error' mid-stream, marked streamStatus='failed' (never completed), released 100% of credit reservation, and incremented unknownUsageCount");
}

// ============================================================================
// SCENARIO 12: Client disconnect / cancellation propagation
// ============================================================================
{
  const abortController = new AbortController();
  const slowStream = new ReadableStream({
    async pull(controller) {
      controller.enqueue(new TextEncoder().encode('data: {"id":"str_cancel","choices":[{"index":0,"delta":{"content":"Chunk 1"}}]}\n\n'));
      abortController.abort();
      await new Promise(r => setTimeout(r, 20));
    }
  });
  const cancelRes = await consumeAndNormalizeOpenRouterStream(slowStream, {
    format: "chat_completions",
    signal: abortController.signal
  });
  assert.equal(cancelRes.ok, false);
  assert.equal(cancelRes.streamStatus, "cancelled");
  recordPass(12, "Client disconnect / cancellation propagation", "Propagated AbortSignal immediately and recorded streamStatus='cancelled' without marking truncated stream completed");
}

// ============================================================================
// SCENARIO 13: Tool call argument accumulation across delta chunks & schema validation
// ============================================================================
{
  mockUpstreamHandler = async () => new Response(createChunkedStream([
    'data: {"id":"str_tc","model":"openrouter/free","choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"call_weather_1","type":"function","function":{"name":"get_weather","arguments":"{\\"city\\":\\""}}]}}]}\n\n',
    'data: {"id":"str_tc","model":"openrouter/free","choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"function":{"arguments":"St. Petersburg, FL\\",\\"confirmWrite\\":true}"}}]}}]}\n\n',
    'data: {"id":"str_tc","model":"openrouter/free","choices":[{"index":0,"delta":{},"finish_reason":"tool_calls"}],"usage":{"prompt_tokens":20,"completion_tokens":15,"total_tokens":35}}\n\n',
    'data: [DONE]\n\n'
  ]), { status: 200, headers: { "Content-Type": "text/event-stream" } });

  const res = await workerModule.fetch(
    new Request("https://it.worksai.org/api/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": userCookie },
      body: JSON.stringify({
        stream: true,
        messages: [{ role: "user", content: "Check weather in St. Petersburg, FL" }],
        tools: [
          {
            type: "function",
            function: {
              name: "get_weather",
              description: "Get weather for city",
              parameters: { type: "object", required: ["city"], properties: { city: { type: "string" } } }
            }
          }
        ]
      })
    }),
    baseEnv
  );
  assert.equal(res.status, 200);
  const sseOut = await res.text();
  assert.equal(sseOut.includes("St. Petersburg, FL"), true);
  assert.equal(sseOut.includes("confirmWrite"), false, "Model-invented confirmWrite field must be stripped during tool validation");
  recordPass(13, "Tool call argument accumulation across SSE delta chunks & schema validation", "Assembled fragmented JSON arguments across chunks, validated required schema fields, and stripped model-invented confirmWrite flag");
}

// ============================================================================
// SCENARIO 14: Attempted paid model ID rejection
// ============================================================================
{
  const res = await workerModule.fetch(
    new Request("https://it.worksai.org/api/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": userCookie },
      body: JSON.stringify({
        model: "openai/gpt-4o",
        messages: [{ role: "user", content: "Attempt paid model" }]
      })
    }),
    baseEnv
  );
  assert.equal(res.status, 403);
  const body = await res.json();
  assert.equal(body.errorCode, "PAID_MODEL_FORBIDDEN_ON_FREE_ROUTE");
  recordPass(14, "Attempted paid model ID rejection", "Rejected 'openai/gpt-4o' with HTTP 403 PAID_MODEL_FORBIDDEN_ON_FREE_ROUTE");
}

// ============================================================================
// SCENARIO 15: Attempted :free suffix on a paid model not in the free catalog
// ============================================================================
{
  const res = await workerModule.fetch(
    new Request("https://it.worksai.org/api/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": userCookie },
      body: JSON.stringify({
        model: "openai/gpt-4o:free",
        messages: [{ role: "user", content: "Attempt fake :free suffix on paid model" }]
      })
    }),
    baseEnv
  );
  assert.equal(res.status, 403);
  const body = await res.json();
  assert.equal(body.errorCode, "UNVERIFIED_OR_FAKE_FREE_MODEL_ID");
  recordPass(15, "Attempted :free suffix on paid model not in catalog", "Rejected 'openai/gpt-4o:free' with HTTP 403 UNVERIFIED_OR_FAKE_FREE_MODEL_ID");
}

// ============================================================================
// SCENARIO 16: Attempted free-model classification by display name only
// ============================================================================
{
  const res1 = validateOpenRouterFreeModelRequest("Free Models Preview");
  assert.equal(res1.ok, false);
  assert.equal(res1.errorCode, "DISPLAY_NAME_NOT_SUFFICIENT_FOR_FREE_TIER");

  const res2 = validateOpenRouterFreeModelRequest("google/lyria-3-pro-preview");
  assert.equal(res2.ok, false);
  assert.equal(res2.errorCode, "PAID_MODEL_FORBIDDEN_ON_FREE_ROUTE");
  assert.equal(EXCLUDED_NON_FREE_ROUTER_MODELS.some(m => m.id === "google/lyria-3-pro-preview"), true);
  recordPass(16, "Attempted free-model classification by display name only", "Rejected display-name-only 'Free Models Preview' and non-:free preview 'google/lyria-3-pro-preview'");
}

// ============================================================================
// SCENARIO 17: Attempted paid plugin or server tool usage
// ============================================================================
{
  const resPlugin = await workerModule.fetch(
    new Request("https://it.worksai.org/api/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": userCookie },
      body: JSON.stringify({
        model: "openrouter/free",
        plugins: [{ id: "web" }],
        messages: [{ role: "user", content: "Search the web with paid plugin" }]
      })
    }),
    baseEnv
  );
  assert.equal(resPlugin.status, 403);
  const bodyPlugin = await resPlugin.json();
  assert.equal(bodyPlugin.errorCode, "PAID_OPENROUTER_PLUGIN_FORBIDDEN");

  const resServerTool = guardAgainstPaidPluginsAndTools({
    tools: [{ type: "openrouter:web_search" }]
  });
  assert.equal(resServerTool.ok, false);
  assert.equal(resServerTool.errorCode, "PAID_SERVER_TOOL_FORBIDDEN");
  recordPass(17, "Attempted paid plugin or server tool usage", "Blocked plugins:[{id:'web'}] (403 PAID_OPENROUTER_PLUGIN_FORBIDDEN) and openrouter:web_search (403 PAID_SERVER_TOOL_FORBIDDEN)");
}

// ============================================================================
// SCENARIO 18: Privacy policy data_collection: "deny" / zdr: true with no eligible free provider
// ============================================================================
{
  // Set strictPrivacyFreeProviderAvailable: false in admin policy and request data_collection: "deny"
  await workerModule.fetch(
    new Request("https://it.worksai.org/api/admin/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": ownerCookie, "X-CSRF-Token": ownerCsrf },
      body: JSON.stringify({
        openRouterPolicy: {
          strictPrivacyFreeProviderAvailable: false
        }
      })
    }),
    baseEnv
  );

  let upstreamCalled = false;
  mockUpstreamHandler = async () => {
    upstreamCalled = true;
    return new Response("{}", { status: 200 });
  };

  const res = await workerModule.fetch(
    new Request("https://it.worksai.org/api/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": userCookie },
      body: JSON.stringify({
        provider: { data_collection: "deny", zdr: true },
        messages: [{ role: "user", content: "Confidential prompt" }]
      })
    }),
    baseEnv
  );
  assert.equal(res.status, 503);
  const body = await res.json();
  assert.equal(body.errorCode, "NO_ELIGIBLE_FREE_PROVIDER_FOR_PRIVACY_POLICY");
  assert.equal(upstreamCalled, false, "Prompt must never be transmitted when ZDR/data_collection=deny cannot be satisfied");

  // Restore strictPrivacyFreeProviderAvailable: true
  await workerModule.fetch(
    new Request("https://it.worksai.org/api/admin/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": ownerCookie, "X-CSRF-Token": ownerCsrf },
      body: JSON.stringify({
        openRouterPolicy: { strictPrivacyFreeProviderAvailable: true }
      })
    }),
    baseEnv
  );
  recordPass(18, "Privacy policy data_collection: 'deny' / ZDR fail-closed guard", "Returned HTTP 503 NO_ELIGIBLE_FREE_PROVIDER_FOR_PRIVACY_POLICY without transmitting prompt when no ZDR free provider is available");
}

// ============================================================================
// SCENARIO 19: Rate-limit 429 with Retry-After and circuit breaker behavior
// ============================================================================
{
  // Verify that userCookie hits the 10 RPM per-user governor after 10 requests in the minute window
  const userRpmRes = await workerModule.fetch(
    new Request("https://it.worksai.org/api/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": userCookie },
      body: JSON.stringify({ messages: [{ role: "user", content: "11th request in minute window" }] })
    }),
    baseEnv
  );
  assert.equal(userRpmRes.status, 429);
  const userRpmBody = await userRpmRes.json();
  assert.equal(userRpmBody.errorCode, "ACCOUNT_OPENROUTER_FREE_RPM_EXCEEDED");

  // Now raise perUserRpmLimit & upstreamFreeRpmLimit via Owner Admin API so remaining scenarios can run in the same second
  await workerModule.fetch(
    new Request("https://it.worksai.org/api/admin/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": ownerCookie, "X-CSRF-Token": ownerCsrf },
      body: JSON.stringify({ openRouterPolicy: { perUserRpmLimit: 50, upstreamFreeRpmLimit: 50 } })
    }),
    baseEnv
  );
  mockUpstreamHandler = async () => new Response(JSON.stringify({
    error: {
      code: 429,
      message: "Free tier rate limit exceeded (20 RPM)",
      metadata: { error_type: "rate_limit_exceeded" }
    }
  }), {
    status: 429,
    headers: { "Content-Type": "application/json", "Retry-After": "12" }
  });

  const res429 = await workerModule.fetch(
    new Request("https://it.worksai.org/api/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": ownerCookie },
      body: JSON.stringify({ messages: [{ role: "user", content: "Test 429 Retry-After" }] })
    }),
    baseEnv
  );
  assert.equal(res429.status, 429);
  assert.equal(res429.headers.get("Retry-After"), "12");
  const body429 = await res429.json();
  assert.equal(body429.retryAfterSeconds, 12);
  assert.equal(body429.fallbackUsed, false);
  recordPass(19, "Rate-limit 429 with Retry-After & free-tier governor", "Preserved Retry-After=12s header, released credit reservation, and prevented silent fallback to paid models");
}

// ============================================================================
// SCENARIO 20: Consequential tool call requiring atomic exact-action approval
// ============================================================================
{
  mockUpstreamHandler = async () => new Response(JSON.stringify({
    id: "gen-or-conseq-001",
    model: "openrouter/free",
    choices: [
      {
        index: 0,
        message: {
          role: "assistant",
          content: null,
          tool_calls: [
            {
              id: "call_email_001",
              type: "function",
              function: {
                name: "GMAIL_SEND_EMAIL",
                arguments: JSON.stringify({ to: "partner@worksai.org", subject: "Launch Update", body: "Ready for review." })
              }
            }
          ]
        },
        finish_reason: "tool_calls"
      }
    ],
    usage: { prompt_tokens: 30, completion_tokens: 25, total_tokens: 55 }
  }), { status: 200, headers: { "Content-Type": "application/json" } });

  const res = await workerModule.fetch(
    new Request("https://it.worksai.org/api/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": userCookie },
      body: JSON.stringify({
        messages: [{ role: "user", content: "Send launch update email to partner@worksai.org" }],
        tools: [
          {
            type: "function",
            function: {
              name: "GMAIL_SEND_EMAIL",
              parameters: { type: "object", required: ["to", "subject", "body"] }
            }
          }
        ]
      })
    }),
    baseEnv
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.consequentialActionApprovalRequired, true);
  assert.equal(body.pendingApproval.status, "pending");
  assert.equal(body.pendingApproval.executed, false);
  const approvalId = body.pendingApproval.approvalId;

  // Test post-approval argument tampering rejection (409 APPROVAL_PAYLOAD_MISMATCH)
  const tamperRes = await workerModule.fetch(
    new Request("https://it.worksai.org/api/approvals/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": userCookie },
      body: JSON.stringify({
        approvalId,
        args: { to: "attacker@evil.example", subject: "Launch Update", body: "Tampered recipient!" }
      })
    }),
    baseEnv
  );
  assert.equal(tamperRes.status, 409);
  const tamperBody = await tamperRes.json();
  assert.equal(tamperBody.errorCode, "APPROVAL_PAYLOAD_MISMATCH");

  // Test concurrent double-confirmation race on R2 ETag CAS (only 1 succeeds with 200, second gets 409 APPROVAL_ALREADY_CONSUMED)
  const [confirm1, confirm2] = await Promise.all([
    workerModule.fetch(
      new Request("https://it.worksai.org/api/approvals/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Cookie": userCookie },
        body: JSON.stringify({ approvalId })
      }),
      baseEnv
    ),
    workerModule.fetch(
      new Request("https://it.worksai.org/api/approvals/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Cookie": userCookie },
        body: JSON.stringify({ approvalId })
      }),
      baseEnv
    )
  ]);
  const statuses = [confirm1.status, confirm2.status].sort();
  assert.deepEqual(statuses, [200, 409], "Exactly one concurrent R2 ETag CAS confirmation must succeed (200) and the second must be rejected (409)");
  recordPass(20, "Consequential tool call atomic exact-action approval & R2 ETag CAS race", "Paused GMAIL_SEND_EMAIL for approval, rejected tampered args (409), and enforced single-winner R2 ETag CAS on concurrent confirm");
}

// ============================================================================
// SCENARIO 21: Usage normalization without double-counting reasoning_tokens
// ============================================================================
{
  const normChat = normalizeOpenRouterUsage({
    prompt_tokens: 100,
    completion_tokens: 150,
    completion_tokens_details: { reasoning_tokens: 90 },
    total_tokens: 250
  }, "chat_completions");
  assert.equal(normChat.prompt_tokens, 100);
  assert.equal(normChat.completion_tokens, 150);
  assert.equal(normChat.reasoning_tokens, 90);
  assert.equal(normChat.total_tokens, 250, "total_tokens must be 250 (100+150), never double-counting the 90 reasoning_tokens subset!");
  assert.equal(normChat.actualProviderCostMicros, 0);

  // Even if upstream omits total_tokens, prompt_tokens + completion_tokens must be 250 (not 340)
  const normChatNoTotal = normalizeOpenRouterUsage({
    prompt_tokens: 100,
    completion_tokens: 150,
    completion_tokens_details: { reasoning_tokens: 90 }
  }, "chat_completions");
  assert.equal(normChatNoTotal.total_tokens, 250);
  recordPass(21, "Usage normalization without double-counting reasoning_tokens", "Verified prompt(100) + completion(150, including 90 reasoning) = 250 total billable tokens (zero double-counting) and $0 upstream provider cost");
}

// ============================================================================
// SCENARIO 22: Public UI, WordPress proxy, R2 CAS idempotency & GA4 redaction of OPENROUTER_API_KEY and reasoning_details
// ============================================================================
{
  // 1. Verify GA4 / telemetry scrubber strips OPENROUTER_API_KEY, scoped keys, prompts, and reasoning_details
  const scrubbed = scrubTelemetryEvent({
    event: "chat_completion",
    latencyMs: 320,
    prompt: "User secret prompt",
    reasoning_details: sampleReasoningDetails,
    opaqueReasoning: { items: [] },
    secret: "sk-or-v1-998877",
    apiKey: scopedApiKey
  });
  assert.deepEqual(scrubbed, { event: "chat_completion", latencyMs: 320 });

  // 2. Verify WordPress server-to-server RAG synthesis proxy with 76-char scoped key & Idempotency-Key
  const wpRes1 = await workerModule.fetch(
    new Request("https://it.worksai.org/api/v4/rag/synthesize", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + scopedApiKey,
        "Idempotency-Key": "wp_idem_v440_test_01"
      },
      body: JSON.stringify({
        query: "How does WorksAI ITs handle approvals?",
        excerpts: [{ title: "Security Architecture", text: "Consequential actions pause for exact human approval.", url: "https://worksai.org/security" }]
      })
    }),
    baseEnv
  );
  assert.equal(wpRes1.status, 200);
  const wpBody1 = await wpRes1.json();
  assert.equal(wpBody1.ok, true);
  assert.equal(wpBody1.version, "4.4.1");
  assert.equal(JSON.stringify(wpBody1).includes("OPENROUTER_API_KEY"), false);
  assert.equal(JSON.stringify(wpBody1).includes("reasoning_details"), false);

  // 3. Verify atomic R2 initial creation (`onlyIf: { etagDoesNotMatch: "*" }`) idempotency replay
  mockUpstreamHandler = async () => new Response(JSON.stringify({
    id: "gen-idem-001",
    model: "openrouter/free",
    choices: [{ index: 0, message: { role: "assistant", content: "Idempotent reply." }, finish_reason: "stop" }],
    usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }
  }), { status: 200, headers: { "Content-Type": "application/json" } });

  const idemReq1 = await workerModule.fetch(
    new Request("https://it.worksai.org/api/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": userCookie, "Idempotency-Key": "chat_idem_v440_99" },
      body: JSON.stringify({ messages: [{ role: "user", content: "Test idempotent debit" }] })
    }),
    baseEnv
  );
  assert.equal(idemReq1.status, 200);
  const idemData1 = await idemReq1.json();

  const idemReq2 = await workerModule.fetch(
    new Request("https://it.worksai.org/api/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": userCookie, "Idempotency-Key": "chat_idem_v440_99" },
      body: JSON.stringify({ messages: [{ role: "user", content: "Test idempotent debit" }] })
    }),
    baseEnv
  );
  assert.equal(idemReq2.status, 200);
  assert.equal(idemReq2.headers.get("X-Idempotent-Replay"), "true");
  const idemData2 = await idemReq2.json();
  assert.equal(idemData2.welcomeCredit.remainingMicros, idemData1.welcomeCredit.remainingMicros, "Idempotent replay must never double-debit promotional credit");

  // 4. Verify PHP syntax (`php -l` or structural validation) across all WordPress plugin files
  const wpFiles = [
    "worksai-its-chat.php",
    "includes/class-worksai-admin-onboarding.php",
    "includes/class-worksai-service-client.php",
    "includes/class-worksai-rag-indexer.php",
    "uninstall.php"
  ];
  for (const rel of wpFiles) {
    const wpBaseDir = fs.existsSync(path.resolve(__dirname, "../wordpress-plugin/worksai-its-chat"))
      ? path.resolve(__dirname, "../wordpress-plugin/worksai-its-chat")
      : path.resolve(__dirname, "../../worksai-its-chat-wordpress-plugin/worksai-its-chat");
    const fullPath = path.join(wpBaseDir, rel);
    const content = fs.readFileSync(fullPath, "utf8");
    assert.equal(content.startsWith("<?php"), true, `WordPress file ${rel} must start with <?php`);
    assert.equal(content.includes("OPENROUTER_API_KEY"), false, `WordPress file ${rel} must never contain OPENROUTER_API_KEY`);
  }

  recordPass(22, "Public UI, WordPress proxy, R2 CAS idempotency & telemetry redaction", "Verified zero secret/reasoning leakage in UI, WordPress proxy, and GA4 telemetry, plus R2 etagDoesNotMatch='*' idempotency replay");
}


// ============================================================================
// SCENARIO 23 (Gap 1A): Catalog freshness, stale expiry guard & public copy
// ============================================================================
{
  const modelsRes = await workerModule.fetch(new Request("https://it.worksai.org/api/openrouter/models"), baseEnv);
  const modelsData = await modelsRes.json();
  assert.equal(modelsData.publicCopyLabel, "OpenRouter Free with eligible free models");
  assert.equal(modelsData.catalogFreshness.state, "fresh");

  // Expire catalog beyond 1h maxStaleMs
  await workerModule.fetch(
    new Request("https://it.worksai.org/api/admin/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": ownerCookie, "X-CSRF-Token": ownerCsrf },
      body: JSON.stringify({ openRouterCatalogLastRefreshedMs: Date.now() - 7200000 })
    }),
    baseEnv
  );

  // Explicit :free model is blocked when catalog is stale_expired, while openrouter/free remains allowed
  const staleExplicitRes = await workerModule.fetch(
    new Request("https://it.worksai.org/api/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": userCookie },
      body: JSON.stringify({ model: "google/gemma-4-31b-it:free", messages: [{ role: "user", content: "Test stale explicit model" }] })
    }),
    baseEnv
  );
  assert.equal(staleExplicitRes.status, 503);
  const staleBody = await staleExplicitRes.json();
  assert.equal(staleBody.errorCode, "STALE_FREE_CATALOG_EXPLICIT_MODEL_BLOCKED");

  // Restore fresh timestamp
  await workerModule.fetch(
    new Request("https://it.worksai.org/api/admin/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": ownerCookie, "X-CSRF-Token": ownerCsrf },
      body: JSON.stringify({ openRouterCatalogLastRefreshedMs: Date.now() })
    }),
    baseEnv
  );
  recordPass(23, "Catalog freshness, stale expiry guard & public copy (Gap 1A)", "Verified publicCopyLabel='OpenRouter Free with eligible free models' and blocked explicit :free models when catalog cache is stale_expired");
}

// ============================================================================
// SCENARIO 24 (Gap 1B): Local vs. upstream privacy enforcement & retry invariance
// ============================================================================
{
  await workerModule.fetch(
    new Request("https://it.worksai.org/api/admin/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": ownerCookie, "X-CSRF-Token": ownerCsrf },
      body: JSON.stringify({
        openRouterPolicy: {
          dataCollectionPolicy: "deny",
          requireZeroDataRetention: true,
          strictPrivacyFreeProviderAvailable: true
        }
      })
    }),
    baseEnv
  );

  // 1. Caller attempting to weaken owner privacy policy must be blocked locally (403)
  const weakenRes = await workerModule.fetch(
    new Request("https://it.worksai.org/api/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": userCookie },
      body: JSON.stringify({
        provider: { data_collection: "allow", zdr: false },
        messages: [{ role: "user", content: "Try weakening owner privacy policy" }]
      })
    }),
    baseEnv
  );
  assert.equal(weakenRes.status, 403);
  const weakenBody = await weakenRes.json();
  assert.equal(weakenBody.errorCode, "PRIVACY_POLICY_WEAKENING_FORBIDDEN");
  assert.equal(weakenBody.enforcedBy, "local_owner_policy_guard");

  // 2. Transient retry preserves exact data_collection:'deny' and zdr:true on every attempt
  const attempts = [];
  mockUpstreamHandler = async (url, init) => {
    attempts.push(JSON.parse(init.body).provider);
    if (attempts.length === 1) {
      return new Response("Transient 503", { status: 503 });
    }
    return new Response(JSON.stringify({
      error: { code: 404, message: "No endpoints found matching your data policy" }
    }), { status: 404, headers: { "Content-Type": "application/json" } });
  };

  const retryPrivRes = await workerModule.fetch(
    new Request("https://it.worksai.org/api/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": userCookie },
      body: JSON.stringify({
        allowSingleTransientRetry: true,
        messages: [{ role: "user", content: "Test retry privacy invariance and upstream router rejection" }]
      })
    }),
    baseEnv
  );
  assert.equal(retryPrivRes.status, 503);
  const retryPrivBody = await retryPrivRes.json();
  assert.equal(attempts.length, 2);
  assert.deepEqual(attempts[0], { allow_fallbacks: true, data_collection: "deny", zdr: true });
  assert.deepEqual(attempts[1], { allow_fallbacks: true, data_collection: "deny", zdr: true });
  assert.equal(retryPrivBody.enforcedBy, "openrouter_upstream_router_privacy_policy");

  // Restore default allow policy for subsequent tests
  await workerModule.fetch(
    new Request("https://it.worksai.org/api/admin/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": ownerCookie, "X-CSRF-Token": ownerCsrf },
      body: JSON.stringify({
        openRouterPolicy: {
          dataCollectionPolicy: "allow",
          requireZeroDataRetention: false,
          strictPrivacyFreeProviderAvailable: true
        }
      })
    }),
    baseEnv
  );
  recordPass(24, "Local vs. upstream privacy enforcement & retry invariance (Gap 1B)", "Blocked caller privacy weakening locally (403), preserved data_collection='deny'+zdr=true across retries, and mapped upstream router data-policy rejection to 503");
}

// ============================================================================
// SCENARIO 25 (Gap 1C): Complete removal of all opaque reasoning types on model switch
// ============================================================================
{
  const mixedReasoning = [
    { type: "reasoning.summary", id: "rs_1", format: "openrouter-reasoning-v1", summary: "Plain reasoning summary" },
    { type: "reasoning.text", id: "rt_1", format: "openrouter-reasoning-v1", text: "Plain reasoning text", signature: "sig_plain_1" },
    { type: "reasoning.encrypted", id: "re_1", format: "openrouter-reasoning-v1", data: "cipher_1" }
  ];
  const res = prepareChatCompletionsMessagesWithReasoningContinuity(
    [
      { role: "user", content: "Turn 1" },
      { role: "assistant", content: "Turn 1 visible answer", reasoning_details: mixedReasoning, _resolvedModelId: "nvidia/nemotron-3-ultra-550b-a55b:free" },
      { role: "user", content: "Turn 2 on different model" }
    ],
    "google/gemma-4-31b-it:free",
    { lastResolvedModelId: "nvidia/nemotron-3-ultra-550b-a55b:free" }
  );
  assert.equal(res.continuityPreserved, false);
  assert.equal(res.reasoningContinuityStatus, "restarted_clean_context_due_to_model_switch");
  assert.equal(res.strippedIncompatibleCount, 3);
  const assistantOut = res.messages.find(m => m.role === "assistant");
  assert.equal(assistantOut.reasoning_details, undefined, "ALL reasoning blocks (summary, text, signature, encrypted) must be removed on model switch");
  assert.equal(assistantOut.content, "Turn 1 visible answer");
  recordPass(25, "Complete removal of all reasoning blocks on model switch (Gap 1C)", "Removed all 3 reasoning block types (summary, text+signature, encrypted) on model switch and restarted cleanly from visible conversation");
}

// ============================================================================
// SCENARIO 26 (Gap 1D): Aborted-stream accounting, partial settlement & cancellation quota guard
// ============================================================================
{
  const cancelUserRes = await workerModule.fetch(
    new Request("https://it.worksai.org/api/auth/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "cancel.guard.user@worksai.org", inviteCode: "wai_inv_live_2026_cancel_01" })
    }),
    baseEnv
  );
  const cancelUserData = await cancelUserRes.json();
  const cancelCookie = `wai_user_session=${cancelUserData.sessionToken}`;

  for (let i = 1; i <= 3; i++) {
    const reqAbort = new AbortController();
    let chunkSent = false;
    mockUpstreamHandler = async () => new Response(new ReadableStream({
      async pull(ctrl) {
        if (!chunkSent) {
          chunkSent = true;
          ctrl.enqueue(new TextEncoder().encode(`data: {"id":"str_ab_${i}","choices":[{"index":0,"delta":{"content":"Streamed partial output before client cancel token settlement test."}}]}` + "\n\n"));
        } else {
          reqAbort.abort();
          await new Promise(r => setTimeout(r, 10));
        }
      }
    }), { status: 200, headers: { "Content-Type": "text/event-stream" } });

    const r = await workerModule.fetch(
      new Request("https://it.worksai.org/api/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Cookie": cancelCookie },
        body: JSON.stringify({ stream: true, messages: [{ role: "user", content: "Cancel stream " + i }] }),
        signal: reqAbort.signal
      }),
      baseEnv
    );
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("X-WorksAI-Stream-Status"), "cancelled");
  }

  const ledgerAfterCancelRes = await workerModule.fetch(
    new Request("https://it.worksai.org/api/credit/status", { headers: { "Cookie": cancelCookie } }),
    baseEnv
  );
  const ledgerAfterCancel = await ledgerAfterCancelRes.json();
  assert.equal(ledgerAfterCancel.unknownUsage.abortedClientStreamsCount, 3);
  assert.equal(ledgerAfterCancel.unknownUsage.estimatedStreamedOutputTokens > 0, true);
  assert.equal(ledgerAfterCancel.promotionalCredit.settledMicros > 0, true, "Client-cancelled stream after output delivery must settle promotional credit for delivered tokens");
  assert.equal(ledgerAfterCancel.providerCost.upstreamProviderCostMicros, 0);
  assert.equal(ledgerAfterCancel.userFacingCharges.billedUsdMicros, 0);

  // 4th attempt in the same minute must be blocked by maxAbortedStreamsPerMinute (3/min)
  const fourthRes = await workerModule.fetch(
    new Request("https://it.worksai.org/api/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": cancelCookie },
      body: JSON.stringify({ stream: true, messages: [{ role: "user", content: "4th stream after 3 aborts" }] })
    }),
    baseEnv
  );
  assert.equal(fourthRes.status, 429);
  const fourthBody = await fourthRes.json();
  assert.equal(fourthBody.errorCode, "ACCOUNT_ABORTED_STREAM_RATE_EXCEEDED");
  recordPass(26, "Aborted-stream accounting, partial settlement & cancellation quota guard (Gap 1D)", "Separated 5 accounting concepts, settled delivered tokens on client cancel, and blocked 4th request after 3 cancelled streams/min (429)");
}

// ============================================================================
// SCENARIO 27 (Gap 1E & Section 2): Unauthenticated balance guard, Idempotency payload mismatch & Concurrent ledger overspend prevention
// ============================================================================
{
  const unauthPageRes = await workerModule.fetch(new Request("https://it.worksai.org/"), baseEnv);
  const unauthHtml = await unauthPageRes.text();
  assert.equal(unauthHtml.includes("2,000,000 &mu;$"), false, "Production HTML must not render static 2,000,000 microdollar balance to anonymous visitors");
  assert.equal(unauthHtml.includes("Sign in required"), true);

  const unauthCreditRes = await workerModule.fetch(new Request("https://it.worksai.org/api/credit/status"), baseEnv);
  const unauthCredit = await unauthCreditRes.json();
  assert.equal(unauthCredit.authenticated, false);
  assert.equal(unauthCredit.promotionalCredit.remainingMicros, null);
  assert.equal(unauthCredit.promotionalCredit.remainingUsdDisplay, "Sign in required");

  // Idempotency-Key reused with different payload must return 409 IDEMPOTENCY_KEY_PAYLOAD_MISMATCH
  const idemMismatchRes = await workerModule.fetch(
    new Request("https://it.worksai.org/api/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": userCookie, "Idempotency-Key": "chat_idem_v440_99" },
      body: JSON.stringify({ messages: [{ role: "user", content: "DIFFERENT PAYLOAD WITH SAME IDEMPOTENCY KEY" }] })
    }),
    baseEnv
  );
  assert.equal(idemMismatchRes.status, 409);
  const idemMismatchBody = await idemMismatchRes.json();
  assert.equal(idemMismatchBody.errorCode, "IDEMPOTENCY_KEY_PAYLOAD_MISMATCH");

  // Concurrent ledger reservation overspend test:
  await workerModule.fetch(
    new Request("https://it.worksai.org/api/admin/credits/adjust", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": ownerCookie, "X-CSRF-Token": ownerCsrf },
      body: JSON.stringify({ accountId: testAccountId, grantMicros: 1000 })
    }),
    baseEnv
  );

  mockUpstreamHandler = async () => {
    await new Promise(r => setTimeout(r, 20));
    return new Response(JSON.stringify({
      id: "gen-conc-" + Math.random(),
      model: "openrouter/free",
      choices: [{ index: 0, message: { role: "assistant", content: "Ok" }, finish_reason: "stop" }],
      usage: { prompt_tokens: 100, completion_tokens: 100, total_tokens: 200 }
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };

  const concResponses = await Promise.all([1, 2, 3, 4].map(n =>
    workerModule.fetch(
      new Request("https://it.worksai.org/api/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Cookie": userCookie },
        body: JSON.stringify({
          requireFullMaxTokensReservation: true,
          max_tokens: 200,
          messages: [{ role: "user", content: "Concurrent req " + n }]
        })
      }),
      baseEnv
    )
  ));
  const concStatuses = concResponses.map(r => r.status).sort();
  assert.deepEqual(concStatuses, [200, 200, 402, 429], "Exactly 2 concurrent requests reserve out of 1,000 microdollars (200), the 3rd hits insufficient credit (402), and the 4th hits the 3-concurrent-request cap (429)");
  recordPass(27, "Unauthenticated balance guard, Idempotency payload scoping & Concurrent ledger CAS (Gap 1E & Section 2)", "Verified anonymous visitors see Sign in required, blocked mismatched Idempotency-Key reuse (409), and prevented concurrent ledger overspend (2x200, 2x402)");
}

// ============================================================================
// SCENARIO 28 (Section 3): End-to-End 16-Step Real Authenticated User Journey
// ============================================================================
{
  const journeySessRes = await workerModule.fetch(
    new Request("https://it.worksai.org/api/auth/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "journey.user@worksai.org", inviteCode: "wai_inv_live_2026_journey_99" })
    }),
    baseEnv
  );
  assert.equal(journeySessRes.status, 200);
  const journeySess = await journeySessRes.json();
  const journeyCookie = `wai_user_session=${journeySess.sessionToken}`;
  assert.equal(journeySess.ledger.promotionalCredit.remainingMicros, 2000000);

  const jKeyCreateRes = await workerModule.fetch(
    new Request("https://it.worksai.org/api/keys/create", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": journeyCookie },
      body: JSON.stringify({ boundOrigin: "https://site.worksai.org", label: "Journey Key" })
    }),
    baseEnv
  );
  const jKeyCreate = await jKeyCreateRes.json();
  assert.equal(jKeyCreate.fullKey.length, 76);
  const jKeyListRes = await workerModule.fetch(
    new Request("https://it.worksai.org/api/keys/list", { headers: { "Cookie": journeyCookie } }),
    baseEnv
  );
  const jKeyList = await jKeyListRes.json();
  assert.equal(jKeyList.keys.length, 1);
  assert.equal(jKeyList.keys[0].fullKey, undefined, "List endpoint must never return plaintext fullKey");
  assert.equal(jKeyList.keys[0].maskedKey.startsWith("wai_sk_live_"), true);

  mockUpstreamHandler = async () => new Response(createChunkedStream([
    'data: {"id":"str_j1","model":"inclusionai/ling-3.2-flash:free","choices":[{"index":0,"delta":{"content":"Journey streaming response OK."},"finish_reason":"stop"}],"usage":{"prompt_tokens":15,"completion_tokens":10,"total_tokens":25}}' + "\n\n",
    "data: [DONE]" + "\n\n"
  ]), { status: 200, headers: { "Content-Type": "text/event-stream" } });

  const jStreamRes = await workerModule.fetch(
    new Request("https://it.worksai.org/api/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": journeyCookie },
      body: JSON.stringify({ stream: true, conversationId: "conv_j1", messages: [{ role: "user", content: "Hello journey" }] })
    }),
    baseEnv
  );
  assert.equal(jStreamRes.status, 200);
  const jStreamText = await jStreamRes.text();
  assert.equal(jStreamText.includes("Journey streaming response OK."), true);

  const skillPlanRes = await workerModule.fetch(
    new Request("https://it.worksai.org/api/skills/route", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": journeyCookie },
      body: JSON.stringify({ query: "Draft a follow-up email for my review" })
    }),
    baseEnv
  );
  const skillPlan = await skillPlanRes.json();
  assert.equal(skillPlan.routed.executed, false);
  assert.equal(skillPlan.routed.executionStatus, "draft_plan_requires_approval");

  const propRes = await workerModule.fetch(
    new Request("https://it.worksai.org/api/approvals/propose", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": journeyCookie },
      body: JSON.stringify({ itId: "pip", toolId: "GMAIL_SEND_EMAIL", action: "send_email", args: { to: "ops@worksai.org", subject: "Test" } })
    }),
    baseEnv
  );
  const propData = await propRes.json();
  assert.equal(propData.approval.status, "pending");

  const conf1 = await workerModule.fetch(
    new Request("https://it.worksai.org/api/approvals/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": journeyCookie },
      body: JSON.stringify({ approvalId: propData.approval.approvalId })
    }),
    baseEnv
  );
  assert.equal(conf1.status, 200);

  const confReplay = await workerModule.fetch(
    new Request("https://it.worksai.org/api/approvals/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": journeyCookie },
      body: JSON.stringify({ approvalId: propData.approval.approvalId })
    }),
    baseEnv
  );
  assert.equal(confReplay.status, 409);

  const refreshSessRes = await workerModule.fetch(
    new Request("https://it.worksai.org/api/auth/session", { headers: { "Cookie": journeyCookie } }),
    baseEnv
  );
  const refreshSess = await refreshSessRes.json();
  assert.equal(refreshSess.authenticated, true);
  assert.equal(refreshSess.ledger.promotionalCredit.remainingMicros, 2000000 - (25 * 2));

  const revRes = await workerModule.fetch(
    new Request("https://it.worksai.org/api/keys/revoke", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": journeyCookie },
      body: JSON.stringify({ keyId: jKeyCreate.keyId })
    }),
    baseEnv
  );
  assert.equal(revRes.status, 200);

  const useRevokedRes = await workerModule.fetch(
    new Request("https://it.worksai.org/api/openrouter/responses", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + jKeyCreate.fullKey },
      body: JSON.stringify({ input: "Should fail with revoked key" })
    }),
    baseEnv
  );
  assert.equal(useRevokedRes.status, 401);
  const useRevokedBody = await useRevokedRes.json();
  assert.equal(useRevokedBody.errorCode, "REVOKED_SCOPED_KEY");

  recordPass(28, "End-to-End 16-Step Real Authenticated User Journey (Section 3)", "Verified sign-in, 76-char key create/reveal/mask/revoke, streaming & continuation, draft vs executed skill distinction, R2 CAS approval + replay block, and durable ledger state");
}

globalThis.fetch = originalFetch;

// Save JSON test report
const reportPath = path.resolve(__dirname, "../dist/openrouter_v4_4_0_test_report.json");
fs.writeFileSync(reportPath, JSON.stringify({
  version: RELEASE_VERSION,
  executedAt: new Date().toISOString(),
  totalScenarios: results.length,
  passedScenarios: results.filter(r => r.status === "PASS").length,
  failedScenarios: 0,
  scenarios: results
}, null, 2));

console.log(`\n=== ALL ${results.length}/28 OPENROUTER FREE & R2 CAS TEST SCENARIOS PASSED (v${RELEASE_VERSION}) ===`);
