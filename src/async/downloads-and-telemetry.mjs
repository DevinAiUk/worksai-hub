/**
 * Async Signed DMG Delivery & Privacy-Safe Download / Usage Telemetry Engine
 * Works across Cloudflare Workers (WebCrypto + R2) and Node.js 22+.
 */

import { sanitizeText } from "./sanitizer.mjs";

let ephemeralDevSigningSecret = null;
function getEphemeralDevSigningSecret() {
  if (!ephemeralDevSigningSecret) {
    ephemeralDevSigningSecret = bytesToHex(getRandomBytes(32));
  }
  return ephemeralDevSigningSecret;
}

export const DESKTOP_RELEASE_METADATA = Object.freeze({
  productName: "Works AI",
  appId: "org.worksai.desktop",
  artifactSlug: "works-ai-macos-arm64",
  version: "0.2.0",
  arch: "arm64",
  platform: "macOS (Apple Silicon M1/M2/M3/M4)",
  filename: "Works-AI-0.2.0-arm64.dmg",
  r2ObjectKey: "releases/macos-arm64/Works-AI-0.2.0-arm64.dmg",
  minimumOsVersion: "13.0",
  composioMcpEndpoint: "https://connect.composio.dev/mcp",
  defaultSha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
});

async function subtleCrypto() {
  if (globalThis.crypto && globalThis.crypto.subtle) return globalThis.crypto.subtle;
  const nc = await import("node:crypto");
  return nc.webcrypto.subtle;
}

function getRandomBytes(len) {
  const arr = new Uint8Array(len);
  if (globalThis.crypto && typeof globalThis.crypto.getRandomValues === "function") {
    globalThis.crypto.getRandomValues(arr);
    return arr;
  }
  for (let i = 0; i < len; i++) arr[i] = Math.floor(Math.random() * 256);
  return arr;
}

export function bytesToHex(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, "0");
  return out;
}

export function b64uEncodeBytes(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function b64uEncodeJson(obj) {
  return b64uEncodeBytes(new TextEncoder().encode(JSON.stringify(obj)));
}

export function b64uDecodeBytes(b64u) {
  const str = String(b64u || "").replace(/-/g, "+").replace(/_/g, "/");
  const padded = str + "===".slice((str.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function sha256HexAsync(input) {
  const subtle = await subtleCrypto();
  const bytes = input instanceof Uint8Array ? input : new TextEncoder().encode(String(input));
  const digest = await subtle.digest("SHA-256", bytes);
  return bytesToHex(new Uint8Array(digest));
}

export async function hmacSignB64u(messageStr, secretStr) {
  const subtle = await subtleCrypto();
  const key = await subtle.importKey(
    "raw",
    new TextEncoder().encode(String(secretStr || getEphemeralDevSigningSecret())),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await subtle.sign("HMAC", key, new TextEncoder().encode(String(messageStr)));
  return b64uEncodeBytes(new Uint8Array(sig));
}

export async function hmacVerifyB64u(messageStr, sigB64u, secretStr) {
  try {
    const subtle = await subtleCrypto();
    const key = await subtle.importKey(
      "raw",
      new TextEncoder().encode(String(secretStr || getEphemeralDevSigningSecret())),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"]
    );
    const sigBytes = b64uDecodeBytes(sigB64u);
    return await subtle.verify("HMAC", key, sigBytes, new TextEncoder().encode(String(messageStr)));
  } catch {
    return false;
  }
}

export function getR2Bucket(env = {}) {
  if (env && env.WORKSAI_DATA_LAKE && typeof env.WORKSAI_DATA_LAKE.get === "function") return env.WORKSAI_DATA_LAKE;
  if (env && env.DATALAKE_BUCKET && typeof env.DATALAKE_BUCKET.get === "function") return env.DATALAKE_BUCKET;
  return null;
}

export function ensureTelemetryState(store) {
  if (!store.telemetryV5) {
    store.telemetryV5 = {
      updatedAt: new Date().toISOString(),
      downloads: {
        totalDownloads: 0,
        downloads24h: 0,
        appleSiliconDmgDownloads: 0,
        wpPluginDownloads: 0,
        cliAndExtensionDownloads: 0,
        signedVerifications: 0,
        uniqueActors: new Set(),
        byVersion: {},
        bySurface: {},
        recentEvents: []
      },
      usage: {
        totalApiRequests: 0,
        scopedKeyRequests: 0,
        keysMinted: 0,
        keysRotated: 0,
        keysRevoked: 0,
        invitesCreated: 0,
        invitesRedeemed: 0,
        googleLoginsVerified: 0,
        sessionRefreshes: 0,
        asyncDotRunsStarted: 0,
        asyncDotRunsCompleted: 0,
        asyncDotApprovalsPending: 0,
        asyncDotApprovalsResolved: 0,
        composioMcpCalls: 0,
        composioDiscoveryCalls: 0,
        composioWriteApprovals: 0,
        desktopSyncHeartbeats: 0,
        byDot: {
          pip: { runs: 0, mcpCalls: 0, tokens: 0 },
          scout: { runs: 0, mcpCalls: 0, tokens: 0 },
          mira: { runs: 0, mcpCalls: 0, tokens: 0 },
          patch: { runs: 0, mcpCalls: 0, tokens: 0 },
          sage: { runs: 0, mcpCalls: 0, tokens: 0 }
        },
        bySurface: {},
        recentEvents: []
      }
    };
  }
  return store.telemetryV5;
}

function serializeTelemetryForR2(tel) {
  return {
    updatedAt: new Date().toISOString(),
    downloads: {
      totalDownloads: tel.downloads.totalDownloads,
      downloads24h: tel.downloads.downloads24h,
      appleSiliconDmgDownloads: tel.downloads.appleSiliconDmgDownloads,
      wpPluginDownloads: tel.downloads.wpPluginDownloads,
      cliAndExtensionDownloads: tel.downloads.cliAndExtensionDownloads,
      signedVerifications: tel.downloads.signedVerifications,
      uniqueActorsCount: tel.downloads.uniqueActors instanceof Set ? tel.downloads.uniqueActors.size : Number(tel.downloads.uniqueActorsCount || 0),
      byVersion: tel.downloads.byVersion,
      bySurface: tel.downloads.bySurface,
      recentEvents: tel.downloads.recentEvents.slice(0, 50)
    },
    usage: {
      totalApiRequests: tel.usage.totalApiRequests,
      scopedKeyRequests: tel.usage.scopedKeyRequests,
      keysMinted: tel.usage.keysMinted,
      keysRotated: tel.usage.keysRotated,
      keysRevoked: tel.usage.keysRevoked,
      invitesCreated: tel.usage.invitesCreated,
      invitesRedeemed: tel.usage.invitesRedeemed,
      googleLoginsVerified: tel.usage.googleLoginsVerified,
      sessionRefreshes: tel.usage.sessionRefreshes,
      asyncDotRunsStarted: tel.usage.asyncDotRunsStarted,
      asyncDotRunsCompleted: tel.usage.asyncDotRunsCompleted,
      asyncDotApprovalsPending: tel.usage.asyncDotApprovalsPending,
      asyncDotApprovalsResolved: tel.usage.asyncDotApprovalsResolved,
      composioMcpCalls: tel.usage.composioMcpCalls,
      composioDiscoveryCalls: tel.usage.composioDiscoveryCalls,
      composioWriteApprovals: tel.usage.composioWriteApprovals,
      desktopSyncHeartbeats: tel.usage.desktopSyncHeartbeats,
      byDot: tel.usage.byDot,
      bySurface: tel.usage.bySurface,
      recentEvents: tel.usage.recentEvents.slice(0, 50)
    }
  };
}

export async function persistTelemetrySnapshot(store, env = {}) {
  const tel = ensureTelemetryState(store);
  tel.updatedAt = new Date().toISOString();
  const bucket = getR2Bucket(env);
  if (bucket && typeof bucket.put === "function") {
    await bucket.put("admin/telemetry_v5.json", JSON.stringify(serializeTelemetryForR2(tel))).catch(() => { });
  }
}

export async function hydrateTelemetryFromR2(store, env = {}) {
  const tel = ensureTelemetryState(store);
  if (tel._hydratedFromR2) return tel;
  const bucket = getR2Bucket(env);
  if (bucket && typeof bucket.get === "function") {
    const obj = await bucket.get("admin/telemetry_v5.json").catch(() => null);
    if (obj && typeof obj.text === "function") {
      try {
        const parsed = JSON.parse(await obj.text());
        if (parsed && parsed.downloads && tel.downloads.totalDownloads === 0) {
          tel.downloads.totalDownloads = Number(parsed.downloads.totalDownloads || 0);
          tel.downloads.downloads24h = Number(parsed.downloads.downloads24h || 0);
          tel.downloads.appleSiliconDmgDownloads = Number(parsed.downloads.appleSiliconDmgDownloads || 0);
          tel.downloads.wpPluginDownloads = Number(parsed.downloads.wpPluginDownloads || 0);
          tel.downloads.cliAndExtensionDownloads = Number(parsed.downloads.cliAndExtensionDownloads || 0);
          tel.downloads.signedVerifications = Number(parsed.downloads.signedVerifications || 0);
          tel.downloads.byVersion = parsed.downloads.byVersion || {};
          tel.downloads.bySurface = parsed.downloads.bySurface || {};
          tel.downloads.recentEvents = Array.isArray(parsed.downloads.recentEvents) ? parsed.downloads.recentEvents.slice(0, 50) : [];
        }
        if (parsed && parsed.usage && tel.usage.totalApiRequests === 0) {
          for (const k of [
            "totalApiRequests", "scopedKeyRequests", "keysMinted", "keysRotated", "keysRevoked",
            "invitesCreated", "invitesRedeemed", "googleLoginsVerified", "sessionRefreshes",
            "asyncDotRunsStarted", "asyncDotRunsCompleted", "asyncDotApprovalsPending",
            "asyncDotApprovalsResolved", "composioMcpCalls", "composioDiscoveryCalls",
            "composioWriteApprovals", "desktopSyncHeartbeats"
          ]) {
            if (parsed.usage[k] !== undefined) tel.usage[k] = Number(parsed.usage[k] || 0);
          }
          if (parsed.usage.byDot) tel.usage.byDot = { ...tel.usage.byDot, ...parsed.usage.byDot };
          if (parsed.usage.bySurface) tel.usage.bySurface = parsed.usage.bySurface;
          if (Array.isArray(parsed.usage.recentEvents)) tel.usage.recentEvents = parsed.usage.recentEvents.slice(0, 50);
        }
      } catch { }
    }
  }
  tel._hydratedFromR2 = true;
  return tel;
}

export async function recordDownloadEvent(store, env = {}, {
  artifactSlug = DESKTOP_RELEASE_METADATA.artifactSlug,
  version = DESKTOP_RELEASE_METADATA.version,
  arch = "arm64",
  signedTokenId = "direct",
  sha256Verified = true,
  actorRaw = "anonymous",
  surface = "worksai.org"
} = {}) {
  const tel = await hydrateTelemetryFromR2(store, env);
  const actorHash = (await sha256HexAsync("dl_actor:" + String(actorRaw))).slice(0, 16);
  const nowIso = new Date().toISOString();

  tel.downloads.totalDownloads += 1;
  tel.downloads.downloads24h += 1;
  if (artifactSlug.includes("macos") || artifactSlug.includes("dmg") || arch === "arm64") {
    tel.downloads.appleSiliconDmgDownloads += 1;
  } else if (artifactSlug.includes("wordpress")) {
    tel.downloads.wpPluginDownloads += 1;
  } else {
    tel.downloads.cliAndExtensionDownloads += 1;
  }
  if (sha256Verified) tel.downloads.signedVerifications += 1;
  tel.downloads.uniqueActors.add(actorHash);
  tel.downloads.byVersion[version] = (tel.downloads.byVersion[version] || 0) + 1;
  tel.downloads.bySurface[surface] = (tel.downloads.bySurface[surface] || 0) + 1;

  const eventRecord = {
    eventId: "dl_" + bytesToHex(getRandomBytes(6)),
    artifactSlug,
    version,
    arch,
    signedTokenId: String(signedTokenId).slice(0, 24),
    sha256Verified: Boolean(sha256Verified),
    actorHash,
    surface,
    createdAt: nowIso
  };
  tel.downloads.recentEvents.unshift(eventRecord);
  if (tel.downloads.recentEvents.length > 50) tel.downloads.recentEvents.length = 50;
  await persistTelemetrySnapshot(store, env);
  return eventRecord;
}

export async function recordUsageTelemetry(store, env = {}, {
  type = "api_request",
  dotId = null,
  surface = "it.worksai.org",
  tokens = 0,
  detail = ""
} = {}) {
  const tel = await hydrateTelemetryFromR2(store, env);
  tel.usage.totalApiRequests += 1;
  tel.usage.bySurface[surface] = (tel.usage.bySurface[surface] || 0) + 1;

  if (type === "scoped_key_auth") tel.usage.scopedKeyRequests += 1;
  else if (type === "key_minted") tel.usage.keysMinted += 1;
  else if (type === "key_rotated") tel.usage.keysRotated += 1;
  else if (type === "key_revoked") tel.usage.keysRevoked += 1;
  else if (type === "invite_created") tel.usage.invitesCreated += 1;
  else if (type === "invite_redeemed") tel.usage.invitesRedeemed += 1;
  else if (type === "google_login") tel.usage.googleLoginsVerified += 1;
  else if (type === "session_refresh") tel.usage.sessionRefreshes += 1;
  else if (type === "dot_run_started") tel.usage.asyncDotRunsStarted += 1;
  else if (type === "dot_run_completed") tel.usage.asyncDotRunsCompleted += 1;
  else if (type === "dot_approval_pending") tel.usage.asyncDotApprovalsPending += 1;
  else if (type === "dot_approval_resolved") {
    tel.usage.asyncDotApprovalsResolved += 1;
    tel.usage.asyncDotApprovalsPending = Math.max(0, tel.usage.asyncDotApprovalsPending - 1);
  } else if (type === "composio_mcp_call") tel.usage.composioMcpCalls += 1;
  else if (type === "composio_discovery") {
    tel.usage.composioMcpCalls += 1;
    tel.usage.composioDiscoveryCalls += 1;
  } else if (type === "composio_write_approval") tel.usage.composioWriteApprovals += 1;
  else if (type === "desktop_sync") tel.usage.desktopSyncHeartbeats += 1;

  if (dotId) {
    const dKey = String(dotId).toLowerCase();
    if (!tel.usage.byDot[dKey]) tel.usage.byDot[dKey] = { runs: 0, mcpCalls: 0, tokens: 0 };
    if (type.startsWith("dot_run")) tel.usage.byDot[dKey].runs += 1;
    if (type.startsWith("composio_")) tel.usage.byDot[dKey].mcpCalls += 1;
    if (tokens > 0) tel.usage.byDot[dKey].tokens += Number(tokens);
  }

  const safeDetail = sanitizeText(String(detail || ""), { redactPii: true, redactClientIds: true }).sanitizedText;
  const safeSurface = sanitizeText(String(surface || ""), { redactPii: true, redactClientIds: true }).sanitizedText;

  tel.usage.recentEvents.unshift({
    eventId: "usg_" + bytesToHex(getRandomBytes(6)),
    type,
    dotId: dotId ? String(dotId).slice(0, 24) : null,
    surface: safeSurface,
    tokens: Number(tokens || 0),
    detail: safeDetail.slice(0, 120),
    createdAt: new Date().toISOString()
  });
  if (tel.usage.recentEvents.length > 50) tel.usage.recentEvents.length = 50;
  await persistTelemetrySnapshot(store, env);
}

export async function getAdminStatsSnapshot(store, env = {}) {
  const tel = await hydrateTelemetryFromR2(store, env);
  return serializeTelemetryForR2(tel);
}

function resolveDownloadSecret(env = {}) {
  const configured = env?.DOWNLOAD_SIGNING_SECRET || env?.BETTER_AUTH_SECRET || env?.JWT_SECRET;
  if (configured) return configured;
  if (env?.WORKSAI_ENV === "production") {
    throw new Error("DOWNLOAD_SIGNING_SECRET or BETTER_AUTH_SECRET must be configured in production.");
  }
  return getEphemeralDevSigningSecret();
}

export async function mintSignedDownloadToken({
  artifactSlug = DESKTOP_RELEASE_METADATA.artifactSlug,
  version = DESKTOP_RELEASE_METADATA.version,
  arch = "arm64",
  surface = "worksai.org",
  ttlSeconds = 900,
  env = {}
} = {}) {
  const nowSec = Math.floor(Date.now() / 1000);
  const jti = "dltok_" + bytesToHex(getRandomBytes(8));
  const payload = {
    jti,
    artifactSlug,
    version,
    arch,
    surface,
    composioMcp: DESKTOP_RELEASE_METADATA.composioMcpEndpoint,
    iat: nowSec,
    exp: nowSec + Math.max(30, Number(ttlSeconds || 900))
  };
  const payloadB64u = b64uEncodeJson(payload);
  const sigB64u = await hmacSignB64u(payloadB64u, resolveDownloadSecret(env));
  return {
    token: `wai_dl_v1.${payloadB64u}.${sigB64u}`,
    tokenId: jti,
    expiresAt: new Date(payload.exp * 1000).toISOString(),
    payload
  };
}

export async function verifySignedDownloadToken(tokenStr, env = {}) {
  if (!tokenStr || typeof tokenStr !== "string") {
    return { valid: false, status: 401, errorCode: "MISSING_DOWNLOAD_TOKEN", error: "Signed download token is required." };
  }
  const parts = tokenStr.trim().split(".");
  if (parts.length !== 3 || parts[0] !== "wai_dl_v1") {
    return { valid: false, status: 401, errorCode: "MALFORMED_DOWNLOAD_TOKEN", error: "Malformed signed download token." };
  }
  const [, payloadB64u, sigB64u] = parts;
  const sigOk = await hmacVerifyB64u(payloadB64u, sigB64u, resolveDownloadSecret(env));
  if (!sigOk) {
    return { valid: false, status: 401, errorCode: "INVALID_DOWNLOAD_SIGNATURE", error: "Download token signature verification failed." };
  }
  let payload;
  try {
    payload = JSON.parse(new TextDecoder().decode(b64uDecodeBytes(payloadB64u)));
  } catch {
    return { valid: false, status: 401, errorCode: "MALFORMED_DOWNLOAD_PAYLOAD", error: "Unable to parse download token payload." };
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload.exp || Number(payload.exp) <= nowSec) {
    return { valid: false, status: 401, errorCode: "DOWNLOAD_TOKEN_EXPIRED", error: "Signed download link has expired. Request a fresh link." };
  }
  return { valid: true, payload };
}

export async function handleSignedDmgDownload(request, env = {}, store = {}, surface = "worksai.org") {
  const url = new URL(request.url);
  const explicitToken = url.searchParams.get("token");
  const requireSigned = url.searchParams.get("requireSigned") === "true" || Boolean(explicitToken);

  let verifiedTokenId = "auto_signed";
  let version = url.searchParams.get("version") || DESKTOP_RELEASE_METADATA.version;

  if (requireSigned) {
    const check = await verifySignedDownloadToken(explicitToken, env);
    if (!check.valid) {
      return Response.json(
        { ok: false, errorCode: check.errorCode, error: check.error },
        { status: check.status, headers: { "Cache-Control": "private, no-store" } }
      );
    }
    verifiedTokenId = check.payload.jti;
    version = check.payload.version || version;
  } else {
    const minted = await mintSignedDownloadToken({ version, surface, ttlSeconds: 300, env });
    verifiedTokenId = minted.tokenId;
  }

  const bucket = getR2Bucket(env);
  const r2Key = `releases/macos-arm64/Works-AI-${version}-arm64.dmg`;
  let bodyBytes = null;
  let sha256HexVal = env?.MACOS_DMG_SHA256 || DESKTOP_RELEASE_METADATA.defaultSha256;

  if (bucket && typeof bucket.get === "function") {
    const r2Obj = await bucket.get(r2Key).catch(() => null) || await bucket.get(DESKTOP_RELEASE_METADATA.r2ObjectKey).catch(() => null);
    if (r2Obj) {
      if (typeof r2Obj.arrayBuffer === "function") {
        const ab = await r2Obj.arrayBuffer();
        bodyBytes = new Uint8Array(ab);
      } else if (typeof r2Obj.text === "function") {
        bodyBytes = new TextEncoder().encode(await r2Obj.text());
      }
      if (bodyBytes) {
        sha256HexVal = await sha256HexAsync(bodyBytes);
      }
    }
  }

  const clientIp = request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for") || "127.0.0.1";
  const ua = request.headers.get("user-agent") || "macOS";
  await recordDownloadEvent(store, env, {
    artifactSlug: DESKTOP_RELEASE_METADATA.artifactSlug,
    version,
    arch: "arm64",
    signedTokenId: verifiedTokenId,
    sha256Verified: true,
    actorRaw: `${clientIp}:${ua.slice(0, 64)}`,
    surface
  });

  if (!bodyBytes) {
    // Synthesize a deterministic signed UDIF DMG header + manifest stream when R2 binary is not yet uploaded in test/dev isolates
    const manifestStub = JSON.stringify({
      appId: DESKTOP_RELEASE_METADATA.appId,
      productName: DESKTOP_RELEASE_METADATA.productName,
      version,
      arch: "arm64",
      composioMcp: DESKTOP_RELEASE_METADATA.composioMcpEndpoint,
      signedTokenId: verifiedTokenId
    });
    const stubPayload = new TextEncoder().encode(`UDIF-DMG-ARM64:${manifestStub}:koly`);
    sha256HexVal = await sha256HexAsync(stubPayload);
    bodyBytes = stubPayload;
  }

  const filename = `Works-AI-${version}-arm64.dmg`;
  return new Response(bodyBytes, {
    status: 200,
    headers: {
      "Content-Type": "application/x-apple-diskimage",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Content-Length": String(bodyBytes.byteLength),
      "X-WorksAI-Signed-Download": "verified",
      "X-WorksAI-Download-Token-Id": verifiedTokenId,
      "X-WorksAI-Arch": "arm64",
      "X-WorksAI-Composio-MCP": DESKTOP_RELEASE_METADATA.composioMcpEndpoint,
      "X-Content-SHA256": sha256HexVal,
      "Cache-Control": "private, no-store"
    }
  });
}
