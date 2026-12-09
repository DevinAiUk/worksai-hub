import "server-only";

const SECRET_RULES: Array<[RegExp, string]> = [
  [/\bAIza[0-9A-Za-z_-]{35}\b/g, "[REDACTED_GCP_API_KEY]"],
  [/\bGOCSPX-[0-9A-Za-z_-]{20,}\b/g, "[REDACTED_GCP_OAUTH_SECRET]"],
  [/\bya29\.[0-9A-Za-z_-]{20,}\b/g, "[REDACTED_GCP_OAUTH_TOKEN]"],
  [/\b1\/\/[0-9A-Za-z_-]{20,}\b/g, "[REDACTED_GCP_REFRESH_TOKEN]"],
  [/\b[a-z0-9-]+@[a-z0-9-]+\.iam\.gserviceaccount\.com\b/gi, "[REDACTED_GCP_SERVICE_ACCOUNT]"],
  [/\b\d{10,}-[a-z0-9]{16,}\.apps\.googleusercontent\.com\b/gi, "[REDACTED_GCP_CLIENT_ID]"],
  [/"private_key"\s*:\s*"[^"]{32,}"/g, '"private_key":"[REDACTED_PRIVATE_KEY]"'],
  [/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, "[REDACTED_PRIVATE_KEY]"],
  [/\bwai_sk_live_[0-9a-f]{32,}\b/g, "[REDACTED_WORKSAI_KEY]"],
  [/\bsk-(?:proj-|live-|test-|or-v1-)?[A-Za-z0-9_-]{16,}\b/g, "[REDACTED_API_KEY]"],
  [/\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g, "[REDACTED_GITHUB_TOKEN]"],
  [/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, "[REDACTED_AWS_KEY]"],
  [/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g, "[REDACTED_SLACK_TOKEN]"],
  [/\b(?:postgres|postgresql|mysql|mongodb(?:\+srv)?|redis):\/\/[^\s"'<>]+/gi, "[REDACTED_DATABASE_URI]"],
  [/([?&]ouid=)\d+/gi, "$1[REDACTED_OUID]"],
];

/** Scrub GCP credentials, API keys, and private keys from connected-source text. */
export function sanitizeConnectedText(raw: string): string {
  let out = String(raw ?? "");
  for (const [re, replacement] of SECRET_RULES) {
    out = out.replace(new RegExp(re.source, re.flags), replacement);
  }
  return out;
}
