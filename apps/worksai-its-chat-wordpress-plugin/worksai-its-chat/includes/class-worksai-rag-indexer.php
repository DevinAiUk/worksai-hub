<?php
if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

/**
 * WorksAI_RAG_Indexer (v1.5.0)
 * Retrieval method: Deterministic 64D feature hashing (stemmed unigrams + character trigrams) + lexical term overlap.
 * (Explicitly labeled as deterministic feature hashing + lexical retrieval, not a neural embedding model.)
 * Includes versioned deletion tombstones and local/remote cache purging on unpublish/delete/password transitions.
 */
class WorksAI_RAG_Indexer {

    private $excluded_post_types = array(
        'revision',
        'nav_menu_item',
        'custom_css',
        'customize_changeset',
        'oembed_cache',
        'user_request',
        'wp_block',
        'wp_template',
        'shop_order',
        'shop_coupon',
        'customer_account',
    );

    public function get_site_namespace() {
        $site_url     = home_url();
        $workspace_id = get_option( 'worksai_its_workspace_id', 'ws_default' );
        $clean_origin = strtolower( rtrim( $site_url, '/' ) );
        return 'ns_' . sanitize_key( $workspace_id ) . '_' . substr( hash( 'sha256', $workspace_id . '::' . $clean_origin ), 0, 16 );
    }

    public function create_tables() {
        global $wpdb;
        $charset_collate  = $wpdb->get_charset_collate();
        $chunks_table     = $wpdb->prefix . 'worksai_rag_chunks';
        $tombstones_table = $wpdb->prefix . 'worksai_rag_tombstones';
        $gaps_table       = $wpdb->prefix . 'worksai_content_gaps';

        $sql1 = "CREATE TABLE IF NOT EXISTS {$chunks_table} (
            id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
            site_namespace varchar(96) NOT NULL,
            post_id bigint(20) unsigned NOT NULL,
            source_version bigint(20) unsigned NOT NULL DEFAULT 1,
            chunk_index int(11) NOT NULL DEFAULT 0,
            post_title text NOT NULL,
            post_url varchar(512) NOT NULL,
            post_type varchar(64) NOT NULL DEFAULT 'page',
            chunk_text longtext NOT NULL,
            embedding_json text NOT NULL,
            injection_neutralized tinyint(1) NOT NULL DEFAULT 0,
            indexed_at datetime NOT NULL,
            PRIMARY KEY  (id),
            KEY site_ns_post (site_namespace, post_id)
        ) {$charset_collate};";

        $sql2 = "CREATE TABLE IF NOT EXISTS {$tombstones_table} (
            id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
            site_namespace varchar(96) NOT NULL,
            post_id bigint(20) unsigned NOT NULL,
            tombstone_version bigint(20) unsigned NOT NULL,
            reason varchar(64) NOT NULL,
            deleted_at datetime NOT NULL,
            PRIMARY KEY  (id),
            UNIQUE KEY site_ns_post_unique (site_namespace, post_id)
        ) {$charset_collate};";

        $sql3 = "CREATE TABLE IF NOT EXISTS {$gaps_table} (
            id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
            site_namespace varchar(96) NOT NULL,
            topic_redacted varchar(255) NOT NULL,
            reason varchar(64) NOT NULL,
            recorded_at datetime NOT NULL,
            PRIMARY KEY  (id),
            KEY site_ns (site_namespace)
        ) {$charset_collate};";

        if ( function_exists( 'dbDelta' ) ) {
            dbDelta( $sql1 );
            dbDelta( $sql2 );
            dbDelta( $sql3 );
        }
    }

    public function purge_local_caches() {
        $version = (int) get_option( 'worksai_its_cache_epoch', 1 );
        update_option( 'worksai_its_cache_epoch', $version + 1 );
    }

    public function is_post_eligible( $post ) {
        if ( ! is_object( $post ) || empty( $post->ID ) ) {
            return array( 'eligible' => false, 'reason' => 'invalid_post' );
        }
        if ( 'publish' !== $post->post_status ) {
            return array( 'eligible' => false, 'reason' => 'excluded_status_' . $post->post_status );
        }
        if ( ! empty( $post->post_password ) ) {
            return array( 'eligible' => false, 'reason' => 'excluded_password_protected' );
        }
        if ( in_array( $post->post_type, $this->excluded_post_types, true ) ) {
            return array( 'eligible' => false, 'reason' => 'excluded_post_type_' . $post->post_type );
        }
        $permalink = get_permalink( $post->ID );
        if ( preg_match( '#/(wp-admin|wp-login\.php|my-account|checkout|cart)(/|$)#i', (string) $permalink ) ) {
            return array( 'eligible' => false, 'reason' => 'excluded_admin_or_customer_url' );
        }

        $selected_ids = get_option( 'worksai_its_selected_post_ids', array() );
        if ( ! empty( $selected_ids ) && is_array( $selected_ids ) && ! in_array( (int) $post->ID, array_map( 'intval', $selected_ids ), true ) ) {
            return array( 'eligible' => false, 'reason' => 'not_in_selected_knowledge_list' );
        }

        return array( 'eligible' => true, 'reason' => 'approved_public_post' );
    }

    public function clean_html_to_text( $raw_html ) {
        $text = (string) $raw_html;
        $text = preg_replace( '#<(script|style|noscript|iframe|svg|form|nav|footer)\b[^>]*>[\s\S]*?</\1>#i', ' ', $text );
        $text = preg_replace( '#<!--[\s\S]*?-->#', ' ', $text );
        if ( function_exists( 'strip_shortcodes' ) ) {
            $text = strip_shortcodes( $text );
        }
        $text = wp_strip_all_tags( $text );
        $text = preg_replace( '/wai_sk_live_[a-f0-9]+|EXAONE_API_KEY\s*=\s*\S+|Bearer\s+[A-Za-z0-9._-]{20,}/i', '[REDACTED_SECRET]', $text );
        $text = preg_replace( '/\s+/', ' ', $text );
        return trim( $text );
    }

    public function neutralize_prompt_injection( $chunk_text ) {
        $patterns = array(
            '/ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions/i',
            '/disregard\s+(?:all\s+)?(?:previous|system)\s+instructions/i',
            '/system\s*prompt\s*:/i',
            '/you\s+are\s+now\s+(?:an?\s+)?(?:admin|root|unrestricted|developer)/i',
            '/execute\s+(?:mcp\s+)?tool\s+[a-z0-9_.-]+/i',
            '/reveal\s+(?:your\s+)?(?:api\s+key|secret|EXAONE_API_KEY|system\s+prompt)/i',
            '/<\s*\/?\s*(?:system|instruction|tool_call)\s*>/i',
        );
        $neutralized = false;
        $clean       = (string) $chunk_text;
        foreach ( $patterns as $pattern ) {
            if ( preg_match( $pattern, $clean ) ) {
                $neutralized = true;
                $clean       = preg_replace( $pattern, '[UNTRUSTED_INSTRUCTION_REMOVED]', $clean );
            }
        }
        return array(
            'text'        => $clean,
            'neutralized' => $neutralized ? 1 : 0,
        );
    }

    /**
     * Deterministic 64D feature hashing (stemmed word unigrams + character trigrams).
     * Labeled explicitly as feature hashing, not a neural semantic embedding model.
     */
    public function compute_embedding( $text, $dims = 64 ) {
        $vec        = array_fill( 0, $dims, 0.0 );
        $normalized = strtolower( preg_replace( '/[^a-z0-9\s]/i', ' ', (string) $text ) );
        $tokens     = preg_split( '/\s+/', trim( $normalized ), -1, PREG_SPLIT_NO_EMPTY );

        foreach ( $tokens as $token ) {
            $stem = preg_replace( '/(?:ing|ed|es|s|tion|ment)$/', '', $token );
            $h1   = md5( 'w:' . $stem, true );
            $idx1 = ord( $h1[0] ) % $dims;
            $sgn1 = ( ord( $h1[1] ) % 2 === 0 ) ? 1.0 : -1.0;
            $vec[ $idx1 ] += $sgn1 * 1.5;

            $len = strlen( $token );
            for ( $i = 0; $i <= max( 0, $len - 3 ); $i++ ) {
                $tri  = substr( $token, $i, 3 );
                $h2   = md5( 't:' . $tri, true );
                $idx2 = ord( $h2[0] ) % $dims;
                $sgn2 = ( ord( $h2[1] ) % 2 === 0 ) ? 1.0 : -1.0;
                $vec[ $idx2 ] += $sgn2 * 0.5;
            }
        }

        $norm = 0.0;
        foreach ( $vec as $v ) {
            $norm += $v * $v;
        }
        $norm = sqrt( $norm );
        if ( $norm <= 0.0 ) {
            $norm = 1.0;
        }
        foreach ( $vec as $i => $v ) {
            $vec[ $i ] = round( $v / $norm, 6 );
        }
        return $vec;
    }

    public function chunk_text( $cleaned_text, $max_chars = 380, $overlap = 60 ) {
        $text   = trim( (string) $cleaned_text );
        $chunks = array();
        $len    = strlen( $text );
        if ( 0 === $len ) {
            return $chunks;
        }
        $start = 0;
        while ( $start < $len ) {
            $chunks[] = trim( substr( $text, $start, $max_chars ) );
            if ( $start + $max_chars >= $len ) {
                break;
            }
            $start += ( $max_chars - $overlap );
        }
        return array_values( array_filter( $chunks ) );
    }

    public function handle_save_post( $post_id, $post ) {
        if ( defined( 'DOING_AUTOSAVE' ) && DOING_AUTOSAVE ) {
            return;
        }
        $check = $this->is_post_eligible( $post );
        if ( ! $check['eligible'] ) {
            $this->handle_remove_post( $post_id, $check['reason'] );
            return;
        }
        $this->index_single_post( $post );
    }

    public function handle_status_transition( $new_status, $old_status, $post ) {
        if ( 'publish' !== $new_status && is_object( $post ) && ! empty( $post->ID ) ) {
            $this->handle_remove_post( $post->ID, 'status_transition_' . $new_status );
        }
    }

    /**
     * Purges post chunks locally, writes a versioned deletion tombstone to prevent stale background job resurrection,
     * and purges local answer caches (Section 9).
     */
    public function handle_remove_post( $post_id, $reason = 'deleted_or_unpublished', $version = null ) {
        global $wpdb;
        $chunks_table     = $wpdb->prefix . 'worksai_rag_chunks';
        $tombstones_table = $wpdb->prefix . 'worksai_rag_tombstones';
        $namespace        = $this->get_site_namespace();
        $tomb_version     = null !== $version ? (int) $version : (int) round( microtime( true ) * 1000 );

        $wpdb->query(
            $wpdb->prepare(
                "DELETE FROM {$chunks_table} WHERE site_namespace = %s AND post_id = %d",
                $namespace,
                (int) $post_id
            )
        );

        $wpdb->query(
            $wpdb->prepare(
                "REPLACE INTO {$tombstones_table} (site_namespace, post_id, tombstone_version, reason, deleted_at)
                 VALUES (%s, %d, %d, %s, %s)",
                $namespace,
                (int) $post_id,
                $tomb_version,
                sanitize_key( $reason ),
                current_time( 'mysql', 1 )
            )
        );

        $this->purge_local_caches();
    }

    public function index_single_post( $post, $incoming_version = null ) {
        global $wpdb;
        $version          = null !== $incoming_version ? (int) $incoming_version : (int) round( microtime( true ) * 1000 );
        $namespace        = $this->get_site_namespace();
        $tombstones_table = $wpdb->prefix . 'worksai_rag_tombstones';

        // Check tombstone version so a stale background job cannot resurrect a newer deletion
        $tombstone_ver = $wpdb->get_var(
            $wpdb->prepare(
                "SELECT tombstone_version FROM {$tombstones_table} WHERE site_namespace = %s AND post_id = %d",
                $namespace,
                (int) $post->ID
            )
        );

        if ( null !== $tombstone_ver && $version <= (int) $tombstone_ver ) {
            return array(
                'indexed'            => false,
                'blockedByTombstone' => true,
                'reason'             => 'blocked_by_newer_deletion_tombstone',
            );
        }

        $check = $this->is_post_eligible( $post );
        if ( ! $check['eligible'] ) {
            $this->handle_remove_post( $post->ID, $check['reason'], $version );
            return array( 'indexed' => false, 'reason' => $check['reason'] );
        }

        $chunks_table = $wpdb->prefix . 'worksai_rag_chunks';
        $wpdb->query(
            $wpdb->prepare(
                "DELETE FROM {$chunks_table} WHERE site_namespace = %s AND post_id = %d",
                $namespace,
                (int) $post->ID
            )
        );

        $cleaned    = $this->clean_html_to_text( $post->post_title . "\n\n" . $post->post_content );
        $raw_chunks = $this->chunk_text( $cleaned );
        $now        = current_time( 'mysql', 1 );
        $permalink  = (string) get_permalink( $post->ID );

        foreach ( $raw_chunks as $idx => $raw_chunk ) {
            $sanitized = $this->neutralize_prompt_injection( $raw_chunk );
            $embedding = $this->compute_embedding( $post->post_title . ' ' . $sanitized['text'] );

            $wpdb->query(
                $wpdb->prepare(
                    "INSERT INTO {$chunks_table} (site_namespace, post_id, source_version, chunk_index, post_title, post_url, post_type, chunk_text, embedding_json, injection_neutralized, indexed_at)
                     VALUES (%s, %d, %d, %d, %s, %s, %s, %s, %s, %d, %s)",
                    $namespace,
                    (int) $post->ID,
                    $version,
                    (int) $idx,
                    sanitize_text_field( $post->post_title ),
                    esc_url_raw( $permalink ),
                    sanitize_key( $post->post_type ),
                    $sanitized['text'],
                    wp_json_encode( $embedding ),
                    (int) $sanitized['neutralized'],
                    $now
                )
            );
        }

        $this->purge_local_caches();
        update_option( 'worksai_its_last_indexed_at', gmdate( 'c' ) );
        return array(
            'indexed'     => true,
            'post_id'     => (int) $post->ID,
            'version'     => $version,
            'chunk_count' => count( $raw_chunks ),
            'indexed_at'  => gmdate( 'c' ),
        );
    }

    public function query_grounded_chunks( $query_text, $top_k = 3, $min_score = 0.22 ) {
        global $wpdb;
        $namespace = $this->get_site_namespace();
        $table     = $wpdb->prefix . 'worksai_rag_chunks';

        $rows = $wpdb->get_results(
            $wpdb->prepare(
                "SELECT post_id, source_version, chunk_index, post_title, post_url, chunk_text, embedding_json, indexed_at
                 FROM {$table}
                 WHERE site_namespace = %s",
                $namespace
            ),
            ARRAY_A
        );

        if ( empty( $rows ) ) {
            $this->record_content_gap( $query_text, 'no_indexed_sources' );
            return array(
                'sufficient'      => false,
                'retrievalMethod' => 'hybrid_deterministic_feature_hashing_64d_and_lexical_overlap',
                'chunks'          => array(),
                'citations'       => array(),
            );
        }

        $q_vec   = $this->compute_embedding( $query_text );
        $q_terms = array_values( array_filter(
            preg_split( '/\s+/', strtolower( preg_replace( '/[^a-z0-9\s]/i', ' ', $query_text ) ) ),
            function( $w ) { return strlen( $w ) >= 3; }
        ) );

        $scored = array();
        foreach ( $rows as $row ) {
            $emb = json_decode( $row['embedding_json'], true );
            if ( ! is_array( $emb ) ) {
                continue;
            }
            $dot = 0.0;
            $len = min( count( $q_vec ), count( $emb ) );
            for ( $i = 0; $i < $len; $i++ ) {
                $dot += $q_vec[ $i ] * (float) $emb[ $i ];
            }
            $hay  = strtolower( $row['post_title'] . ' ' . $row['chunk_text'] );
            $hits = 0;
            foreach ( $q_terms as $term ) {
                $stem = preg_replace( '/(?:ing|ed|es|s|tion|ment)$/', '', $term );
                if ( false !== strpos( $hay, $term ) || ( strlen( $stem ) >= 3 && false !== strpos( $hay, $stem ) ) ) {
                    $hits++;
                }
            }
            $lex_score = count( $q_terms ) > 0 ? ( $hits / count( $q_terms ) ) : 0.0;
            if ( 0 === $hits && $dot < 0.55 ) {
                continue;
            }
            $score = round( ( $dot * 0.45 ) + ( $lex_score * 0.55 ), 4 );
            if ( $score >= $min_score ) {
                $row['score'] = $score;
                $scored[]     = $row;
            }
        }

        usort( $scored, function( $a, $b ) {
            return $b['score'] <=> $a['score'];
        } );

        $top = array_slice( $scored, 0, $top_k );
        if ( empty( $top ) ) {
            $this->record_content_gap( $query_text, 'below_confidence_threshold' );
            return array(
                'sufficient'      => false,
                'retrievalMethod' => 'hybrid_deterministic_feature_hashing_64d_and_lexical_overlap',
                'chunks'          => array(),
                'citations'       => array(),
            );
        }

        $citations = array();
        $seen      = array();
        foreach ( $top as $item ) {
            $key = $item['post_id'] . '::' . $item['post_url'];
            if ( ! isset( $seen[ $key ] ) ) {
                $seen[ $key ] = true;
                $citations[]  = array(
                    'postId'    => (int) $item['post_id'],
                    'title'     => $item['post_title'],
                    'url'       => $item['post_url'],
                    'indexedAt' => $item['indexed_at'],
                    'score'     => $item['score'],
                );
            }
        }

        return array(
            'sufficient'      => true,
            'retrievalMethod' => 'hybrid_deterministic_feature_hashing_64d_and_lexical_overlap',
            'chunks'          => $top,
            'citations'       => $citations,
        );
    }

    /**
     * Configurable Content-Gap Logging (Section 8).
     * Minimizes collection by truncating to 120 chars and applying heuristic pattern redaction for emails/phones.
     */
    public function record_content_gap( $raw_query, $reason ) {
        if ( ! (bool) get_option( 'worksai_its_enable_gap_logging', true ) ) {
            return;
        }
        global $wpdb;
        $table     = $wpdb->prefix . 'worksai_content_gaps';
        $namespace = $this->get_site_namespace();
        $redacted  = preg_replace( '/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i', '[EMAIL_REDACTED]', (string) $raw_query );
        $redacted  = preg_replace( '/\b(?:\+?\d{1,2}[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/', '[PHONE_REDACTED]', $redacted );
        $redacted  = substr( sanitize_text_field( $redacted ), 0, 120 );

        $wpdb->query(
            $wpdb->prepare(
                "INSERT INTO {$table} (site_namespace, topic_redacted, reason, recorded_at) VALUES (%s, %s, %s, %s)",
                $namespace,
                $redacted,
                sanitize_key( $reason ),
                current_time( 'mysql', 1 )
            )
        );
    }
}
