/**
 * Drizzle ORM Schema for WorksAI Hub, ITs Workspace & Data Lake Platform (`worksai.org` & `it.worksai.org`)
 * Isolated inside PostgreSQL schema `worksai_hub` on Neon Postgres (`flat-art-36324621`)
 * so existing production tables in `public` and `neon_auth` are never modified.
 *
 * Adapted from apptension/saas-boilerplate (MIT) — replaces Django models with
 * TypeScript + Drizzle ORM + Better Auth + Async IT Dots + Data Lake full-text indexing.
 */

export interface WorksAiTenant {
  id: string;
  slug: string;
  name: string;
  plan: "community_mit" | "pro_workspace";
  isDemo: boolean;
  createdAt: string;
}

export interface BetterAuthUser {
  id: string;
  email: string;
  name: string;
  emailVerified: boolean;
  image?: string | null;
  googleSub?: string | null;
  defaultTenantId: string;
  role: "admin" | "member" | "viewer" | "owner" | "editor";
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BetterAuthSession {
  id: string;
  userId: string;
  tenantId: string;
  token: string;
  expiresAt: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  authProvider?: "email" | "google_oidc" | "google_pkce" | "invite";
  createdAt: string;
}

export interface WorksAiAppRecord {
  id: string;
  slug: string;
  name: string;
  category: string;
  categorySlug: string;
  tagline: string;
  valueProposition: string;
  upstreamName: string;
  upstreamUrl: string;
  upstreamCommit: string;
  upstreamLicense: "MIT";
  githubUrl: string;
  localCommitSha: string;
  githubCommitSha: string;
  subdomain: string;
  appUrl: string;
  portfolioUrl: string;
}

export interface DataLakeSource {
  id: string;
  tenantId: string;
  name: string;
  sourceType: "markdown" | "json" | "csv" | "text";
  appSlug: string;
  r2Bucket: string;
  status: "active" | "paused";
  isDemo: boolean;
  createdAt: string;
}

export interface DataLakeDocument {
  id: string;
  tenantId: string;
  sourceId: string;
  appSlug: string;
  title: string;
  category: string;
  mimeType: "text/markdown" | "application/json" | "text/csv" | "text/plain";
  content: string;
  summary: string;
  tags: string[];
  metadata: Record<string, unknown>;
  r2ObjectKey: string;
  byteSize: number;
  visibility: "tenant_private" | "workspace_shared" | "public_demo";
  isDemo: boolean;
  createdBy: string;
  createdAt: string;
}

export interface WorksAiScopedApiKey {
  keyId: string;
  accountId: string;
  tenantId: string;
  maskedKey: string;
  sha256Hash: string;
  boundOrigin: string;
  label: string;
  scopes: string[];
  keyLength: number;
  usageCount: number;
  lastUsedAt?: string | null;
  createdAt: string;
  expiresAt: string;
  revoked: boolean;
  revokedAt?: string | null;
}

export interface WorksAiUserInvite {
  inviteId: string;
  maskedCode: string;
  sha256Hash: string;
  issuerUserId: string;
  tenantId: string;
  boundEmail?: string | null;
  assignedRole: "member" | "editor" | "viewer";
  label: string;
  maxUses: number;
  redeemedCount: number;
  welcomeCreditMicros: number;
  expiresAt: string;
  revoked: boolean;
  revokedAt?: string | null;
  createdAt: string;
}

export interface WorksAiDotAsyncRun {
  runId: string;
  dotId: string;
  userId: string;
  tenantId: string;
  status: "queued" | "working" | "waiting_approval" | "waiting_connection" | "completed" | "failed" | "paused";
  composioSessionId?: string | null;
  pendingCard?: Record<string, unknown> | null;
  stepsCompleted: number;
  createdAt: string;
  updatedAt: string;
}

export interface WorksAiDownloadEvent {
  eventId: string;
  artifactSlug: string;
  version: string;
  arch: "arm64" | "x64" | "universal" | "noarch";
  signedTokenId: string;
  sha256Verified: boolean;
  actorHash: string;
  surface: string;
  createdAt: string;
}

export const DRIZZLE_TABLE_NAMES = {
  schema: "worksai_hub",
  tenants: "worksai_hub.tenants",
  users: "worksai_hub.users",
  sessions: "worksai_hub.sessions",
  accounts: "worksai_hub.accounts",
  verifications: "worksai_hub.verifications",
  apps: "worksai_hub.apps",
  dataLakeSources: "worksai_hub.data_lake_sources",
  dataLakeDocuments: "worksai_hub.data_lake_documents",
  scopedApiKeys: "worksai_hub.scoped_api_keys",
  userInvites: "worksai_hub.user_invites",
  dotAsyncRuns: "worksai_hub.dot_async_runs",
  downloadEvents: "worksai_hub.download_events",
} as const;
