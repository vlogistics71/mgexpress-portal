# Multi-market rollout — Phoenix foundation

Status: internal planning only. No production code imports the market registry yet. The registry is a proposed configuration, not a runtime authorization control. Denver behavior remains unchanged. Phoenix is not accepting quotes, dispatch or contractor assignments.

## Observed existing infrastructure
- Supabase quotes have pickup and delivery city/state but no market ID; drivers have service_area but no explicit market ID; master_contractors already have market and state.
- The contractor handoff SQL compares contractor market to the exact pickup city; this will exclude a Phoenix metro contractor from a Tempe/Mesa/Scottsdale job. Replace with verified market membership on both sides, including server-side offer and handoff validation.
- America/Denver is hard-coded in reschedule SQL, dispatch reschedule JS, proof display, contractor onboarding and settlement code. Phoenix uses America/Phoenix year-round.
- Existing price calculation and public coverage must remain unchanged until separately audited.

## Phase 1: market data and dispatch
- Add an RLS-protected market registry and explicit market references to orders, drivers, contractors and sales leads. Preserve existing records; audit blank/non-Colorado pickup states before backfill, and route ambiguous data to review.
- Verify existing dispatch authorization and service-role access before migration. Do not grant anonymous access to internal market configuration.
- Add a market selector (Denver / Phoenix / All), Denver default; show status and a planning-only Phoenix empty state. Filter counters, list, map, assignment and finance queries consistently; avoid cross-market leakage.
- Introduce server-side service-area checks on all stops and explicit market context; do not infer an entire market just from a state. Initially reject cross-market orders for review.
- Keep Phoenix test data separate from real jobs, payment links, emails and driver notifications.
- Add market-aware time conversion for quote, pickup, delivery, reschedule and driver visibility; retain UTC instants. Test winter, summer and DST boundaries. Decide settlement week rules explicitly.

## Phase 2: launch readiness
- Confirm Arizona entity registration, applicable tax/transport requirements and insurer approval; do not mark any contractor verification without evidence.
- Recruit a primary and backup master contractor, plus two independent drivers. Verify W-9, insurance, agreement, coverage and portal access.
- Approve Phoenix rates and driver/contractor payout economics; no inherited Denver price without review.
- Add Phoenix public landing page and intake only after readiness; update phone agents and outreach.
- Before enabling Phoenix: verify Denver regression tests, market isolation, quote pricing, payment, cancellation, reschedule, multi-stop delivery, proof of delivery, settlement and emergency disable. Owner approval required for activation.

## Acceptance tests for the next implementation
- Denver existing jobs, quote forms and payments remain unchanged.
- Phoenix cannot create live jobs, send payments, or assign drivers while planning.
- A Tempe pickup can match an authorized Phoenix market contractor after activation; a Denver contractor cannot.
- An unauthorized driver/contractor cannot access another market's jobs; server authorization is authoritative.
- 09:00 local Phoenix and Denver produce the correct UTC timestamps in January and July.
- Invalid or unsupported market IDs are rejected, not silently defaulted to Denver.
