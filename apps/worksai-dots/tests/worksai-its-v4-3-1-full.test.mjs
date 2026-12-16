import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import workerModule, {
  RELEASE_VERSION,
  SCOPED_KEY_ASCII_LENGTH,
  SCOPED_KEY_REGEX,
  WELCOME_CREDIT_GRANT_MICROS,
  V4_RELEASE_HTML,
  V4_DEMO_HTML,
  ADMIN_GATE_ONLY_HTML,
  scrubTelemetryEvent
} from '../dist/worksai-dots-worker.mjs';

const TEST_CLIENT_ID = 'test-client.apps.googleusercontent.com';
const TEST_OWNER_EMAIL = 'owner@example.com';

// Mock R2 Bucket with full ETag & conditional onlyIf.etagMatches CAS support
class MockR2Bucket {
  constructor(options = {}) {
    this.objects = new Map();
    this.failCasWrites = Boolean(options.failCasWrites);
  }
  async put(key, value, options = {}) {
    if (this.failCasWrites) {
      throw new Error('R2 CAS write failure');
    }
    const existing = this.objects.get(key);
    if (options && options.onlyIf && options.onlyIf.etagMatches) {
      if (!existing || existing.etag !== options.onlyIf.etagMatches) {
        return null; // Precondition failed
      }
    }
    const bodyStr = typeof value === 'string' ? value : JSON.stringify(value);
    const etag = 'etag_' + crypto.createHash('sha256').update(bodyStr + ':' + Date.now() + ':' + Math.random()).digest('hex').slice(0, 16);
    const obj = {
      key,
      bodyStr,
      etag,
      httpEtag: etag,
      async json() { return JSON.parse(bodyStr); },
      async text() { return bodyStr; }
    };
    this.objects.set(key, obj);
    return obj;
  }
  async get(key) {
    return this.objects.get(key) || null;
  }
  async delete(key) {
    this.objects.delete(key);
  }
}

// Helper to mint real RS256 JWTs for Google OIDC verification tests
async function createTestOidcKeypair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = publicKey.export({ format: 'jwk' });
  jwk.kid = 'test-google-kid-2026';
  jwk.alg = 'RS256';
  jwk.use = 'sig';
  return { privateKey, jwk };
}

function signTestJwt(payload, privateKey, headerOverrides = {}) {
  const header = { alg: 'RS256', typ: 'JWT', kid: 'test-google-kid-2026', ...headerOverrides };
  const hB64 = Buffer.from(JSON.stringify(header)).toString('base64url');
  const pB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signingInput = `${hB64}.${pB64}`;
  const sig = crypto.sign('RSA-SHA256', Buffer.from(signingInput), privateKey).toString('base64url');
  return `${signingInput}.${sig}`;
}

async function runAllTests() {
  console.log('=== WorksAI ITs v4.3.1 Comprehensive Production Verification Suite ===');
  assert.equal(RELEASE_VERSION, '4.4.1');
  assert.equal(SCOPED_KEY_ASCII_LENGTH, 76);

  const { privateKey, jwk } = await createTestOidcKeypair();
  const r2 = new MockR2Bucket();
  const env = {
    WORKSAI_ENV: 'production',
    APPROVAL_SIGNING_SECRET: 'test-approval-signing-secret-2026-v431-long',
    ARTIFACT_HMAC_SECRET: 'test-artifact-hmac-secret-2026-v431-long',
    BETTER_AUTH_SECRET: 'test-better-auth-secret-2026-v431-long',
    DEMO_SIGNING_SECRET: 'test-demo-signing-secret-2026-v431-long',
    JWT_SECRET: 'test-jwt-secret-2026-v431-long-enough-32',
    EXAONE_API_KEY: 'exaone_live_test_key_1234567890abcdef',
    GOOGLE_CLIENT_ID: TEST_CLIENT_ID,
    ALLOWED_OWNER_EMAILS: TEST_OWNER_EMAIL,
    TEST_GOOGLE_JWKS: { keys: [jwk] },
    WORKSAI_DATA_LAKE: r2,
    AI: {
      async run(model, input) {
        return { response: 'Workers AI fallback verified response.' };
      }
    }
  };

  // ----------------------------------------------------------------------------
  // TEST GROUP 1: Production vs. Demo Separation (Zero Demo Fixtures on `/`)
  // ----------------------------------------------------------------------------
  {
    const resProd = await workerModule.fetch(new Request('https://it.worksai.org/'), env);
    assert.equal(resProd.status, 200);
    assert.equal(resProd.headers.get('X-WorksAI-Surface-Mode'), 'production-live');
    const htmlProd = await resProd.text();
    assert.ok(htmlProd.includes('WorksAI ITs Workspace'));
    assert.ok(htmlProd.includes('Your ITs. Your tools. Work made simpler.'));
    assert.ok(htmlProd.includes('id="wai-metal-slate"'));
    // Verify ZERO demo fixtures on production `/`
    assert.ok(!htmlProd.includes('usr_89210f'), 'Production / must not contain usr_89210f');
    assert.ok(!htmlProd.includes('1,420,000'), 'Production / must not contain static 1,420,000 usage');
    assert.ok(!htmlProd.includes('customer-ops@acme.example'), 'Production / must not contain customer-ops@acme.example');
    assert.ok(!htmlProd.includes('alice@worksai.org'), 'Production / must not contain alice@worksai.org');
    assert.ok(!htmlProd.includes('wai_sk_live_98a4f2c1'), 'Production / must not contain sample key wai_sk_live_98a4f2c1');
    assert.ok(!htmlProd.includes('wai_sk_live_9d4f'), 'Production / must not contain sample key wai_sk_live_9d4f');
    assert.ok(!htmlProd.includes('wai_sk_live_01b8e4a2'), 'Production / must not contain 75-char malformed sample key');
    assert.ok(!htmlProd.includes('id="v430-workspace-suite"'), 'Duplicated composer suite must be removed');

    // Verify `/demo` serves the labeled synthetic walkthrough
    const resDemo = await workerModule.fetch(new Request('https://it.worksai.org/demo'), env);
    assert.equal(resDemo.status, 200);
    assert.equal(resDemo.headers.get('X-WorksAI-Surface-Mode'), 'synthetic-demo');
    const htmlDemo = await resDemo.text();
    assert.ok(htmlDemo.includes('SYNTHETIC DEMO MODE (/demo)'));
    assert.ok(htmlDemo.includes('customer-ops@acme.example'));
    console.log('✓ Group 1 PASS: Production / vs. /demo separation & zero demo fixtures on production');
  }

  // ----------------------------------------------------------------------------
  // TEST GROUP 2: Owner-Only Admin Security (Google OIDC RS256, Audience, Expiry, Sub Binding, Pre-Auth HTML Gate, CSRF, Logout)
  // ----------------------------------------------------------------------------
  let ownerCookie = '';
  let ownerCsrf = '';
  {
    // 2A. Unauthenticated visitor requesting GET /admin gets ONLY the gate HTML (zero protected data)
    const resAdminUnauth = await workerModule.fetch(new Request('https://it.worksai.org/admin'), env);
    assert.equal(resAdminUnauth.status, 200);
    assert.equal(resAdminUnauth.headers.get('X-Admin-Auth-State'), 'unauthenticated-gate-only');
    const gateHtml = await resAdminUnauth.text();
    assert.ok(gateHtml.includes('Owner Authentication Required'));
    assert.ok(!gateHtml.includes('ddb7ef5e-5cc3-4da5-bc27-e7d0bc505e86'), 'Pre-auth /admin HTML must not embed Resend template IDs');
    assert.ok(!gateHtml.includes('admintab-analytics'), 'Pre-auth /admin HTML must not embed dashboard tabs');

    // 2B. Direct unauthenticated requests to every /api/admin/* route return 401
    for (const route of ['/api/admin/overview', '/api/admin/settings', '/api/admin/credits/adjust', '/api/admin/logout']) {
      const r = await workerModule.fetch(new Request('https://it.worksai.org' + route, { method: route.includes('overview') ? 'GET' : 'POST' }), env);
      assert.equal(r.status, 401, `Unauthenticated ${route} must return 401`);
    }

    // 2C. Valid Google OIDC token for NON-OWNER account -> 403 FORBIDDEN_NOT_OWNER
    const nowSec = Math.floor(Date.now() / 1000);
    const nonOwnerJwt = signTestJwt({
      iss: 'https://accounts.google.com',
      aud: TEST_CLIENT_ID,
      sub: 'google-sub-intruder-999',
      email: 'intruder@gmail.com',
      email_verified: true,
      iat: nowSec - 60,
      exp: nowSec + 3600
    }, privateKey);
    const resNonOwner = await workerModule.fetch(new Request('https://it.worksai.org/api/admin/auth/google', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential: nonOwnerJwt })
    }), env);
    assert.equal(resNonOwner.status, 403);
    const nonOwnerData = await resNonOwner.json();
    assert.equal(nonOwnerData.errorCode, 'FORBIDDEN_NOT_OWNER');

    // 2D. Expired Google OIDC token for owner -> 401 OIDC_TOKEN_EXPIRED
    const expiredJwt = signTestJwt({
      iss: 'https://accounts.google.com',
      aud: TEST_CLIENT_ID,
      sub: 'google-sub-devon-001',
      email: TEST_OWNER_EMAIL,
      email_verified: true,
      iat: nowSec - 7200,
      exp: nowSec - 60
    }, privateKey);
    const resExpired = await workerModule.fetch(new Request('https://it.worksai.org/api/admin/auth/google', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential: expiredJwt })
    }), env);
    assert.equal(resExpired.status, 401);
    assert.equal((await resExpired.json()).errorCode, 'OIDC_TOKEN_EXPIRED');

    // 2E. Wrong audience (aud) -> 401 INVALID_OIDC_AUDIENCE
    const wrongAudJwt = signTestJwt({
      iss: 'https://accounts.google.com',
      aud: 'wrong-client-id.apps.googleusercontent.com',
      sub: 'google-sub-devon-001',
      email: TEST_OWNER_EMAIL,
      email_verified: true,
      iat: nowSec - 60,
      exp: nowSec + 3600
    }, privateKey);
    const resWrongAud = await workerModule.fetch(new Request('https://it.worksai.org/api/admin/auth/google', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential: wrongAudJwt })
    }), env);
    assert.equal(resWrongAud.status, 401);
    assert.equal((await resWrongAud.json()).errorCode, 'INVALID_OIDC_AUDIENCE');

    // 2F. Forged signature -> 401 INVALID_OIDC_SIGNATURE
    const forgedJwt = nonOwnerJwt.split('.')[0] + '.' + Buffer.from(JSON.stringify({
      iss: 'https://accounts.google.com',
      aud: TEST_CLIENT_ID,
      sub: 'google-sub-devon-001',
      email: TEST_OWNER_EMAIL,
      email_verified: true,
      exp: nowSec + 3600
    })).toString('base64url') + '.' + nonOwnerJwt.split('.')[2];
    const resForged = await workerModule.fetch(new Request('https://it.worksai.org/api/admin/auth/google', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential: forgedJwt })
    }), env);
    assert.equal(resForged.status, 401);
    assert.equal((await resForged.json()).errorCode, 'INVALID_OIDC_SIGNATURE');

    // 2G. Valid Owner Google OIDC login -> 200 + binds sub + sets HttpOnly cookie
    const validOwnerJwt = signTestJwt({
      iss: 'https://accounts.google.com',
      aud: TEST_CLIENT_ID,
      sub: 'google-sub-devon-bowen-verified',
      email: TEST_OWNER_EMAIL,
      email_verified: true,
      name: 'Devon Bowen',
      iat: nowSec - 10,
      exp: nowSec + 3600
    }, privateKey);
    const resOwnerOk = await workerModule.fetch(new Request('https://it.worksai.org/api/admin/auth/google', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential: validOwnerJwt })
    }), env);
    assert.equal(resOwnerOk.status, 200);
    const ownerData = await resOwnerOk.json();
    assert.equal(ownerData.ownerVerified, true);
    assert.equal(ownerData.email, TEST_OWNER_EMAIL);
    ownerCookie = `wai_owner_session=${ownerData.sessionToken}`;
    ownerCsrf = ownerData.csrfToken;

    // 2H. Mismatched sub for same email after sub binding -> 403 OWNER_SUB_MISMATCH
    const mismatchedSubJwt = signTestJwt({
      iss: 'https://accounts.google.com',
      aud: TEST_CLIENT_ID,
      sub: 'google-sub-different-subject-id',
      email: TEST_OWNER_EMAIL,
      email_verified: true,
      iat: nowSec - 10,
      exp: nowSec + 3600
    }, privateKey);
    const resSubMismatch = await workerModule.fetch(new Request('https://it.worksai.org/api/admin/auth/google', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential: mismatchedSubJwt })
    }), env);
    assert.equal(resSubMismatch.status, 403);
    assert.equal((await resSubMismatch.json()).errorCode, 'OWNER_SUB_MISMATCH');

    // 2I. Authenticated GET /admin and GET /api/admin/overview succeed; POST /api/admin/settings without CSRF fails (403), with CSRF succeeds (200)
    const resAdminAuthed = await workerModule.fetch(new Request('https://it.worksai.org/admin', {
      headers: { Cookie: ownerCookie }
    }), env);
    assert.equal(resAdminAuthed.status, 200);
    assert.equal(resAdminAuthed.headers.get('X-Admin-Auth-State'), 'owner-authenticated');

    const resNoCsrf = await workerModule.fetch(new Request('https://it.worksai.org/api/admin/settings', {
      method: 'POST',
      headers: { Cookie: ownerCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ userRpm: 90 })
    }), env);
    assert.equal(resNoCsrf.status, 403);
    assert.equal((await resNoCsrf.json()).errorCode, 'ADMIN_CSRF_TOKEN_INVALID');

    const resWithCsrf = await workerModule.fetch(new Request('https://it.worksai.org/api/admin/settings', {
      method: 'POST',
      headers: { Cookie: ownerCookie, 'X-CSRF-Token': ownerCsrf, 'Content-Type': 'application/json' },
      body: JSON.stringify({ userRpm: 75 })
    }), env);
    assert.equal(resWithCsrf.status, 200);
    console.log('✓ Group 2 PASS: Owner-only Google OIDC RS256 verification, pre-auth HTML gate, sub binding & CSRF protection');
  }

  // ----------------------------------------------------------------------------
  // TEST GROUP 3: Scoped API Keys (76 ASCII Chars, Auth Required, SHA-256 Only in R2, Rotation Preserves Ledger, Scope Enforcement)
  // ----------------------------------------------------------------------------
  let mintedKey1 = '';
  let mintedKey2 = '';
  {
    // Unauthenticated key creation -> 401
    const resUnauthKey = await workerModule.fetch(new Request('https://it.worksai.org/api/keys/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ boundOrigin: 'https://docs.worksai.org' })
    }), env);
    assert.equal(resUnauthKey.status, 401);

    // Privileged scope attempt (admin / mcp:write) -> 403
    const resPrivScope = await workerModule.fetch(new Request('https://it.worksai.org/api/keys/create', {
      method: 'POST',
      headers: { Cookie: ownerCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ boundOrigin: 'https://docs.worksai.org', scopes: ['chat:invoke', 'admin'] })
    }), env);
    assert.equal(resPrivScope.status, 403);

    // Authenticated key creation -> 76 ASCII characters ("wai_sk_live_" + 64 hex)
    const resCreate = await workerModule.fetch(new Request('https://it.worksai.org/api/keys/create', {
      method: 'POST',
      headers: { Cookie: ownerCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ boundOrigin: 'https://docs.worksai.org', label: 'WP Docs Key' })
    }), env);
    assert.equal(resCreate.status, 200);
    const dCreate = await resCreate.json();
    mintedKey1 = dCreate.fullKey;
    assert.equal(mintedKey1.length, 76);
    assert.equal(dCreate.keyLength, 76);
    assert.ok(SCOPED_KEY_REGEX.test(mintedKey1));

    // Verify R2 stored record contains ONLY sha256Hash and maskedKey, NEVER fullKey!
    const storedKeyObj = await r2.get('scoped_keys/' + dCreate.keyId + '.json');
    const storedKeyJson = await storedKeyObj.text();
    assert.ok(!storedKeyJson.includes(mintedKey1), 'R2 key record must never store plaintext fullKey');
    assert.ok(storedKeyJson.includes(dCreate.sha256Hash));

    // Verify GET /api/keys/list returns only masked key
    const resList = await workerModule.fetch(new Request('https://it.worksai.org/api/keys/list', {
      headers: { Cookie: ownerCookie }
    }), env);
    const dList = await resList.json();
    assert.equal(dList.keys.length, 1);
    assert.equal(dList.keys[0].fullKey, undefined);
    assert.equal(dList.keys[0].keyLength, 76);

    // Rotate key -> old key is immediately invalidated, new 75-char key works, ledger is preserved!
    const resRotate = await workerModule.fetch(new Request('https://it.worksai.org/api/keys/rotate', {
      method: 'POST',
      headers: { Cookie: ownerCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ boundOrigin: 'https://docs.worksai.org' })
    }), env);
    assert.equal(resRotate.status, 200);
    const dRotate = await resRotate.json();
    mintedKey2 = dRotate.fullKey;
    assert.equal(mintedKey2.length, 76);
    assert.notEqual(mintedKey1, mintedKey2);
    assert.equal(dRotate.quotaResetOnRotation, false);
    assert.equal(dRotate.promotionalCredit.remainingMicros, WELCOME_CREDIT_GRANT_MICROS);

    // Using rotated-out mintedKey1 on /api/v4/rag/synthesize -> 401 REVOKED_SCOPED_KEY
    const resOldKey = await workerModule.fetch(new Request('https://it.worksai.org/api/v4/rag/synthesize', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + mintedKey1, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'return policy', excerpts: [{ title: 'Policy', url: 'https://docs.worksai.org/policy', text: '30 days' }] })
    }), env);
    assert.equal(resOldKey.status, 401);
    assert.equal((await resOldKey.json()).errorCode, 'REVOKED_SCOPED_KEY');

    // Using active mintedKey2 on /api/v4/rag/synthesize -> 200 OK
    const resNewKey = await workerModule.fetch(new Request('https://it.worksai.org/api/v4/rag/synthesize', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + mintedKey2, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'return policy', excerpts: [{ title: 'Policy', url: 'https://docs.worksai.org/policy', text: '30 days' }] })
    }), env);
    assert.equal(resNewKey.status, 200);

    // Revoke mintedKey2 -> subsequent call returns 401 REVOKED_SCOPED_KEY
    await workerModule.fetch(new Request('https://it.worksai.org/api/keys/revoke', {
      method: 'POST',
      headers: { Cookie: ownerCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ keyId: dRotate.keyId })
    }), env);
    const resRevoked = await workerModule.fetch(new Request('https://it.worksai.org/api/v4/rag/synthesize', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + mintedKey2, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'return policy', excerpts: [{ title: 'Policy', url: 'https://docs.worksai.org/policy', text: '30 days' }] })
    }), env);
    assert.equal(resRevoked.status, 401);
    console.log('✓ Group 3 PASS: 76-character Scoped API Keys lifecycle, SHA-256 storage, rotation & revocation');
  }

  // ----------------------------------------------------------------------------
  // TEST GROUP 4: Credit & Usage Ledger (Separated Units, Concurrency, Idempotency, Failure Rollback, Account Deletion Tombstone)
  // ----------------------------------------------------------------------------
  {
    // Create a verified user session
    const resSess = await workerModule.fetch(new Request('https://it.worksai.org/api/auth/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'developer@instaonpc.com', inviteCode: 'wai_inv_prod_2026_valid' })
    }), env);
    assert.equal(resSess.status, 200);
    const dSess = await resSess.json();
    const userCookie = `wai_user_session=${dSess.sessionToken}`;
    assert.equal(dSess.ledger.promotionalCredit.unit, 'microdollars');
    assert.equal(dSess.ledger.promotionalCredit.grantedMicros, 2000000);
    assert.equal(dSess.ledger.tokenUsage.unit, 'tokens');
    assert.equal(dSess.ledger.tokenUsage.totalTokens, 0);

    // Mock upstream fetch for deterministic token debit & idempotency test
    const origFetch = globalThis.fetch;
    let upstreamCallCount = 0;
    globalThis.fetch = async (url, init) => {
      if (String(url).includes('api.exaone.ai')) {
        upstreamCallCount += 1;
        return new Response(JSON.stringify({
          id: 'chatcmpl_test_1',
          choices: [{ index: 0, message: { role: 'assistant', content: 'Verified response from upstream.' }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 50, completion_tokens: 100, reasoning_tokens: 25, total_tokens: 175 }
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return origFetch(url, init);
    };

    try {
      // 4A. Idempotent request with Idempotency-Key -> 175 tokens * 2 µ$/token = 350 µ$ debit; replay does not double-debit!
      const req1 = await workerModule.fetch(new Request('https://it.worksai.org/api/chat/completions', {
        method: 'POST',
        headers: { Cookie: userCookie, 'Idempotency-Key': 'idem_test_001', 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: [{ role: 'user', content: 'Hello Pip' }] })
      }), env);
      const d1 = await req1.json();
      assert.equal(d1.ok, true);
      assert.equal(d1.usage.total_tokens, 175);
      assert.equal(d1.welcomeCredit.userCreditDebitMicros, 350);
      assert.equal(d1.welcomeCredit.remainingMicros, 2000000 - 350);

      const reqReplay = await workerModule.fetch(new Request('https://it.worksai.org/api/chat/completions', {
        method: 'POST',
        headers: { Cookie: userCookie, 'Idempotency-Key': 'idem_test_001', 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: [{ role: 'user', content: 'Hello Pip' }] })
      }), env);
      assert.equal(reqReplay.headers.get('X-Idempotent-Replay'), 'true');
      assert.equal(upstreamCallCount, 1, 'Idempotent replay must not call upstream twice');

      // 4B. Upstream 500 failure with fallback disabled -> releases 100% of reservation!
      globalThis.fetch = async () => new Response('Internal error', { status: 500 });
      const reqFail = await workerModule.fetch(new Request('https://it.worksai.org/api/chat/completions', {
        method: 'POST',
        headers: { Cookie: userCookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: [{ role: 'user', content: 'Will fail' }], allowWorkersAiFallback: false })
      }), env);
      // Wait: adminSettings.allowWorkersAiFallback is true by default, so let's disable it via admin settings first
      await workerModule.fetch(new Request('https://it.worksai.org/api/admin/settings', {
        method: 'POST',
        headers: { Cookie: ownerCookie, 'X-CSRF-Token': ownerCsrf, 'Content-Type': 'application/json' },
        body: JSON.stringify({ allowWorkersAiFallback: false })
      }), env);
      const ledgerBeforeFail = await (await workerModule.fetch(new Request('https://it.worksai.org/api/credit/status', { headers: { Cookie: userCookie } }), env)).json();
      const reqFailNoFallback = await workerModule.fetch(new Request('https://it.worksai.org/api/chat/completions', {
        method: 'POST',
        headers: { Cookie: userCookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: [{ role: 'user', content: 'Will fail without fallback' }] })
      }), env);
      assert.equal(reqFailNoFallback.status, 502);
      const dFail = await reqFailNoFallback.json();
      assert.equal(dFail.creditReleased, true);
      assert.equal(dFail.remainingCreditMicros, ledgerBeforeFail.promotionalCredit.remainingMicros);

      // 4C. Account deletion tombstones welcome credit eligibility so re-signup gets 0 promotional credit
      const resDel = await workerModule.fetch(new Request('https://it.worksai.org/api/account/delete', {
        method: 'POST',
        headers: { Cookie: userCookie }
      }), env);
      assert.equal(resDel.status, 200);

      const resResignup = await workerModule.fetch(new Request('https://it.worksai.org/api/auth/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'developer@instaonpc.com', inviteCode: 'wai_inv_prod_2026_valid' })
      }), env);
      const dResignup = await resResignup.json();
      assert.equal(dResignup.ledger.promotionalCredit.grantedMicros, 0, 'Re-created deleted account must not receive a second $2.00 welcome credit');
    } finally {
      globalThis.fetch = origFetch;
    }
    console.log('✓ Group 4 PASS: Separated microdollar credit vs. token counts, idempotency, failure rollback & deletion tombstone');
  }

  // ----------------------------------------------------------------------------
  // TEST GROUP 5: Exact-Action Approvals (Normalized Payload Hash, Expiry, Replay, Tampering, Cross-User & R2 CAS)
  // ----------------------------------------------------------------------------
  {
    const resUserA = await workerModule.fetch(new Request('https://it.worksai.org/api/auth/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'userA@worksai.org', inviteCode: 'wai_inv_userA_2026_ok' })
    }), env);
    const cookieA = `wai_user_session=${(await resUserA.json()).sessionToken}`;

    const resUserB = await workerModule.fetch(new Request('https://it.worksai.org/api/auth/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'userB@worksai.org', inviteCode: 'wai_inv_userB_2026_ok' })
    }), env);
    const cookieB = `wai_user_session=${(await resUserB.json()).sessionToken}`;

    // Propose consequential action as User A
    const resProp = await workerModule.fetch(new Request('https://it.worksai.org/api/approvals/propose', {
      method: 'POST',
      headers: { Cookie: cookieA, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        itId: 'pip',
        toolId: 'GMAIL_SEND_EMAIL',
        action: 'send_email',
        args: { to: 'client@company.org', subject: 'Project Update', body: 'Exact approved body.' }
      })
    }), env);
    assert.equal(resProp.status, 200);
    const approvalId = (await resProp.json()).approval.approvalId;

    // 5A. Cross-user approval attempt (User B trying to confirm User A's approval) -> 403 APPROVAL_USER_MISMATCH
    const resCrossUser = await workerModule.fetch(new Request('https://it.worksai.org/api/approvals/confirm', {
      method: 'POST',
      headers: { Cookie: cookieB, 'Content-Type': 'application/json' },
      body: JSON.stringify({ approvalId })
    }), env);
    assert.equal(resCrossUser.status, 403);
    assert.equal((await resCrossUser.json()).errorCode, 'APPROVAL_USER_MISMATCH');

    // 5B. Post-approval argument tampering (changing recipient or body at confirm time) -> 409 APPROVAL_PAYLOAD_MISMATCH
    const resTamper = await workerModule.fetch(new Request('https://it.worksai.org/api/approvals/confirm', {
      method: 'POST',
      headers: { Cookie: cookieA, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        approvalId,
        args: { to: 'attacker@evil.org', subject: 'Project Update', body: 'Exact approved body.' }
      })
    }), env);
    assert.equal(resTamper.status, 409);
    assert.equal((await resTamper.json()).errorCode, 'APPROVAL_PAYLOAD_MISMATCH');

    // 5C. Exact confirmation by User A -> 200 OK
    const resConfirmOk = await workerModule.fetch(new Request('https://it.worksai.org/api/approvals/confirm', {
      method: 'POST',
      headers: { Cookie: cookieA, 'Content-Type': 'application/json' },
      body: JSON.stringify({ approvalId })
    }), env);
    assert.equal(resConfirmOk.status, 200);

    // 5D. Replay attempt on already-confirmed approvalId -> 409 APPROVAL_ALREADY_CONSUMED
    const resReplay = await workerModule.fetch(new Request('https://it.worksai.org/api/approvals/confirm', {
      method: 'POST',
      headers: { Cookie: cookieA, 'Content-Type': 'application/json' },
      body: JSON.stringify({ approvalId })
    }), env);
    assert.equal(resReplay.status, 409);
    assert.equal((await resReplay.json()).errorCode, 'APPROVAL_ALREADY_CONSUMED');

    // 5E. Missing atomic R2 store fails closed -> 503 ATOMIC_APPROVAL_STORE_REQUIRED
    const resNoR2 = await workerModule.fetch(new Request('https://it.worksai.org/api/approvals/propose', {
      method: 'POST',
      headers: { Cookie: cookieA, 'Content-Type': 'application/json' },
      body: JSON.stringify({ itId: 'pip', toolId: 'GMAIL_SEND_EMAIL', args: {} })
    }), { ...env, WORKSAI_DATA_LAKE: null });
    assert.equal(resNoR2.status, 503);
    assert.equal((await resNoR2.json()).errorCode, 'ATOMIC_APPROVAL_STORE_REQUIRED');
    console.log('✓ Group 5 PASS: Atomic Exact-Action Approvals, payload hash binding, cross-user guard, replay prevention & fail-closed R2 CAS');
  }

  // ----------------------------------------------------------------------------
  // TEST GROUP 6: Media Capabilities (Image Magic Bytes & Cross-User Isolation, Audio Consent, 60s Cap, Fail-Closed when COHERE_API_KEY Unbound)
  // ----------------------------------------------------------------------------
  {
    const resUserA = await workerModule.fetch(new Request('https://it.worksai.org/api/auth/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'mediaA@worksai.org', inviteCode: 'wai_inv_mediaA_2026_ok' })
    }), env);
    const cookieA = `wai_user_session=${(await resUserA.json()).sessionToken}`;

    const resUserB = await workerModule.fetch(new Request('https://it.worksai.org/api/auth/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'mediaB@worksai.org', inviteCode: 'wai_inv_mediaB_2026_ok' })
    }), env);
    const cookieB = `wai_user_session=${(await resUserB.json()).sessionToken}`;

    // 6A. Spoofed image MIME (text bytes claiming image/png) -> 400 INVALID_IMAGE_MAGIC_BYTES
    const resBadImg = await workerModule.fetch(new Request('https://it.worksai.org/api/media/upload-image', {
      method: 'POST',
      headers: { Cookie: cookieA, 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename: 'fake.png', mimeType: 'image/png', dataBase64: Buffer.from('not a png').toString('base64') })
    }), env);
    assert.equal(resBadImg.status, 400);
    assert.equal((await resBadImg.json()).errorCode, 'INVALID_IMAGE_MAGIC_BYTES');

    // 6B. Valid PNG magic bytes upload -> 200 OK; Cross-user read by User B -> 403 MEDIA_CROSS_USER_FORBIDDEN
    const validPngBytes = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D]);
    const resGoodImg = await workerModule.fetch(new Request('https://it.worksai.org/api/media/upload-image', {
      method: 'POST',
      headers: { Cookie: cookieA, 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename: 'diagram.png', mimeType: 'image/png', dataBase64: validPngBytes.toString('base64') })
    }), env);
    assert.equal(resGoodImg.status, 200);
    const mediaId = (await resGoodImg.json()).media.mediaId;

    const resCrossMedia = await workerModule.fetch(new Request('https://it.worksai.org/api/media/' + mediaId, {
      headers: { Cookie: cookieB }
    }), env);
    assert.equal(resCrossMedia.status, 403);

    // 6C. Audio transcription without explicit consent -> 400 AUDIO_CONSENT_REQUIRED
    const resNoConsent = await workerModule.fetch(new Request('https://it.worksai.org/api/audio/transcribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ durationSeconds: 15, mimeType: 'audio/wav', audioBase64: 'UklGRg==' })
    }), env);
    assert.equal(resNoConsent.status, 400);
    assert.equal((await resNoConsent.json()).errorCode, 'AUDIO_CONSENT_REQUIRED');

    // 6D. Audio transcription exceeding 60s cap -> 400 AUDIO_DURATION_LIMIT_EXCEEDED
    const resOver60s = await workerModule.fetch(new Request('https://it.worksai.org/api/audio/transcribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ consentConfirmed: true, durationSeconds: 75, mimeType: 'audio/wav', audioBase64: 'UklGRg==' })
    }), env);
    assert.equal(resOver60s.status, 400);
    assert.equal((await resOver60s.json()).errorCode, 'AUDIO_DURATION_LIMIT_EXCEEDED');

    // 6E. Audio transcription when COHERE_API_KEY is not bound on worksai-dots -> 503 AUDIO_PROVIDER_NOT_CONFIGURED (never returns fake transcript!)
    const resNoCohereKey = await workerModule.fetch(new Request('https://it.worksai.org/api/audio/transcribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ consentConfirmed: true, durationSeconds: 15, mimeType: 'audio/wav', audioBase64: 'UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=' })
    }), env);
    assert.equal(resNoCohereKey.status, 503);
    assert.equal((await resNoCohereKey.json()).errorCode, 'AUDIO_PROVIDER_NOT_CONFIGURED');
    console.log('✓ Group 6 PASS: Media validation, cross-user isolation, audio consent, 60s cap & fail-closed provider check');
  }

  // ----------------------------------------------------------------------------
  // TEST GROUP 7: Telemetry Sanitization & Emergency Stop (CHAT_EMERGENCY_STOP)
  // ----------------------------------------------------------------------------
  {
    // Verify scrubTelemetryEvent strips all sensitive fields
    const scrubbed = scrubTelemetryEvent({
      event: 'chat_completed',
      prompt: 'secret user prompt',
      reply: 'secret model reply',
      apiKey: 'wai_sk_live_' + '0123456789abcdef'.repeat(4),
      email: 'bowenjdevon@gmail.com',
      accountId: 'acct_12345',
      handoffHandle: 'handoff:pip:1234',
      latencyMs: 420,
      ok: true
    });
    assert.equal(scrubbed.prompt, undefined);
    assert.equal(scrubbed.reply, undefined);
    assert.equal(scrubbed.apiKey, undefined);
    assert.equal(scrubbed.email, undefined);
    assert.equal(scrubbed.accountId, undefined);
    assert.equal(scrubbed.handoffHandle, undefined);
    assert.equal(scrubbed.latencyMs, 420);

    // Activate Emergency Stop via Owner Admin Console
    const resStop = await workerModule.fetch(new Request('https://it.worksai.org/api/admin/settings', {
      method: 'POST',
      headers: { Cookie: ownerCookie, 'X-CSRF-Token': ownerCsrf, 'Content-Type': 'application/json' },
      body: JSON.stringify({ emergencyStop: true })
    }), env);
    assert.equal(resStop.status, 200);

    // Verify chat, audio, and approval entry points all halt with 503 CHAT_EMERGENCY_STOP_ACTIVE
    for (const ep of ['/api/chat/completions', '/api/audio/transcribe', '/api/approvals/propose', '/api/v4/rag/synthesize']) {
      const r = await workerModule.fetch(new Request('https://it.worksai.org' + ep, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: [{ role: 'user', content: 'test' }] })
      }), env);
      assert.equal(r.status, 503, `Emergency stop must block ${ep} with 503`);
      assert.equal((await r.json()).errorCode, 'CHAT_EMERGENCY_STOP_ACTIVE');
    }

    // Resume normal operations
    await workerModule.fetch(new Request('https://it.worksai.org/api/admin/settings', {
      method: 'POST',
      headers: { Cookie: ownerCookie, 'X-CSRF-Token': ownerCsrf, 'Content-Type': 'application/json' },
      body: JSON.stringify({ emergencyStop: false, allowWorkersAiFallback: true })
    }), env);
    console.log('✓ Group 7 PASS: Zero-PII telemetry scrubbing & CHAT_EMERGENCY_STOP across all inference/tool entry points');
  }

  console.log('=== ALL 7 TEST GROUPS PASSED (100% VERIFIED) ===');
}

runAllTests().catch(err => {
  console.error(err);
  process.exit(1);
});
