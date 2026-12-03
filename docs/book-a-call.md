# /book-a-call/ — LinkedIn campaign landing page

Built November 30, 2026 after the principals' call that day: a form page for the new
LinkedIn ad campaign that, on submit, sends the visitor to Tracey's Calendly.

| piece | where |
|---|---|
| Page source | `book-a-call/wordpress-page.html` (mode `native`, WordPress page `book-a-call`) |
| Form | RT Gate form 2 (General Form), fetched via `/wp-json/rtg/v1/gate/book-a-call` |
| Asset + mapping | RT Gate asset `book-a-call`, type `link`, target `https://calendly.com/tknight-realtreasury/30min`; mapping form 2 -> asset, **no Resend segment** |
| Setup script | `scripts/rtg_book_a_call_apply.sh [--apply]` (runs `scripts/rtg_book_a_call_apply.php` on production) |
| Tests | `npm run test:book-a-call`, `npm run test:lead-events` (both in `scripts/run_checks.sh`) |

## Flow

1. Visitor lands from a LinkedIn ad, e.g. `/book-a-call/?utm_source=linkedin&utm_medium=paid&utm_campaign=<name>`.
2. Form 2's fields render from the gate endpoint. `contact_request` is hidden and
   submitted as "Yes, please contact me" so the internal notification reads correctly.
3. Submit -> `/wp-json/rtg/v1/submit` with this asset's `mapping_id`. RT Gate stores the
   lead (with UTM source via `RTGLeadEvents.getSource()`), sends form 2's usual internal
   notification, and the page fires GA4 `generate_lead` through `trackLead()`.
4. The calendar opens with `name`, `email` and the `utm_*` tags prefilled, inline on the page
   (the form's ticked privacy-policy checkbox is the consent for Calendly's frame).

**Booking beats capture.** If `/submit` fails the visitor still goes to the calendar; if the
gate endpoint fails (e.g. before the asset exists) the card shows a single "Pick a time to
talk" link to the calendar instead of the form (inline on click with consent, otherwise followed
to Calendly).

## Where a booking ends up

- **RT Gate lead** -> rt-ai's `rt_gate_lead_sync` (every 15 min, Teams card) ->
  `hubspot_web_sync` (every 15 min): HubSpot contact via the hidden form above, the
  campaign in the submission's page name, and a HubSpot task for Tracey due 9:00 AM ET
  the next business day (because `contact_request` is always "yes"). The task also catches
  people who fill in the form but never pick a time.
- **Calendly booking** -> Tracey's calendar -> HubSpot meeting through HubSpot's
  calendar sync (`hs_meeting_source` BIDIRECTIONAL_SYNC), owned by Tracey and linked to
  the attendee's contact. Checked against the December 1, 2026 HubSpot backup: all 27
  of Tracey's Calendly-booked meetings carry attendee emails and contact associations.
  No Calendly–HubSpot integration is involved, so the UTM tags reach HubSpot only on the
  RT Gate path.

## Two rules that are load-bearing

- **Never submit form 2 by `form_id` alone.** RT Gate then fans out to every mapping on
  form 2, including the guide download mapping, whose Resend segment fires
  `signup.created` and would email this visitor the guide. The page only renders the form
  when the gate returns a `mapping_id`, and the test pins that.
- **The mapping carries no `resend_segment_id`.** Adding the guide's Downloads segment
  (`22b33094-…`) to it would have the same effect. The apply script warns if it finds one.

## Release steps (owner)

1. Review and merge the PR, and merge rt-ai #1663 (lists `book-a-call` in
   `config/hubspot-web-sync.json`). Then, on rt-ai-02, in `/opt/rt-ai`:
   `python3 scripts/hubspot_web_sync.py --create-forms` (dry run) and
   `python3 scripts/hubspot_web_sync.py --create-forms --apply`, which make the hidden
   HubSpot form "Website - Book a call (LinkedIn)". **Do this before step 2.** The
   15-minute HubSpot sync refuses every run once a lead carries an asset whose form is
   missing (October 23, 2026: an unlisted AFP tour session).
   Also publish the privacy policy, which gained a Calendly row in #955 (the page passes
   name, email and campaign tags to Calendly). It is not on deploy-on-merge:
   `python3 scripts/wp_publish_post.py publish privacy-policy --target production`.
   The live page should then read "Last Updated: November 30, 2026".
2. `scripts/rtg_book_a_call_apply.sh` (plan), then `scripts/rtg_book_a_call_apply.sh --apply`.
   Creates the asset, the mapping, and a **draft** page `book-a-call` with header/footer
   pattern refs 183/398, Yoast noindex, title and meta description. It prints the page id.
3. Uncomment the `book-a-call` row in `wp/pages.tsv` with that id, then
   `python3 scripts/wp_publish_post.py plan book-a-call --target production` and `publish`.
4. Preview the draft, submit once with a test address, confirm the lead in RT Gate ->
   Leads and the Calendly prefill, then publish the page in WP Admin.
5. Point the LinkedIn ads at `https://realtreasury.com/book-a-call/` with UTM tags.

## Open decisions

- **Noindex.** Set by default so organic traffic doesn't blur the campaign numbers. Delete
  `_yoast_wpseo_meta-robots-noindex` and `jetpack_seo_noindex` on the page to index it.
- **Consent line.** Form 2's shared consent text reads "I agree to receive updates and
  accept the privacy policy", so booking requires opting in to updates. Changing it touches
  every gated asset on form 2; a booking-only consent would need its own form.
- **LinkedIn Insight Tag / conversion tracking** is not on the site. Any LinkedIn pixel must
  route through Consent Mode (see `assets/php/functions.php`, `rt_consent_mode_defaults`)
  and needs a matching privacy/cookie policy update.
- **Calendly event.** Uses Tracey's existing `30min` event, the same one as the guide
  thank-you page. A dedicated event type would separate campaign bookings in Calendly;
  the UTM tags already do that in the booking record.

## Booking events

The Calendly iframe can set Calendly's cookies inside our page, so it is an embed under AGENTS.md "Consent and analytics": after the form, the required checkbox (accept the privacy policy, which describes the embed) is the consent, so every visitor who submits gets the calendar on the page. Without the form (RT Gate unreachable, so no checkbox), the page loads it only when `rtConsent.analytics()` is true (an Accept, or the US default). Inline, Calendly's `calendly.event_scheduled` message reaches the site listener in `assets/php/functions.php` and `book_call` fires. Without consent the visitor goes to Calendly's own site, as before the embed, and no `book_call` fires for that booking. The page fires `cta_click` (`cta=book-a-call-calendar`) when the calendar opens either way (the fallback link carries `data-rt-cta`, so the site click listener fires it). Calendly's own records remain the count of record. The cookie and privacy policies describe both paths; change them with any change here.
