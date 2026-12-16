"use strict";
// Public website quote (/api/public-quote): single-stop and multi-stop (one pickup,
// ordered drops). Every network call is mocked: Geoapify geocoding/routing, Resend
// email, Supabase and dispatch push. Nothing creates a real order, payment or email.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { freshRequire, stubModule } = require("./_helpers");
const core = require("../assets/js/route-stops-core.js");

const KEY = "77777777-7777-4777-8777-777777777777";
const ORIGIN = "https://migenteexpress.com";

/** Deterministic Denver-area coordinates from the street number. */
function coordsFor(street) {
  const n = Number(String(street).match(/^\d+/)?.[0] || 1);
  return { lat: 39.70 + (n % 97) / 1000, lon: -104.99 + (n % 89) / 1000 };
}

function setupEnv({ routing = "ok", geocode = {}, rpc, legBase = 3.2, areaLookups = true } = {}) {
  const calls = { supabase: [], fetch: [], push: [], emails: [], routing: [], geocode: [] };
  const store = new Map();
  stubModule("netlify/functions/_shared.js", {
    toJsonResponse: (statusCode, body) => ({ statusCode, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    supabaseRequest: async (requestPath, options = {}) => {
      const body = options.body ? JSON.parse(options.body) : null;
      calls.supabase.push({ path: requestPath, method: options.method || "GET", body });
      if (requestPath === "quotes" && options.method === "POST") {
        return [{ id: "11111111-1111-4111-8111-000000000001", job_number: "MG-1001", ...body }];
      }
      if (requestPath === "rpc/dispatch_create_job_with_stops") {
        if (rpc) return rpc(body, store);
        const existing = store.get(body.p_request_key);
        if (existing) {
          if (existing.hash !== body.p_payload_hash) throw Object.assign(new Error("REQUEST_KEY_REUSED"), { statusCode: 409, data: { code: "23505" } });
          return { replayed: true, quote: existing.quote, stops: existing.stops };
        }
        const quote = { id: "22222222-2222-4222-8222-000000000002", job_number: "MG-1002", payment_status: null, ...body.p_quote };
        const stops = body.p_stops.map((s, i) => ({ id: `stop-${i}`, quote_id: quote.id, status: "pending", ...s }));
        store.set(body.p_request_key, { hash: body.p_payload_hash, quote, stops });
        return { replayed: false, quote, stops };
      }
      throw new Error("unexpected supabase call " + requestPath);
    }
  });
  stubModule("netlify/functions/_dispatch-push.js", { notifyDispatch: async (key, message) => { calls.push.push({ key, message }); } });

  global.fetch = async (url, options = {}) => {
    const u = new URL(String(url));
    calls.fetch.push(u.hostname + u.pathname);
    const json = (status, body) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) });
    if (u.hostname === "api.resend.com") {
      calls.emails.push(JSON.parse(options.body));
      return json(200, { id: "email_test" });
    }
    if (u.hostname !== "api.geoapify.com") throw new Error("Unexpected network call to " + u.hostname);
    if (u.pathname === "/v1/geocode/search") {
      const text = u.searchParams.get("text") || "";
      const street = u.searchParams.get("housenumber") ? u.searchParams.get("housenumber") + " " + u.searchParams.get("street") : text.split(",")[0].trim();
      const zip = u.searchParams.get("postcode") || (text.match(/\b(\d{5})\b(?=[^\d]*USA)/) || [])[1];
      calls.geocode.push(street);
      const mode = geocode[street];
      if (mode === "fail") return json(503, {});
      if (u.searchParams.get("type")) {
        if (!areaLookups) return json(503, {});
        // ZIP / city centre lookups (used only when the street cannot be matched).
        return json(200, { results: [{ lat: 39.74, lon: -104.99, postcode: zip || "80202", result_type: u.searchParams.get("type"), city: "Denver", state_code: "CO", country_code: "us" }] });
      }
      if (mode === "area_only") return json(200, { results: [] });
      const [number, ...rest] = street.split(" ");
      const { lat, lon } = coordsFor(street);
      return json(200, { results: [{ lat, lon, postcode: zip, result_type: "building", housenumber: number, street: rest.join(" "), city: "Denver", state_code: "CO", country_code: "us", rank: { confidence: 0.97 } }] });
    }
    if (u.pathname === "/v1/routing") {
      const waypoints = u.searchParams.get("waypoints").split("|");
      calls.routing.push(waypoints);
      if (routing === "fail") return json(500, { message: "routing down" });
      const legs = waypoints.slice(1).map((_, i) => ({ distance: Math.round((legBase + i) * 10) / 10 }));
      const distance = legs.reduce((sum, leg) => sum + leg.distance, 0);
      const route = { distance, distance_units: "miles", time: 1800, legs };
      return json(200, u.searchParams.get("format") === "geojson" ? { features: [{ properties: route }] } : { results: [route] });
    }
    return json(404, {});
  };
  process.env.RESEND_API_KEY = "re_test_mock";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role";
  const { handler } = freshRequire("netlify/functions/public-quote.js");
  const post = async (body, headers = { origin: ORIGIN }) => {
    const r = await handler({ httpMethod: "POST", headers, body: JSON.stringify(body) });
    return { status: r.statusCode, headers: r.headers, data: JSON.parse(r.body) };
  };
  return { post, calls, store, handler };
}

const STREETS = ["200 Oak St", "315 Pine Ave", "420 Elm Blvd", "560 Cedar Dr", "675 Birch Ln"];

function baseQuote(extra = {}) {
  return {
    customer_name: "Ana Customer", customer_phone: "303-555-0100", customer_email: "ana@example.test",
    pickup_address: "100 Main St", pickup_city: "Denver", pickup_state: "CO", pickup_zip: "80202",
    pickup_business_name: "Acme Lab", pickup_contact_name: "Pat", pickup_contact_phone: "303-555-0101",
    delivery_address: STREETS[0], delivery_city: "Denver", delivery_state: "CO", delivery_zip: "80203",
    delivery_business_name: "Clinic One", delivery_contact_name: "Recipient 1",
    delivery_type: "business_to_business", vehicle_type: "car", piece_count: 2, package_weight: "under_50_lbs",
    preferred_pickup_time: "09:00", preferred_delivery_time: "13:00", service_level: "on_demand",
    ...extra
  };
}

function dropList(n, overrides = {}) {
  return STREETS.slice(0, n).map((address, i) => ({
    address, suite_floor: i === 2 ? "Suite 4" : "", city: i % 2 ? "Aurora" : "Denver", state: "CO", zip: i % 2 ? "80010" : "80203",
    business_name: i === 0 ? "Clinic One" : `Clinic ${i + 1}`, contact_name: `Recipient ${i + 1}`, contact_phone: "303-555-01" + String(i).padStart(2, "0"),
    instructions: i === 1 ? "Rear dock" : "", deliver_by: i === 0 ? "13:00" : `${14 + i}:00`,
    leg_miles: 999, ...(overrides[i] || {})
  }));
}

function multiQuote(n = 5, extra = {}) {
  const drops = dropList(n);
  return baseQuote({ drops, estimated_miles: 1, request_key: KEY, amount: 1, price: 1, ...extra });
}

const round2 = v => Math.round(v * 100) / 100;
/** Dispatch Create Job formula (dashboard.html calculateRecommendedJobPrice), car, 4-hour window. */
function dispatchRecommended(miles, extraStops) {
  const subtotal = Math.max(35, (25 + miles * 1.45) * 1);
  return round2(subtotal * 0.86 + extraStops * 12);
}

test("five-stop quote: server route through all stops in order, correct price, one atomic job", async () => {
  const { post, calls } = setupEnv();
  const r = await post(multiQuote(5));
  assert.equal(r.status, 201, JSON.stringify(r.data));

  // Exactly one routing request, pickup then every drop in entered order, no return leg.
  assert.equal(calls.routing.length, 1);
  const expectedOrder = ["100 Main St", ...STREETS].map(coordsFor).map(c => `${c.lat},${c.lon}`);
  assert.deepEqual(calls.routing[0], expectedOrder);

  // Legs 3.2 + 4.2 + 5.2 + 6.2 + 7.2 = 26.0 miles; client leg_miles (999) and estimated_miles (1) ignored.
  const miles = 26;
  const expected = dispatchRecommended(miles, 4);
  assert.equal(expected, 101.92);
  assert.equal(r.data.amount, expected);
  assert.equal(r.data.amount_label, "$101.92");
  assert.equal(r.data.drop_count, 5);
  assert.equal(r.data.multi_stop, true);
  assert.equal(r.data.route_miles, miles);
  assert.deepEqual(r.data.leg_miles, [3.2, 4.2, 5.2, 6.2, 7.2]);
  assert.equal(r.data.additional_stops, 4);
  assert.equal(r.data.additional_stops_fee, 48);
  assert.equal(r.data.pricing_breakdown.additional_stops_fee, 48);
  assert.equal(r.data.pricing_breakdown.route_miles, miles);
  assert.equal(r.data.mileage_basis, "pickup_through_all_drops_driving");
  assert.equal(r.data.checkout_url, null);
  assert.equal(r.data.job_number, "MG-1002");
  assert.match(r.data.message, /all 5 delivery stops/);

  // One RPC call, never the single-stop insert.
  const writes = calls.supabase.filter(c => c.method !== "GET");
  assert.deepEqual(writes.map(c => c.path), ["rpc/dispatch_create_job_with_stops"]);
  const args = writes[0].body;
  assert.equal(args.p_request_key, KEY);
  assert.match(args.p_payload_hash, /^[0-9a-f]{64}$/);
  assert.equal(args.p_created_by, null);
  assert.equal(args.p_stops.length, 6);
  assert.deepEqual(args.p_stops.map(s => [s.stop_type, s.sequence]), [["pickup", 0], ["drop", 1], ["drop", 2], ["drop", 3], ["drop", 4], ["drop", 5]]);
  assert.deepEqual(args.p_stops.slice(1).map(s => s.address), STREETS);
  assert.deepEqual(args.p_stops.map(s => s.leg_miles), [null, 3.2, 4.2, 5.2, 6.2, 7.2]);
  assert.equal(args.p_stops[0].business_name, "Acme Lab");
  assert.equal(args.p_stops[0].contact_phone, "303-555-0101");
  assert.equal(args.p_stops[3].suite_floor, "Suite 4");
  assert.equal(args.p_stops[2].instructions, "Rear dock");
  assert.equal(args.p_stops[2].deliver_by, "15:00");
  assert.ok(args.p_stops.every(s => !("location" in s)));

  // Approval before payment; protected fields are not sent.
  const q = args.p_quote;
  assert.equal("payment_status" in q, false);
  assert.equal(q.approved_price, null);
  assert.equal(q.customer_charge, 0);
  assert.equal(q.status, "new");
  assert.equal(q.request_source, "website");
  assert.equal(q.preliminary_quote_amount, expected);
  assert.equal(q.quoted_route_miles, miles);
  assert.equal(q.delivery_address, STREETS[0]);
  assert.equal(q.delivery_recipient_name, "Recipient 1");
  assert.ok(!("job_number" in q) && !("id" in q), "job numbering stays with the database");
  assert.ok(q.special_instructions.includes(core.ROUTE_MARKER_START));
  for (let i = 1; i <= 5; i++) assert.ok(q.special_instructions.includes(`Drop ${i}: `), `route summary lists drop ${i}`);
  assert.ok(!/Estimated miles: 1\b/.test(q.special_instructions), "client miles are not recorded");
  assert.match(q.internal_dispatch_notes, /MULTI-STOP ROUTE: 5 drops/);
  assert.match(q.internal_dispatch_notes, /4 x \$12\.00 = \$48\.00/);
  assert.doesNotMatch(q.internal_dispatch_notes, /CUSTOM QUOTE REQUIRED/);

  // Emails list every stop; dispatch push sent once.
  assert.equal(calls.emails.length, 2);
  const [dispatchEmail, customerEmail] = calls.emails;
  assert.deepEqual(dispatchEmail.to, ["info@migenteexpress.com"]);
  assert.match(dispatchEmail.subject, /MG-1002 • 5 drops/);
  for (let i = 0; i < 5; i++) {
    assert.ok(dispatchEmail.html.includes(STREETS[i]), "dispatch email has " + STREETS[i]);
    assert.ok(dispatchEmail.html.includes(`DROP ${i + 1} OF 5`));
    assert.ok(customerEmail.html.includes(STREETS[i]), "customer email has " + STREETS[i]);
    assert.ok(customerEmail.html.includes(`Drop ${i + 1}:`));
  }
  assert.ok(dispatchEmail.html.includes("100 Main St"));
  assert.ok(dispatchEmail.html.includes("Rear dock"));
  assert.ok(dispatchEmail.html.includes("$101.92"));
  assert.ok(customerEmail.html.includes("$101.92"));
  assert.match(customerEmail.html, /payment link shortly if approved/);
  assert.match(customerEmail.html, /No payment has been taken/);
  assert.equal(calls.push.length, 1);
  assert.match(calls.push[0].message.body, /5-drop quote/);
  // CORS stays restricted to the website origin.
  assert.equal(r.headers["Access-Control-Allow-Origin"], ORIGIN);
});

test("single-stop quote keeps the existing insert path, pricing and response", async () => {
  const { post, calls } = setupEnv({ legBase: 6.4 });
  const r = await post(baseQuote({ estimated_miles: 5 }));
  assert.equal(r.status, 201);
  assert.equal(calls.routing.length, 1);
  assert.equal(calls.routing[0].length, 2);
  const writes = calls.supabase.filter(c => c.method !== "GET");
  assert.deepEqual(writes.map(c => c.path), ["quotes"]);
  const q = writes[0].body;
  assert.equal(q.payment_status, null);
  assert.equal(q.approved_price, null);
  assert.equal(q.quoted_route_miles, 6.4);
  assert.equal(r.data.amount, round2(35 * 0.86), "car minimum applies, as before");
  assert.equal(r.data.amount, dispatchRecommended(6.4, 0));
  assert.equal(r.data.drop_count, 1);
  assert.equal(r.data.multi_stop, false);
  assert.equal(r.data.mileage_basis, "pickup_to_delivery_driving");
  assert.ok(r.data.pricing_breakdown.pickup_to_delivery_miles === 6.4 && !("additional_stops_fee" in r.data.pricing_breakdown));
  assert.ok(q.special_instructions.includes("Estimated miles: 5"), "existing single-stop note unchanged");
  assert.ok(!q.special_instructions.includes(core.ROUTE_MARKER_START));
  assert.match(calls.emails[0].html, />DELIVERY</);
  assert.doesNotMatch(calls.emails[0].subject, /drops/);
  assert.equal(calls.push[0].message.body, "A customer submitted a quote. Open dispatch to review.");

  // A one-item drops list is still a single-stop quote.
  const one = setupEnv({ legBase: 6.4 });
  const r1 = await one.post(baseQuote({ drops: dropList(1) }));
  assert.equal(r1.status, 201);
  assert.deepEqual(one.calls.supabase.map(c => c.path), ["quotes"]);
  assert.equal(r1.data.drop_count, 1);
});

test("invalid stops are rejected before any lookup, write or email", async () => {
  const cases = [
    [{ drops: "nope" }, /must be a list/],
    [{ drops: dropList(3, { 2: { zip: "8020" } }) }, /Stop 3 ZIP/],
    [{ drops: dropList(3, { 1: { address: "Main" } }) }, /Stop 2 street must contain/],
    [{ drops: dropList(3, { 2: { state: "Colorad" } }) }, /Stop 3 state/],
    [{ drops: dropList(3, { 1: { city: "" } }) }, /Stop 2 city/],
    [{ drops: dropList(3, { 1: { contact_phone: "555" } }) }, /Stop 2 phone/],
    [{ drops: dropList(3, { 1: { deliver_by: "25:99" } }) }, /Stop 2 deliver-by/],
    [{ drops: dropList(3, { 0: { address: "999 Other St" } }) }, /Stop 1 must be the same as the delivery address/],
    [{ drops: dropList(3, { 2: { address: STREETS[1], zip: "80010", suite_floor: "" } }) }, /Stop 3 repeats Stop 2/],
    [{ drops: Array.from({ length: 26 }, (_, i) => ({ ...dropList(1)[0], address: i ? `${300 + i} Oak St` : STREETS[0] })) }, /at most 25/],
    [{ request_key: "not-a-uuid" }, /request_key/],
    [{ request_key: undefined }, /request_key/]
  ];
  for (const [extra, pattern] of cases) {
    const { post, calls } = setupEnv();
    const r = await post(multiQuote(3, extra));
    assert.equal(r.status, 400, JSON.stringify(extra).slice(0, 80));
    assert.match(r.data.error, pattern);
    assert.equal(calls.fetch.length, 0, "no network calls");
    assert.equal(calls.supabase.length, 0, "nothing saved");
  }
  // Same street with a different suite is a separate legitimate stop.
  const { post } = setupEnv();
  const ok = await post(multiQuote(3, { drops: dropList(3, { 2: { address: STREETS[1], zip: "80010", suite_floor: "Suite 9" } }) }));
  assert.equal(ok.status, 201);
});

test("routing failure: job saved for manual review, no price, never a first-leg quote", async () => {
  const { post, calls } = setupEnv({ routing: "fail" });
  const r = await post(multiQuote(5));
  assert.equal(r.status, 201);
  assert.ok(calls.routing.length >= 1 && calls.routing.every(w => w.length === 6), "only full-route requests, no single-leg fallback");
  assert.equal(r.data.amount, null);
  assert.equal(r.data.amount_label, null);
  assert.equal(r.data.pricing_breakdown, null);
  assert.equal(r.data.quote_status, "custom_review");
  assert.equal(r.data.manual_review_reason, "route_unavailable");
  assert.equal(r.data.mileage_basis, "manual_review");
  assert.equal(r.data.drop_count, 5);
  assert.match(r.data.message, /dispatch will prepare your estimate/);
  const args = calls.supabase.find(c => c.path === "rpc/dispatch_create_job_with_stops").body;
  assert.equal(args.p_quote.preliminary_quote_amount, null);
  assert.equal(args.p_quote.quoted_route_miles, null);
  assert.match(args.p_quote.internal_dispatch_notes, /CUSTOM QUOTE REQUIRED: MULTI-STOP ROUTE MILEAGE UNAVAILABLE/);
  assert.ok(args.p_stops.slice(1).every(s => s.leg_miles === null));
  assert.ok(calls.emails.every(e => !/\$\d+\.\d\d/.test(e.html)), "no price in either email");
  assert.doesNotMatch(calls.emails[1].html, /Estimated Price/);
  assert.match(calls.emails[0].html, /Pricing pending/);
});

test("approximate complete route yields tentative price; unmapped stop skips routing", async () => {
  const approx = setupEnv({ geocode: { "420 Elm Blvd": "area_only" } });
  const r = await approx.post(multiQuote(5));
  assert.equal(r.status, 201);
  assert.ok(Number.isFinite(r.data.amount) && r.data.amount > 0);
  assert.equal(r.data.provisional_estimate, true);
  assert.equal(r.data.quote_status, "custom_review");
  assert.equal(r.data.mileage_basis, "approximate_area_driving");
  assert.equal(r.data.manual_review_reason, "approximate_stop_location");
  assert.equal(r.data.drop_count, 5);
  assert.match(r.data.message, /tentative estimate/);
  assert.equal(r.data.address_verification_required, true);
  const notes = approx.calls.supabase.find(c => c.path.startsWith("rpc/")).body.p_quote.internal_dispatch_notes;
  assert.match(notes, /APPROXIMATE \(Stop 3\)/);
  assert.match(notes, /ADDRESS VERIFICATION REQUIRED/);
  assert.match(approx.calls.emails[1].html, /Route mileage is approximate/);
  assert.equal(approx.calls.supabase.find(c => c.path.startsWith("rpc/")).body.p_quote.approved_price, null);

  const down = setupEnv({ geocode: { "100 Main St": "fail" }, areaLookups: false });
  const d = await down.post(multiQuote(3));
  assert.equal(d.status, 201);
  assert.equal(d.data.amount, null);
  assert.equal(down.calls.routing.length, 0, "no partial route is priced");
  assert.equal(d.data.manual_review_reason, "route_unavailable");
  assert.match(down.calls.supabase[0].body.p_quote.internal_dispatch_notes, /MAP LOOKUP: Could not map Pickup/);
});

test("duplicate submissions replay the same job without new emails or pushes; reused key is refused", async () => {
  const env = setupEnv();
  const first = await env.post(multiQuote(5));
  assert.equal(first.status, 201);
  const emailCount = env.calls.emails.length;
  const second = await env.post(multiQuote(5));
  assert.equal(second.status, 200);
  assert.equal(second.data.replayed, true);
  assert.equal(second.data.id, first.data.id);
  assert.equal(second.data.job_number, first.data.job_number);
  assert.equal(second.data.amount, first.data.amount);
  assert.equal(second.data.drop_count, 5);
  assert.deepEqual(second.data.leg_miles, first.data.leg_miles);
  assert.equal(env.calls.emails.length, emailCount, "no duplicate emails");
  assert.equal(env.calls.push.length, 1, "no duplicate push");
  assert.equal(env.store.size, 1, "one job");
  const hashes = env.calls.supabase.filter(c => c.path.startsWith("rpc/")).map(c => c.body.p_payload_hash);
  assert.equal(hashes[0], hashes[1]);

  const changed = await env.post(multiQuote(5, { customer_name: "Someone Else" }));
  assert.equal(changed.status, 409);
  assert.equal(changed.data.code, "request_key_reused");
  assert.equal(env.store.size, 1);

  // A retry whose map lookup now fails still replays the saved job (hash is from the request).
  const retry = setupEnv({ routing: "fail" });
  retry.store.set(KEY, env.store.get(KEY));
  const replay = await retry.post(multiQuote(5));
  assert.equal(replay.status, 200);
  assert.equal(replay.data.amount, first.data.amount);
});

test("missing migration or RPC failure returns an error and never falls back to a single-leg insert", async () => {
  const missing = setupEnv({ rpc: () => { throw Object.assign(new Error("Could not find the function public.dispatch_create_job_with_stops in the schema cache"), { statusCode: 404, data: { code: "PGRST202" } }); } });
  const r = await missing.post(multiQuote(3));
  assert.equal(r.status, 503);
  assert.equal(r.data.code, "migration_required");
  assert.deepEqual(missing.calls.supabase.map(c => c.path), ["rpc/dispatch_create_job_with_stops"]);
  assert.equal(missing.calls.emails.length, 0);
  assert.equal(missing.calls.push.length, 0);
  assert.equal(r.data.amount, undefined, "no quote is returned before persistence");

  const broken = setupEnv({ rpc: () => { throw Object.assign(new Error("db down"), { statusCode: 500 }); } });
  const b = await broken.post(multiQuote(3));
  assert.equal(b.status, 500);
  assert.equal(b.data.amount, undefined);
  assert.equal(broken.calls.emails.length, 0);

  const progress = setupEnv({ rpc: () => { throw Object.assign(new Error("REQUEST_IN_PROGRESS"), { statusCode: 400 }); } });
  const p = await progress.post(multiQuote(3));
  assert.equal(p.status, 409);
  assert.equal(p.data.code, "request_in_progress");
});

test("CORS and origin restrictions are unchanged", async () => {
  const { post, handler, calls } = setupEnv();
  const blocked = await post(multiQuote(3), { origin: "https://evil.example" });
  assert.equal(blocked.status, 403);
  assert.equal(blocked.headers["Access-Control-Allow-Origin"], ORIGIN);
  assert.equal(calls.fetch.length + calls.supabase.length, 0);
  const preflight = await handler({ httpMethod: "OPTIONS", headers: { origin: "https://www.migenteexpress.com" } });
  assert.equal(preflight.statusCode, 204);
  assert.equal(preflight.headers["Access-Control-Allow-Origin"], "https://www.migenteexpress.com");
  assert.equal(preflight.headers["Access-Control-Allow-Methods"], "POST, OPTIONS");
  const get = await handler({ httpMethod: "GET", headers: {} });
  assert.equal(get.statusCode, 405);
});

test("dispatch compatibility: saved stops pass dispatch route rules and the [MULTI-STOP ROUTE] parser", async () => {
  const { post, calls } = setupEnv();
  await post(multiQuote(5));
  const args = calls.supabase.find(c => c.path.startsWith("rpc/")).body;
  const { errors } = core.normalizeDrops(args.p_stops.slice(1), { min: 2, requireCityOrZip: true });
  assert.deepEqual(errors, []);
  assert.equal(core.totalMiles(args.p_stops), args.p_quote.quoted_route_miles);
  // Same summary block the dashboard and legacy driver views read.
  assert.equal(core.withRouteSummary(args.p_quote.special_instructions, args.p_stops.slice(1)), args.p_quote.special_instructions);
  assert.ok(core.stripRouteSummary(args.p_quote.special_instructions).includes("Pieces / boxes: 2"));
});

function pgliteEntry() {
  try { return require.resolve("@electric-sql/pglite"); } catch (_error) { /* fall through */ }
  const fallback = "/opt/buildhome/node-deps/node_modules/@electric-sql/pglite/dist/index.js";
  return fs.existsSync(fallback) ? fallback : null;
}

test("the real dispatch_create_job_with_stops SQL accepts the exact public payload; drivers can progress drops", { skip: !pgliteEntry() && "PGlite not installed" }, async () => {
  const { post, calls } = setupEnv();
  await post(multiQuote(5));
  const args = calls.supabase.find(c => c.path.startsWith("rpc/")).body;

  const { PGlite } = await import(pathToFileURL(pgliteEntry()).href);
  const db = new PGlite();
  // Mock of the live schema: every column the existing public quote insert writes.
  const quoteColumns = Object.keys(args.p_quote).filter(k => !["approved_price", "customer_charge", "status", "pickup_address", "pickup_city", "pickup_zip", "pickup_suite_floor", "delivery_address", "delivery_city", "delivery_zip", "delivery_suite_floor", "special_instructions", "return_required", "customer_name"].includes(k));
  const typeOf = k => ({ preliminary_quote_amount: "numeric", quoted_route_miles: "numeric", scheduled_date: "date" })[k] || "text";
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth, public to anon, authenticated, service_role;
    grant execute on function auth.uid() to anon, authenticated, service_role;
    create table public.profiles (id uuid primary key, role text, team_disabled_at timestamptz);
    create table public.drivers (id uuid primary key, auth_user_id uuid, active boolean);
    create sequence public.job_seq start 500;
    create table public.quotes (
      id uuid primary key default gen_random_uuid(),
      job_number text not null default ('MG-' || nextval('public.job_seq')),
      customer_name text, status text, payment_status text, approved_price numeric, customer_charge numeric, driver_pay numeric,
      assigned_driver_id uuid, driver_workflow_status text, completed_at timestamptz, picked_up_at timestamptz,
      pickup_address text, pickup_city text, pickup_zip text, pickup_suite_floor text,
      delivery_address text, delivery_city text, delivery_zip text, delivery_suite_floor text,
      special_instructions text, return_required boolean, created_at timestamptz default now(),
      ${quoteColumns.map(k => `${k} ${typeOf(k)}`).join(", ")}
    );
    grant select, insert, update on public.quotes to authenticated, service_role;
    grant select on public.profiles, public.drivers to authenticated, service_role;
    grant usage on sequence public.job_seq to authenticated, service_role;
    insert into public.drivers values ('cccccccc-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-000000000001', true);
  `);
  await db.exec(fs.readFileSync(path.join(__dirname, "..", "supabase", "delivery-stops.sql"), "utf8"));
  await db.exec("set role service_role");
  const call = () => db.query("select public.dispatch_create_job_with_stops($1, $2, $3::jsonb, $4::jsonb, $5) as r",
    [args.p_request_key, args.p_payload_hash, JSON.stringify(args.p_quote), JSON.stringify(args.p_stops), args.p_created_by]);
  const created = (await call()).rows[0].r;
  assert.equal(created.replayed, false);
  assert.match(created.quote.job_number, /^MG-500$/, "existing numbering default applies");
  assert.equal(created.quote.payment_status, null);
  assert.equal(created.quote.approved_price, null);
  assert.equal(Number(created.quote.preliminary_quote_amount), 101.92);
  assert.equal(created.stops.length, 6);
  assert.deepEqual(created.stops.map(s => s.deliver_by), [null, "13:00:00", "15:00:00", "16:00:00", "17:00:00", "18:00:00"]);
  const replay = (await call()).rows[0].r;
  assert.equal(replay.replayed, true);
  assert.equal(replay.quote.id, created.quote.id);
  assert.equal((await db.query("select count(*)::int n from public.quotes")).rows[0].n, 1);
  assert.equal((await db.query("select count(*)::int n from public.delivery_stops")).rows[0].n, 6);

  // Driver compatibility: once assigned, the driver RPC progresses a drop on this job.
  await db.exec("reset role");
  await db.query("update public.quotes set assigned_driver_id = 'cccccccc-0000-4000-8000-000000000001', status = 'assigned' where id = $1", [created.quote.id]);
  await db.exec("select set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-4000-8000-000000000001', false); set role authenticated;");
  const drop1 = created.stops[1].id;
  const done = (await db.query("select (public.driver_update_delivery_stop($1, 'completed', 'Front desk', null)).status as s", [drop1])).rows[0].s;
  assert.equal(done, "completed");
  const visible = (await db.query("select count(*)::int n from public.delivery_stops")).rows[0].n;
  assert.equal(visible, 6, "assigned driver reads every stop of the job");
  await db.exec("reset role");
  // The job cannot close while drops 2..5 are open.
  await assert.rejects(db.query("update public.quotes set status = 'completed' where id = $1", [created.quote.id]), /MULTI_STOP_INCOMPLETE: 4 drop/);
  await db.close();
});
