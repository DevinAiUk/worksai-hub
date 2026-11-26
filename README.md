# WorksAI Product Hub, Async IT Dots & Data Lake Platform (`worksai.org` & `it.worksai.org`)

Lean TypeScript, Drizzle ORM, Neon Serverless Postgres, WebCrypto Session & Google OIDC/PKCE Auth, Composio MCP Orchestration, and Cloudflare Workers/R2 platform adapted from [apptension/saas-boilerplate](https://github.com/apptension/saas-boilerplate) (MIT License) and paired with the Works AI Apple Silicon desktop runtime.

## Architecture Overview

- **Upstream Foundation**: Adapted from `apptension/saas-boilerplate` (MIT, `Copyright (c) 2023 Apptension`), retaining multi-tenant workspace isolation, authenticated session lifecycle, and CRUD patterns on Cloudflare Workers and Neon Serverless Postgres.
- **Database & ORM**: **Drizzle ORM** (`src/db/schema.ts`) + **Neon Serverless Postgres** (`project_id: flat-art-36324621`, isolated schema `worksai_hub`) storing tenants, users, sessions, scoped API keys (`scoped_api_keys`), user invites (`user_invites`), async dot runs (`dot_async_runs`), download telemetry (`download_events`), and `tsvector` GIN full-text indexed Data Lake documents (`idx_worksai_datalake_fts`).
- **Async IT Dots & Composio MCP**: Background agent runtime (`src/async/dots-runtime.mjs` & `src/async/composio-mcp-bridge.mjs`) aligning web IT assistants (`Pip`, `Scout`, `Mira`, `Patch`, `Sage`) with the Apple Silicon desktop app (`org.worksai.desktop`). Connects to `https://connect.composio.dev/mcp` via Streamable HTTP JSON-RPC 2.0 with session-correlated discovery (`COMPOSIO_SEARCH_TOOLS`, `COMPOSIO_GET_TOOL_SCHEMAS`), explicit `ACTIVE` connection checks (`COMPOSIO_MANAGE_CONNECTIONS`), automatic read execution, and atomic R2 ETag CAS human approval cards for write actions (`COMPOSIO_MULTI_EXECUTE_TOOL`).
- **API & MCP Key + Invite Provisioning**: Async WebCrypto 32-byte CSPRNG Scoped API Keys (`wai_sk_live_<64-hex>`, SHA-256 hash persistence, quota-preserving rotation) and single/multi-use User Invites (`wai_inv_<32-hex>`) exposed via `/api/keys/*`, `/api/invites/*`, and the `/mcp` Architecture Overview (`src/async/auth-keys-invites.mjs`).
- **Google OIDC / PKCE Login & Session Refresh**: Pure WebCrypto RS256 Google OIDC token verification + OAuth 2.0 PKCE authorization flow (`/api/auth/google`, `/api/auth/google/start`, `/api/auth/google/callback`, `/api/auth/refresh`), cleanly separating invited workspace sign-in from owner-only `/admin` governance (`/api/admin/auth/google`).
- **Signed Apple Silicon DMG & Admin Telemetry**: Prominent above-the-fold WorksAI crest and Apple Silicon download bar backed by WebCrypto HMAC-SHA256 signed download tokens (`/api/downloads/macos-arm64`, SHA-256 verification headers) and owner-authenticated `/admin` analytics tracking live downloads, invite redemptions, API key traffic, Composio MCP calls, and per-IT usage (`src/async/downloads-and-telemetry.mjs`).
- **Data Lake & Subdomain Multi-App Routing**: Serves `https://worksai.org`, `https://it.worksai.org`, Data Lake ingestion/search (`/api/datalake/ingest`, `/api/datalake/search`), and 12 dedicated MIT application workspaces (`canvasarch`, `ledgerflow`, `wavecut`, `growthpulse`, `apisync`, `omnidesk`, `graphmind`, `clipguard`, `commandbar`, `linkengine`, `commercecatalog`, `forumpulse`).

## Monorepo Layout (`apps/`)

- `apps/worksai-dots`: Cloudflare Worker + UI powering `https://it.worksai.org` and owner `/admin`.
- `apps/open-dot`: **Works AI** macOS Apple Silicon (`arm64`) Electron + Next.js desktop runtime (`org.worksai.desktop`), hardened-runtime entitlements (`build/entitlements.mac.plist`), `.dmg` codesign/SHA-256 verification (`scripts/desktop-sign-verify.mjs`), and Keychain-sealed `worksai-hub` sync (`src/server/worksai-hub.ts`).
- `apps/worksai-its-chat-wordpress-plugin`: WordPress RAG chat plugin integrated with Scoped API Keys.

## Setup & Verification

```bash
cp .env.example .env
npm run lint
npm run typecheck
npm test
npm run build
```
