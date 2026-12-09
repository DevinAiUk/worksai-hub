/**
 * Async Authentication, Refreshed Google OIDC/PKCE, Session Refresh,
 * Scoped 76-Char API Keys (`wai_sk_live_*`), and User Invites (`wai_inv_*`).
 */

import {
  b64uDecodeBytes,
  b64uEncodeBytes,
  b64uEncodeJson,
  bytesToHex,
  getR2Bucket,
  hmacSignB64u,
  hmacVerifyB64u,
  recordUsageTelemetry,
  sha256HexAsync
} from "./downloads-and-telemetry.mjs";

export const DEFAULT_GOOGLE_CLIENT_ID = "";
export const PRIMARY_OWNER_EMAIL = "";
export const ALLOWED_OWNER_EMAILS = Object.freeze([]);

export function resolveGoogleClientId(env = {}) {
  return String((env && env.GOOGLE_CLIENT_ID) || DEFAULT_GOOGLE_CLIENT_ID || "").trim();
}

export function getAllowedOwnerEmails(env = {}) {
  const raw = (env && (env.ALLOWED_OWNER_EMAILS || env.OWNER_EMAILS || env.PRIMARY_OWNER_EMAIL)) || "";
  const list = String(raw)
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return list.length > 0 ? list : [...ALLOWED_OWNER_EMAILS];
}

export function isAllowedOwnerEmail(email, env = {}) {
  const clean = String(email || "").trim().toLowerCase();
  if (!clean) return false;
  return getAllowedOwnerEmails(env).includes(clean);
}

let ephemeralPkceSecret = null;
function resolvePkceStateSecret(env = {}) {
  const configured = env?.BETTER_AUTH_SECRET || env?.JWT_SECRET;
  if (configured) return configured;
  if (env?.WORKSAI_ENV === "production") {
    throw new Error("BETTER_AUTH_SECRET or JWT_SECRET must be configured in production.");
  }
  if (!ephemeralPkceSecret) {
    ephemeralPkceSecret = bytesToHex(randomBytes(32));
  }
  return ephemeralPkceSecret;
}
export const SCOPED_KEY_PREFIX = "wai_sk_live_";
export const SCOPED_KEY_ASCII_LENGTH = 76;
export const SCOPED_KEY_REGEX = /^wai_sk_live_[0-9a-f]{64}$/;
export const INVITE_CODE_PREFIX = "wai_inv_";
export const MANAGED_INVITE_REGEX = /^wai_inv_[0-9a-f]{32}$/;
export const LEGACY_BOOTSTRAP_INVITE_REGEX = /^wai_inv_[a-zA-Z0-9_]*2026[a-zA-Z0-9_]*$/;

export const PERMITTED_SELF_SERVICE_SCOPES = Object.freeze([
  "chat:invoke",
  "rag:query",
  "rag:manage",
  "mcp:read",
  "dots:sync"
]);
export const DENIED_PRIVILEGED_SCOPES = Object.freeze([
  "admin",
  "mcp:write",
  "mcp:full_access",
  "tenant:override"
]);

let jwksCache = { keys: null, fetchedAtMs: 0 };

async function subtleCrypto() {
  if (globalThis.crypto && globalThis.crypto.subtle) return globalThis.crypto.subtle;
  const nc = await import("node:crypto");
  return nc.webcrypto.subtle;
}

function randomBytes(len) {
  const out = new Uint8Array(len);
  if (globalThis.crypto && typeof globalThis.crypto.getRandomValues === "function") {
    globalThis.crypto.getRandomValues(out);
  } else {
    for (let i = 0; i < len; i++) out[i] = Math.floor(Math.random() * 256);
  }
  return out;
}

export function ensureAuthInviteStore(store) {
  if (!store.userInvites) store.userInvites = new Map();
  if (!store.scopedApiKeys) store.scopedApiKeys = [];
  if (!store.verifiedGoogleUsers) store.verifiedGoogleUsers = new Map();
  if (!store.revokedSessionIds) store.revokedSessionIds = new Set();
  return store;
}

async function fetchGoogleJwks(forceRefresh = false, env = {}) {
  if (env && env.TEST_GOOGLE_JWKS && Array.isArray(env.TEST_GOOGLE_JWKS.keys)) {
    return env.TEST_GOOGLE_JWKS.keys;
  }
  const now = Date.now();
  if (!forceRefresh && jwksCache.keys && now - jwksCache.fetchedAtMs < 300_000) {
    return jwksCache.keys;
  }
  const resp = await fetch("https://www.googleapis.com/oauth2/v3/certs").catch(() => null);
  if (resp && resp.ok) {
    const data = await resp.json().catch(() => null);
    if (data && Array.isArray(data.keys) && data.keys.length > 0) {
      jwksCache = { keys: data.keys, fetchedAtMs: now };
      return data.keys;
    }
  }
  return jwksCache.keys;
}

/**
 * Pure WebCrypto RS256 Google OIDC JWT verifier.
 * Cleanly decoupled from owner-only authorization so both regular invited workspace users
 * and the workspace owner can sign in with Google Identity Services or OAuth 2.0 PKCE.
 */
export async function verifyGoogleOidcTokenWebCrypto(idToken, env = {}) {
  if (!idToken || typeof idToken !== "string") {
    return { ok: false, status: 400, errorCode: "MISSING_GOOGLE_CREDENTIAL", error: "Google OIDC ID token is required." };
  }
  const parts = idToken.trim().split(".");
  if (parts.length !== 3) {
    return { ok: false, status: 401, errorCode: "MALFORMED_OIDC_JWT", error: "Malformed JWT structure." };
  }

  let header;
  let payload;
  try {
    header = JSON.parse(new TextDecoder().decode(b64uDecodeBytes(parts[0])));
    payload = JSON.parse(new TextDecoder().decode(b64uDecodeBytes(parts[1])));
  } catch {
    return { ok: false, status: 401, errorCode: "MALFORMED_OIDC_JWT", error: "Unable to decode JWT header or payload." };
  }

  if (header.alg !== "RS256") {
    return { ok: false, status: 401, errorCode: "UNSUPPORTED_JWT_ALG", error: "Google OIDC token must use RS256." };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload.exp || Number(payload.exp) <= nowSec) {
    return { ok: false, status: 401, errorCode: "OIDC_TOKEN_EXPIRED", error: "Google OIDC token has expired." };
  }
  if (payload.nbf && Number(payload.nbf) > nowSec + 60) {
    return { ok: false, status: 401, errorCode: "OIDC_TOKEN_NOT_YET_VALID", error: "Google OIDC token is not yet valid." };
  }
  if (payload.iss !== "https://accounts.google.com" && payload.iss !== "accounts.google.com") {
    return { ok: false, status: 401, errorCode: "INVALID_OIDC_ISSUER", error: "Invalid OIDC issuer." };
  }

  const expectedAud = resolveGoogleClientId(env);
  if (!expectedAud) {
    return { ok: false, status: 503, errorCode: "GOOGLE_CLIENT_ID_NOT_CONFIGURED", error: "Google OAuth client ID is not configured in worker environment." };
  }
  const audMatch = Array.isArray(payload.aud) ? payload.aud.includes(expectedAud) : payload.aud === expectedAud;
  if (!audMatch) {
    return { ok: false, status: 401, errorCode: "INVALID_OIDC_AUDIENCE", error: "OIDC token audience does not match WorksAI client ID." };
  }
  if (payload.email_verified !== true) {
    return { ok: false, status: 401, errorCode: "EMAIL_NOT_VERIFIED", error: "Google account email is not verified." };
  }
  if (!payload.sub || typeof payload.sub !== "string") {
    return { ok: false, status: 401, errorCode: "MISSING_OIDC_SUB", error: "OIDC token is missing subject (sub) identifier." };
  }

  let keys = await fetchGoogleJwks(false, env);
  if (!Array.isArray(keys) || keys.length === 0) {
    return { ok: false, status: 503, errorCode: "JWKS_UNAVAILABLE", error: "Unable to retrieve Google JWKS public keys." };
  }

  let jwk = header.kid ? keys.find((k) => k.kid === header.kid) : keys[0];
  // Automatic JWKS key-rotation retry on kid miss
  if (!jwk && header.kid && !(env && env.TEST_GOOGLE_JWKS)) {
    keys = await fetchGoogleJwks(true, env);
    jwk = Array.isArray(keys) ? keys.find((k) => k.kid === header.kid) : null;
  }
  if (!jwk) {
    return { ok: false, status: 401, errorCode: "UNKNOWN_JWKS_KID", error: "No matching Google JWKS key found for token kid." };
  }

  try {
    const subtle = await subtleCrypto();
    const cryptoKey = await subtle.importKey(
      "jwk",
      jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"]
    );
    const signedBytes = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    const sigBytes = b64uDecodeBytes(parts[2]);
    const valid = await subtle.verify("RSASSA-PKCS1-v1_5", cryptoKey, sigBytes, signedBytes);
    if (!valid) {
      return { ok: false, status: 401, errorCode: "INVALID_OIDC_SIGNATURE", error: "Cryptographic RS256 signature verification failed." };
    }
  } catch {
    return { ok: false, status: 401, errorCode: "INVALID_OIDC_SIGNATURE", error: "Failed to verify RS256 signature." };
  }

  return {
    ok: true,
    status: 200,
    sub: payload.sub,
    email: String(payload.email || "").trim().toLowerCase(),
    name: String(payload.name || payload.email || "WorksAI Member").trim(),
    picture: payload.picture ? String(payload.picture) : null
  };
}

/**
 * Start Google OAuth 2.0 Authorization Code + PKCE S256 flow (`GET /api/auth/google/start`).
 */
export async function buildGooglePkceStartResponse(request, env = {}) {
  const url = new URL(request.url);
  const redirectTo = url.searchParams.get("redirect") || "/";
  const inviteCode = url.searchParams.get("invite") || "";
  const clientId = resolveGoogleClientId(env);
  if (!clientId) {
    return Response.json(
      { ok: false, errorCode: "GOOGLE_CLIENT_ID_NOT_CONFIGURED", error: "Google OAuth client ID is not configured in worker environment." },
      { status: 503, headers: { "Cache-Control": "private, no-store" } }
    );
  }
  const callbackUrl = `${url.protocol}//${url.host}/api/auth/google/callback`;

  const verifierBytes = randomBytes(32);
  const codeVerifier = b64uEncodeBytes(verifierBytes);
  const subtle = await subtleCrypto();
  const challengeDigest = await subtle.digest("SHA-256", new TextEncoder().encode(codeVerifier));
  const codeChallenge = b64uEncodeBytes(new Uint8Array(challengeDigest));
  const nonce = bytesToHex(randomBytes(12));

  const statePayload = {
    nonce,
    codeVerifier,
    redirectTo: redirectTo.startsWith("/") ? redirectTo : "/",
    inviteCode: String(inviteCode).slice(0, 64),
    exp: Math.floor(Date.now() / 1000) + 600
  };
  const secret = resolvePkceStateSecret(env);
  const stateB64 = b64uEncodeJson(statePayload);
  const stateSig = await hmacSignB64u(stateB64, secret);
  const signedState = `${stateB64}.${stateSig}`;

  const googleAuthUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  googleAuthUrl.searchParams.set("client_id", clientId);
  googleAuthUrl.searchParams.set("redirect_uri", callbackUrl);
  googleAuthUrl.searchParams.set("response_type", "code");
  googleAuthUrl.searchParams.set("scope", "openid email profile");
  googleAuthUrl.searchParams.set("code_challenge", codeChallenge);
  googleAuthUrl.searchParams.set("code_challenge_method", "S256");
  googleAuthUrl.searchParams.set("state", nonce);
  googleAuthUrl.searchParams.set("prompt", "select_account");
  googleAuthUrl.searchParams.set("access_type", "online");

  return new Response(null, {
    status: 302,
    headers: {
      Location: googleAuthUrl.toString(),
      "Cache-Control": "private, no-store",
      "Set-Cookie": `wai_google_pkce=${signedState}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600`
    }
  });
}

export async function verifyGooglePkceCallbackState(request, env = {}) {
  const url = new URL(request.url);
  const queryState = url.searchParams.get("state") || "";
  const code = url.searchParams.get("code") || "";
  const cookieHdr = request.headers.get("cookie") || "";
  const match = cookieHdr.match(/wai_google_pkce=([^;]+)/);
  if (!match || !queryState || !code) {
    return { ok: false, status: 400, errorCode: "INVALID_PKCE_CALLBACK", error: "Missing OAuth code or PKCE state cookie." };
  }
  const [stateB64, stateSig] = decodeURIComponent(match[1].trim()).split(".");
  let secret;
  try {
    secret = resolvePkceStateSecret(env);
  } catch {
    return { ok: false, status: 503, errorCode: "AUTH_SECRET_NOT_CONFIGURED", error: "Session signing secret is not configured." };
  }
  if (!stateB64 || !stateSig || !(await hmacVerifyB64u(stateB64, stateSig, secret))) {
    return { ok: false, status: 401, errorCode: "PKCE_STATE_SIGNATURE_INVALID", error: "PKCE state signature mismatch." };
  }
  let parsed;
  try {
    parsed = JSON.parse(new TextDecoder().decode(b64uDecodeBytes(stateB64)));
  } catch {
    return { ok: false, status: 400, errorCode: "PKCE_STATE_MALFORMED", error: "Malformed PKCE state." };
  }
  if (!parsed.exp || parsed.exp <= Math.floor(Date.now() / 1000)) {
    return { ok: false, status: 401, errorCode: "PKCE_STATE_EXPIRED", error: "Google sign-in state expired. Please try again." };
  }
  if (parsed.nonce !== queryState) {
    return { ok: false, status: 401, errorCode: "PKCE_NONCE_MISMATCH", error: "OAuth state parameter mismatch." };
  }
  return {
    ok: true,
    code,
    codeVerifier: parsed.codeVerifier,
    redirectTo: parsed.redirectTo || "/",
    inviteCode: parsed.inviteCode || ""
  };
}

// ============================================================================
// ASYNC USER INVITE PROVISIONING & ATOMIC R2 CAS REDEMPTION (`wai_inv_<32-hex>`)
// ============================================================================

export async function createWorkspaceInvite({
  issuerUserId,
  tenantId = "tenant-worksai-prod",
  boundEmail = null,
  assignedRole = "member",
  label = "Workspace Invite",
  maxUses = 1,
  expiresInHours = 168,
  welcomeCreditMicros = 2000000,
  surface = "it.worksai.org",
  env = {},
  store = {}
}) {
  ensureAuthInviteStore(store);
  const role = ["member", "editor", "viewer"].includes(assignedRole) ? assignedRole : "member";
  const usesCap = Math.min(100, Math.max(1, Math.trunc(Number(maxUses || 1))));
  const ttlHours = Math.min(24 * 90, Math.max(1, Number(expiresInHours || 168)));

  const rawHex = bytesToHex(randomBytes(16)); // 32 hex chars
  const inviteCode = INVITE_CODE_PREFIX + rawHex;
  const codeHash = await sha256HexAsync(inviteCode);
  const inviteId = "inv_" + codeHash.slice(0, 12);
  const maskedCode = inviteCode.slice(0, 14) + "..." + inviteCode.slice(-4);
  const normalizedBoundEmail = boundEmail ? String(boundEmail).trim().toLowerCase() : null;

  const inviteRecord = {
    inviteId,
    maskedCode,
    sha256Hash: "sha256:" + codeHash,
    issuerUserId: String(issuerUserId || "owner"),
    tenantId,
    boundEmail: normalizedBoundEmail,
    assignedRole: role,
    label: String(label || "Workspace Invite").trim().slice(0, 80),
    maxUses: usesCap,
    redeemedCount: 0,
    redeemedBy: [],
    welcomeCreditMicros: Math.max(0, Math.trunc(Number(welcomeCreditMicros ?? 2000000))),
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + ttlHours * 3600 * 1000).toISOString(),
    revoked: false,
    revokedAt: null
  };

  store.userInvites.set(codeHash, inviteRecord);
  const bucket = getR2Bucket(env);
  if (bucket && typeof bucket.put === "function") {
    await bucket.put(`invites/${codeHash}.json`, JSON.stringify(inviteRecord)).catch(() => {});
  }

  await recordUsageTelemetry(store, env, {
    type: "invite_created",
    surface,
    detail: `${inviteId} (${role}, maxUses=${usesCap})`
  });

  return {
    ok: true,
    inviteId,
    inviteCode, // Returned once on creation so admin/inviter can share it
    maskedCode,
    sha256Hash: inviteRecord.sha256Hash,
    assignedRole: role,
    boundEmail: normalizedBoundEmail,
    maxUses: usesCap,
    redeemedCount: 0,
    welcomeCreditMicros: inviteRecord.welcomeCreditMicros,
    createdAt: inviteRecord.createdAt,
    expiresAt: inviteRecord.expiresAt
  };
}

export async function listWorkspaceInvites({ issuerUserId = null, isOwner = false, env = {}, store = {} } = {}) {
  ensureAuthInviteStore(store);
  const list = [];
  for (const rec of store.userInvites.values()) {
    if (!isOwner && issuerUserId && rec.issuerUserId !== issuerUserId) continue;
    const { redeemedBy: _hideEmails, ...safeRec } = rec;
    list.push({
      ...safeRec,
      remainingUses: Math.max(0, rec.maxUses - rec.redeemedCount)
    });
  }
  return list.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

export async function revokeWorkspaceInvite({ inviteId, actorUserId, isOwner = false, env = {}, store = {} }) {
  ensureAuthInviteStore(store);
  for (const [hash, rec] of store.userInvites.entries()) {
    if (rec.inviteId === inviteId) {
      if (!isOwner && rec.issuerUserId !== actorUserId) {
        return { ok: false, status: 403, errorCode: "FORBIDDEN_INVITE_REVOKE", error: "Cannot revoke an invite created by another user." };
      }
      rec.revoked = true;
      rec.revokedAt = new Date().toISOString();
      store.userInvites.set(hash, rec);
      const bucket = getR2Bucket(env);
      if (bucket && typeof bucket.put === "function") {
        await bucket.put(`invites/${hash}.json`, JSON.stringify(rec)).catch(() => {});
      }
      return { ok: true, status: 200, inviteId, revoked: true, revokedAt: rec.revokedAt };
    }
  }
  return { ok: false, status: 404, errorCode: "INVITE_NOT_FOUND", error: "Invite record not found." };
}

export async function verifyAndRedeemWorkspaceInvite({
  inviteCode,
  email,
  dryRun = false,
  surface = "it.worksai.org",
  env = {},
  store = {}
}) {
  ensureAuthInviteStore(store);
  const trimmed = String(inviteCode || "").trim();
  if (!trimmed || !trimmed.startsWith(INVITE_CODE_PREFIX) || trimmed.length < 16) {
    return {
      ok: false,
      status: 403,
      errorCode: "VALID_INVITE_REQUIRED",
      error: "A valid workspace invite code (wai_inv_...) is required to activate access."
    };
  }

  const normalizedEmail = String(email || "").trim().toLowerCase();
  const codeHash = await sha256HexAsync(trimmed);
  const bucket = getR2Bucket(env);

  let r2Etag = null;
  let rec = store.userInvites.get(codeHash) || null;
  if (bucket && typeof bucket.get === "function") {
    const r2Obj = await bucket.get(`invites/${codeHash}.json`).catch(() => null);
    if (r2Obj && typeof r2Obj.text === "function") {
      try {
        rec = JSON.parse(await r2Obj.text());
        r2Etag = r2Obj.etag || null;
        store.userInvites.set(codeHash, rec);
      } catch {}
    }
  }

  // Legacy operator bootstrap codes (`wai_inv_*_2026_*`) remain honored if not managed in R2/store
  if (!rec) {
    if (LEGACY_BOOTSTRAP_INVITE_REGEX.test(trimmed)) {
      return {
        ok: true,
        status: 200,
        inviteId: "inv_bootstrap",
        assignedRole: "member",
        tenantId: "tenant-worksai-prod",
        welcomeCreditMicros: 2000000,
        bootstrapCode: true
      };
    }
    return {
      ok: false,
      status: 403,
      errorCode: "INVALID_OR_UNKNOWN_INVITE",
      error: "Invite code was not recognized or has not been issued."
    };
  }

  if (rec.revoked) {
    return { ok: false, status: 403, errorCode: "INVITE_REVOKED", error: "This invite code has been revoked." };
  }
  if (rec.expiresAt && new Date(rec.expiresAt).getTime() <= Date.now()) {
    return { ok: false, status: 403, errorCode: "INVITE_EXPIRED", error: "This invite code has expired." };
  }
  if (rec.boundEmail && normalizedEmail && rec.boundEmail !== normalizedEmail) {
    return { ok: false, status: 403, errorCode: "INVITE_EMAIL_MISMATCH", error: "This invite code is bound to a different email address." };
  }
  if (rec.redeemedCount >= rec.maxUses) {
    return { ok: false, status: 403, errorCode: "INVITE_EXHAUSTED", error: "This invite code has already reached its maximum redemptions." };
  }

  if (dryRun) {
    return {
      ok: true,
      status: 200,
      dryRun: true,
      inviteId: rec.inviteId,
      assignedRole: rec.assignedRole,
      remainingUses: rec.maxUses - rec.redeemedCount
    };
  }

  const updated = {
    ...rec,
    redeemedCount: rec.redeemedCount + 1,
    lastRedeemedAt: new Date().toISOString()
  };

  if (bucket && typeof bucket.put === "function" && r2Etag) {
    const casRes = await bucket.put(`invites/${codeHash}.json`, JSON.stringify(updated), {
      onlyIf: { etagMatches: r2Etag }
    }).catch(() => null);
    if (casRes === null) {
      return { ok: false, status: 409, errorCode: "INVITE_CONCURRENT_CONFLICT", error: "Concurrent invite redemption detected. Retry if uses remain." };
    }
  } else if (bucket && typeof bucket.put === "function") {
    await bucket.put(`invites/${codeHash}.json`, JSON.stringify(updated)).catch(() => {});
  }

  store.userInvites.set(codeHash, updated);
  await recordUsageTelemetry(store, env, {
    type: "invite_redeemed",
    surface,
    detail: `${rec.inviteId} (${updated.redeemedCount}/${updated.maxUses})`
  });

  return {
    ok: true,
    status: 200,
    inviteId: rec.inviteId,
    assignedRole: rec.assignedRole,
    tenantId: rec.tenantId || "tenant-worksai-prod",
    welcomeCreditMicros: rec.welcomeCreditMicros ?? 2000000,
    remainingUses: Math.max(0, updated.maxUses - updated.redeemedCount)
  };
}

// ============================================================================
// ASYNC SCOPED 76-CHARACTER API KEYS (`wai_sk_live_<64-hex>`)
// ============================================================================

export async function mintOrRotateScopedApiKey({
  accountId,
  tenantId = "tenant-worksai-prod",
  boundOrigin = "https://worksai.org",
  label = "Scoped Integration Key",
  requestedScopes = null,
  rotate = false,
  surface = "worksai.org",
  env = {},
  store = {}
}) {
  ensureAuthInviteStore(store);
  if (!accountId) {
    return { ok: false, status: 401, errorCode: "AUTH_REQUIRED", error: "Sign in to generate or rotate an API key." };
  }

  let parsedOrigin;
  try {
    parsedOrigin = new URL(String(boundOrigin || "https://worksai.org").trim());
    if (parsedOrigin.protocol !== "https:" && parsedOrigin.hostname !== "localhost" && parsedOrigin.hostname !== "127.0.0.1") {
      throw new Error("HTTPS required");
    }
  } catch {
    return { ok: false, status: 400, errorCode: "INVALID_BOUND_ORIGIN", error: "A valid HTTPS origin URL is required." };
  }
  const cleanOrigin = `${parsedOrigin.protocol}//${parsedOrigin.host}`.toLowerCase();

  const scopesInput = Array.isArray(requestedScopes) && requestedScopes.length > 0
    ? requestedScopes
    : [...PERMITTED_SELF_SERVICE_SCOPES];

  for (const s of scopesInput) {
    if (DENIED_PRIVILEGED_SCOPES.includes(s) || !PERMITTED_SELF_SERVICE_SCOPES.includes(s)) {
      return { ok: false, status: 403, errorCode: "FORBIDDEN_KEY_SCOPE", error: `Scope '${s}' is not permitted on self-service keys.` };
    }
  }
  const scopes = Array.from(new Set(scopesInput));

  const rawHex = bytesToHex(randomBytes(32)); // 64 hex chars
  const fullKey = SCOPED_KEY_PREFIX + rawHex;
  const keyHashHex = await sha256HexAsync(fullKey);
  const keyId = "key_" + keyHashHex.slice(0, 12);
  const maskedKey = `${fullKey.slice(0, 16)}...${fullKey.slice(-4)}`;

  const bucket = getR2Bucket(env);
  if (rotate) {
    for (const k of store.scopedApiKeys) {
      if (k.accountId === accountId && k.boundOrigin === cleanOrigin && !k.revoked) {
        k.revoked = true;
        k.revokedAt = new Date().toISOString();
        if (bucket && typeof bucket.put === "function") {
          await bucket.put(`scoped_keys/${k.keyId}.json`, JSON.stringify(k)).catch(() => {});
        }
      }
    }
  }

  const record = {
    keyId,
    accountId,
    tenantId,
    maskedKey,
    sha256Hash: "sha256:" + keyHashHex,
    boundOrigin: cleanOrigin,
    label: String(label || "Scoped Integration Key").trim().slice(0, 80),
    scopes,
    keyLength: fullKey.length,
    usageCount: 0,
    lastUsedAt: null,
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 90 * 86400 * 1000).toISOString(),
    revoked: false,
    revokedAt: null
  };

  store.scopedApiKeys.unshift(record);
  if (bucket && typeof bucket.put === "function") {
    await bucket.put(`scoped_keys/${record.keyId}.json`, JSON.stringify(record)).catch(() => {});
  }

  await recordUsageTelemetry(store, env, {
    type: rotate ? "key_rotated" : "key_minted",
    surface,
    detail: `${keyId} -> ${cleanOrigin}`
  });

  return {
    ok: true,
    status: 200,
    action: rotate ? "rotated" : "created",
    accountId,
    tenantId,
    keyId,
    fullKey,
    keyLength: fullKey.length,
    maskedKey,
    sha256Hash: record.sha256Hash,
    boundOrigin: cleanOrigin,
    scopes,
    createdAt: record.createdAt,
    expiresAt: record.expiresAt,
    quotaResetOnRotation: false
  };
}

export async function verifyScopedApiKeyBearer(rawBearer, store = {}, env = {}, surface = "worksai.org") {
  ensureAuthInviteStore(store);
  const tok = String(rawBearer || "").trim();
  if (!SCOPED_KEY_REGEX.test(tok)) return null;
  const hashHex = await sha256HexAsync(tok);
  const expected = "sha256:" + hashHex;
  const match = store.scopedApiKeys.find((k) => k.sha256Hash === expected);
  if (!match) return { valid: false, status: 401, errorCode: "UNKNOWN_SCOPED_KEY", error: "Unrecognized scoped API key." };
  if (match.revoked) return { valid: false, status: 401, errorCode: "REVOKED_SCOPED_KEY", error: "Scoped API key has been revoked." };
  if (match.expiresAt && new Date(match.expiresAt).getTime() <= Date.now()) {
    return { valid: false, status: 401, errorCode: "EXPIRED_SCOPED_KEY", error: "Scoped API key has expired." };
  }
  match.usageCount = Number(match.usageCount || 0) + 1;
  match.lastUsedAt = new Date().toISOString();
  await recordUsageTelemetry(store, env, { type: "scoped_key_auth", surface, detail: match.keyId });
  return { valid: true, keyRecord: match };
}
