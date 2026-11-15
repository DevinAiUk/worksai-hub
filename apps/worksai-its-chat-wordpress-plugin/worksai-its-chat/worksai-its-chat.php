<?php
/**
 * Plugin Name:       WorksAI ITs Chat
 * Plugin URI:        https://worksai.org
 * Description:       Connects WordPress to WorksAI ITs with 3-step grounded RAG indexing (deterministic 64D feature hashing + lexical retrieval), server-managed Auto routing, versioned deletion tombstones, and read-only public visitor protection.
 * Version:           4.4.1
 * Requires at least: 6.4
 * Tested up to:      7.1
 * Requires PHP:      7.4
 * Author:            WorksAI Platform Team
 * Author URI:        https://it.worksai.org
 * License:           MIT
 * License URI:       https://opensource.org/licenses/MIT
 * Text Domain:       worksai-its-chat
 */

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

define( 'WORKSAI_ITS_CHAT_VERSION', '4.4.1' );
define( 'WORKSAI_ITS_CHAT_PATH', plugin_dir_path( __FILE__ ) );
define( 'WORKSAI_ITS_CHAT_URL', plugin_dir_url( __FILE__ ) );

require_once WORKSAI_ITS_CHAT_PATH . 'includes/class-worksai-rag-indexer.php';
require_once WORKSAI_ITS_CHAT_PATH . 'includes/class-worksai-service-client.php';
require_once WORKSAI_ITS_CHAT_PATH . 'includes/class-worksai-admin-onboarding.php';

final class WorksAI_ITs_Chat_Plugin {

    private static $instance = null;
    public $indexer;
    public $client;
    public $admin;
    private $should_enqueue_assets = false;

    public static function get_instance() {
        if ( null === self::$instance ) {
            self::$instance = new self();
        }
        return self::$instance;
    }

    private function __construct() {
        $this->indexer = new WorksAI_RAG_Indexer();
        $this->client  = new WorksAI_Service_Client( $this->indexer );
        $this->admin   = new WorksAI_Admin_Onboarding( $this->indexer, $this->client );

        register_activation_hook( __FILE__, array( $this, 'on_activate' ) );
        register_deactivation_hook( __FILE__, array( $this, 'on_deactivate' ) );

        add_action( 'init', array( $this, 'register_block_and_shortcode' ) );
        add_action( 'wp_enqueue_scripts', array( $this, 'maybe_enqueue_frontend_assets' ) );
        add_action( 'wp_footer', array( $this, 'render_floating_bubble_if_enabled' ) );

        // Lifecycle hooks for RAG reindex, tombstone recording & immediate cache purge (Sections 8 & 9)
        add_action( 'save_post', array( $this->indexer, 'handle_save_post' ), 20, 2 );
        add_action( 'before_delete_post', array( $this->indexer, 'handle_remove_post' ), 10, 1 );
        add_action( 'wp_trash_post', array( $this->indexer, 'handle_remove_post' ), 10, 1 );
        add_action( 'transition_post_status', array( $this->indexer, 'handle_status_transition' ), 10, 3 );

        // Public visitor read-only grounded chat endpoint (server-side proxy)
        add_action( 'wp_ajax_worksai_its_public_query', array( $this->client, 'ajax_handle_public_query' ) );
        add_action( 'wp_ajax_nopriv_worksai_its_public_query', array( $this->client, 'ajax_handle_public_query' ) );
    }

    public function on_activate() {
        $this->indexer->create_tables();
        if ( false === get_option( 'worksai_its_onboarding_step' ) ) {
            update_option( 'worksai_its_onboarding_step', 1 );
            update_option( 'worksai_its_widget_enabled', false );
            update_option( 'worksai_its_pause_chat', false );
            update_option( 'worksai_its_enable_gap_logging', true );
            update_option( 'worksai_its_retain_data_on_uninstall', false );
            update_option( 'worksai_its_site_credit_cap_micros', 1000000 );
            update_option( 'worksai_its_site_max_concurrent', 3 );
            update_option( 'worksai_its_selected_it', 'pip' );
            update_option( 'worksai_its_placement', 'bubble' );
            update_option( 'worksai_its_answer_rules', array(
                'tone'               => 'Helpful, clear, and grounded in published pages.',
                'escalation_contact' => 'Please contact our team through the Contact page for account-specific help.',
                'strict_grounding'   => true,
            ) );
        }
    }

    public function on_deactivate() {
        // Pause public widget and clear local answer transients on deactivation while preserving settings
        update_option( 'worksai_its_widget_enabled', false );
        $this->indexer->purge_local_caches();
    }

    public function register_block_and_shortcode() {
        add_shortcode( 'worksai_its_chat', array( $this, 'render_shortcode' ) );
        if ( function_exists( 'register_block_type' ) && file_exists( WORKSAI_ITS_CHAT_PATH . 'blocks/its-chat/block.json' ) ) {
            register_block_type( WORKSAI_ITS_CHAT_PATH . 'blocks/its-chat', array(
                'render_callback' => array( $this, 'render_block' ),
            ) );
        }
    }

    public function maybe_enqueue_frontend_assets() {
        global $post;
        $widget_enabled = (bool) get_option( 'worksai_its_widget_enabled', false );
        $indexing_ready = (bool) get_option( 'worksai_its_indexing_ready', false );
        $has_shortcode  = is_a( $post, 'WP_Post' ) && has_shortcode( $post->post_content, 'worksai_its_chat' );
        $has_block      = is_a( $post, 'WP_Post' ) && function_exists( 'has_block' ) && has_block( 'worksai/its-chat', $post );

        if ( ( $widget_enabled && $indexing_ready ) || $has_shortcode || $has_block ) {
            $this->enqueue_assets();
        }
    }

    private function enqueue_assets() {
        if ( $this->should_enqueue_assets ) {
            return;
        }
        $this->should_enqueue_assets = true;

        wp_enqueue_style(
            'worksai-its-chat-style',
            WORKSAI_ITS_CHAT_URL . 'assets/css/worksai-its-chat.css',
            array(),
            WORKSAI_ITS_CHAT_VERSION
        );

        wp_enqueue_script(
            'worksai-its-chat-script',
            WORKSAI_ITS_CHAT_URL . 'assets/js/worksai-its-chat.js',
            array(),
            WORKSAI_ITS_CHAT_VERSION,
            true
        );

        // Pass ONLY non-sensitive UI configuration — never expose EXAONE_API_KEY or wai_sk_live_ secret key to browser JS
        wp_localize_script( 'worksai-its-chat-script', 'WorksAIITsConfig', array(
            'ajaxUrl'        => admin_url( 'admin-ajax.php' ),
            'defaultIt'      => esc_js( get_option( 'worksai_its_selected_it', 'pip' ) ),
            'paused'         => (bool) get_option( 'worksai_its_pause_chat', false ),
            'autoBadgeLabel' => 'Auto',
            'autoBadgeTitle' => 'Automatically adjusts for your task.',
            'fairUseNotice'  => 'Free chat, subject to fair use and availability.',
        ) );
    }

    public function render_shortcode( $atts = array() ) {
        $this->enqueue_assets();
        $atts = shortcode_atts( array(
            'it'    => get_option( 'worksai_its_selected_it', 'pip' ),
            'title' => 'Ask WorksAI ITs',
        ), $atts, 'worksai_its_chat' );

        return $this->get_inline_widget_markup( sanitize_key( $atts['it'] ), sanitize_text_field( $atts['title'] ) );
    }

    public function render_block( $attributes = array() ) {
        $this->enqueue_assets();
        $it    = isset( $attributes['it'] ) ? sanitize_key( $attributes['it'] ) : get_option( 'worksai_its_selected_it', 'pip' );
        $title = isset( $attributes['title'] ) ? sanitize_text_field( $attributes['title'] ) : 'Ask WorksAI ITs';
        return $this->get_inline_widget_markup( $it, $title );
    }

    private function get_inline_widget_markup( $it, $title ) {
        ob_start();
        ?>
        <div class="wai-its-plugin-root wai-its-inline-block" data-it="<?php echo esc_attr( $it ); ?>">
            <div class="wai-its-card">
                <div class="wai-its-header">
                    <div class="wai-its-brand">
                        <span class="wai-its-status-dot" aria-hidden="true"></span>
                        <strong><?php echo esc_html( $title ); ?></strong>
                    </div>
                    <span class="wai-its-auto-pill" role="status" aria-label="Automatically adjusts for your task." title="Automatically adjusts for your task.">Auto</span>
                </div>
                <div class="wai-its-messages" role="log" aria-live="polite">
                    <div class="wai-its-msg wai-its-msg-assistant">
                        Ask a question about our published pages. Answers cite the matching site page.
                    </div>
                </div>
                <form class="wai-its-composer" onsubmit="return window.WorksAIITsChat && window.WorksAIITsChat.submitInline(event, this);">
                    <label class="screen-reader-text" for="wai-inline-input-<?php echo esc_attr( $it ); ?>">Ask a question</label>
                    <input id="wai-inline-input-<?php echo esc_attr( $it ); ?>" type="text" name="query" maxlength="1000" placeholder="Ask a question about this site..." required />
                    <button type="submit">Send</button>
                </form>
                <div class="wai-its-footer">
                    <span>Read-only grounded site assistant</span>
                    <span>Powered by <a href="https://worksai.org" target="_blank" rel="noopener noreferrer">WorksAI</a></span>
                </div>
            </div>
        </div>
        <?php
        return ob_get_clean();
    }

    public function render_floating_bubble_if_enabled() {
        $enabled        = (bool) get_option( 'worksai_its_widget_enabled', false );
        $indexing_ready = (bool) get_option( 'worksai_its_indexing_ready', false );
        $placement      = get_option( 'worksai_its_placement', 'bubble' );

        if ( ! $enabled || ! $indexing_ready || 'none' === $placement ) {
            return;
        }
        $selected_it = get_option( 'worksai_its_selected_it', 'pip' );
        ?>
        <div class="wai-its-plugin-root wai-its-floating-container" id="wai-its-floating-container">
            <div class="wai-its-bubble-bar">
                <button type="button"
                        id="wai-its-bubble-trigger"
                        class="wai-its-bubble-btn"
                        aria-label="<?php echo esc_attr__( 'Open WorksAI site chat assistant', 'worksai-its-chat' ); ?>"
                        aria-expanded="false"
                        aria-controls="wai-its-chat-drawer">
                    <span class="wai-its-status-dot" aria-hidden="true"></span>
                    <span class="wai-its-bubble-label"><?php echo esc_html__( 'Ask WorksAI', 'worksai-its-chat' ); ?></span>
                    <span class="wai-its-auto-pill" title="<?php echo esc_attr__( 'Automatically adjusts for your task.', 'worksai-its-chat' ); ?>">Auto</span>
                </button>
                <button type="button"
                        class="wai-its-bubble-dismiss"
                        aria-label="<?php echo esc_attr__( 'Dismiss chat button', 'worksai-its-chat' ); ?>"
                        title="<?php echo esc_attr__( 'Dismiss chat button', 'worksai-its-chat' ); ?>">×</button>
            </div>

            <aside id="wai-its-chat-drawer"
                   class="wai-its-drawer"
                   role="dialog"
                   aria-modal="false"
                   aria-label="<?php echo esc_attr__( 'WorksAI Site Assistant', 'worksai-its-chat' ); ?>"
                   hidden>
                <div class="wai-its-header">
                    <div class="wai-its-brand">
                        <strong>WorksAI ITs · <?php echo esc_html( ucfirst( $selected_it ) ); ?></strong>
                        <span class="wai-its-sub">Grounded Site Assistant</span>
                    </div>
                    <div class="wai-its-header-actions">
                        <span class="wai-its-auto-pill" role="status" aria-label="Automatically adjusts for your task." title="Automatically adjusts for your task.">Auto</span>
                        <button type="button" class="wai-its-close-btn" aria-label="<?php echo esc_attr__( 'Close chat panel', 'worksai-its-chat' ); ?>">Close</button>
                    </div>
                </div>
                <div class="wai-its-messages" id="wai-its-drawer-messages" role="log" aria-live="polite">
                    <div class="wai-its-msg wai-its-msg-assistant">
                        Hi! Ask me anything covered on this site. I cite the matching published page for every answer.
                    </div>
                </div>
                <form class="wai-its-composer" id="wai-its-drawer-form">
                    <label class="screen-reader-text" for="wai-its-drawer-input"><?php echo esc_html__( 'Your question', 'worksai-its-chat' ); ?></label>
                    <input id="wai-its-drawer-input" type="text" name="query" maxlength="1000" placeholder="Ask a question..." autocomplete="off" required />
                    <button type="submit"><?php echo esc_html__( 'Send', 'worksai-its-chat' ); ?></button>
                </form>
                <div class="wai-its-footer">
                    <span>Free chat, subject to fair use</span>
                    <span>Powered by <a href="https://worksai.org" target="_blank" rel="noopener noreferrer">WorksAI</a></span>
                </div>
            </aside>
        </div>
        <?php
    }
}

WorksAI_ITs_Chat_Plugin::get_instance();
