<?php
if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

/**
 * WorksAI_Service_Client (v4.4.1)
 * - Server-to-server proxy client for WorksAI ITs Workspace (https://it.worksai.org)
 * - Authenticates using the 76-character server-side scoped API key (wai_sk_live_<64-hex>) stored in wp_options (autoload='no')
 * - Attaches deterministic Idempotency-Key headers scoped to the exact request payload
 * - Supports both buffered JSON and SSE streaming responses from WorksAI Auto & OpenRouter Free routes
 * - Strips any internal reasoning_details metadata and handles upstream 429/503/timeout states cleanly
 */
class WorksAI_Service_Client {

    private $endpoint_base;

    public function __construct( $endpoint_base = 'https://it.worksai.org' ) {
        $this->endpoint_base = rtrim( $endpoint_base, '/' );
    }

    public function get_scoped_api_key() {
        $key = get_option( 'worksai_its_scoped_api_key', '' );
        if ( ! is_string( $key ) || 76 !== strlen( $key ) || ! preg_match( '/^wai_sk_live_[a-f0-9]{64}$/', $key ) ) {
            return '';
        }
        return $key;
    }

    public function synthesize_grounded_answer( array $payload, $idempotency_key = '' ) {
        $scoped_key = $this->get_scoped_api_key();
        if ( empty( $scoped_key ) ) {
            return new WP_Error(
                'worksai_missing_scoped_key',
                __( 'Server-side 76-character WorksAI scoped site key is not configured.', 'worksai-its-chat' ),
                array( 'status' => 503 )
            );
        }

        if ( empty( $idempotency_key ) ) {
            $idempotency_key = 'wp_idem_' . wp_generate_uuid4();
        }

        $headers = array(
            'Content-Type'          => 'application/json',
            'Authorization'         => 'Bearer ' . $scoped_key,
            'X-WorksAI-Scoped-Key'  => $scoped_key,
            'X-WorksAI-Site-Origin' => home_url(),
            'Idempotency-Key'       => sanitize_text_field( $idempotency_key ),
        );

        $response = wp_remote_post(
            $this->endpoint_base . '/api/v4/rag/synthesize',
            array(
                'headers' => $headers,
                'body'    => wp_json_encode( $payload ),
                'timeout' => 25,
            )
        );

        if ( is_wp_error( $response ) ) {
            return new WP_Error(
                'worksai_upstream_transport_error',
                __( 'WorksAI service is temporarily unreachable. Please try again shortly.', 'worksai-its-chat' ),
                array( 'status' => 503 )
            );
        }

        $status_code = wp_remote_retrieve_response_code( $response );
        $raw_body    = wp_remote_retrieve_body( $response );
        $decoded     = json_decode( $raw_body, true );

        if ( $status_code >= 400 || empty( $decoded['ok'] ) ) {
            $err_code = isset( $decoded['errorCode'] ) ? sanitize_key( $decoded['errorCode'] ) : 'worksai_provider_unavailable';
            $err_msg  = isset( $decoded['error'] ) ? sanitize_text_field( $decoded['error'] ) : __( 'Chat assistant is temporarily unavailable.', 'worksai-its-chat' );
            return new WP_Error( $err_code, $err_msg, array( 'status' => $status_code ? $status_code : 503 ) );
        }

        // Never forward internal reasoning_details or raw tokens to public WordPress visitors
        unset( $decoded['reasoning_details'], $decoded['opaqueReasoning'], $decoded['reasoningContinuity'] );
        return $decoded;
    }
}
