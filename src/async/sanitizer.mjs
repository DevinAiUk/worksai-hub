/**
 * Centralized Data Sanitization & GCP/Cloud Credential Scrubbing Pipeline
 * Enforced across WorksAI Hub, Composio MCP connected sources, Data Lake ingestion,
 * Desktop Sync (`open-dot`), and privacy-safe usage telemetry.
 */

export const SANITIZER_SECRET_RULES = Object.freeze([
  { type: "GCP_API_KEY", pattern: "\\bAIza[0-9A-Za-z_-]{35}\\b", flags: "g", replacement: "[REDACTED_GCP_API_KEY]" },
  { type: "GCP_OAUTH_CLIENT_SECRET", pattern: "\\bGOCSPX-[0-9A-Za-z_-]{20,}\\b", flags: "g", replacement: "[REDACTED_GCP_OAUTH_SECRET]" },
  { type: "GCP_OAUTH_ACCESS_TOKEN", pattern: "\\bya29\\.[0-9A-Za-z_-]{20,}\\b", flags: "g", replacement: "[REDACTED_GCP_OAUTH_TOKEN]" },
  { type: "GCP_OAUTH_REFRESH_TOKEN", pattern: "\\b1//[0-9A-Za-z_-]{20,}\\b", flags: "g", replacement: "[REDACTED_GCP_REFRESH_TOKEN]" },
  { type: "GCP_SERVICE_ACCOUNT_EMAIL", pattern: "\\b[a-z0-9-]+@[a-z0-9-]+\\.iam\\.gserviceaccount\\.com\\b", flags: "gi", replacement: "[REDACTED_GCP_SERVICE_ACCOUNT]" },
  { type: "GCP_OAUTH_CLIENT_ID", pattern: "\\b\\d{10,}-[a-z0-9]{16,}\\.apps\\.googleusercontent\\.com\\b", flags: "gi", replacement: "[REDACTED_GCP_CLIENT_ID]" },
  { type: "GCP_SERVICE_ACCOUNT_PRIVATE_KEY_FIELD", pattern: '"private_key"\\s*:\\s*"[^"]{32,}"', flags: "g", replacement: '"private_key":"[REDACTED_PRIVATE_KEY]"' },
  { type: "GCP_SERVICE_ACCOUNT_KEY_ID_FIELD", pattern: '"private_key_id"\\s*:\\s*"[0-9a-f]{16,}"', flags: "gi", replacement: '"private_key_id":"[REDACTED_KEY_ID]"' },
  { type: "PEM_PRIVATE_KEY", pattern: "-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\\s\\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----", flags: "g", replacement: "[REDACTED_PRIVATE_KEY]" },
  { type: "WORKSAI_SCOPED_KEY", pattern: "\\bwai_sk_live_[0-9a-f]{32,}\\b", flags: "g", replacement: "[REDACTED_WORKSAI_KEY]" },
  { type: "WORKSAI_INVITE_CODE", pattern: "\\bwai_inv_[0-9a-f]{24,}\\b", flags: "g", replacement: "[REDACTED_WORKSAI_INVITE]" },
  { type: "OPENAI_OR_OPENROUTER_KEY", pattern: "\\bsk-(?:proj-|live-|test-|or-v1-)?[A-Za-z0-9_-]{16,}\\b", flags: "g", replacement: "[REDACTED_API_KEY]" },
  { type: "GITHUB_TOKEN", pattern: "\\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,})\\b", flags: "g", replacement: "[REDACTED_GITHUB_TOKEN]" },
  { type: "AWS_ACCESS_KEY", pattern: "\\b(?:AKIA|ASIA)[0-9A-Z]{16}\\b", flags: "g", replacement: "[REDACTED_AWS_KEY]" },
  { type: "SLACK_TOKEN", pattern: "\\bxox[baprs]-[A-Za-z0-9-]{10,}\\b", flags: "g", replacement: "[REDACTED_SLACK_TOKEN]" },
  { type: "COMPOSIO_API_KEY", pattern: "\\bck_[A-Za-z0-9_-]{16,}\\b", flags: "g", replacement: "[REDACTED_COMPOSIO_KEY]" },
  { type: "RESEND_API_KEY", pattern: "\\bre_[A-Za-z0-9_]{20,}\\b", flags: "g", replacement: "[REDACTED_RESEND_KEY]" },
  { type: "BEARER_OR_JWT", pattern: "\\b(?:wai_prod_v1|wai_demo_v1|wai_appr_v1|wai_v1|ws_ses_v2|eyJ[A-Za-z0-9_-]{10,})\\.[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}\\b", flags: "g", replacement: "[REDACTED_SESSION_TOKEN]" },
  { type: "DATABASE_URI", pattern: "\\b(?:postgres|postgresql|mysql|mongodb(?:\\+srv)?|redis):\\/\\/[^\\s\"'<>]+", flags: "gi", replacement: "[REDACTED_DATABASE_URI]" },
  { type: "GOOGLE_DRIVE_OUID", pattern: "([?&]ouid=)\\d+", flags: "gi", replacement: "$1[REDACTED_OUID]" }
]);

export const SANITIZER_PII_RULES = Object.freeze([
  { type: "EMAIL_PII", pattern: "\\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}\\b", flags: "g", replacement: "[REDACTED_EMAIL]" },
  { type: "PHONE_PII", pattern: "\\b(?:\\+?1[-.\\s]?)?\\(?[2-9][0-9]{2}\\)?[-.\\s][2-9][0-9]{2}[-.\\s][0-9]{4}\\b", flags: "g", replacement: "[REDACTED_PHONE]" }
]);

const SENSITIVE_OBJECT_KEYS = new Set([
  "accesstoken",
  "access_token",
  "refreshtoken",
  "refresh_token",
  "clientsecret",
  "client_secret",
  "privatekey",
  "private_key",
  "private_key_id",
  "apikey",
  "api_key",
  "x-api-key",
  "authorization",
  "secret",
  "password",
  "passwordhash"
]);

/**
 * Deterministically scrub GCP credentials, API keys, private keys, and optional PII from text.
 */
export function sanitizeText(rawText, options = {}) {
  const { redactPii = false, redactClientIds = true } = options;
  let scrubbed = String(rawText ?? "");
  const detections = new Set();
  let redactedCount = 0;

  const rules = redactPii
    ? [...SANITIZER_SECRET_RULES, ...SANITIZER_PII_RULES]
    : [...SANITIZER_SECRET_RULES];

  for (const rule of rules) {
    if (!redactClientIds && rule.type === "GCP_OAUTH_CLIENT_ID") continue;
    const re = new RegExp(rule.pattern, rule.flags);
    const matches = scrubbed.match(re);
    if (matches && matches.length > 0) {
      detections.add(rule.type);
      redactedCount += matches.length;
      scrubbed = scrubbed.replace(re, rule.replacement);
    }
  }

  return {
    sanitizedText: scrubbed,
    detections: Array.from(detections),
    redactedCount
  };
}

/**
 * Recursively sanitize connected-source objects, arrays, and nested payloads.
 */
export function sanitizePayloadDeep(input, options = {}) {
  const {
    redactPii = false,
    redactClientIds = true,
    stripSensitiveKeys = true,
    maxDepth = 16
  } = options;
  const detections = new Set();
  let redactedCount = 0;

  function walk(val, depth) {
    if (depth > maxDepth) return "[TRUNCATED_DEPTH]";
    if (typeof val === "string") {
      const res = sanitizeText(val, { redactPii, redactClientIds });
      for (const d of res.detections) detections.add(d);
      redactedCount += res.redactedCount;
      return res.sanitizedText;
    }
    if (Array.isArray(val)) {
      return val.map((item) => walk(item, depth + 1));
    }
    if (val && typeof val === "object") {
      const out = {};
      for (const [k, v] of Object.entries(val)) {
        const lowerKey = k.toLowerCase();
        if (stripSensitiveKeys && SENSITIVE_OBJECT_KEYS.has(lowerKey) && v !== undefined && v !== null && v !== "") {
          detections.add("SENSITIVE_FIELD:" + k);
          redactedCount += 1;
          out[k] = "[REDACTED_CREDENTIAL]";
        } else {
          out[k] = walk(v, depth + 1);
        }
      }
      return out;
    }
    return val;
  }

  const sanitized = walk(input, 0);
  return {
    sanitized,
    detections: Array.from(detections),
    redactedCount
  };
}

/**
 * Detect unredacted credential material in raw ingestion payloads (fail-closed policy).
 */
export function detectUnredactedSecrets(rawText, options = {}) {
  const { includeClientIds = false } = options;
  const text = String(rawText ?? "");
  const detections = [];

  for (const rule of SANITIZER_SECRET_RULES) {
    if (!includeClientIds && (rule.type === "GCP_OAUTH_CLIENT_ID" || rule.type === "GOOGLE_DRIVE_OUID")) {
      continue;
    }
    const re = new RegExp(rule.pattern, rule.flags);
    if (re.test(text)) {
      detections.push(rule.type);
    }
  }

  if (/"type"\s*:\s*"service_account"/i.test(text)) {
    detections.push("GCP_SERVICE_ACCOUNT_JSON");
  }

  return {
    hasSecrets: detections.length > 0,
    detections: Array.from(new Set(detections))
  };
}
