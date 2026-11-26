-- WorksAI Hub & ITs Async Dots Migration (0004_async_dots_invites_downloads.sql)
-- Non-destructive isolated schema `worksai_hub` on Neon Postgres

CREATE SCHEMA IF NOT EXISTS worksai_hub;

ALTER TABLE IF EXISTS worksai_hub.users
  ADD COLUMN IF NOT EXISTS google_sub TEXT;

ALTER TABLE IF EXISTS worksai_hub.sessions
  ADD COLUMN IF NOT EXISTS auth_provider TEXT NOT NULL DEFAULT 'email';

CREATE TABLE IF NOT EXISTS worksai_hub.scoped_api_keys (
  key_id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  tenant_id TEXT NOT NULL DEFAULT 'tenant-worksai-prod',
  masked_key TEXT NOT NULL,
  sha256_hash TEXT NOT NULL UNIQUE,
  bound_origin TEXT NOT NULL,
  label TEXT NOT NULL,
  scopes JSONB NOT NULL DEFAULT '["chat:invoke","rag:query","rag:manage","mcp:read"]'::jsonb,
  key_length INTEGER NOT NULL DEFAULT 76,
  usage_count INTEGER NOT NULL DEFAULT 0,
  last_used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked BOOLEAN NOT NULL DEFAULT FALSE,
  revoked_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_worksai_scoped_keys_account
  ON worksai_hub.scoped_api_keys (account_id, revoked);

CREATE TABLE IF NOT EXISTS worksai_hub.user_invites (
  invite_id TEXT PRIMARY KEY,
  masked_code TEXT NOT NULL,
  sha256_hash TEXT NOT NULL UNIQUE,
  issuer_user_id TEXT NOT NULL,
  tenant_id TEXT NOT NULL DEFAULT 'tenant-worksai-prod',
  bound_email TEXT,
  assigned_role TEXT NOT NULL DEFAULT 'member',
  label TEXT NOT NULL DEFAULT 'Workspace Invite',
  max_uses INTEGER NOT NULL DEFAULT 1,
  redeemed_count INTEGER NOT NULL DEFAULT 0,
  welcome_credit_micros BIGINT NOT NULL DEFAULT 2000000,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked BOOLEAN NOT NULL DEFAULT FALSE,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_worksai_user_invites_status
  ON worksai_hub.user_invites (revoked, expires_at);

CREATE TABLE IF NOT EXISTS worksai_hub.dot_async_runs (
  run_id TEXT PRIMARY KEY,
  dot_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  composio_session_id TEXT,
  pending_card JSONB,
  steps_completed INTEGER NOT NULL DEFAULT 0,
  result_summary TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_worksai_dot_runs_user
  ON worksai_hub.dot_async_runs (user_id, dot_id, status);

CREATE TABLE IF NOT EXISTS worksai_hub.download_events (
  event_id TEXT PRIMARY KEY,
  artifact_slug TEXT NOT NULL,
  version TEXT NOT NULL,
  arch TEXT NOT NULL DEFAULT 'arm64',
  signed_token_id TEXT NOT NULL,
  sha256_verified BOOLEAN NOT NULL DEFAULT TRUE,
  actor_hash TEXT NOT NULL,
  surface TEXT NOT NULL DEFAULT 'worksai.org',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_worksai_download_events_artifact
  ON worksai_hub.download_events (artifact_slug, arch, created_at DESC);
