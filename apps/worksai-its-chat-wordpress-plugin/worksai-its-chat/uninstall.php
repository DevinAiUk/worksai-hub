<?php
/**
 * Uninstall handler for WorksAI ITs Chat (v1.5.0)
 * - Always removes the stored scoped API key option from WordPress on uninstall.
 * - Drops local WordPress tables (worksai_rag_chunks, worksai_rag_tombstones, worksai_content_gaps)
 *   and plugin options unless worksai_its_retain_data_on_uninstall is enabled by the site owner.
 * - Note: Dropping local WordPress tables removes local site data; remote WorksAI namespace records
 *   are purged separately via the rag:manage API or key revocation.
 */

if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
    exit;
}

$retain_data = (bool) get_option( 'worksai_its_retain_data_on_uninstall', false );

// Always remove the secret API key from local WordPress options on uninstall
delete_option( 'worksai_its_scoped_api_key' );

if ( ! $retain_data ) {
    global $wpdb;
    $chunks_table     = $wpdb->prefix . 'worksai_rag_chunks';
    $tombstones_table = $wpdb->prefix . 'worksai_rag_tombstones';
    $gaps_table       = $wpdb->prefix . 'worksai_content_gaps';

    $wpdb->query( "DROP TABLE IF EXISTS {$chunks_table}" );
    $wpdb->query( "DROP TABLE IF EXISTS {$tombstones_table}" );
    $wpdb->query( "DROP TABLE IF EXISTS {$gaps_table}" );

    delete_option( 'worksai_its_key_prefix' );
    delete_option( 'worksai_its_key_hash' );
    delete_option( 'worksai_its_workspace_id' );
    delete_option( 'worksai_its_onboarding_step' );
    delete_option( 'worksai_its_widget_enabled' );
    delete_option( 'worksai_its_indexing_ready' );
    delete_option( 'worksai_its_last_indexed_at' );
    delete_option( 'worksai_its_pause_chat' );
    delete_option( 'worksai_its_enable_gap_logging' );
    delete_option( 'worksai_its_retain_data_on_uninstall' );
    delete_option( 'worksai_its_cache_epoch' );
    delete_option( 'worksai_its_selected_it' );
    delete_option( 'worksai_its_placement' );
    delete_option( 'worksai_its_selected_post_ids' );
    delete_option( 'worksai_its_answer_rules' );
}
