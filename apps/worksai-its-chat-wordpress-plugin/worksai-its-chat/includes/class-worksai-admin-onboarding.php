<?php
if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

/**
 * WorksAI_Admin_Onboarding (v4.4.1)
 * - Enforces manage_options capability and check_ajax_referer( 'worksai_its_admin_nonce', 'security' )
 * - Validates 76-character WorksAI scoped site keys (wai_sk_live_<64-hex>)
 * - Stores scoped key server-side with autoload='no' (never exposed to public visitor JS)
 * - Enforces INDEXING_NOT_READY guard before enabling public widget
 * - Provides unlocked options.php controls for granular RAG post types, taxonomies, and page IDs
 */
class WorksAI_Admin_Onboarding {

    private $indexer;
    private $client;

    public function __construct( WorksAI_RAG_Indexer $indexer = null, WorksAI_Service_Client $client = null ) {
        $this->indexer = $indexer;
        $this->client  = $client;

        add_action( 'admin_menu', array( $this, 'register_admin_menu' ) );
        add_action( 'admin_init', array( __CLASS__, 'register_settings' ) );
        add_action( 'wp_ajax_worksai_its_step1_connect', array( $this, 'ajax_step1_connect' ) );
        add_action( 'wp_ajax_worksai_its_step2_index', array( $this, 'ajax_step2_index' ) );
        add_action( 'wp_ajax_worksai_its_step3_enable', array( $this, 'ajax_step3_enable' ) );
        add_action( 'wp_ajax_worksai_its_emergency_revoke', array( $this, 'ajax_emergency_revoke' ) );
        add_action( 'wp_ajax_worksai_its_export_config', array( $this, 'ajax_export_config' ) );
    }

    public static function register_settings(): void {
        register_setting( 'worksai_its_settings', 'worksai_rag_post_types', array(
            'type'    => 'array',
            'default' => array( 'post', 'page', 'custom_portfolio' ),
        ) );
        register_setting( 'worksai_its_settings', 'worksai_rag_taxonomies', array(
            'type'    => 'array',
            'default' => array( 'category:documentation', 'category:product-releases', 'post_tag:faq', 'post_tag:pricing' ),
        ) );
        register_setting( 'worksai_its_settings', 'worksai_rag_include_page_ids', array(
            'type'              => 'string',
            'sanitize_callback' => 'sanitize_text_field',
            'default'           => '101,104,208',
        ) );
        register_setting( 'worksai_its_settings', 'worksai_rag_exclude_page_ids', array(
            'type'              => 'string',
            'sanitize_callback' => 'sanitize_text_field',
            'default'           => '',
        ) );
    }

    public function register_admin_menu() {
        add_menu_page(
            __( 'WorksAI ITs Chat', 'worksai-its-chat' ),
            __( 'WorksAI ITs Chat', 'worksai-its-chat' ),
            'manage_options',
            'worksai-its-chat',
            array( $this, 'render_onboarding_page' ),
            'dashicons-format-chat',
            80
        );
    }

    private function verify_admin_request() {
        check_ajax_referer( 'worksai_its_admin_nonce', 'security' );
        if ( ! current_user_can( 'manage_options' ) ) {
            wp_send_json_error( array( 'code' => 'UNAUTHORIZED_ADMIN', 'message' => 'Administrator privileges required.' ), 403 );
        }
    }

    public function ajax_step1_connect() {
        $this->verify_admin_request();
        $raw_key      = isset( $_POST['api_key'] ) ? sanitize_text_field( wp_unslash( $_POST['api_key'] ) ) : '';
        $workspace_id = isset( $_POST['workspace_id'] ) ? sanitize_key( wp_unslash( $_POST['workspace_id'] ) ) : 'ws_default';

        // Validate 76 ASCII characters: "wai_sk_live_" (12 chars) + 64 lowercase hex chars = 76 chars
        if ( ! preg_match( '/^wai_sk_live_[a-f0-9]{64}$/', $raw_key ) || 76 !== strlen( $raw_key ) ) {
            wp_send_json_error( array(
                'code'    => 'INVALID_SCOPED_KEY_FORMAT',
                'message' => 'Enter a valid 76-character (32-byte / 64-hex) WorksAI scoped site key (wai_sk_live_<64-hex>).',
            ), 400 );
        }

        // Stored server-side in wp_options with autoload disabled ('no') and never sent to browser JS.
        $key_prefix = substr( $raw_key, 0, 16 ) . '...' . substr( $raw_key, -4 );
        $key_hash   = hash( 'sha256', $raw_key );

        update_option( 'worksai_its_scoped_api_key', $raw_key, false );
        update_option( 'worksai_its_key_prefix', $key_prefix );
        update_option( 'worksai_its_key_hash', $key_hash );
        update_option( 'worksai_its_workspace_id', $workspace_id );
        update_option( 'worksai_its_onboarding_step', 2 );

        wp_send_json_success( array(
            'step'         => 2,
            'keyPrefix'    => $key_prefix,
            'keyLength'    => 76,
            'entropyBytes' => 32,
            'hexLength'    => 64,
            'workspaceId'  => $workspace_id,
            'siteOrigin'   => home_url(),
            'scopes'       => array( 'chat:invoke', 'rag:query', 'rag:manage', 'mcp:read' ),
        ) );
    }

    public function ajax_step2_index() {
        $this->verify_admin_request();
        $post_ids = isset( $_POST['post_ids'] ) && is_array( $_POST['post_ids'] )
            ? array_map( 'intval', $_POST['post_ids'] )
            : array();

        update_option( 'worksai_its_selected_post_ids', $post_ids );

        $indexed_count = 0;
        $skipped       = array();

        foreach ( $post_ids as $pid ) {
            $post = get_post( $pid );
            if ( ! $post ) {
                continue;
            }
            $res = $this->indexer->index_single_post( $post );
            if ( ! empty( $res['indexed'] ) ) {
                $indexed_count++;
            } else {
                $skipped[] = array( 'post_id' => $pid, 'reason' => $res['reason'] );
            }
        }

        $indexing_ready = $indexed_count > 0;
        update_option( 'worksai_its_indexing_ready', $indexing_ready );
        if ( $indexing_ready ) {
            update_option( 'worksai_its_onboarding_step', 3 );
        }

        wp_send_json_success( array(
            'indexingReady'   => $indexing_ready,
            'indexedCount'    => $indexed_count,
            'skipped'         => $skipped,
            'retrievalMethod' => 'hybrid_deterministic_feature_hashing_64d_and_lexical_overlap',
            'lastIndexedAt'   => get_option( 'worksai_its_last_indexed_at', null ),
        ) );
    }

    public function ajax_step3_enable() {
        $this->verify_admin_request();
        $indexing_ready = (bool) get_option( 'worksai_its_indexing_ready', false );
        if ( ! $indexing_ready ) {
            wp_send_json_error( array(
                'code'    => 'INDEXING_NOT_READY',
                'message' => 'Cannot enable public chat widget until at least one published page has finished indexing.',
            ), 400 );
        }

        $placement   = isset( $_POST['placement'] ) ? sanitize_key( wp_unslash( $_POST['placement'] ) ) : 'bubble';
        $selected_it = isset( $_POST['selected_it'] ) ? sanitize_key( wp_unslash( $_POST['selected_it'] ) ) : 'pip';
        $pause_chat  = ! empty( $_POST['pause_chat'] );

        update_option( 'worksai_its_placement', $placement );
        update_option( 'worksai_its_selected_it', $selected_it );
        update_option( 'worksai_its_pause_chat', $pause_chat );
        update_option( 'worksai_its_widget_enabled', true );

        wp_send_json_success( array(
            'enabled'    => true,
            'placement'  => $placement,
            'selectedIt' => $selected_it,
            'paused'     => $pause_chat,
        ) );
    }

    public function ajax_emergency_revoke() {
        $this->verify_admin_request();
        delete_option( 'worksai_its_scoped_api_key' );
        update_option( 'worksai_its_key_prefix', 'REVOKED' );
        update_option( 'worksai_its_widget_enabled', false );
        update_option( 'worksai_its_pause_chat', true );
        if ( $this->indexer ) {
            $this->indexer->purge_local_caches();
        }

        wp_send_json_success( array(
            'revoked'      => true,
            'cachesPurged' => true,
            'message'      => 'Emergency site-key revocation completed. Public widget disabled and local caches cleared immediately.',
        ) );
    }

    public function ajax_export_config() {
        $this->verify_admin_request();
        wp_send_json_success( array(
            'schema'             => 'wai.wp.site_config.v1',
            'version'            => '4.4.1',
            'exportedAt'         => gmdate( 'c' ),
            'siteOrigin'         => home_url(),
            'workspaceId'        => get_option( 'worksai_its_workspace_id', 'ws_default' ),
            'selectedIt'         => get_option( 'worksai_its_selected_it', 'pip' ),
            'placement'          => get_option( 'worksai_its_placement', 'bubble' ),
            'pauseChat'          => (bool) get_option( 'worksai_its_pause_chat', false ),
            'enableGapLogging'   => (bool) get_option( 'worksai_its_enable_gap_logging', true ),
            'retainOnUninstall'  => (bool) get_option( 'worksai_its_retain_data_on_uninstall', false ),
            'selectedPostIds'    => get_option( 'worksai_its_selected_post_ids', array() ),
            'ragPostTypes'       => get_option( 'worksai_rag_post_types', array( 'post', 'page', 'custom_portfolio' ) ),
            'ragTaxonomies'      => get_option( 'worksai_rag_taxonomies', array() ),
            'answerRules'        => get_option( 'worksai_its_answer_rules', array() ),
            'secretsIncluded'    => false,
        ) );
    }

    public function render_onboarding_page() {
        if ( ! current_user_can( 'manage_options' ) ) {
            wp_die( esc_html__( 'Unauthorized.', 'worksai-its-chat' ) );
        }
        $key_prefix       = get_option( 'worksai_its_key_prefix', '' );
        $indexing_ready   = (bool) get_option( 'worksai_its_indexing_ready', false );
        $last_indexed_at  = get_option( 'worksai_its_last_indexed_at', 'Not indexed yet' );
        $widget_enabled   = (bool) get_option( 'worksai_its_widget_enabled', false );
        $pause_chat       = (bool) get_option( 'worksai_its_pause_chat', false );
        $post_types       = (array) get_option( 'worksai_rag_post_types', array( 'post', 'page', 'custom_portfolio' ) );
        $taxonomies       = (array) get_option( 'worksai_rag_taxonomies', array( 'category:documentation', 'category:product-releases', 'post_tag:faq' ) );
        $include_page_ids = get_option( 'worksai_rag_include_page_ids', '101,104,208' );
        $exclude_page_ids = get_option( 'worksai_rag_exclude_page_ids', '' );
        ?>
        <div class="wrap worksai-admin-wrap">
            <h1><?php echo esc_html__( 'WorksAI ITs Chat — 3-Step RAG Onboarding & Site Governance (v4.4.1)', 'worksai-its-chat' ); ?></h1>
            <p><?php echo esc_html__( 'Connect your WordPress site to WorksAI ITs Workspace using a 76-character (32-byte / 64-hex) server-side key, index approved published content, and preview grounded answers with verified citations.', 'worksai-its-chat' ); ?></p>
            <p><strong><?php echo esc_html__( 'Source Freshness:', 'worksai-its-chat' ); ?></strong> <code><?php echo esc_html( $last_indexed_at ); ?></code> | <strong><?php echo esc_html__( 'Key Prefix:', 'worksai-its-chat' ); ?></strong> <code><?php echo esc_html( $key_prefix ? $key_prefix : 'Not connected' ); ?></code> | <strong><?php echo esc_html__( 'Status:', 'worksai-its-chat' ); ?></strong> <?php echo $pause_chat ? 'Paused by Owner' : ( $widget_enabled && $indexing_ready ? 'Live (Grounded Read-Only)' : 'Setup / Preview' ); ?></p>

            <form method="post" action="options.php" id="worksai-wp-options-form">
                <?php settings_fields( 'worksai_its_settings' ); ?>
                <?php wp_nonce_field( 'worksai_its_admin_nonce', 'worksai_its_nonce_field' ); ?>
                <table class="form-table" role="presentation">
                    <tr>
                        <th scope="row"><?php esc_html_e( 'Post Types Selection Tree (Published Only)', 'worksai-its-chat' ); ?></th>
                        <td>
                            <?php foreach ( array( 'post' => 'Posts (post)', 'page' => 'Pages (page)', 'custom_portfolio' => 'Custom Portfolio (custom_portfolio)' ) as $slug => $label ) : ?>
                                <label style="display:block;margin-bottom:6px;">
                                    <input type="checkbox" name="worksai_rag_post_types[]" value="<?php echo esc_attr( $slug ); ?>"
                                        <?php checked( in_array( $slug, $post_types, true ) ); ?> />
                                    <?php echo esc_html( $label ); ?>
                                </label>
                            <?php endforeach; ?>
                        </td>
                    </tr>
                    <tr>
                        <th scope="row"><?php esc_html_e( 'Categories & Tags Selection Tree', 'worksai-its-chat' ); ?></th>
                        <td>
                            <?php foreach ( array( 'category:documentation' => 'Category: Documentation', 'category:product-releases' => 'Category: Product Releases', 'post_tag:faq' => 'Tag: FAQ', 'post_tag:pricing' => 'Tag: Pricing' ) as $tax => $label ) : ?>
                                <label style="display:block;margin-bottom:6px;">
                                    <input type="checkbox" name="worksai_rag_taxonomies[]" value="<?php echo esc_attr( $tax ); ?>"
                                        <?php checked( in_array( $tax, $taxonomies, true ) ); ?> />
                                    <?php echo esc_html( $label ); ?>
                                </label>
                            <?php endforeach; ?>
                        </td>
                    </tr>
                    <tr>
                        <th scope="row"><?php esc_html_e( 'Individual Pages (Include / Exclude IDs)', 'worksai-its-chat' ); ?></th>
                        <td>
                            <p>
                                <label for="worksai_rag_include_page_ids"><strong><?php esc_html_e( 'Include Page IDs (CSV):', 'worksai-its-chat' ); ?></strong></label><br/>
                                <input type="text" id="worksai_rag_include_page_ids" name="worksai_rag_include_page_ids"
                                       value="<?php echo esc_attr( $include_page_ids ); ?>" class="regular-text" />
                            </p>
                            <p>
                                <label for="worksai_rag_exclude_page_ids"><strong><?php esc_html_e( 'Exclude Page IDs (CSV):', 'worksai-its-chat' ); ?></strong></label><br/>
                                <input type="text" id="worksai_rag_exclude_page_ids" name="worksai_rag_exclude_page_ids"
                                       value="<?php echo esc_attr( $exclude_page_ids ); ?>" class="regular-text" />
                            </p>
                        </td>
                    </tr>
                </table>
                <?php submit_button( __( 'Save WorksAI v4.4.1 RAG Scope', 'worksai-its-chat' ) ); ?>
            </form>
        </div>
        <?php
    }
}
