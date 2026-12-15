"use strict";
// Create Job multi-stop: API contract, validation, route order, persistence failures,
// legacy compatibility and the Step 1 form/mobile layout wiring. All I/O is mocked.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { freshRequire, stubModule } = require("./_helpers");
const core = require("../assets/js/route-stops-core.js");

const ROOT = path.join(__dirname, "..");
const read = file => fs.readFileSync(path.join(ROOT, file), "utf8");
const KEY = "55555555-5555-4555-8555-555555555555";

function setup({ rpc } = {}) {
  const calls = [];
  stubModule("netlify/functions/_shared.js", {
    requireDispatchAccess: async event => { if (!event.headers.authorization) throw Object.assign(new Error("Dispatch authentication required"), { statusCode: 401 }); return { user: { id: "dispatcher-1" } }; },
    loadQuoteById: async () => null,
    toJsonResponse: (statusCode, body) => ({ statusCode, body: JSON.stringify(body) }),
    supabaseRequest: async (requestPath, options = {}) => {
      const body = options.body ? JSON.parse(options.body) : null;
      calls.push({ path: requestPath, method: options.method || "GET", body });
      if (requestPath === "rpc/dispatch_create_job_with_stops") {
        if (rpc) return rpc(body, calls);
        return { replayed: false, quote: { id: "66666666-6666-4666-8666-666666666666", job_number: "DSP-300", status: body.p_quote.status, ...body.p_quote }, stops: body.p_stops.map((s, i) => ({ id: `s${i}`, status: "pending", ...s })) };
      }
      throw new Error("unexpected call " + requestPath);
    }
  });
  const handler = freshRequire("netlify/functions/delivery-stops.js").handler;
  const post = async body => { const r = await handler({ httpMethod: "POST", headers: { authorization: "Bearer t" }, body: JSON.stringify({ action: "create_job", ...body }) }); return { status: r.statusCode, data: JSON.parse(r.body) }; };
  return { post, calls, handler };
}

function quote(extra = {}) {
  return {
    customer_name: "Acme Dental", request_source: "dispatch", customer_email: "ops@example.test", customer_phone: null,
    pickup_address: "100 Main St", pickup_city: "Denver", pickup_zip: "80202", pickup_suite_floor: null,
    delivery_address: "200 Oak St", delivery_suite_floor: null, delivery_zip: "80203", delivery_city: "Denver",
    vehicle_type: "Car", status: "waiting_payment", approved_price: 145.5, customer_charge: 145.5, driver_pay: 58.2,
    special_instructions: "Deliver by time: 2:30 PM", estimated_miles: 12.3, assigned_driver_id: null,
    driver_acceptance_status: null, driver_workflow_status: null, driver_accepted_at: null, driver_rejected_at: null, ...extra
  };
}

function drops(n, { legs = true } = {}) {
  return Array.from({ length: n }, (_, i) => ({
    address: `${200 + i} Oak St`, suite_floor: i === 2 ? "Suite 4" : "", city: i % 2 ? "Aurora" : "Denver", state: "CO", zip: i % 2 ? "80010" : "80203",
    contact_name: `Recipient ${i + 1}`, contact_phone: "303-555-01" + String(i).padStart(2, "0"), instructions: i === 1 ? "Rear dock" : "",
    deliver_by: i === 0 ? "14:30" : i === 3 ? "16:00" : "", leg_miles: legs ? 2.1 + i : null
  }));
}

test("single-stop create stays on the existing client insert path (API refuses fewer than 2 drops)", async () => {
  const { post, calls } = setup();
  const r = await post({ request_key: KEY, quote: quote(), drops: drops(1) });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /at least 2 drops/);
  assert.equal(calls.length, 0);
  const dashboard = read("dashboard.html");
  assert.match(dashboard, /if \(!isTestJob && window\.mgCreateJobStops\?\.count\?\.\(\) > 0\)[\s\S]*createMultiStopJob[\s\S]*\} else \{\s*const insertResult = await client\s*\.from\("quotes"\)\s*\.insert\(payload\)/);
});

for (const n of [5, 25]) {
  test(`create job with ${n} drops sends one atomic RPC with ordered stops and route miles`, async () => {
    const { post, calls } = setup();
    const r = await post({ request_key: KEY, quote: quote(), drops: drops(n) });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal(calls.length, 1, "exactly one database call");
    const args = calls[0].body;
    assert.equal(args.p_request_key, KEY);
    assert.match(args.p_payload_hash, /^[0-9a-f]{64}$/);
    assert.deepEqual(args.p_stops.map(s => [s.sequence, s.stop_type]), [[0, "pickup"], ...Array.from({ length: n }, (_, i) => [i + 1, "drop"])]);
    assert.equal(args.p_stops[0].address, "100 Main St");
    assert.equal(args.p_stops[1].deliver_by, "14:30");
    assert.equal(args.p_stops[4].deliver_by, "16:00");
    assert.equal(args.p_stops.at(-1).address, `${200 + n - 1} Oak St`);
    const expectedMiles = Math.round(Array.from({ length: n }, (_, i) => 2.1 + i).reduce((a, b) => a + b, 0) * 10) / 10;
    assert.equal(args.p_quote.estimated_miles, expectedMiles, "route miles cover pickup through every drop");
    assert.equal(args.p_quote.delivery_address, "200 Oak St", "Delivery #1 stays in the legacy columns");
    assert.equal(args.p_quote.approved_price, 145.5, "approved price is never changed by the server");
    assert.equal(args.p_quote.customer_charge, 145.5);
    const summary = args.p_quote.special_instructions;
    assert.match(summary, /^Deliver by time: 2:30 PM\n\n\[MULTI-STOP ROUTE\]/);
    assert.equal((summary.match(/^Drop \d+:/gm) || []).length, n);
    const order = [...summary.matchAll(/^Drop (\d+): (\d+) Oak St/gm)].map(m => [Number(m[1]), Number(m[2])]);
    assert.deepEqual(order, Array.from({ length: n }, (_, i) => [i + 1, 200 + i]), "route order is preserved");
    assert.equal(r.data.job.job_number, "DSP-300");
    assert.equal(r.data.drop_count, n);
  });
}

test("more than 25 drops is refused before any write", async () => {
  const { post, calls } = setup();
  const r = await post({ request_key: KEY, quote: quote(), drops: drops(26) });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /at most 25/);
  assert.equal(calls.length, 0);
});

test("every stop is validated and errors name the stop", async () => {
  const { post, calls } = setup();
  const cases = [
    [d => { d[2].address = ""; }, /Drop 3 street address is required/],
    [d => { d[1].zip = "8001"; }, /Drop 2 ZIP must be 5 digits/],
    [d => { d[3].city = ""; d[3].zip = ""; }, /Drop 4 needs a city or ZIP/],
    [d => { d[1].contact_phone = "555"; }, /Drop 2 phone/],
    [d => { d[2].deliver_by = "25:00"; }, /Drop 3 deliver-by time is invalid/],
    [d => { d[1].state = "Colorado"; }, /Drop 2 state/],
    [d => { d[0].leg_miles = -1; }, /Drop 1 leg/]
  ];
  for (const [mutate, pattern] of cases) {
    const list = drops(4);
    mutate(list);
    const r = await post({ request_key: KEY, quote: quote(), drops: list });
    assert.equal(r.status, 400, String(pattern));
    assert.match(r.data.error, pattern);
  }
  assert.equal(calls.length, 0);
});

test("job fields are allowlisted; new jobs cannot be pre-assigned, pre-completed or mispriced", async () => {
  const { post, calls } = setup();
  assert.match((await post({ request_key: KEY, quote: quote({ payment_status: "paid" }), drops: drops(2) })).data.error, /Unsupported job fields: payment_status/);
  assert.match((await post({ request_key: KEY, quote: quote({ status: "completed" }), drops: drops(2) })).data.error, /Invalid job status/);
  assert.match((await post({ request_key: KEY, quote: quote({ approved_price: 100 }), drops: drops(2) })).data.error, /billing amount/);
  assert.match((await post({ request_key: "not-a-key", quote: quote(), drops: drops(2) })).data.error, /request_key/);
  assert.equal(calls.length, 0);
  const ok = await post({ request_key: KEY, quote: quote({ assigned_driver_id: "77777777-7777-4777-8777-777777777777", driver_workflow_status: "delivered" }), drops: drops(2) });
  assert.equal(ok.status, 200);
  assert.equal(calls[0].body.p_quote.assigned_driver_id, null);
  assert.equal(calls[0].body.p_quote.driver_workflow_status, null);
});

test("manual miles are kept when leg miles are unknown; absent columns are never added", async () => {
  const { post, calls } = setup();
  const q = quote();
  delete q.delivery_city;
  delete q.estimated_miles;
  await post({ request_key: KEY, quote: q, drops: drops(3, { legs: false }) });
  assert.equal("estimated_miles" in calls[0].body.p_quote, false);
  assert.equal("delivery_city" in calls[0].body.p_quote, false);
  const s2 = setup();
  await s2.post({ request_key: KEY, quote: quote({ estimated_miles: 31 }), drops: drops(3, { legs: false }) });
  assert.equal(s2.calls[0].body.p_quote.estimated_miles, 31);
});

test("identical retries produce the same payload hash so the database can de-duplicate", async () => {
  const { post, calls } = setup();
  await post({ request_key: KEY, quote: quote(), drops: drops(3) });
  await post({ request_key: KEY, quote: { ...quote() }, drops: drops(3) });
  assert.equal(calls[0].body.p_payload_hash, calls[1].body.p_payload_hash);
  await post({ request_key: KEY, quote: quote({ driver_pay: 60 }), drops: drops(3) });
  assert.notEqual(calls[2].body.p_payload_hash, calls[0].body.p_payload_hash);
});

test("persistence failures: missing migration, duplicate key reuse, replay and database errors", async () => {
  const missing = setup({ rpc: () => { throw Object.assign(new Error("Could not find the function public.dispatch_create_job_with_stops in the schema cache"), { statusCode: 404, data: { code: "PGRST202" } }); } });
  let r = await missing.post({ request_key: KEY, quote: quote(), drops: drops(3) });
  assert.equal(r.status, 503);
  assert.equal(r.data.code, "migration_required");
  assert.match(r.data.error, /Nothing was saved/);

  const reused = setup({ rpc: () => { throw Object.assign(new Error("REQUEST_KEY_REUSED"), { statusCode: 409, data: { code: "23505" } }); } });
  r = await reused.post({ request_key: KEY, quote: quote(), drops: drops(3) });
  assert.equal(r.status, 409);
  assert.equal(r.data.code, "request_key_reused");

  const replay = setup({ rpc: body => ({ replayed: true, quote: { id: "88888888-8888-4888-8888-888888888888", job_number: "DSP-301" }, stops: body.p_stops }) });
  r = await replay.post({ request_key: KEY, quote: quote(), drops: drops(3) });
  assert.equal(r.status, 200);
  assert.equal(r.data.replayed, true);
  assert.equal(r.data.job.job_number, "DSP-301");

  const broken = setup({ rpc: () => { throw Object.assign(new Error("connection reset"), { statusCode: 500 }); } });
  r = await broken.post({ request_key: KEY, quote: quote(), drops: drops(3) });
  assert.equal(r.status, 500);
  assert.deepEqual(broken.calls.map(c => c.path), ["rpc/dispatch_create_job_with_stops"], "no follow-up or partial writes");

  const empty = setup({ rpc: () => ({}) });
  r = await empty.post({ request_key: KEY, quote: quote(), drops: drops(3) });
  assert.equal(r.status, 502);
});

test("create job requires dispatch authentication", async () => {
  const { handler, calls } = setup();
  const r = await handler({ httpMethod: "POST", headers: {}, body: JSON.stringify({ action: "create_job", request_key: KEY, quote: quote(), drops: drops(3) }) });
  assert.equal(r.statusCode, 401);
  assert.equal(calls.length, 0);
});

test("shared route utilities: leg conversion, order and summary", () => {
  assert.deepEqual(core.legsToMiles([{ distance: 1609.344 }, { distance: 3218.688 }], 2), [1, 2]);
  assert.deepEqual(core.legsToMiles([{ distance: 1.609344 }], 1, "km"), [1]);
  assert.throws(() => core.legsToMiles([{ distance: 10 }], 2), /incomplete route/);
  assert.equal(core.totalMiles([{ stop_type: "pickup", leg_miles: null }, { leg_miles: 1.25 }, { leg_miles: 2 }]), 3.3);
  assert.equal(core.totalMiles([{ leg_miles: 1 }, { leg_miles: null }]), null);
  const once = core.withRouteSummary("Note", [{ sequence: 1, address: "1 A St", state: "CO", deliver_by: "09:15" }, { sequence: 2, address: "2 B St", state: "CO" }]);
  assert.match(once, /Drop 1: 1 A St, CO \[Deliver by 9:15 AM\]/);
  const twice = core.withRouteSummary(once, [{ sequence: 1, address: "3 C St", state: "CO" }]);
  assert.equal((twice.match(/\[MULTI-STOP ROUTE\]/g) || []).length, 1);
  assert.equal(core.withRouteSummary(twice, []), "Note");
  assert.equal(core.normalizeDrop({ address: "1 A St", deliver_by: "14:30:00" }, 0).drop.deliver_by, "14:30");
  assert.equal(core.normalizeDrop({ address: "1 A St" }, 0).drop.state, "CO", "state defaults to CO");
});

test("legacy multi-stop progress: completed drops need a recipient; skip/resolve need a note; failed is never completed", async () => {
  const ID = "22222222-2222-4222-8222-222222222222";
  const stops = [
    { id: "33333333-3333-4333-8333-000000000000", quote_id: ID, stop_type: "pickup", sequence: 0, status: "pending" },
    { id: "33333333-3333-4333-8333-000000000001", quote_id: ID, stop_type: "drop", sequence: 1, status: "arrived" },
    { id: "33333333-3333-4333-8333-000000000002", quote_id: ID, stop_type: "drop", sequence: 2, status: "pending" }
  ];
  stubModule("netlify/functions/_shared.js", {
    requireDispatchAccess: async () => ({ user: { id: "dispatcher-1" } }),
    loadQuoteById: async () => ({ id: ID, job_number: "DSP-1", status: "ready", pickup_address: "1 A St" }),
    toJsonResponse: (statusCode, body) => ({ statusCode, body: JSON.stringify(body) }),
    supabaseRequest: async (p, options = {}) => {
      if ((options.method || "GET") === "GET") return stops;
      const url = new URL("https://x.test/" + p);
      const stop = stops.find(s => s.id === url.searchParams.get("id").slice(3));
      Object.assign(stop, JSON.parse(options.body));
      return [stop];
    }
  });
  const handler = freshRequire("netlify/functions/delivery-stops.js").handler;
  const post = async body => { const r = await handler({ httpMethod: "POST", headers: { authorization: "Bearer t" }, body: JSON.stringify({ action: "progress", quote_id: ID, ...body }) }); return { status: r.statusCode, data: JSON.parse(r.body) }; };
  assert.equal((await post({ stop_id: stops[1].id, status: "completed", recipient_name: " " })).status, 400);
  assert.equal((await post({ stop_id: stops[2].id, status: "skipped" })).status, 400);
  assert.equal((await post({ stop_id: stops[2].id, status: "failed", note: "Closed", resolve: true })).status, 200);
  assert.equal(stops[2].completed_at, null);
  assert.ok(stops[2].failed_at);
  assert.ok(stops[2].dispatch_resolved_at);
  assert.equal((await post({ stop_id: stops[1].id, status: "completed", recipient_name: "Ana" })).status, 200);
  assert.equal(stops[1].recipient_name, "Ana");
  assert.equal(stops[1].failed_at, null);
});

test("Step 1 form wiring: add button sits after Delivery and before Next; no third step; single-stop payload untouched", () => {
  const dashboard = read("dashboard.html");
  const wizardAt = dashboard.indexOf("/assets/js/dashboard-single-job-wizard.js");
  const coreAt = dashboard.indexOf("/assets/js/route-stops-core.js");
  const moduleAt = dashboard.indexOf("/assets/js/create-job-stops.js");
  assert.ok(wizardAt > 0 && coreAt > wizardAt && moduleAt > coreAt, "core then module load after the wizard");
  assert.match(dashboard, /<link rel="stylesheet" href="\/assets\/css\/create-job-stops\.css/);

  const wizard = read("assets/js/dashboard-single-job-wizard.js");
  assert.match(wizard, /const names = \["Customer & Route", "Package & Pricing"\];/, "still exactly two steps");
  assert.match(wizard, /const steps = \[\[panels\[0\], panels\[1\], panels\[2\]\], \[panels\[3\], panels\[4\]\]\];/, "Delivery panel is in Step 1");

  const ui = read("assets/js/create-job-stops.js");
  assert.match(ui, /const deliveryPanel = panels\[2\];/);
  assert.match(ui, /deliveryPanel\.appendChild\(host\)/, "stops render at the end of the Delivery section (Step 1), the wizard footer with Next follows");
  assert.match(ui, />\+ Add Delivery Stop<\/button>/);
  assert.match(ui, /const MAX_EXTRA = core\.MAX_DROPS - 1;/);
  assert.match(ui, /`Delivery #\$\{number\}`/);
  for (const field of ["address", "suite_floor", "city", "state", "zip", "contact_name", "contact_phone", "deliver_by", "instructions"]) assert.match(ui, new RegExp(`\\["${field}",`), field);
  assert.match(ui, /\["state", "State", \{ max: 2, value: "CO" \}\]/);
  assert.doesNotMatch(ui, /\sname="/, "stop inputs have no name, so single-stop FormData is unchanged");
  assert.match(ui, /data-move="-1"[\s\S]*data-move="1"[\s\S]*data-remove/);
  assert.match(ui, /mg-cj-stop-summary/);
  assert.match(ui, /document\.addEventListener\("click", event => \{\s*const target = event\.target\.closest\("\.mg-wizard-next, #createJobSubmitBtn"\)/, "validates before Next and Create Job");
  assert.match(ui, /form\.addEventListener\("reset"/);
});

test("mobile and desktop layout: slim outlined cyan button, outline cards, no solid fills", () => {
  const css = read("assets/css/create-job-stops.css");
  const rule = selector => (css.match(new RegExp(selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\{([^}]*)\\}")) || [])[1] || "";
  const button = rule("#createJobForm .mg-cj-add-stop");
  assert.match(button, /border:1px solid #38bdf8/);
  assert.match(button, /background:transparent/);
  assert.match(button, /color:#38bdf8/);
  assert.match(button, /min-height:34px/);
  assert.match(rule("#createJobForm .mg-cj-stop"), /background:transparent/);
  assert.match(rule("#createJobForm .mg-cj-stop-body[hidden]"), /display:none!important/);
  const backgrounds = [...css.matchAll(/background:([^;!}]+)/g)].map(m => m[1].trim());
  assert.ok(backgrounds.every(value => value === "transparent" || /^rgba\([^)]*,\.0?8\)$/.test(value)), "only transparent or a faint hover tint: " + backgrounds.join(", "));
  const mobile = css.slice(css.indexOf("@media (max-width:720px)"));
  assert.ok(mobile.length > 20, "has a mobile breakpoint matching the wizard (720px)");
  assert.match(mobile, /\.mg-cj-add-stop\{[^}]*width:100%/);
  assert.match(mobile, /\.mg-cj-stop-body\.form-grid\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(css, /mg-desktop-workstation[^{]*\.mg-cj-stop-body\.form-grid\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
});

test("public site does not serve migrations, docs, tests or function source", () => {
  const toml = read("netlify.toml");
  for (const prefix of ["/supabase/*", "/docs/*", "/tests/*", "/netlify/*"]) {
    assert.match(toml, new RegExp(`from = "${prefix.replace(/[*/]/g, "\\$&")}"\\s*\\n\\s*to = "/404"\\s*\\n\\s*status = 404\\s*\\n\\s*force = true`), prefix);
  }
});
