"use strict";
// Executes supabase/delivery-stops.sql in an in-memory PostgreSQL (PGlite, local WASM; no network,
// no live database) against a mock of the live Supabase schema, then checks the security and
// persistence rules end to end. Skips only if PGlite is not installed in this environment.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const SQL = fs.readFileSync(path.join(__dirname, "..", "supabase", "delivery-stops.sql"), "utf8");

function pgliteEntry() {
  try { return require.resolve("@electric-sql/pglite"); } catch (_error) { /* fall through */ }
  const fallback = "/opt/buildhome/node-deps/node_modules/@electric-sql/pglite/dist/index.js";
  return fs.existsSync(fallback) ? fallback : null;
}

const IDS = {
  dispatcher: "aaaaaaaa-0000-4000-8000-000000000001",
  disabledDispatcher: "aaaaaaaa-0000-4000-8000-000000000002",
  driverAuth: "bbbbbbbb-0000-4000-8000-000000000001",
  otherDriverAuth: "bbbbbbbb-0000-4000-8000-000000000002",
  inactiveDriverAuth: "bbbbbbbb-0000-4000-8000-000000000003",
  driver: "cccccccc-0000-4000-8000-000000000001",
  otherDriver: "cccccccc-0000-4000-8000-000000000002",
  inactiveDriver: "cccccccc-0000-4000-8000-000000000003"
};

const BASE_SCHEMA = (profilesExtra = "team_disabled_at timestamptz") => `
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth, public to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;
  create table public.profiles (id uuid primary key, role text, ${profilesExtra});
  create table public.drivers (id uuid primary key, auth_user_id uuid, active boolean);
  create sequence public.job_seq start 100;
  create table public.quotes (
    id uuid primary key default gen_random_uuid(),
    job_number text not null default ('DSP-' || nextval('public.job_seq')),
    customer_name text, status text, payment_status text default 'unpaid', approved_price numeric, customer_charge numeric, driver_pay numeric,
    assigned_driver_id uuid, driver_workflow_status text, completed_at timestamptz, picked_up_at timestamptz,
    pickup_address text, pickup_city text, pickup_zip text, pickup_suite_floor text,
    delivery_address text, delivery_city text, delivery_zip text, delivery_suite_floor text,
    special_instructions text, estimated_miles numeric, return_required boolean, scheduled_at timestamptz,
    pickup_photo_url text, delivery_photo_url text, pod_recipient_name text, created_at timestamptz default now()
  );
  -- Live-like quotes RLS that hides every quote from drivers.
  alter table public.quotes enable row level security;
  create policy quotes_dispatch_only on public.quotes for all to authenticated
    using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('admin','staff','dispatcher')));
  grant select, insert, update on public.quotes to authenticated, service_role;
  grant select on public.profiles, public.drivers to authenticated, service_role;
  grant usage on sequence public.job_seq to authenticated, service_role;
  insert into public.profiles values ('${IDS.dispatcher}', 'dispatcher', null), ('${IDS.disabledDispatcher}', 'staff', now());
  insert into public.drivers values ('${IDS.driver}', '${IDS.driverAuth}', true), ('${IDS.otherDriver}', '${IDS.otherDriverAuth}', true), ('${IDS.inactiveDriver}', '${IDS.inactiveDriverAuth}', null);
`;

function stops(count) {
  return [{ stop_type: "pickup", sequence: 0, address: "100 Main St", city: "Denver", state: "CO", zip: "80202" }]
    .concat(Array.from({ length: count }, (_, i) => ({ stop_type: "drop", sequence: i + 1, address: `${200 + i} Oak St`, city: "Denver", state: "CO", zip: "80203", contact_name: `R${i + 1}`, deliver_by: "14:30", leg_miles: 1.5 })));
}

const QUOTE = { customer_name: "Acme", status: "waiting_payment", approved_price: 120, customer_charge: 120, driver_pay: 48, pickup_address: "100 Main St", pickup_zip: "80202", delivery_address: "200 Oak St", delivery_zip: "80203", estimated_miles: 7.5, special_instructions: "[MULTI-STOP ROUTE]...[/MULTI-STOP ROUTE]" };
const HASH = "a".repeat(64);
const HASH2 = "b".repeat(64);

async function setup({ schema = BASE_SCHEMA() } = {}) {
  const { PGlite } = await import(pathToFileURL(pgliteEntry()).href);
  const db = new PGlite();
  await db.exec(schema);
  return db;
}

async function as(db, role, sub, fn) {
  await db.exec(`select set_config('request.jwt.claim.sub', '${sub || ""}', false); set role ${role};`);
  try { return await fn(); } finally { await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);"); }
}

async function createJob(db, key, count, { hash = HASH, quote = QUOTE, stopList } = {}) {
  return as(db, "service_role", "", async () => (await db.query(
    "select public.dispatch_create_job_with_stops($1, $2, $3::jsonb, $4::jsonb, $5) as r",
    [key, hash, JSON.stringify(quote), JSON.stringify(stopList || stops(count)), IDS.dispatcher]
  )).rows[0].r);
}

async function count(db, sql) { return Number((await db.query(sql)).rows[0].n); }

const entry = pgliteEntry();
const opts = entry ? {} : { skip: "PGlite not installed" };

test("migration applies in one transaction; re-running fails and rolls back cleanly", opts, async () => {
  const db = await setup();
  await db.exec(SQL);
  await assert.rejects(db.exec(SQL), /already exists/);
  await db.exec("rollback").catch(() => {});
  assert.equal(await count(db, "select count(*) n from pg_trigger where tgname = 'quotes_multistop_completion_guard'"), 1);
});

test("migration refuses to run when a required live column is missing and creates nothing", opts, async () => {
  const db = await setup({ schema: BASE_SCHEMA("other_col text") });
  await assert.rejects(db.exec(SQL), /missing required columns: profiles\.team_disabled_at/);
  await db.exec("rollback").catch(() => {});
  assert.equal(await count(db, "select count(*) n from pg_class where relname = 'delivery_stops'"), 0);
});

test("RPC creates one job with 5 and with 25 ordered stops in a single transaction", opts, async () => {
  const db = await setup();
  await db.exec(SQL);
  for (const n of [5, 25]) {
    const key = n === 5 ? "dddddddd-0000-4000-8000-000000000005" : "dddddddd-0000-4000-8000-000000000025";
    const result = await createJob(db, key, n);
    assert.equal(result.replayed, false);
    assert.match(result.quote.job_number, /^DSP-\d+$/, "job number comes from the existing column default");
    assert.deepEqual(result.stops.map(s => s.sequence), Array.from({ length: n + 1 }, (_, i) => i));
    assert.equal(result.stops[1].deliver_by, "14:30:00", "per-stop deliver-by is persisted");
    assert.equal(result.stops[1].state, "CO");
  }
  assert.equal(await count(db, "select count(*) n from public.quotes"), 2);
  assert.equal(await count(db, "select count(*) n from public.delivery_stops"), 32);
});

test("same request key returns the same job; a different payload with that key is refused", opts, async () => {
  const db = await setup();
  await db.exec(SQL);
  const key = "dddddddd-0000-4000-8000-0000000000aa";
  const first = await createJob(db, key, 3);
  const again = await createJob(db, key, 3);
  assert.equal(again.replayed, true);
  assert.equal(again.quote.id, first.quote.id);
  assert.equal(again.stops.length, 4);
  await assert.rejects(createJob(db, key, 3, { hash: HASH2 }), /REQUEST_KEY_REUSED/);
  assert.equal(await count(db, "select count(*) n from public.quotes"), 1);
});

test("any failure leaves no partial job, no stops and no request record", opts, async () => {
  const db = await setup();
  await db.exec(SQL);
  const bad = stops(4); bad[3].zip = "ABCDE";
  await assert.rejects(createJob(db, "dddddddd-0000-4000-8000-0000000000b1", 4, { stopList: bad }), /zip/);
  await assert.rejects(createJob(db, "dddddddd-0000-4000-8000-0000000000b2", 1), /2 to 25 drops/);
  await assert.rejects(createJob(db, "dddddddd-0000-4000-8000-0000000000b3", 26), /2 to 25 drops/);
  const reordered = stops(3); reordered[2].sequence = 5;
  await assert.rejects(createJob(db, "dddddddd-0000-4000-8000-0000000000b4", 3, { stopList: reordered }), /in order/);
  await assert.rejects(createJob(db, "dddddddd-0000-4000-8000-0000000000b5", 3, { quote: { ...QUOTE, not_a_column: 1 } }), /unsupported job fields: not_a_column/);
  await assert.rejects(createJob(db, "dddddddd-0000-4000-8000-0000000000b6", 3, { quote: { ...QUOTE, job_number: "X" } }), /unsupported job fields: job_number/);
  assert.equal(await count(db, "select count(*) n from public.quotes"), 0);
  assert.equal(await count(db, "select count(*) n from public.delivery_stops"), 0);
  assert.equal(await count(db, "select count(*) n from public.job_create_requests"), 0);
  // The same key works after a failed attempt because nothing was committed.
  const ok = await createJob(db, "dddddddd-0000-4000-8000-0000000000b1", 4);
  assert.equal(ok.replayed, false);
});

test("anon has no access; authenticated clients cannot write stops or call the create RPC", opts, async () => {
  const db = await setup();
  await db.exec(SQL);
  const job = await createJob(db, "dddddddd-0000-4000-8000-0000000000c1", 2);
  await as(db, "anon", "", async () => {
    await assert.rejects(db.query("select * from public.delivery_stops"), /permission denied/);
    await assert.rejects(db.query("select public.driver_update_delivery_stop($1, 'arrived')", [job.stops[1].id]), /permission denied/);
  });
  await as(db, "authenticated", IDS.dispatcher, async () => {
    await assert.rejects(db.query("insert into public.delivery_stops (quote_id, stop_type, sequence, address) values ($1, 'drop', 9, '1 A St')", [job.quote.id]), /permission denied/);
    await assert.rejects(db.query("update public.delivery_stops set address = 'x'"), /permission denied/);
    await assert.rejects(db.query("delete from public.delivery_stops"), /permission denied/);
    await assert.rejects(db.query("select public.dispatch_create_job_with_stops($1, $2, '{}'::jsonb, '[]'::jsonb)", ["dddddddd-0000-4000-8000-0000000000c2", HASH]), /permission denied/);
    await assert.rejects(db.query("select * from public.job_create_requests"), /permission denied/);
  });
});

test("dispatch and only the assigned ACTIVE driver can read stops, independent of quotes RLS", opts, async () => {
  const db = await setup();
  await db.exec(SQL);
  const mine = await createJob(db, "dddddddd-0000-4000-8000-0000000000d1", 2);
  const other = await createJob(db, "dddddddd-0000-4000-8000-0000000000d2", 3);
  const inactive = await createJob(db, "dddddddd-0000-4000-8000-0000000000d3", 2);
  await db.query("update public.quotes set assigned_driver_id = $1 where id = $2", [IDS.driver, mine.quote.id]);
  await db.query("update public.quotes set assigned_driver_id = $1 where id = $2", [IDS.otherDriver, other.quote.id]);
  await db.query("update public.quotes set assigned_driver_id = $1 where id = $2", [IDS.inactiveDriver, inactive.quote.id]);
  const visible = sub => as(db, "authenticated", sub, async () => (await db.query("select quote_id from public.delivery_stops")).rows.map(r => r.quote_id));
  await as(db, "authenticated", IDS.driverAuth, async () => assert.equal((await db.query("select count(*) n from public.quotes")).rows[0].n, 0, "quotes RLS hides quotes from drivers"));
  assert.deepEqual([...new Set(await visible(IDS.driverAuth))], [mine.quote.id]);
  assert.equal((await visible(IDS.driverAuth)).length, 3);
  assert.equal((await visible(IDS.inactiveDriverAuth)).length, 0, "drivers.active NULL is not active");
  assert.equal((await visible("")).length, 0, "no auth.uid() sees nothing");
  assert.equal((await visible(IDS.dispatcher)).length, 3 + 4 + 3);
  assert.equal((await visible(IDS.disabledDispatcher)).length, 0, "disabled team members see nothing");
});

test("driver RPC: assignment, recipient for completion, note for failure, final states and closed jobs", opts, async () => {
  const db = await setup();
  await db.exec(SQL);
  const job = await createJob(db, "dddddddd-0000-4000-8000-0000000000e1", 3);
  await db.query("update public.quotes set assigned_driver_id = $1 where id = $2", [IDS.driver, job.quote.id]);
  const [pickup, d1, d2, d3] = job.stops.map(s => s.id);
  const call = (sub, id, status, recipient = null, note = null) => as(db, "authenticated", sub, async () =>
    (await db.query("select (public.driver_update_delivery_stop($1, $2, $3, $4)).*", [id, status, recipient, note])).rows[0]);

  await assert.rejects(call(IDS.otherDriverAuth, d1, "arrived"), /not assigned to you/);
  await assert.rejects(call(IDS.inactiveDriverAuth, d1, "arrived"), /not assigned to you/);
  await assert.rejects(call("", d1, "arrived"), /authentication required/);
  await assert.rejects(call(IDS.driverAuth, pickup, "arrived"), /pickup progress/);
  await assert.rejects(call(IDS.driverAuth, d1, "skipped"), /invalid stop status/);

  const arrived = await call(IDS.driverAuth, d1, "arrived");
  assert.ok(arrived.arrived_at);
  await assert.rejects(call(IDS.driverAuth, d1, "completed", "   "), /recipient name is required/);
  const done = await call(IDS.driverAuth, d1, "completed", "Front desk");
  assert.equal(done.recipient_name, "Front desk");
  assert.equal(done.driver_id, IDS.driver);
  assert.equal(done.updated_by, IDS.driverAuth);
  await assert.rejects(call(IDS.driverAuth, d1, "en_route"), /cannot change a completed drop/);

  await assert.rejects(call(IDS.driverAuth, d2, "failed"), /note is required/);
  const failed = await call(IDS.driverAuth, d2, "failed", null, "Closed");
  assert.ok(failed.failed_at);
  assert.equal(failed.completed_at, null, "a failed drop is never marked completed");
  await assert.rejects(call(IDS.driverAuth, d2, "arrived"), /cannot change a failed drop/);

  // Direct writes that would violate the outcome rules are rejected by constraints too.
  await assert.rejects(db.query("update public.delivery_stops set status = 'completed', completed_at = now() where id = $1", [d3]), /completed_drop_recipient/);
  await assert.rejects(db.query("update public.delivery_stops set status = 'failed' where id = $1", [d3]), /failed_at_matches/);

  for (const [column, value] of [["status", "cancelled"], ["driver_workflow_status", "complete_delivery"], ["completed_at", new Date().toISOString()]]) {
    await db.query(`update public.quotes set ${column} = $1 where id = $2`, [value, job.quote.id]).catch(() => {});
    await db.query("update public.delivery_stops set dispatch_resolved_at = now(), dispatch_resolution_note = 'test' where quote_id = $1 and status <> 'completed'", [job.quote.id]);
    await db.query(`update public.quotes set ${column} = $1 where id = $2`, [value, job.quote.id]);
    await assert.rejects(call(IDS.driverAuth, d3, "arrived"), /job is closed/, column);
    await db.query(`update public.quotes set ${column} = null where id = $1`, [job.quote.id]);
    await db.query("update public.delivery_stops set dispatch_resolved_at = null, dispatch_resolution_note = null where quote_id = $1", [job.quote.id]);
  }
});

test("a multi-stop job cannot close until every drop is completed or dispatch-resolved; legacy jobs are unaffected", opts, async () => {
  const db = await setup();
  await db.exec(SQL);
  const job = await createJob(db, "dddddddd-0000-4000-8000-0000000000f1", 2);
  for (const sql of [
    "update public.quotes set status = 'completed' where id = $1",
    "update public.quotes set driver_workflow_status = 'delivered' where id = $1",
    "update public.quotes set completed_at = now() where id = $1"
  ]) await assert.rejects(db.query(sql, [job.quote.id]), /MULTI_STOP_INCOMPLETE: 2 drop/);

  await db.query("update public.delivery_stops set status = 'completed', completed_at = now(), recipient_name = 'Ana' where quote_id = $1 and sequence = 1", [job.quote.id]);
  await assert.rejects(db.query("update public.quotes set status = 'completed' where id = $1", [job.quote.id]), /MULTI_STOP_INCOMPLETE: 1 drop/);
  await db.query("update public.delivery_stops set status = 'skipped', dispatch_resolved_at = now(), dispatch_resolution_note = 'Customer cancelled drop' where quote_id = $1 and sequence = 2", [job.quote.id]);
  await db.query("update public.quotes set status = 'completed', driver_workflow_status = 'delivered', completed_at = now() where id = $1", [job.quote.id]);

  await db.query("insert into public.quotes (customer_name, status, pickup_address, delivery_address) values ('Legacy', 'ready', '1 A St', '2 B St')");
  await db.query("update public.quotes set status = 'completed', driver_workflow_status = 'delivered', completed_at = now() where customer_name = 'Legacy'");
  assert.equal(await count(db, "select count(*) n from public.quotes where customer_name = 'Legacy' and status = 'completed'"), 1);
});

test("helpers are SECURITY DEFINER with a fixed search_path and no anon execute", opts, async () => {
  const db = await setup();
  await db.exec(SQL);
  const rows = (await db.query(`
    select p.proname, p.prosecdef, p.proconfig,
           has_function_privilege('anon', p.oid, 'execute') as anon_exec,
           has_function_privilege('authenticated', p.oid, 'execute') as auth_exec
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('mg_is_active_dispatch','mg_driver_assigned_to_quote','driver_update_delivery_stop','dispatch_create_job_with_stops','mg_block_incomplete_multistop_completion')`)).rows;
  const by = Object.fromEntries(rows.map(r => [r.proname, r]));
  for (const name of ["mg_is_active_dispatch", "mg_driver_assigned_to_quote", "driver_update_delivery_stop", "mg_block_incomplete_multistop_completion"]) {
    assert.equal(by[name].prosecdef, true, name);
    assert.deepEqual(by[name].proconfig, ['search_path=""'], name);
  }
  assert.equal(by.dispatch_create_job_with_stops.prosecdef, false, "create RPC runs as the service_role caller");
  for (const row of rows) assert.equal(row.anon_exec, false, row.proname);
  assert.equal(by.dispatch_create_job_with_stops.auth_exec, false);
  assert.equal(by.mg_block_incomplete_multistop_completion.auth_exec, false);
  assert.equal(by.driver_update_delivery_stop.auth_exec, true);
});
