# Multi-stop deliveries, payment link resend and BOL proof photos — rollout

Status: preview only. Nothing in this change has been applied to the production
database, published to production, or sent to a customer.

## What ships in code

| Area | Files |
| --- | --- |
| Stripe session resolver (one payable link per job) | `netlify/functions/_checkout-sessions.js` |
| Preview safety guard | `netlify/functions/_payment-environment.js` |
| Payment link resend (alternate email, SMS, copy link) | `netlify/functions/send-payment-link.js`, `assets/js/deliveries-v2.js` |
| Checkout creation reuse + webhook link cleanup | `netlify/functions/create-checkout.js`, `netlify/functions/stripe-webhook.js` |
| Multi-stop API + Delivery Details UI | `netlify/functions/delivery-stops.js`, `assets/js/multi-stop-route.js`, `assets/css/dispatch-multistop-payments.css` |
| Create Job Step 1 "+ Add Delivery Stop" | `assets/js/create-job-stops.js`, `assets/css/create-job-stops.css`, `dashboard.html` (mileage, pricing, create path) |
| Shared route rules (browser + function) | `assets/js/route-stops-core.js` |
| BOL route stops + private proof photos | `netlify/functions/_bol-evidence.js`, `netlify/functions/send-document-package.js` |
| Proposed migration (NOT applied) | `supabase/delivery-stops.sql` |
| Tests (all mocked, no network) | `tests/*.test.js` — run `npm test`. `tests/delivery-stops-migration.test.js` executes the SQL in an in-memory PGlite Postgres when `@electric-sql/pglite` is installed, and skips otherwise |

Production fixes 87a3b17, a270eca (`send-invoice-email.js`) and f1d43dd
(`daily-visitor-summary.js`) are untouched.

## Exact rollout steps

1. **Review the preview.** On a deploy preview:
   - Customer email/SMS are disabled (host is not a production hostname).
   - With a live `sk_live_` Stripe key, the payment endpoints are read-only:
     they list the job's Stripe sessions but never create or expire one.
   - "Email PDF Package" refuses to email; "BOL PDF + Photos" downloads the
     BOL for review instead.
   - Multi-stop shows "turns on after the database update" until step 2.
   To exercise Stripe writes on a preview, set a **test** key
   (`sk_test_...`) for the deploy-preview context only, or set
   `PAYMENT_PREVIEW_STRIPE_WRITES=true` (not recommended with a live key).
   `PAYMENT_MESSAGES_ENABLED=true` re-enables real messages outside
   production. Leave it unset.
2. **Apply the migration** `supabase/delivery-stops.sql` (revision 2) in the
   Supabase SQL editor after review, as the `postgres` owner. It runs in one
   transaction, checks the required live columns first, and is intentionally
   not re-runnable (a second run fails and rolls back). Rollback statements are
   at the bottom. Until it is applied, a Create Job with added stops is refused
   with "Nothing was created" and the stops stay in the form; single-stop jobs
   work as before.
   **Behaviour change once applied:** a job that has delivery stops can no
   longer be set to completed/delivered (`status`, `driver_workflow_status` or
   `completed_at`) while a drop is not delivered or dispatch-resolved. Deploy
   the driver portal changes below before creating multi-stop jobs for drivers.
3. **SMS:** `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `TWILIO_FROM_NUMBER`
   are not configured in this project today. Until they're set, the Text
   buttons answer "SMS sending is not configured" and send nothing. Email
   (Resend) and Copy Stripe link work without them.
4. **Stripe key permissions:** a restricted key needs Checkout Sessions
   read + write (list, create, expire).
5. Merge to `main` to publish. No build step and no new dependencies.
6. **Post-deploy check (production):** open a waiting-payment job, then choose
   Resend Payment Link and Copy Stripe link twice. Confirm the same
   `checkout.stripe.com` URL comes back both times. Change the price, and
   confirm the old link now shows as expired in Stripe.

Rollback: revert the merge. If the migration was applied and no multi-stop jobs
exist yet, run the rollback statements at the bottom of the SQL file.

## Payment link guarantees

- The link always comes from Stripe and is checked against `metadata.quote_id`,
  `job_number`, `amount_cents`, `amount_total`, currency `usd`, status `open`,
  and at least 1 hour of remaining lifetime. Any URL the client sends is
  ignored. Only `https://checkout.stripe.com` URLs are ever sent. Portal links
  never are.
- Resend reuses the open session. If the price changed, every other open
  session for the job is expired before a new one is created. Creation uses a
  Stripe idempotency key, so concurrent clicks converge on one session.
- If Stripe already shows a completed or paid session for the job, sending is
  blocked (HTTP 409) even if the webhook has not updated the job yet.
- After a verified payment, the webhook expires any other open link for the job.
- If Stripe's session history can't be fully read, the request fails closed
  (HTTP 503) instead of risking a second payable link.
- Alternate email or phone applies to that one send only and is never saved on
  the job. All endpoints require dispatch roles (admin, staff, dispatcher).

## Multi-stop model

- `delivery_stops`: sequence 0 is the pickup (copied from the job), 1..25 are
  ordered drops. Each drop has its own status (pending, en_route, arrived,
  completed, failed, skipped), its own outcome timestamps (`completed_at` only
  for completed, `failed_at` only for failed), the actual `recipient_name`
  (required for a completed drop), optional `deliver_by` time and leg miles.
- Dispatch can resolve a drop that will not be delivered: skipping requires a
  note; a failed drop can be marked resolved with a note. Resolution is stored
  in `dispatch_resolved_at/by/note`.
- **Create Job (Step 1 · Customer & Route):** the existing Delivery fields are
  Delivery #1 (its deliver-by is the job's Deliver By Time). "+ Add Delivery
  Stop" adds ordered cards #2..#25 with street address, suite/floor, city,
  state (default CO), ZIP, contact/recipient, phone, optional instructions and
  optional deliver-by. Cards collapse to a one-line summary and can be moved
  or removed. Every stop is validated before Next and before Create Job.
- **Mileage and price:** route miles come from one routing request through
  pickup and every drop in order, with per-leg miles saved on each stop. The
  "Additional Stops" pricing input follows the number of added drops, so the
  recommended price updates. A manually entered approved price is never
  overwritten; when it differs from the recommendation the pricing status
  shows both. Manually entered miles are kept and leg miles are left empty.
- **Persistence:** a multi-stop job is created by `/api/delivery-stops`
  (`action: "create_job"`, dispatch roles only), which calls
  `dispatch_create_job_with_stops` once. The quote row, all stops and the
  idempotency record commit in one transaction or not at all. The browser
  keeps one `request_key` per submission, so pressing Create Job again after a
  lost connection returns the same job instead of creating a second one. The
  existing post-create steps (biweekly billing check, Stripe Checkout) then
  run exactly as for single-stop jobs: one job number, one invoice, one
  payment link.
- Backward compatibility: jobs with no stop rows are unchanged and are still
  created by the existing client insert. For multi-stop jobs, drop 1 stays in
  `quotes.delivery_*`, and a `[MULTI-STOP ROUTE]` block listing every drop in
  order (with deliver-by times) is kept in `special_instructions`. Invoices,
  labels, legacy views and the current driver portal therefore still show
  every drop.
- The route can't be rebuilt after stop progress starts, after the driver
  picks up, or once the job is closed.

## RPC and API contracts (revision 2)

| Name | Caller | Contract |
| --- | --- | --- |
| `dispatch_create_job_with_stops(p_request_key uuid, p_payload_hash text, p_quote jsonb, p_stops jsonb, p_created_by uuid)` → `jsonb {replayed, quote, stops}` | `service_role` only (Netlify function) | Inserts only the supplied quote columns (defaults and triggers such as job numbering still apply), rejects unknown or protected keys, requires one pickup + 2..25 drops in order. Same key + same hash returns the existing job (`replayed: true`); same key + different hash raises `REQUEST_KEY_REUSED`. |
| `driver_update_delivery_stop(p_stop_id uuid, p_status text, p_recipient_name text, p_note text)` → `delivery_stops` | `authenticated` (driver) | Requires `auth.uid()`, an **active** driver assigned to the job, and a job not closed by `status`, `driver_workflow_status` or `completed_at`. Drops only. `p_status`: `en_route` (from pending), `arrived` (from pending/en_route), `completed` (needs non-blank recipient) or `failed` (needs a note). Completed/failed/skipped are final for drivers. Repeating the current status is a no-op. |
| `mg_driver_assigned_to_quote(uuid)`, `mg_is_active_dispatch()` | RLS policies | SECURITY DEFINER, `search_path=''`, no anon execute. They read quotes/drivers/profiles directly, so driver reads never depend on quotes RLS. |
| Trigger `quotes_multistop_completion_guard` | automatic | Raises `MULTI_STOP_INCOMPLETE: n drop(s)…` when a job with stops is first set completed/delivered while a drop is neither completed nor dispatch-resolved. Jobs without stops are never affected. |
| `POST /api/delivery-stops` `{action: "create_job", request_key, quote, drops}` | dispatch session | Validates every drop with `route-stops-core.js`, puts Delivery #1 in `quotes.delivery_*`, writes the route summary and route miles, calls the RPC. `503 migration_required` if the migration is missing (nothing saved). |
| `POST /api/delivery-stops` `{action: "progress", …, recipient_name, note, resolve}` | dispatch session | Completed drops need a recipient; `skipped` and `failed` + `resolve: true` need a note and mark the drop dispatch-resolved. |

Privileges: `delivery_stops` — RLS on; `authenticated` has SELECT only (rows
limited to active dispatch staff or the assigned active driver); writes only by
`service_role` and the driver RPC; no anon access. `job_create_requests` — RLS
on with no policies; `service_role` only.

## Driver portal repository integration (separate repo, not changed here)

The driver portal works unchanged for single-stop jobs. For multi-stop jobs it
still shows drop 1 plus the full ordered list in the instructions, but once the
migration is applied it **cannot mark the job delivered until every drop is
completed or resolved by dispatch**. Exact changes needed:

1. Detect multi-stop: `supabase.from("delivery_stops").select("*").eq("quote_id", jobId).order("sequence")`.
   Zero rows = single-stop job, use the current flow unchanged. RLS returns
   rows only to the assigned driver whose `drivers.active` is `true`.
2. Keep the existing job-level pickup workflow (`driver_workflow_status` →
   `picked_up`, `picked_up_at`, pickup photo). The pickup stop (sequence 0) is
   not updated by drivers.
3. For each drop in `sequence` order show address, suite, recipient, phone,
   instructions and `deliver_by`, with buttons that call
   `supabase.rpc("driver_update_delivery_stop", { p_stop_id, p_status, p_recipient_name, p_note })`
   for `en_route`, `arrived`, `completed` (ask for the actual recipient name)
   and `failed` (ask for a reason). Show the RPC error text on failure.
4. Enable the existing "complete delivery" action only when every drop is
   `completed` or has `dispatch_resolved_at`. Then set the job-level fields as
   today (`driver_workflow_status`, `completed_at`, `pod_recipient_name`;
   for multi-stop use the last drop's recipient or "See route stops"). If the
   database refuses with `MULTI_STOP_INCOMPLETE`, refresh the stops and tell
   the driver which drops are open.
5. Proof photos: unchanged. Keep writing `quotes.pickup_photo_url` /
   `quotes.delivery_photo_url` exactly as today, and/or upload to the private
   `auto-parts-files` bucket at `<job id>/<Date.now()>-<safe-name>.jpg|png`
   with an `auto_parts_attachments` row (`job_id`, `storage_path`,
   `mime_type`, `attachment_type` = `pickup_photo` | `delivery_photo`), the
   same way `job.html` does. Existing path rules are unchanged: the BOL embeds
   only JPEG/PNG files whose row belongs to the job and whose path is inside
   that job's folder.

## Follow-up: per-stop photo evidence (not in this change)

- Add a nullable `delivery_stop_id uuid references public.delivery_stops(id)`
  to `auto_parts_attachments` (job ownership check stays: the stop's
  `quote_id` must equal `job_id`).
- Driver portal sets it when uploading a drop photo.
- BOL: group delivery photos by stop on the route page and raise the
  2-photos-per-type cap to one per drop.
- Decide whether the BOL should also embed legacy `pickup_photo_url` /
  `delivery_photo_url` (it lists only attachment-row photos today).

## Not verified here (blockers)

- The live Supabase schema could not be read from this build environment. The
  owner confirmed the quotes, drivers, profiles and attachments columns the
  migration uses; the migration also checks them itself before creating
  anything. It was executed against a mock of that schema in PGlite
  (PostgreSQL 17), not against Supabase.
- The Create Job stops module was exercised against the real form markup in a
  headless DOM (add/remove/reorder/collapse/validate/limits/reset), but not
  visually in a phone browser with a signed-in dispatch session, and Geoapify
  multi-waypoint routing was not called live.
- Financial ledger work is out of scope.

## Public website multi-stop quotes (`POST /api/public-quote`)

- **Request:** existing `pickup_*` / `delivery_*` fields (delivery = Stop 1) plus
  `drops[]`, the ordered delivery list *including* Stop 1 (`address`,
  `suite_floor`, `city`, `state`, `zip`, `business_name`, `contact_name`,
  `contact_phone`, `instructions`, `deliver_by`), and a UUID `request_key`.
  Two or more drops make the request multi-stop. No `drops`, or a single drop,
  keeps the existing single-stop path unchanged.
- **Validation:** every stop needs a street number, street name and type, city,
  two-letter state and ZIP (the same rules as pickup/delivery). Stop 1 must match
  `delivery_*`. An exact repeat (same street, suite and ZIP) is refused. At most
  25 drops. Errors return 400 before any lookup or write.
- **Never trusted:** client `estimated_miles`, `leg_miles` and any price field.
- **Route:** the server geocodes every stop and makes one Geoapify driving route
  through pickup → Stop 1 → … → Stop N in the entered order (no return leg),
  requiring exactly one leg per drop.
- **Price:** the dispatch Create Job formula, i.e. the vehicle base + mileage
  with speed multiplier and minimum, 14% introductory discount, then
  **$12 × (drops − 1)** and the usual piece/weight fees.
- **Manual review:** if any stop maps only to a street, ZIP or city centre, or
  routing fails, the job is still saved but `amount` is null,
  `quote_status: "custom_review"` and the internal notes say
  `CUSTOM QUOTE REQUIRED: MULTI-STOP ROUTE MILEAGE …`. A first-leg or partial
  price is never shown.
- **Persistence:** one call to `dispatch_create_job_with_stops` (quote row and
  every stop in one transaction). `payment_status` is not sent (the column
  default applies), and `approved_price` stays null, so approval is still
  required before payment. The payload hash covers the submitted request, so an
  identical retry returns the saved job (HTTP 200, `replayed: true`) with no
  second email or push. Reusing a key with different details returns 409. If
  the migration is missing, the response is 503 `migration_required` and
  nothing is saved (no single-leg fallback).
- **Response additions:** `multi_stop`, `drop_count` (also on single-stop: 1).
  Multi-stop only: `request_key`, `route_miles`, `leg_miles[]`,
  `additional_stops`, `additional_stops_fee`, `manual_review_reason`.
- Tests: `tests/public-quote-multistop.test.js` (all I/O mocked; the last test
  runs the real migration SQL in PGlite).
