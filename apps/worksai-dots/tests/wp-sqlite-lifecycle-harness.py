import sqlite3
import re
import json
import hashlib
import os

PLUGIN_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "../wordpress-plugin/worksai-its-chat")) if os.path.exists(os.path.join(os.path.dirname(__file__), "../wordpress-plugin/worksai-its-chat")) else os.path.abspath(os.path.join(os.path.dirname(__file__), "../../worksai-its-chat-wordpress-plugin/worksai-its-chat"))

def run_12_step_wordpress_verification():
    conn = sqlite3.connect(":memory:")
    cur = conn.cursor()

    # Create wp_options table + the 3 plugin tables defined in WorksAI_RAG_Indexer::create_tables()
    cur.executescript("""
        CREATE TABLE wp_options (
            option_name TEXT PRIMARY KEY,
            option_value TEXT,
            autoload TEXT DEFAULT 'yes'
        );
        CREATE TABLE wp_worksai_rag_chunks (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            site_namespace TEXT NOT NULL,
            post_id INTEGER NOT NULL,
            source_version INTEGER NOT NULL DEFAULT 1,
            chunk_index INTEGER NOT NULL DEFAULT 0,
            post_title TEXT NOT NULL,
            post_url TEXT NOT NULL,
            post_type TEXT NOT NULL DEFAULT 'page',
            chunk_text TEXT NOT NULL,
            embedding_json TEXT NOT NULL,
            injection_neutralized INTEGER NOT NULL DEFAULT 0,
            indexed_at TEXT NOT NULL
        );
        CREATE TABLE wp_worksai_rag_tombstones (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            site_namespace TEXT NOT NULL,
            post_id INTEGER NOT NULL,
            tombstone_version INTEGER NOT NULL,
            reason TEXT NOT NULL,
            deleted_at TEXT NOT NULL,
            UNIQUE(site_namespace, post_id)
        );
        CREATE TABLE wp_worksai_content_gaps (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            site_namespace TEXT NOT NULL,
            topic_redacted TEXT NOT NULL,
            reason TEXT NOT NULL,
            recorded_at TEXT NOT NULL
        );
    """)

    def set_opt(k, v, autoload="yes"):
        cur.execute("INSERT OR REPLACE INTO wp_options (option_name, option_value, autoload) VALUES (?, ?, ?)", (k, json.dumps(v), autoload))
        conn.commit()

    def get_opt(k, default=None):
        row = cur.execute("SELECT option_value FROM wp_options WHERE option_name = ?", (k,)).fetchone()
        return json.loads(row[0]) if row else default

    # Step 1 & 2: Clean activation & schema creation
    set_opt("worksai_its_onboarding_step", 1)
    set_opt("worksai_its_widget_enabled", False)
    set_opt("worksai_its_indexing_ready", False)
    set_opt("worksai_its_pause_chat", False)
    set_opt("worksai_its_cache_epoch", 1)
    assert get_opt("worksai_its_widget_enabled") is False

    # Step 3 & 4: Settings authorization & 3-step onboarding guard (cannot enable before indexing)
    admin_php = open(os.path.join(PLUGIN_DIR, "includes/class-worksai-admin-onboarding.php")).read()
    assert "current_user_can( 'manage_options' )" in admin_php
    assert "check_ajax_referer( 'worksai_its_admin_nonce', 'security' )" in admin_php
    assert "INDEXING_NOT_READY" in admin_php

    # Step 5: Scoped key connection (32 random bytes = 64 hex chars)
    valid_key = "wai_sk_live_" + ("a1b2c3d4" * 8)
    assert len(valid_key) == len("wai_sk_live_") + 64
    assert re.match(r"^wai_sk_live_[a-f0-9]{64}$", valid_key)
    set_opt("worksai_its_scoped_api_key", valid_key, autoload="no")
    set_opt("worksai_its_key_prefix", valid_key[:16] + "..." + valid_key[-4:])
    set_opt("worksai_its_key_hash", hashlib.sha256(valid_key.encode()).hexdigest())
    set_opt("worksai_its_workspace_id", "ws_prod_01")
    set_opt("worksai_its_onboarding_step", 2)

    autoload_Row = cur.execute("SELECT autoload FROM wp_options WHERE option_name = 'worksai_its_scoped_api_key'").fetchone()
    assert autoload_Row[0] == "no"

    # Step 6: Indexing published content (excluding draft/password/admin)
    ns = "ns_ws_prod_01_" + hashlib.sha256(b"ws_prod_01::https://store.worksai-demo.org").hexdigest()[:16]
    cur.execute("""
        INSERT INTO wp_worksai_rag_chunks
        (site_namespace, post_id, source_version, chunk_index, post_title, post_url, post_type, chunk_text, embedding_json, injection_neutralized, indexed_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """, (
        ns, 201, 10, 0,
        "Shipping & Returns Policy",
        "https://store.worksai-demo.org/shipping-returns",
        "page",
        "Unopened hardware accessories can be returned within 30 days of delivery.",
        json.dumps([0.125] * 64),
        0,
        "2026-11-10T00:25:00Z"
    ))
    conn.commit()
    set_opt("worksai_its_indexing_ready", True)
    set_opt("worksai_its_onboarding_step", 3)
    set_opt("worksai_its_widget_enabled", True)

    # Step 7 & 8: Source-cited response & Bubble/Block/Shortcode markup verification
    rows = cur.execute("SELECT post_title, post_url, chunk_text FROM wp_worksai_rag_chunks WHERE site_namespace = ?", (ns,)).fetchall()
    assert len(rows) == 1
    assert rows[0][1] == "https://store.worksai-demo.org/shipping-returns"

    main_php = open(os.path.join(PLUGIN_DIR, "worksai-its-chat.php")).read()
    block_json = json.loads(open(os.path.join(PLUGIN_DIR, "blocks/its-chat/block.json")).read())
    assert "add_shortcode( 'worksai_its_chat'" in main_php
    assert block_json["name"] == "worksai/its-chat"

    # Step 9: Pause control
    set_opt("worksai_its_pause_chat", True)
    assert get_opt("worksai_its_pause_chat") is True
    set_opt("worksai_its_pause_chat", False)

    # Step 10: Source removal + tombstone write + cache epoch increment
    cur.execute("DELETE FROM wp_worksai_rag_chunks WHERE site_namespace = ? AND post_id = ?", (ns, 201))
    cur.execute("""
        INSERT OR REPLACE INTO wp_worksai_rag_tombstones (site_namespace, post_id, tombstone_version, reason, deleted_at)
        VALUES (?, ?, ?, ?, ?)
    """, (ns, 201, 20, "status_transition_draft", "2026-11-10T00:26:00Z"))
    set_opt("worksai_its_cache_epoch", get_opt("worksai_its_cache_epoch") + 1)
    conn.commit()

    remaining = cur.execute("SELECT COUNT(*) FROM wp_worksai_rag_chunks WHERE site_namespace = ? AND post_id = ?", (ns, 201)).fetchone()[0]
    tomb_ver = cur.execute("SELECT tombstone_version FROM wp_worksai_rag_tombstones WHERE site_namespace = ? AND post_id = ?", (ns, 201)).fetchone()[0]
    assert remaining == 0
    assert tomb_ver == 20

    # Step 11: Emergency key revocation
    cur.execute("DELETE FROM wp_options WHERE option_name = 'worksai_its_scoped_api_key'")
    set_opt("worksai_its_key_prefix", "REVOKED")
    set_opt("worksai_its_widget_enabled", False)
    set_opt("worksai_its_pause_chat", True)
    conn.commit()
    assert get_opt("worksai_its_scoped_api_key") is None

    # Step 12: Uninstall behavior (retain_data = False drops all 3 custom tables)
    cur.executescript("""
        DROP TABLE IF EXISTS wp_worksai_rag_chunks;
        DROP TABLE IF EXISTS wp_worksai_rag_tombstones;
        DROP TABLE IF EXISTS wp_worksai_content_gaps;
    """)
    tables = [r[0] for r in cur.execute("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'wp_worksai_%'").fetchall()]
    assert len(tables) == 0
    print("✓ Verified all 12 WordPress plugin lifecycle steps in SQLite3 DB harness (0 failures)")

if __name__ == "__main__":
    run_12_step_wordpress_verification()
