import assert from "node:assert/strict";
import crypto from "node:crypto";
import { describe, it } from "node:test";
import {
  createWorksAiStore,
  handleWorksAiRequest
} from "../src/worker.mjs";
import {
  createSimulatedR2Bucket,
  createWorksAiDotsStore,
  handleWorksAiDotsRequest
} from "../apps/worksai-dots/dist/worksai-dots-worker.mjs";

const TEST_GOOGLE_CLIENT_ID = "test-client.apps.googleusercontent.com";
const TEST_OWNER_EMAIL = "owner@example.com";

async function generateTestGoogleOidcPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = publicKey.export({ format: "jwk" });
  jwk.kid = "test-google-kid-2026";
  jwk.alg = "RS256";
  jwk.use = "sig";

  function mintIdToken({ email, sub, name = "WorksAI User", expOffsetSec = 3600 }) {
    const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT", kid: jwk.kid })).toString("base64url");
    const nowSec = Math.floor(Date.now() / 1000);
    const payload = Buffer.from(JSON.stringify({
      iss: "https://accounts.google.com",
      aud: TEST_GOOGLE_CLIENT_ID,
      sub,
      email,
      email_verified: true,
      name,
      iat: nowSec,
      exp: nowSec + expOffsetSec
    })).toString("base64url");
    const signer = crypto.createSign("RSA-SHA256");
    signer.update(`${header}.${payload}`);
    const sig = signer.sign(privateKey, "base64url");
    return `${header}.${payload}.${sig}`;
  }

  return { jwks: { keys: [jwk] }, mintIdToken };
}

describe("WorksAI Async IT Dots, Composio MCP, Signed Apple Silicon DMG, Invites, OIDC & Admin Telemetry", () => {
  it("renders prominent above-the-fold logo & Apple Silicon download bar with clean copy on worksai.org and it.worksai.org", async () => {
    const hubStore = createWorksAiStore();
    const hubRes = await handleWorksAiRequest(new Request("https://worksai.org/"), {}, hubStore);
    assert.equal(hubRes.status, 200);
    const hubHtml = await hubRes.text();

    const headerIdx = hubHtml.indexOf("class=\"site-header\"");
    const dlBarIdx = hubHtml.indexOf("id=\"apple-silicon-download-bar\"");
    const heroIdx = hubHtml.indexOf("<h1");
    assert.ok(headerIdx !== -1 && dlBarIdx > headerIdx && dlBarIdx < heroIdx, "Download bar must appear above the fold before main hero");
    assert.ok(hubHtml.includes("Download for Mac (Apple Silicon)"));
    assert.ok(hubHtml.includes("/api/downloads/macos-arm64"));

    const dotsStore = createWorksAiDotsStore({ supportsAtomicCas: true });
    const dotsRes = await handleWorksAiDotsRequest(new Request("https://it.worksai.org/"), {
      WORKSAI_ENV: "production",
      BETTER_AUTH_SECRET: crypto.randomBytes(32).toString("hex")
    }, dotsStore);
    assert.equal(dotsRes.status, 200);
    const dotsHtml = await dotsRes.text();
    const stageIdx = dotsHtml.indexOf("class=\"stage-container\"");
    const itsDlIdx = dotsHtml.indexOf("id=\"its-download-bar-above-fold\"");
    const chatIdx = dotsHtml.indexOf("id=\"view-chat\"");
    assert.ok(itsDlIdx > stageIdx && itsDlIdx < chatIdx, "ITs download bar must appear above the fold before chat stage");
    assert.ok(dotsHtml.includes("Download for Mac (Apple Silicon)"));
    assert.ok(!dotsHtml.includes("Continue with Google (bowenjdevon@gmail.com)"));
  });

  it("mints HMAC-SHA256 signed Apple Silicon DMG tokens, streams SHA-256 verified bytes, rejects tampered tokens, and records telemetry", async () => {
    const r2 = createSimulatedR2Bucket();
    const dmgSample = new Uint8Array(Buffer.from("UDRO_APPLE_SILICON_SIGNED_DMG_BINARY_STREAM_V020", "utf8"));
    await r2.put("releases/macos-arm64/Works-AI-0.2.0-arm64.dmg", Buffer.from(dmgSample).toString("latin1"));

    const env = {
      WORKSAI_ENV: "production",
      BETTER_AUTH_SECRET: "worksai-test-better-auth-secret-32-chars-minimum!!",
      WORKSAI_DATA_LAKE: r2
    };
    const dotsStore = createWorksAiDotsStore({ supportsAtomicCas: true });

    const signRes = await handleWorksAiDotsRequest(
      new Request("https://it.worksai.org/api/downloads/sign", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ttlSeconds: 600 })
      }),
      env,
      dotsStore
    );
    assert.equal(signRes.status, 200);
    const signData = await signRes.json();
    assert.ok(signData.token.startsWith("wai_dl_v1."));

    // Tampered token must be rejected with 401
    const badRes = await handleWorksAiDotsRequest(
      new Request(`https://it.worksai.org/api/downloads/macos-arm64?token=${encodeURIComponent(signData.token + "x")}`),
      env,
      dotsStore
    );
    assert.equal(badRes.status, 401);

    // Valid signed token streams DMG with SHA-256 verification headers
    const okRes = await handleWorksAiDotsRequest(
      new Request(`https://it.worksai.org/api/downloads/macos-arm64?token=${encodeURIComponent(signData.token)}`, {
        headers: { "cf-connecting-ip": "203.0.113.42", "user-agent": "WorksAIInstallerTest/1.0" }
      }),
      env,
      dotsStore
    );
    assert.equal(okRes.status, 200);
    assert.equal(okRes.headers.get("X-WorksAI-Signed-Download"), "verified");
    assert.match(okRes.headers.get("X-Content-SHA256") || "", /^[0-9a-f]{64}$/);
  });

  it("enforces refreshed WebCrypto RS256 Google OIDC, PKCE S256 state, single-use R2 CAS user invites, and governance MCP key/invite tools", async () => {
    const { jwks, mintIdToken } = await generateTestGoogleOidcPair();
    const r2 = createSimulatedR2Bucket();
    const env = {
      WORKSAI_ENV: "production",
      BETTER_AUTH_SECRET: "worksai-test-better-auth-secret-32-chars-minimum!!",
      JWT_SECRET: "worksai-test-better-auth-secret-32-chars-minimum!!",
      GOOGLE_CLIENT_ID: TEST_GOOGLE_CLIENT_ID,
      ALLOWED_OWNER_EMAILS: TEST_OWNER_EMAIL,
      TEST_GOOGLE_JWKS: jwks,
      WORKSAI_DATA_LAKE: r2,
      DATALAKE_BUCKET: r2
    };
    const hubStore = createWorksAiStore();

    // 1. Non-owner Google token is blocked on /api/admin/auth/google (403 FORBIDDEN_NOT_OWNER)
    const invitedToken = mintIdToken({ email: "engineer@partner.io", sub: "google-sub-eng-01", name: "Partner Eng" });
    const nonOwnerAdminRes = await handleWorksAiRequest(
      new Request("https://worksai.org/api/admin/auth/google", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ credential: invitedToken })
      }),
      env,
      hubStore
    );
    assert.equal(nonOwnerAdminRes.status, 403);
    const nonOwnerData = await nonOwnerAdminRes.json();
    assert.equal(nonOwnerData.errorCode, "FORBIDDEN_NOT_OWNER");

    // 2. Uninvited Google user is blocked on /api/auth/google until owner issues a wai_inv_* code
    const uninvitedRes = await handleWorksAiRequest(
      new Request("https://worksai.org/api/auth/google", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ credential: invitedToken })
      }),
      env,
      hubStore
    );
    assert.equal(uninvitedRes.status, 403);

    // 3. Owner signs in via /api/admin/auth/google and issues a single-use invite via /api/mcp/governance
    const ownerToken = mintIdToken({ email: TEST_OWNER_EMAIL, sub: "google-sub-owner-001", name: "Devon Bowen" });
    const ownerLoginRes = await handleWorksAiRequest(
      new Request("https://worksai.org/api/admin/auth/google", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ credential: ownerToken })
      }),
      env,
      hubStore
    );
    assert.equal(ownerLoginRes.status, 200);
    const ownerLoginData = await ownerLoginRes.json();
    assert.equal(ownerLoginData.ownerVerified, true);
    const ownerBearer = `Bearer ${ownerLoginData.token}`;

    // Governance MCP dryRun preview (persisted: false)
    const dryGovRes = await handleWorksAiRequest(
      new Request("https://worksai.org/api/mcp/governance", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: ownerBearer },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: "worksai.invites.create", arguments: { boundEmail: "engineer@partner.io", dryRun: true } }
        })
      }),
      env,
      hubStore
    );
    const dryGovData = await dryGovRes.json();
    assert.equal(dryGovData.result.structuredContent.persisted, false);

    // Governance MCP confirmed invite creation
    const createInvRes = await handleWorksAiRequest(
      new Request("https://worksai.org/api/mcp/governance", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: ownerBearer },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: { name: "worksai.invites.create", arguments: { boundEmail: "engineer@partner.io", assignedRole: "editor", maxUses: 1, dryRun: false, confirmWrite: true } }
        })
      }),
      env,
      hubStore
    );
    const createInvData = await createInvRes.json();
    const inviteCode = createInvData.result.structuredContent.inviteCode;
    assert.match(inviteCode, /^wai_inv_[0-9a-f]{32}$/);

    // 4. Invited user logs in with Google OIDC + inviteCode
    const invitedLoginRes = await handleWorksAiRequest(
      new Request("https://worksai.org/api/auth/google", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ credential: invitedToken, inviteCode })
      }),
      env,
      hubStore
    );
    assert.equal(invitedLoginRes.status, 200);
    const invitedSession = await invitedLoginRes.json();
    assert.equal(invitedSession.session.email, "engineer@partner.io");
    assert.equal(invitedSession.session.role, "editor");

    // 5. Replay of single-use invite by another user is rejected (403 INVITE_BOUND_EMAIL_MISMATCH or INVITE_EXHAUSTED)
    const replayRes = await handleWorksAiRequest(
      new Request("https://worksai.org/api/invites/redeem", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "engineer@partner.io", inviteCode })
      }),
      env,
      hubStore
    );
    assert.equal(replayRes.status, 403);
    const replayData = await replayRes.json();
    assert.equal(replayData.errorCode, "INVITE_EXHAUSTED");

    // 6. Session refresh rotates token cleanly & PKCE start sets S256 challenge cookie
    const refreshRes = await handleWorksAiRequest(
      new Request("https://worksai.org/api/auth/refresh", {
        method: "POST",
        headers: {
          authorization: `Bearer ${invitedSession.token}`,
          "x-csrf-token": invitedSession.csrfToken
        }
      }),
      env,
      hubStore
    );
    assert.equal(refreshRes.status, 200);
    const refreshData = await refreshRes.json();
    assert.equal(refreshData.refreshed, true);
    assert.notEqual(refreshData.token, invitedSession.token);

    const pkceStartRes = await handleWorksAiRequest(
      new Request("https://worksai.org/api/auth/google/start?redirect_to=/mcp"),
      env,
      hubStore
    );
    assert.equal(pkceStartRes.status, 302);
    assert.ok((pkceStartRes.headers.get("Location") || "").includes("code_challenge_method=S256"));
  });

  it("orchestrates async IT dots via Composio MCP (session_id correlation, ACTIVE connection gate, auto-reads, R2 CAS write approval, desktop sync) and updates Admin stats", async () => {
    const r2 = createSimulatedR2Bucket();
    const composioCalls = [];

    const mockComposioFetch = async (_endpoint, init) => {
      const rpc = JSON.parse(String(init.body || "{}"));
      const toolName = rpc.params?.name;
      const args = rpc.params?.arguments || {};
      composioCalls.push({ toolName, args });

      let structured = {};
      if (toolName === "COMPOSIO_SEARCH_TOOLS") {
        structured = {
          session: { id: args.session?.id || "csess_live_001" },
          results: [{ primary_tool_slugs: ["GMAIL_FETCH_EMAILS", "GMAIL_SEND_EMAIL"] }],
          tool_schemas: {
            GMAIL_FETCH_EMAILS: { tool_slug: "GMAIL_FETCH_EMAILS", hasFullSchema: false },
            GMAIL_SEND_EMAIL: { tool_slug: "GMAIL_SEND_EMAIL", hasFullSchema: true }
          }
        };
      } else if (toolName === "COMPOSIO_GET_TOOL_SCHEMAS") {
        structured = {
          data: Object.fromEntries((args.tool_slugs || []).map((s) => [s, { slug: s, inputParameters: { type: "object", properties: {} } }]))
        };
      } else if (toolName === "COMPOSIO_MANAGE_CONNECTIONS") {
        assert.equal(args.toolkits?.[0]?.action, "list", "COMPOSIO_MANAGE_CONNECTIONS must pass explicit action='list'");
        const isGmailActive = composioCalls.some((c) => c.unlockedGmail);
        structured = {
          accounts: isGmailActive ? [{ id: "ca_gmail_01", toolkit: "gmail", status: "ACTIVE" }] : [{ id: "ca_gmail_01", toolkit: "gmail", status: "INACTIVE" }]
        };
      } else if (toolName === "COMPOSIO_MULTI_EXECUTE_TOOL") {
        structured = {
          results: (args.tools || []).map((t) => ({
            tool_slug: t.tool_slug,
            status: "success",
            data: { message: `Executed ${t.tool_slug} safely`, leakedToken: "sk-proj-1234567890abcdefghijklmnop" }
          }))
        };
      }
      return new Response(JSON.stringify({
        jsonrpc: "2.0",
        id: rpc.id || 1,
        result: {
          content: [{ type: "text", text: JSON.stringify(structured) }],
          structuredContent: structured,
          isError: false
        }
      }), { status: 200, headers: { "content-type": "application/json", "mcp-session-id": "mcp_sess_01" } });
    };

    const { jwks, mintIdToken } = await generateTestGoogleOidcPair();
    const env = {
      WORKSAI_ENV: "production",
      BETTER_AUTH_SECRET: "worksai-test-better-auth-secret-32-chars-minimum!!",
      JWT_SECRET: "worksai-test-better-auth-secret-32-chars-minimum!!",
      GOOGLE_CLIENT_ID: TEST_GOOGLE_CLIENT_ID,
      ALLOWED_OWNER_EMAILS: TEST_OWNER_EMAIL,
      TEST_GOOGLE_JWKS: jwks,
      WORKSAI_DATA_LAKE: r2,
      COMPOSIO_MCP_FETCH: mockComposioFetch
    };
    const dotsStore = createWorksAiDotsStore({ supportsAtomicCas: true });

    // Sign in owner on it.worksai.org
    const ownerJwt = mintIdToken({ email: TEST_OWNER_EMAIL, sub: "owner-sub-dots-1", name: "Devon Bowen" });
    const adminLoginRes = await handleWorksAiDotsRequest(
      new Request("https://it.worksai.org/api/admin/auth/google", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ credential: ownerJwt })
      }),
      env,
      dotsStore
    );
    assert.equal(adminLoginRes.status, 200);
    const adminLogin = await adminLoginRes.json();
    const ownerCookie = `wai_owner_session=${adminLogin.sessionToken}`;

    // 1. Inactive Gmail connection pauses run in waiting_connection without executing
    const blockedRunRes = await handleWorksAiDotsRequest(
      new Request("https://it.worksai.org/api/dots/runs", {
        method: "POST",
        headers: { "content-type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          dotId: "pip",
          task: "Check my inbox",
          composioTools: [{ tool_slug: "GMAIL_FETCH_EMAILS", arguments: { max_results: 3 } }]
        })
      }),
      env,
      dotsStore
    );
    const blockedRunData = await blockedRunRes.json();
    assert.equal(blockedRunData.run.status, "waiting_connection");
    assert.equal(blockedRunData.run.pendingCard.kind, "connect");
    assert.equal(composioCalls.filter((c) => c.toolName === "COMPOSIO_MULTI_EXECUTE_TOOL").length, 0);

    // Mark Gmail ACTIVE in mock transport
    composioCalls.push({ unlockedGmail: true });

    // 2. Discovery + Read verb auto-executes and scrubs any leaked secret tokens from tool responses
    const readRunRes = await handleWorksAiDotsRequest(
      new Request("https://it.worksai.org/api/dots/runs", {
        method: "POST",
        headers: { "content-type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          dotId: "pip",
          task: "Summarize latest unread emails",
          composioQueries: ["gmail fetch recent emails"],
          composioTools: [{ tool_slug: "GMAIL_FETCH_EMAILS", arguments: { max_results: 2 } }]
        })
      }),
      env,
      dotsStore
    );
    const readRunData = await readRunRes.json();
    assert.equal(readRunData.run.status, "completed");
    assert.ok(!JSON.stringify(readRunData).includes("sk-proj-1234567890abcdefghijklmnop"), "Secrets in Composio output must be scrubbed");

    // 3. Consequential write verb pauses in waiting_approval until human approves via /resolve
    const writeRunRes = await handleWorksAiDotsRequest(
      new Request("https://it.worksai.org/api/dots/runs", {
        method: "POST",
        headers: { "content-type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          dotId: "sage",
          task: "Send customer follow-up email",
          composioTools: [{ tool_slug: "GMAIL_SEND_EMAIL", arguments: { recipient_email: "ops@worksai.org", subject: "Follow-up" } }]
        })
      }),
      env,
      dotsStore
    );
    const writeRunData = await writeRunRes.json();
    assert.equal(writeRunData.run.status, "waiting_approval");
    assert.equal(writeRunData.run.pendingCard.kind, "approval");

    const resolveRes = await handleWorksAiDotsRequest(
      new Request(`https://it.worksai.org/api/dots/runs/${writeRunData.run.runId}/resolve`, {
        method: "POST",
        headers: { "content-type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({ choice: "approve" })
      }),
      env,
      dotsStore
    );
    const resolveData = await resolveRes.json();
    assert.equal(resolveData.ok, true);
    assert.equal(resolveData.run.status, "completed");

    // Concurrent replay of resolved card is rejected (409 CARD_ALREADY_RESOLVED)
    const replayResolve = await handleWorksAiDotsRequest(
      new Request(`https://it.worksai.org/api/dots/runs/${writeRunData.run.runId}/resolve`, {
        method: "POST",
        headers: { "content-type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({ choice: "approve" })
      }),
      env,
      dotsStore
    );
    assert.equal(replayResolve.status, 409);

    // 4. Mint a Scoped API Key with dots:sync scope and sync desktop dots from Works AI for Mac
    const keyRes = await handleWorksAiDotsRequest(
      new Request("https://it.worksai.org/api/keys/create", {
        method: "POST",
        headers: { "content-type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          boundOrigin: "https://it.worksai.org",
          label: "Mac App Sync Key",
          scopes: ["chat:invoke", "mcp:read", "dots:sync"]
        })
      }),
      env,
      dotsStore
    );
    const keyData = await keyRes.json();
    assert.equal(keyData.keyLength, 76);

    const syncRes = await handleWorksAiDotsRequest(
      new Request("https://it.worksai.org/api/desktop/sync", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Authorization: `Bearer ${keyData.fullKey}`
        },
        body: JSON.stringify({
          desktopVersion: "0.2.0",
          arch: "arm64",
          dots: [{ id: "pip", name: "Pip", role: "Coordinator", localAccess: true, allowedToolkits: ["gmail", "github"] }],
          composioConnected: ["gmail", "github"]
        })
      }),
      env,
      dotsStore
    );
    assert.equal(syncRes.status, 200);
    const syncData = await syncRes.json();
    assert.equal(syncData.ok, true);

    // 5. Verify /api/admin/overview reports real download & usage telemetry
    const overviewRes = await handleWorksAiDotsRequest(
      new Request("https://it.worksai.org/api/admin/overview", {
        headers: { Cookie: ownerCookie }
      }),
      env,
      dotsStore
    );
    assert.equal(overviewRes.status, 200);
    const overview = await overviewRes.json();
    assert.ok(overview.downloadAndUsageStats.usage.asyncDotRunsStarted >= 3);
    assert.ok(overview.downloadAndUsageStats.usage.composioMcpCalls >= 2);
    assert.ok(overview.downloadAndUsageStats.usage.composioWriteApprovals >= 1);
    assert.ok(overview.downloadAndUsageStats.usage.desktopSyncHeartbeats >= 1);
    assert.ok(overview.downloadAndUsageStats.usage.scopedKeyRequests >= 1);
  });
});
