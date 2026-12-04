<?php
/**
 * Production setup for /book-a-call/ (LinkedIn campaign landing page).
 *
 *   1. RT Gate asset `book-a-call`, type `link`, target_url = Tracey's Calendly.
 *   2. RT Gate mapping: form 2 (General Form) -> that asset, with NO
 *      resend_segment_id. That is load-bearing: a mapping carrying the guide's
 *      Downloads segment would fire `signup.created` and email the visitor the
 *      guide. Empty segment = lead stored + form 2's internal notify, nothing else.
 *   3. WordPress page `book-a-call` as a DRAFT, carrying the header/footer
 *      synced-pattern refs (183 / 398) around a placeholder group. Its content
 *      is written afterwards by `scripts/wp_publish_post.py publish book-a-call`.
 *      Publishing stays a deliberate act in WP Admin.
 *
 * Idempotent: each step checks for the thing first and reuses it. Plan-only
 * unless RTG_APPLY=1 in the environment or $GLOBALS['rtg_apply'] is true (the
 * wrapper scripts/rtg_book_a_call_apply.sh --apply sets the latter, because an
 * SSH jail may not forward environment variables).
 *
 * Run with: scripts/rtg_book_a_call_apply.sh [--apply]
 */
global $wpdb;
$apply = ( getenv( 'RTG_APPLY' ) === '1' ) || ! empty( $GLOBALS['rtg_apply'] );
$mode  = $apply ? 'APPLY' : 'PLAN';

$FORM_ID      = 2;
$ASSET_SLUG   = 'book-a-call';
$ASSET_NAME   = 'Book a call (LinkedIn campaign)';
$CALENDAR_URL = 'https://calendly.com/tknight-realtreasury/30min';
$PAGE_SLUG    = 'book-a-call';
$PAGE_TITLE   = 'Book a Call';
$HEADER_REF   = 183;
$FOOTER_REF   = 398;

$forms    = $wpdb->prefix . 'rtg_forms';
$assets   = $wpdb->prefix . 'rtg_assets';
$mappings = $wpdb->prefix . 'rtg_mappings';

echo "[{$mode}] /book-a-call/ setup\n";

/* ---------- preflight ---------- */
$form = $wpdb->get_row( $wpdb->prepare( "SELECT id, name FROM {$forms} WHERE id = %d", $FORM_ID ), ARRAY_A );
if ( ! $form ) { echo "FATAL: RT Gate form {$FORM_ID} missing\n"; return; }
echo "form {$FORM_ID}: {$form['name']}\n";
foreach ( array( $HEADER_REF, $FOOTER_REF ) as $ref ) {
	$p = get_post( $ref );
	if ( ! $p || 'wp_block' !== $p->post_type ) { echo "FATAL: synced pattern {$ref} missing or not a wp_block\n"; return; }
	echo "pattern {$ref}: {$p->post_title}\n";
}

/* ---------- 1. asset ---------- */
$asset = $wpdb->get_row( $wpdb->prepare( "SELECT * FROM {$assets} WHERE slug = %s", $ASSET_SLUG ), ARRAY_A );
if ( $asset ) {
	$cfg = json_decode( (string) $asset['config'], true );
	$target = is_array( $cfg ) && isset( $cfg['target_url'] ) ? $cfg['target_url'] : '';
	echo "asset exists: id {$asset['id']} type {$asset['type']} target_url {$target}\n";
	if ( 'link' !== $asset['type'] || $target !== $CALENDAR_URL ) {
		echo "FATAL: existing asset '{$ASSET_SLUG}' does not match (want type link, target {$CALENDAR_URL}); fix by hand, not overwriting\n";
		return;
	}
	$asset_id = (int) $asset['id'];
} else {
	echo "asset: will insert slug {$ASSET_SLUG}, type link, target_url {$CALENDAR_URL}\n";
	$asset_id = 0;
	if ( $apply ) {
		$ok = $wpdb->insert( $assets, array(
			'name'       => $ASSET_NAME,
			'slug'       => $ASSET_SLUG,
			'type'       => 'link',
			'config'     => wp_json_encode( array( 'target_url' => $CALENDAR_URL ) ),
			'created_at' => current_time( 'mysql' ),
		) );
		if ( ! $ok ) { echo "FATAL: asset insert failed: {$wpdb->last_error}\n"; return; }
		$asset_id = (int) $wpdb->insert_id;
		echo "asset inserted: id {$asset_id}\n";
	}
}

/* ---------- 2. mapping ---------- */
$mapping = null;
if ( $asset_id ) {
	$mapping = $wpdb->get_row( $wpdb->prepare( "SELECT * FROM {$mappings} WHERE form_id = %d AND asset_id = %d", $FORM_ID, $asset_id ), ARRAY_A );
}
if ( $mapping ) {
	echo "mapping exists: id {$mapping['id']} resend_segment_id '" . $mapping['resend_segment_id'] . "'\n";
	if ( '' !== (string) $mapping['resend_segment_id'] ) {
		echo "WARNING: mapping {$mapping['id']} carries a Resend segment; a booking will fire signup.created. Clear it in RT Gate -> Mappings unless that is intended.\n";
	}
} else {
	echo "mapping: will insert form {$FORM_ID} -> asset {$ASSET_SLUG}, no Resend segment, lead_email_mode inherited\n";
	if ( $apply ) {
		$ok = $wpdb->insert( $mappings, array(
			'form_id'             => $FORM_ID,
			'asset_id'            => $asset_id,
			'iframe_src_template' => '',
			'resend_segment_id'   => '',
			'resend_source_label' => '',
			'lead_email_mode'     => '',
			'created_at'          => current_time( 'mysql' ),
		) );
		if ( ! $ok ) { echo "FATAL: mapping insert failed: {$wpdb->last_error}\n"; return; }
		echo "mapping inserted: id {$wpdb->insert_id}\n";
	}
}

/* ---------- 3. draft page ---------- */
$existing = get_page_by_path( $PAGE_SLUG, OBJECT, 'page' );
if ( ! $existing ) {
	$found = get_posts( array( 'post_type' => 'page', 'name' => $PAGE_SLUG, 'post_status' => 'any', 'numberposts' => 1 ) );
	$existing = $found ? $found[0] : null;
}
if ( $existing ) {
	echo "page exists: id {$existing->ID} status {$existing->post_status}\n";
	$page_id = (int) $existing->ID;
} else {
	echo "page: will create DRAFT '{$PAGE_TITLE}' slug {$PAGE_SLUG} with pattern refs {$HEADER_REF}/{$FOOTER_REF}, noindex\n";
	$page_id = 0;
	if ( $apply ) {
		$content = '<!-- wp:block {"ref":' . $HEADER_REF . '} /-->' . "\n"
			. '<!-- wp:group {"align":"full","layout":{"type":"constrained"}} -->' . "\n"
			. '<div class="wp-block-group alignfull"><!-- wp:html -->' . "\n"
			. '<p>Placeholder. Content is written by scripts/wp_publish_post.py publish book-a-call.</p>' . "\n"
			. '<!-- /wp:html --></div>' . "\n"
			. '<!-- /wp:group -->' . "\n"
			. '<!-- wp:block {"ref":' . $FOOTER_REF . '} /-->';
		$r = wp_insert_post( wp_slash( array(
			'post_type'    => 'page',
			'post_status'  => 'draft',
			'post_title'   => $PAGE_TITLE,
			'post_name'    => $PAGE_SLUG,
			'post_content' => $content,
		) ), true );
		if ( is_wp_error( $r ) ) { echo 'FATAL: page insert failed: ' . $r->get_error_message() . "\n"; return; }
		$page_id = (int) $r;
		echo "page created: id {$page_id} (draft)\n";
	}
}
if ( $apply && $page_id ) {
	/* Paid-ad landing page: keep it out of search so organic visits do not
	   blur the campaign numbers. Delete these two keys to make it indexable. */
	update_post_meta( $page_id, '_yoast_wpseo_meta-robots-noindex', '1' );
	update_post_meta( $page_id, 'jetpack_seo_noindex', '1' );
	update_post_meta( $page_id, '_yoast_wpseo_title', 'Book a Call with Real Treasury | Independent Treasury Technology Advice' );
	update_post_meta( $page_id, '_yoast_wpseo_metadesc', 'Book 30 minutes with Tracey Knight, Principal at Real Treasury. We are unbiased, vendor-agnostic, and take no commissions, referral fees, or kickbacks from vendors.' );
	$refs = array();
	preg_match_all( '/wp:block \{"ref":(\d+)\}/', (string) get_post_field( 'post_content', $page_id ), $refs );
	echo 'page ' . $page_id . ' pattern refs: ' . implode( ',', $refs[1] ) . "\n";
}

/* ---------- read-back ---------- */
if ( $apply ) {
	$check = $wpdb->get_row( $wpdb->prepare(
		"SELECT m.id AS mapping_id, m.resend_segment_id, a.id AS asset_id, a.config FROM {$mappings} m JOIN {$assets} a ON a.id = m.asset_id WHERE a.slug = %s AND m.form_id = %d",
		$ASSET_SLUG, $FORM_ID
	), ARRAY_A );
	echo 'read-back: ' . wp_json_encode( $check ) . "\n";
	echo "next: add the row `book-a-call\t{$page_id}\tbook-a-call/wordpress-page.html\tnative\tbook-a-call` to wp/pages.tsv\n";
} else {
	echo "plan only; re-run with --apply to write\n";
}
