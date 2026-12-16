-- Deploy before the portal changes. Existing routes default to flexible.
begin;
alter table public.delivery_stops add column if not exists route_mode text not null default 'flexible' check (route_mode in ('flexible','fixed'));
-- Only the pickup row carries route-wide policy. No new client write grants.
create or replace function public.dispatch_set_delivery_route_mode(p_quote_id uuid,p_mode text,p_actor uuid)
returns text language plpgsql set search_path='' as $$
declare q public.quotes;
begin
  if p_actor is null or p_mode is null or p_mode not in ('flexible','fixed') then raise exception 'INVALID_MODE' using errcode='22023'; end if;
  select * into q from public.quotes where id=p_quote_id for update;
  if not found then raise exception 'JOB_NOT_FOUND' using errcode='P0002'; end if;
  if lower(coalesce(q.status,'')) in ('cancelled','canceled','completed','delivered','closed','in_transit','picked_up','awaiting_reschedule') or q.completed_at is not null or q.picked_up_at is not null or lower(coalesce(q.driver_workflow_status,'')) in ('picked_up','driving_to_delivery','arrived_at_delivery','en_route_delivery','in_transit','delivered','complete_delivery','completed','cancelled','canceled') then raise exception 'ROUTE_LOCKED' using errcode='55000'; end if;
  perform 1 from public.delivery_stops where quote_id=p_quote_id order by sequence for update;
  if exists(select 1 from public.delivery_stops where quote_id=p_quote_id and status<>'pending') or not exists(select 1 from public.delivery_stops where quote_id=p_quote_id and stop_type='drop') then raise exception 'ROUTE_LOCKED' using errcode='55000'; end if;
  update public.delivery_stops set route_mode=p_mode,updated_by=p_actor,updated_at=now() where quote_id=p_quote_id and stop_type='pickup';
  if not found then raise exception 'PICKUP_NOT_FOUND' using errcode='P0002'; end if;
  return p_mode;
end; $$;
revoke all on function public.dispatch_set_delivery_route_mode(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.dispatch_set_delivery_route_mode(uuid,text,uuid) to service_role;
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

  -- Lock the parent first, matching dispatch's route edit lock order.
  select * into v_stop from public.delivery_stops s where s.id = p_stop_id;
  if not found then
    raise exception 'stop not found or not assigned to you' using errcode = '42501';
  end if;

  select q.id, q.status, q.driver_workflow_status, q.completed_at, q.assigned_driver_id
    into v_job
  from public.quotes q where q.id = v_stop.quote_id
  for update;

  select * into v_stop from public.delivery_stops s where s.id = p_stop_id and s.quote_id = v_job.id for update;
  if not found then
    raise exception 'stop not found or not assigned to you' using errcode = '42501';
  end if;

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

  -- Fixed routes may only work the first still-open drop. Flexible routes retain
  -- the existing stop-ID based completion workflow. Failed/skipped stops still
  -- require dispatch resolution before the entire delivery can be finalized.
  if exists(select 1 from public.delivery_stops s where s.quote_id=v_job.id and s.stop_type='pickup' and s.route_mode='fixed')
     and exists(select 1 from public.delivery_stops s where s.quote_id=v_job.id and s.stop_type='drop'
       and s.sequence<v_stop.sequence and s.status in ('pending','en_route','arrived') and s.dispatch_resolved_at is null) then
    raise exception 'Fixed route: finish the earlier open stop first.' using errcode='55000';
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


commit;
