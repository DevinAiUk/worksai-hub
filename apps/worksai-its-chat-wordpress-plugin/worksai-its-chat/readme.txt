=== WorksAI ITs Chat ===
Contributors: worksai
Tags: ai, rag, chatbot, mcp, worksai
Requires at least: 6.4
Tested up to: 7.1
Requires PHP: 7.4
Stable tag: 4.4.1
License: MIT
License URI: https://opensource.org/licenses/MIT

Connects your WordPress site to WorksAI ITs with 3-step grounded RAG indexing, Auto task routing, and read-only public visitor protection.

== Description ==

**WorksAI ITs Chat** is an independently installable WordPress plugin that connects your site to WorksAI services (`https://it.worksai.org` and `https://worksai.org`).

Key Capabilities:
* **3-Step Grounded RAG Onboarding**:
  1. **Step 1 — Connect WorksAI**: Authenticate server-side using a 32-byte (64-hex-character) cryptographically random WorksAI site API key (`wai_sk_live_<64-hex>` with `chat:invoke`, `rag:query`, `rag:manage`).
  2. **Step 2 — Choose Knowledge**: Select published pages/posts to index. Drafts, private posts, password-protected pages, admin URLs, customer orders, and secrets are excluded by default.
  3. **Step 3 — Preview & Enable**: Test a live sample question with verified source citations and activate as a Floating Chat Bubble, Gutenberg Block (`worksai/its-chat`), or Shortcode (`[worksai_its_chat]`) once indexing is ready.
* **Retrieval Pipeline & Lifecycle Sync**: Uses HTML-to-text cleanup, 380-character chunking, deterministic 64D feature hashing (stemmed unigrams + character trigrams) combined with lexical term overlap, untrusted-content boundaries (`<untrusted_site_excerpt>`), and versioned deletion tombstones. Reindexes updated pages and purges local chunks and caches when pages are unpublished, trashed, password-protected, or deleted.
* **Site-Owner Governance Controls**:
  * **Pause Chat Toggle**: Instantly pause public chat without deactivating the plugin.
  * **Answer Rules**: Customize assistant tone and fallback escalation instructions.
  * **Configurable "I Couldn't Find This" Content-Gap Report**: Optionally log unanswered visitor topics (truncated to 120 characters with heuristic email/phone pattern redaction).
  * **Source Freshness Indicator**: View exact last-indexed timestamps.
  * **Secret-Free Export/Import**: Export your site configuration JSON without exposing API keys.

== External Services & Privacy Disclosure ==

This plugin connects to external WorksAI services (`https://it.worksai.org` and `https://worksai.org`):
* **What data is sent**: When an administrator indexes approved published pages or when a visitor submits a chat question, the relevant published page excerpts and the visitor's question are transmitted over HTTPS to WorksAI's server-side proxy, which routes text generation through LG AI Research's EXAONE API Platform (`k-exaone_v2.5`) or configured WorksAI fallback models.
* **Credential Storage & Retention**: Your scoped API key is stored server-side in WordPress options (`autoload = 'no'`) and is never sent to browser JavaScript; the WorksAI backend stores only a SHA-256 verification digest. On plugin uninstallation, local RAG tables and options are dropped unless `worksai_its_retain_data_on_uninstall` is enabled; remote namespace records are purged via key revocation or `rag:manage`.
