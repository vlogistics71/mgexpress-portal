"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { freshRequire, stubModule } = require("./_helpers");

const ID = "22222222-2222-4222-8222-222222222222";

function setup({ quote = {}, stops = [], missingTable = false } = {}) {
  const db = { stops: stops.map(s => ({ ...s })), quotePatches: [], calls: [] };
  const row = { id: ID, job_number: "DSP-200", status: "waiting_payment", payment_status: "waiting_payment", approved_price: 80, driver_workflow_status: null, pickup_address: "100 Main St", pickup_city: "Denver", pickup_zip: "80202", special_instructions: "Call on arrival", ...quote };
  stubModule("netlify/functions/_shared.js", {
    requireDispatchAccess: async event => { if (!event.headers.authorization) throw Object.assign(new Error("Dispatch authentication required"), { statusCode: 401 }); return { user: { id: "dispatcher-1" } }; },
    loadQuoteById: async id => (id === ID ? { ...row } : null),
    toJsonResponse: (statusCode, body) => ({ statusCode, body: JSON.stringify(body) }),
    supabaseRequest: async (path, options = {}) => {
      const method = options.method || "GET";
      db.calls.push({ method, path });
      if (path.startsWith("delivery_stops") && missingTable) throw Object.assign(new Error("Could not find the table 'public.delivery_stops' in the schema cache"), { statusCode: 404, data: { code: "PGRST205" } });
      const url = new URL("https://x.test/" + path);
      if (path.startsWith("quotes")) { db.quotePatches.push(JSON.parse(options.body)); return [{ id: ID }]; }
      if (method === "GET") return db.stops.filter(s => s.quote_id === ID).sort((a, b) => a.sequence - b.sequence);
      if (method === "POST") {
        for (const r of JSON.parse(options.body)) {
          const i = db.stops.findIndex(s => s.quote_id === r.quote_id && s.sequence === r.sequence);
          const next = { id: i >= 0 ? db.stops[i].id : `33333333-3333-4333-8333-${String(r.sequence).padStart(12, "0")}`, ...r };
          if (i >= 0) db.stops[i] = next; else db.stops.push(next);
        }
        return [];
      }
      if (method === "DELETE") {
        const gt = url.searchParams.get("sequence");
        db.stops = db.stops.filter(s => !(s.quote_id === ID && (!gt || s.sequence > Number(gt.slice(3)))));
        return [];
      }
      if (method === "PATCH") {
        const id = url.searchParams.get("id").slice(3);
        const status = url.searchParams.get("status").slice(3);
        const stop = db.stops.find(s => s.id === id && s.status === status);
        if (!stop) return [];
        Object.assign(stop, JSON.parse(options.body));
        return [stop];
      }
      throw new Error("unexpected " + method + " " + path);
    }
  });
  const handler = freshRequire("netlify/functions/delivery-stops.js").handler;
  const post = async body => { const r = await handler({ httpMethod: "POST", headers: { authorization: "Bearer t" }, body: JSON.stringify({ quote_id: ID, ...body }) }); return { status: r.statusCode, data: JSON.parse(r.body) }; };
  const get = async () => { const r = await handler({ httpMethod: "GET", headers: { authorization: "Bearer t" }, queryStringParameters: { quote_id: ID } }); return { status: r.statusCode, data: JSON.parse(r.body) }; };
  return { db, post, get, handler };
}

const DROPS = [
  { address: "200 Oak St", city: "Denver", zip: "80203", contact_name: "Ana", leg_miles: 3.2 },
  { address: "300 Pine Ave", city: "Aurora", zip: "80010", leg_miles: 7.45 },
  { address: "400 Elm Rd", city: "Lakewood", leg_miles: 10 }
];

test("saving one pickup and ordered drops computes total route mileage", async () => {
  const { post, db } = setup();
  const { status, data } = await post({ action: "save", drops: DROPS });
  assert.equal(status, 200, JSON.stringify(data));
  assert.equal(data.drop_count, 3);
  assert.equal(data.multi_stop, true);
  assert.equal(data.total_route_miles, 20.7);
  assert.deepEqual(db.stops.map(s => [s.sequence, s.stop_type]), [[0, "pickup"], [1, "drop"], [2, "drop"], [3, "drop"]]);
  assert.equal(db.stops[0].address, "100 Main St");
  const patch = db.quotePatches.at(-1);
  assert.equal(patch.estimated_miles, 20.7);
  assert.equal(patch.delivery_address, "200 Oak St");
  assert.match(patch.special_instructions, /^Call on arrival\n\n\[MULTI-STOP ROUTE\]/);
  assert.match(patch.special_instructions, /Drop 3: 400 Elm Rd, Lakewood/);
  assert.equal(data.warnings.length, 1);
});

test("re-saving with fewer drops trims old rows and replaces the summary block", async () => {
  const { post, db } = setup();
  await post({ action: "save", drops: DROPS });
  const firstSummary = db.quotePatches.at(-1).special_instructions;
  const s2 = setup({ quote: { special_instructions: firstSummary } });
  s2.db.stops = db.stops.map(s => ({ ...s }));
  const { data } = await s2.post({ action: "save", drops: DROPS.slice(0, 2) });
  assert.equal(data.drop_count, 2);
  assert.equal(s2.db.stops.length, 3);
  const text = s2.db.quotePatches.at(-1).special_instructions;
  assert.equal((text.match(/\[MULTI-STOP ROUTE\]/g) || []).length, 1);
  assert.doesNotMatch(text, /400 Elm/);
});

test("missing leg miles leaves total unset instead of guessing", async () => {
  const { post, db } = setup();
  const { data } = await post({ action: "save", drops: [DROPS[0], { address: "9 Unknown Way" }] });
  assert.equal(data.total_route_miles, null);
  assert.equal("estimated_miles" in db.quotePatches.at(-1), false);
});

test("validation rejects bad input", async () => {
  const { post } = setup();
  assert.equal((await post({ action: "save", drops: [] })).status, 400);
  assert.equal((await post({ action: "save", drops: [{ address: "" }] })).status, 400);
  assert.equal((await post({ action: "save", drops: [{ address: "1 A St", zip: "ABCDE" }] })).status, 400);
  assert.equal((await post({ action: "save", drops: [{ address: "1 A St", leg_miles: -2 }] })).status, 400);
  assert.equal((await post({ action: "save", drops: Array.from({ length: 26 }, () => ({ address: "1 A St" })) })).status, 400);
  assert.equal((await post({ action: "save", drops: Array.from({ length: 25 }, () => ({ address: "1 A St" })) })).status, 200);
});

test("individual stop progress records timestamps and recipient", async () => {
  const { post, db } = setup();
  await post({ action: "save", drops: DROPS });
  const drop2 = db.stops.find(s => s.sequence === 2);
  let r = await post({ action: "progress", stop_id: drop2.id, status: "arrived" });
  assert.equal(r.status, 200);
  assert.ok(drop2.arrived_at);
  r = await post({ action: "progress", stop_id: drop2.id, status: "completed", recipient_name: "Front desk" });
  assert.equal(r.data.completed_drops, 1);
  assert.equal(drop2.recipient_name, "Front desk");
  assert.ok(drop2.completed_at);
  assert.equal(db.stops.find(s => s.sequence === 1).status, "pending");
});

test("route cannot be rebuilt once stop progress has started or driver picked up", async () => {
  const { post, db } = setup();
  await post({ action: "save", drops: DROPS });
  await post({ action: "progress", stop_id: db.stops[1].id, status: "en_route" });
  assert.equal((await post({ action: "save", drops: DROPS })).status, 409);
  const picked = setup({ quote: { driver_workflow_status: "picked_up" } });
  assert.equal((await picked.post({ action: "save", drops: DROPS })).status, 409);
});

test("stop ids from another job are rejected", async () => {
  const { post } = setup();
  await post({ action: "save", drops: DROPS });
  assert.equal((await post({ action: "progress", stop_id: "44444444-4444-4444-8444-444444444444", status: "completed" })).status, 404);
});

test("clear returns the job to single-stop using drop 1 mileage", async () => {
  const { post, db } = setup();
  await post({ action: "save", drops: DROPS });
  const { status, data } = await post({ action: "clear" });
  assert.equal(status, 200);
  assert.equal(data.drop_count, 0);
  assert.equal(db.stops.length, 0);
  assert.equal(db.quotePatches.at(-1).estimated_miles, 3.2);
  assert.equal(db.quotePatches.at(-1).special_instructions, "Call on arrival");
});

test("single-stop jobs (no rows) are reported unchanged", async () => {
  const { get } = setup();
  const { status, data } = await get();
  assert.equal(status, 200);
  assert.equal(data.multi_stop, false);
  assert.equal(data.drop_count, 0);
});

test("missing migration is reported as 503 migration_required without writes", async () => {
  const { get, post, db } = setup({ missingTable: true });
  assert.equal((await get()).data.code, "migration_required");
  assert.equal((await post({ action: "save", drops: DROPS })).status, 503);
  assert.equal(db.quotePatches.length, 0);
});

test("dispatch authentication is required", async () => {
  const { handler } = setup();
  const r = await handler({ httpMethod: "GET", headers: {}, queryStringParameters: { quote_id: ID } });
  assert.equal(r.statusCode, 401);
});

test("SQL migration enables RLS and restricts driver writes to the RPC", () => {
  const sql = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "supabase", "delivery-stops.sql"), "utf8");
  assert.match(sql, /alter table public\.delivery_stops enable row level security/);
  // Revision 2: the driver policy calls a SECURITY DEFINER helper instead of joining quotes under the caller's RLS.
  assert.match(sql, /function public\.mg_driver_assigned_to_quote[\s\S]*d\.auth_user_id = \(select auth\.uid\(\)\)[\s\S]*d\.active is true/);
  assert.match(sql, /for select to authenticated\s*using \(public\.mg_driver_assigned_to_quote\(quote_id\)\)/);
  assert.doesNotMatch(sql, /for (insert|update|delete)[^;]*Assigned driver/i);
  assert.match(sql, /revoke all on function public\.driver_update_delivery_stop[\s\S]*from public, anon/);
});
