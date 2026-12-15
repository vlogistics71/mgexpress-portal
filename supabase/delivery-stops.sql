-- MG Express multi-stop deliveries (one pickup, ordered drops) — REVISION 2.
-- STATUS: PROPOSED — NOT applied to production. For independent review.
--
-- Run once, as the database owner (Supabase "postgres" role), in the SQL editor
-- or as a migration. Everything runs in ONE transaction: if any statement fails,
-- nothing is created. It is intentionally NOT re-runnable (plain CREATE TABLE),
-- so a second run fails loudly and rolls back instead of silently skipping.
--
-- Single-stop jobs are unaffected: they keep using quotes.pickup_* /
-- quotes.delivery_* and have no rows here. Every rule below only applies to a
-- job that has delivery_stops rows.
--
-- Live schema this depends on (confirmed by the owner):
--   public.quotes(id, assigned_driver_id, status, driver_workflow_status, completed_at, ...)
--   public.drivers(id, auth_user_id, active)
--   public.profiles(id, role, team_disabled_at)

begin;

-- ---------------------------------------------------------------------------
-- 0. Preconditions. Fail before creating anything if the live schema differs.
-- ---------------------------------------------------------------------------
do $$
declare
  missing text;
begin
  select string_agg(t.tbl || '.' || t.col, ', ') into missing
  from (values
    ('quotes', 'id'), ('quotes', 'assigned_driver_id'), ('quotes', 'status'),
    ('quotes', 'driver_workflow_status'), ('quotes', 'completed_at'),
    ('drivers', 'id'), ('drivers', 'auth_user_id'), ('drivers', 'active'),
    ('profiles', 'id'), ('profiles', 'role'), ('profiles', 'team_disabled_at')
  ) as t(tbl, col)
  where not exists (
    select 1 from pg_catalog.pg_attribute a
    join pg_catalog.pg_class c on c.oid = a.attrelid
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = t.tbl and a.attname = t.col
      and a.attnum > 0 and not a.attisdropped
  );
  if missing is not null then
    raise exception 'delivery-stops migration: missing required columns: %', missing;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------
create table public.delivery_stops (
  id uuid primary key default gen_random_uuid(),
  quote_id uuid not null references public.quotes(id) on delete cascade,
  stop_type text not null check (stop_type in ('pickup', 'drop')),
  -- 0 = pickup, 1..25 = drops in the order the driver must visit them.
  sequence integer not null check (sequence between 0 and 25),
  address text not null check (length(btrim(address)) between 3 and 300),
  suite_floor text check (suite_floor is null or length(suite_floor) <= 120),
  city text check (city is null or length(city) <= 120),
  state text not null default 'CO' check (state ~ '^[A-Z]{2}$'),
  zip text check (zip is null or zip ~ '^[0-9]{5}(-[0-9]{4})?$'),
  business_name text check (business_name is null or length(business_name) <= 160),
  contact_name text check (contact_name is null or length(contact_name) <= 160),
  contact_phone text check (contact_phone is null or length(contact_phone) <= 40),
  instructions text check (instructions is null or length(instructions) <= 1000),
  -- Per-drop deliver-by time of day (same local-time convention as the job's
  -- preferred delivery time). Drop 1 copies the job's Deliver By Time.
  deliver_by time,
  -- Driving miles from the previous stop (null for the pickup or when unknown).
  leg_miles numeric(8,1) check (leg_miles is null or (leg_miles >= 0 and leg_miles <= 2000)),
  status text not null default 'pending'
    check (status in ('pending', 'en_route', 'arrived', 'completed', 'failed', 'skipped')),
  en_route_at timestamptz,
  arrived_at timestamptz,
  completed_at timestamptz,
  failed_at timestamptz,
  -- Actual person who received the drop (proof of delivery), not the planned contact.
  recipient_name text check (recipient_name is null or length(recipient_name) <= 160),
  status_note text check (status_note is null or length(status_note) <= 500),
  -- drivers.id of the driver who last updated progress (null for dispatch updates).
  driver_id uuid references public.drivers(id) on delete set null,
  -- Explicit dispatch decision that lets the job close although this drop was
  -- not delivered (skipped, or failed and accepted).
  dispatch_resolved_at timestamptz,
  dispatch_resolved_by uuid,
  dispatch_resolution_note text check (dispatch_resolution_note is null or length(dispatch_resolution_note) <= 500),
  -- auth.users id (login) of whoever last changed the row, dispatcher or driver.
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint delivery_stops_quote_sequence_unique unique (quote_id, sequence),
  constraint delivery_stops_pickup_is_first check ((stop_type = 'pickup') = (sequence = 0)),
  constraint delivery_stops_pickup_no_deliver_by check (stop_type = 'drop' or deliver_by is null),
  -- A completed drop always names the actual recipient.
  constraint delivery_stops_completed_drop_recipient
    check (status <> 'completed' or stop_type = 'pickup' or length(btrim(coalesce(recipient_name, ''))) > 0),
  -- Outcome timestamps never mix: a failed or skipped stop is never "completed".
  constraint delivery_stops_completed_at_matches check ((completed_at is not null) = (status = 'completed')),
  constraint delivery_stops_failed_at_matches check ((failed_at is not null) = (status = 'failed')),
  constraint delivery_stops_resolution_has_note
    check (dispatch_resolved_at is null or length(btrim(coalesce(dispatch_resolution_note, ''))) > 0)
);

comment on table public.delivery_stops is
  'Ordered stops for multi-stop jobs. Written only by service_role (Netlify functions) and driver_update_delivery_stop().';

-- Idempotency record for multi-stop job creation: one request key = one job.
create table public.job_create_requests (
  request_key uuid primary key,
  payload_hash text not null check (payload_hash ~ '^[0-9a-f]{64}$'),
  quote_id uuid references public.quotes(id) on delete cascade,
  created_by uuid,
  created_at timestamptz not null default now()
);

create or replace function public.mg_delivery_stops_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger delivery_stops_touch_updated_at
  before update on public.delivery_stops
  for each row execute function public.mg_delivery_stops_touch();

-- ---------------------------------------------------------------------------
-- 2. Privileges and RLS. No anon access; authenticated users can only SELECT,
--    and RLS narrows that to active dispatch staff or the assigned active driver.
-- ---------------------------------------------------------------------------
alter table public.delivery_stops enable row level security;
alter table public.job_create_requests enable row level security;

revoke all on table public.delivery_stops from public, anon, authenticated;
grant select on table public.delivery_stops to authenticated;
grant select, insert, update, delete on table public.delivery_stops to service_role;

revoke all on table public.job_create_requests from public, anon, authenticated;
grant select, insert, update, delete on table public.job_create_requests to service_role;
-- job_create_requests has RLS enabled and no policies: invisible to every client role.

-- Narrow helpers. SECURITY DEFINER so they do not depend on the caller's RLS on
-- quotes / drivers / profiles (e.g. quotes RLS hiding rows from drivers).
-- Fixed empty search_path: every object is schema-qualified.
create or replace function public.mg_is_active_dispatch()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null and exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and lower(coalesce(p.role, '')) in ('admin', 'staff', 'dispatcher')
      and p.team_disabled_at is null
  );
$$;

create or replace function public.mg_driver_assigned_to_quote(p_quote_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null and exists (
    select 1
    from public.quotes q
    join public.drivers d on d.id = q.assigned_driver_id
    where q.id = p_quote_id
      and d.auth_user_id = (select auth.uid())
      and d.active is true
  );
$$;

revoke all on function public.mg_is_active_dispatch() from public, anon;
revoke all on function public.mg_driver_assigned_to_quote(uuid) from public, anon;
grant execute on function public.mg_is_active_dispatch() to authenticated, service_role;
grant execute on function public.mg_driver_assigned_to_quote(uuid) to authenticated, service_role;

create policy "Dispatch reads delivery stops" on public.delivery_stops
  for select to authenticated
  using ((select public.mg_is_active_dispatch()));

create policy "Assigned active driver reads own delivery stops" on public.delivery_stops
  for select to authenticated
  using (public.mg_driver_assigned_to_quote(quote_id));

-- No INSERT / UPDATE / DELETE policies: clients never write delivery_stops directly.

-- ---------------------------------------------------------------------------
-- 3. Driver progress RPC (the only driver write path).
-- ---------------------------------------------------------------------------
create or replace function public.driver_update_delivery_stop(
  p_stop_id uuid,
  p_status text,
  p_recipient_name text default null,
  p_note text default null
) returns public.delivery_stops
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_driver_id uuid;
  v_stop public.delivery_stops;
  v_job record;
  v_recipient text := nullif(left(btrim(coalesce(p_recipient_name, '')), 160), '');
  v_note text := nullif(left(btrim(coalesce(p_note, '')), 500), '');
  v_result public.delivery_stops;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('en_route', 'arrived', 'completed', 'failed') then
    raise exception 'invalid stop status' using errcode = '22023';
  end if;

  select * into v_stop from public.delivery_stops s where s.id = p_stop_id for update;
  if not found then
    raise exception 'stop not found or not assigned to you' using errcode = '42501';
  end if;

  select q.id, q.status, q.driver_workflow_status, q.completed_at, q.assigned_driver_id
    into v_job
  from public.quotes q where q.id = v_stop.quote_id
  for share;

  select d.id into v_driver_id
  from public.drivers d
  where d.id = v_job.assigned_driver_id and d.auth_user_id = v_uid and d.active is true;
  if v_driver_id is null then
    raise exception 'stop not found or not assigned to you' using errcode = '42501';
  end if;

  if lower(coalesce(v_job.status, '')) in ('cancelled', 'canceled', 'completed', 'delivered', 'closed')
     or lower(coalesce(v_job.driver_workflow_status, '')) in ('delivered', 'complete_delivery', 'completed', 'cancelled', 'canceled')
     or v_job.completed_at is not null then
    raise exception 'this job is closed' using errcode = '55000';
  end if;

  if v_stop.stop_type <> 'drop' then
    raise exception 'pickup progress is recorded through the job workflow' using errcode = '22023';
  end if;

  -- Same status again is a harmless retry.
  if v_stop.status = p_status then
    return v_stop;
  end if;

  -- Completed, failed and skipped are final for drivers; only dispatch can reopen.
  if not (
    (p_status = 'en_route' and v_stop.status = 'pending') or
    (p_status = 'arrived' and v_stop.status in ('pending', 'en_route')) or
    (p_status in ('completed', 'failed') and v_stop.status in ('pending', 'en_route', 'arrived'))
  ) then
    raise exception 'cannot change a % drop to %; contact dispatch', v_stop.status, p_status using errcode = '55000';
  end if;

  if p_status = 'completed' and v_recipient is null then
    raise exception 'recipient name is required to complete a drop' using errcode = '23514';
  end if;
  if p_status = 'failed' and v_note is null then
    raise exception 'a note is required when a drop cannot be delivered' using errcode = '23514';
  end if;

  update public.delivery_stops s set
    status = p_status,
    en_route_at = case when p_status = 'en_route' then coalesce(s.en_route_at, now()) else s.en_route_at end,
    arrived_at = case when p_status = 'arrived' then coalesce(s.arrived_at, now()) else s.arrived_at end,
    completed_at = case when p_status = 'completed' then now() else null end,
    failed_at = case when p_status = 'failed' then now() else null end,
    recipient_name = case when p_status = 'completed' then v_recipient else null end,
    status_note = coalesce(v_note, s.status_note),
    driver_id = v_driver_id,
    updated_by = v_uid
  where s.id = p_stop_id
  returning s.* into v_result;

  return v_result;
end;
$$;

revoke all on function public.driver_update_delivery_stop(uuid, text, text, text) from public, anon;
grant execute on function public.driver_update_delivery_stop(uuid, text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Transactional multi-stop job creation (service_role only, called by the
--    dispatch-authorized /api/delivery-stops function). The request key, the
--    quote row and every stop commit together or not at all; a repeated request
--    key returns the job it already created instead of creating a duplicate.
-- ---------------------------------------------------------------------------
create or replace function public.dispatch_create_job_with_stops(
  p_request_key uuid,
  p_payload_hash text,
  p_quote jsonb,
  p_stops jsonb,
  p_created_by uuid default null
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_existing public.job_create_requests;
  v_cols text;
  v_rejected text;
  v_quote public.quotes;
  v_drops integer;
begin
  if p_request_key is null or p_payload_hash is null
     or jsonb_typeof(p_quote) is distinct from 'object' or jsonb_typeof(p_stops) is distinct from 'array' then
    raise exception 'INVALID_REQUEST' using errcode = '22023';
  end if;

  insert into public.job_create_requests (request_key, payload_hash, created_by)
  values (p_request_key, p_payload_hash, p_created_by)
  on conflict (request_key) do nothing;

  if not found then
    select * into v_existing from public.job_create_requests r where r.request_key = p_request_key;
    if v_existing.payload_hash is distinct from p_payload_hash then
      raise exception 'REQUEST_KEY_REUSED' using errcode = '23505';
    end if;
    if v_existing.quote_id is null then
      raise exception 'REQUEST_IN_PROGRESS' using errcode = '55000';
    end if;
    return jsonb_build_object(
      'replayed', true,
      'quote', (select to_jsonb(q) from public.quotes q where q.id = v_existing.quote_id),
      'stops', coalesce((select jsonb_agg(to_jsonb(s) order by s.sequence) from public.delivery_stops s where s.quote_id = v_existing.quote_id), '[]'::jsonb)
    );
  end if;

  v_drops := jsonb_array_length(p_stops) - 1;
  if v_drops < 2 or v_drops > 25 then
    raise exception 'a multi-stop job needs 2 to 25 drops' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_stops) with ordinality as e(stop, ord)
    where (e.stop ->> 'sequence') is distinct from (e.ord - 1)::text
       or (e.stop ->> 'stop_type') is distinct from (case when e.ord = 1 then 'pickup' else 'drop' end)
  ) then
    raise exception 'stops must be one pickup followed by drops 1..n in order' using errcode = '22023';
  end if;

  -- Reject (never silently drop) keys that are not insertable quote columns.
  select string_agg(k, ', ') into v_rejected
  from jsonb_object_keys(p_quote) as k
  where k in ('id', 'job_number', 'created_at', 'updated_at', 'payment_status', 'completed_at', 'picked_up_at')
     or not exists (
       select 1 from pg_catalog.pg_attribute a
       where a.attrelid = 'public.quotes'::regclass and a.attname = k
         and a.attnum > 0 and not a.attisdropped and a.attgenerated = '' and a.attidentity = ''
     );
  if v_rejected is not null then
    raise exception 'unsupported job fields: %', v_rejected using errcode = '22023';
  end if;

  select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into v_cols
  from pg_catalog.pg_attribute a
  where a.attrelid = 'public.quotes'::regclass and a.attnum > 0 and not a.attisdropped
    and p_quote ? a.attname;

  -- Only the supplied columns are inserted, so column defaults and existing
  -- triggers (e.g. job number assignment) behave exactly as for single-stop jobs.
  execute format(
    'insert into public.quotes (%1$s) select %1$s from jsonb_populate_record(null::public.quotes, $1) returning *',
    v_cols
  ) using p_quote into v_quote;

  insert into public.delivery_stops (
    quote_id, stop_type, sequence, address, suite_floor, city, state, zip, business_name,
    contact_name, contact_phone, instructions, deliver_by, leg_miles, updated_by
  )
  select v_quote.id, r.stop_type, r.sequence, r.address, r.suite_floor, r.city, coalesce(r.state, 'CO'), r.zip,
         r.business_name, r.contact_name, r.contact_phone, r.instructions,
         case when r.stop_type = 'drop' then r.deliver_by end, r.leg_miles, p_created_by
  from jsonb_to_recordset(p_stops) as r(
    stop_type text, sequence integer, address text, suite_floor text, city text, state text, zip text,
    business_name text, contact_name text, contact_phone text, instructions text, deliver_by time, leg_miles numeric
  );

  update public.job_create_requests set quote_id = v_quote.id where request_key = p_request_key;

  return jsonb_build_object(
    'replayed', false,
    'quote', to_jsonb(v_quote),
    'stops', (select jsonb_agg(to_jsonb(s) order by s.sequence) from public.delivery_stops s where s.quote_id = v_quote.id)
  );
end;
$$;

revoke all on function public.dispatch_create_job_with_stops(uuid, text, jsonb, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.dispatch_create_job_with_stops(uuid, text, jsonb, jsonb, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 5. A multi-stop job cannot be closed (status, driver_workflow_status or
--    completed_at) while any drop is neither completed nor dispatch-resolved.
--    Jobs without delivery_stops rows are never affected.
-- ---------------------------------------------------------------------------
create or replace function public.mg_block_incomplete_multistop_completion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_open integer;
begin
  if not (lower(coalesce(new.status, '')) in ('completed', 'delivered')
          or lower(coalesce(new.driver_workflow_status, '')) in ('delivered', 'complete_delivery', 'completed')
          or new.completed_at is not null) then
    return new;
  end if;
  if lower(coalesce(old.status, '')) in ('completed', 'delivered')
     or lower(coalesce(old.driver_workflow_status, '')) in ('delivered', 'complete_delivery', 'completed')
     or old.completed_at is not null then
    return new; -- already closed before this update
  end if;

  select count(*) into v_open
  from public.delivery_stops s
  where s.quote_id = new.id
    and s.stop_type = 'drop'
    and s.status <> 'completed'
    and s.dispatch_resolved_at is null;

  if v_open > 0 then
    raise exception 'MULTI_STOP_INCOMPLETE: % drop(s) on this job are not delivered or resolved by dispatch', v_open
      using errcode = 'P0001',
            hint = 'Complete each drop with driver_update_delivery_stop, or have dispatch skip/resolve it first.';
  end if;
  return new;
end;
$$;

revoke all on function public.mg_block_incomplete_multistop_completion() from public, anon, authenticated;

create trigger quotes_multistop_completion_guard
  before update of status, driver_workflow_status, completed_at on public.quotes
  for each row execute function public.mg_block_incomplete_multistop_completion();

revoke all on function public.mg_delivery_stops_touch() from public, anon, authenticated;

commit;

-- ---------------------------------------------------------------------------
-- Rollback (only if no multi-stop jobs need to be kept), in one transaction:
--   begin;
--   drop trigger if exists quotes_multistop_completion_guard on public.quotes;
--   drop function if exists public.mg_block_incomplete_multistop_completion();
--   drop function if exists public.dispatch_create_job_with_stops(uuid, text, jsonb, jsonb, uuid);
--   drop function if exists public.driver_update_delivery_stop(uuid, text, text, text);
--   drop table if exists public.job_create_requests;
--   drop table if exists public.delivery_stops;
--   drop function if exists public.mg_driver_assigned_to_quote(uuid);
--   drop function if exists public.mg_is_active_dispatch();
--   drop function if exists public.mg_delivery_stops_touch();
--   commit;
-- Multi-stop jobs created before a rollback keep drop 1 in quotes.delivery_* and the
-- full ordered list in the [MULTI-STOP ROUTE] block of quotes.special_instructions.
-- ---------------------------------------------------------------------------
