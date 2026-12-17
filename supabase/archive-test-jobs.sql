begin;
alter table public.quotes add column if not exists test_archived_at timestamptz, add column if not exists test_archived_by uuid;
-- Keep the complete original record, including actual financial and proof history.
-- Only normal authenticated job-table access is filtered; Stripe ledger stays intact.
create policy "Hide archived test jobs" on public.quotes as restrictive for all to authenticated
using (test_archived_at is null) with check (test_archived_at is null);
CREATE OR REPLACE FUNCTION public.customer_portal_jobs()
 RETURNS TABLE(id uuid, job_number text, status text, created_at timestamp with time zone, scheduled_date date, estimated_delivery_time time without time zone, pickup_address text, delivery_address text, special_instructions text, customer_notes text, customer_visible_notes text, customer_charge numeric, payment_status text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select q.id,q.job_number,q.status,q.created_at,q.scheduled_date,q.estimated_delivery_time,q.pickup_address,q.delivery_address,q.special_instructions,q.customer_notes,q.customer_visible_notes,q.customer_charge,q.payment_status
 from public.quotes q join public.customer_portal_accounts a on a.id=q.customer_account_id
 where q.test_archived_at is null and (select auth.uid()) is not null and a.auth_user_id=(select auth.uid()) and a.is_recurring_customer=true and a.portal_access_enabled=true
 order by q.created_at desc;
$function$
;
CREATE OR REPLACE FUNCTION public.driver_portal_jobs()
 RETURNS SETOF jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select
    jsonb_build_object(
      'id', q.id,
      'job_number', q.job_number,
      'customer_name', q.customer_name,
      'customer_phone', q.customer_phone,
      'pickup_address', q.pickup_address,
      'pickup_business_name', q.pickup_business_name,
      'pickup_suite_floor', q.pickup_suite_floor,
      'pickup_city', q.pickup_city,
      'pickup_state', q.pickup_state,
      'pickup_zip', q.pickup_zip,
      'delivery_address', q.delivery_address,
      'delivery_business_name', q.delivery_business_name,
      'delivery_suite_floor', q.delivery_suite_floor,
      'delivery_city', q.delivery_city,
      'delivery_state', q.delivery_state,
      'delivery_zip', q.delivery_zip,
      'vehicle_type', q.vehicle_type,
      'delivery_speed', q.delivery_speed,
      'package_type', q.package_type,
      'weight', q.weight,
      'special_instructions', q.special_instructions,
      'status', q.status,
      'created_at', q.created_at,
      'assigned_driver_id', q.assigned_driver_id,
      'driver_pay', q.driver_pay,
      'estimated_delivery_start', q.estimated_delivery_start,
      'estimated_delivery_end', q.estimated_delivery_end
    ) || jsonb_build_object(
      'pickup_photo_url', q.pickup_photo_url,
      'delivery_photo_url', q.delivery_photo_url,
      'delivery_signature_url', q.delivery_signature_url,
      'delivery_signature_uploaded_at', q.delivery_signature_uploaded_at,
      'pickup_photo_uploaded_at', q.pickup_photo_uploaded_at,
      'delivery_photo_uploaded_at', q.delivery_photo_uploaded_at,
      'completed_at', q.completed_at,
      'scheduled_date', q.scheduled_date,
      'estimated_delivery_time', q.estimated_delivery_time,
      'requested_pickup_time', q.requested_pickup_time,
      'priority', q.priority,
      'exception_type', q.exception_type,
      'exception_notes', q.exception_notes,
      'exception_reported_at', q.exception_reported_at,
      'customer_visible_notes', q.customer_visible_notes,
      'delivery_recipient_name', q.delivery_recipient_name,
      'driver_acceptance_status', q.driver_acceptance_status,
      'driver_accepted_at', q.driver_accepted_at,
      'driver_rejected_at', q.driver_rejected_at,
      'driver_workflow_status', q.driver_workflow_status,
      'en_route_pickup_at', q.en_route_pickup_at,
      'picked_up_at', q.picked_up_at,
      'en_route_delivery_at', q.en_route_delivery_at,
      'pod_recipient_name', q.pod_recipient_name,
      'job_category', q.job_category,
      'delivery_type', q.delivery_type,
      'service_level', q.service_level,
      'return_required', q.return_required,
      'return_location_type', q.return_location_type,
      'return_address', q.return_address,
      'return_suite_floor', q.return_suite_floor,
      'return_zip', q.return_zip,
      'return_timing', q.return_timing
    )
  from public.quotes q
  join public.drivers d on d.id = q.assigned_driver_id
  join public.profiles p on p.id = (select auth.uid())
  where q.test_archived_at is null and (select auth.uid()) is not null
    and d.auth_user_id = (select auth.uid())
    and d.active = true
    and lower(coalesce(p.role, '')) = 'driver'
  order by q.created_at desc;
$function$
;
CREATE OR REPLACE FUNCTION public.driver_portal_update_job(p_job_id uuid, p_changes jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  updated_job public.quotes%rowtype;
  invalid_key text;
  v_uid uuid := auth.uid();
  v_acceptance text;
  v_workflow text;
  v_status text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if p_job_id is null or p_changes is null or jsonb_typeof(p_changes) <> 'object' or p_changes = '{}'::jsonb then
    raise exception 'Invalid driver job update';
  end if;

  select key into invalid_key
  from jsonb_object_keys(p_changes) as key
  where key not in (
    'status','driver_acceptance_status','driver_accepted_at','driver_rejected_at',
    'driver_workflow_status','en_route_pickup_at','picked_up_at','en_route_delivery_at',
    'pickup_photo_url','pickup_photo_uploaded_at','delivery_photo_url',
    'delivery_photo_uploaded_at','delivery_signature_url','completed_at','pod_recipient_name',
    'delivery_recipient_name','exception_type','exception_notes','exception_reported_at'
  )
  limit 1;

  if invalid_key is not null then
    raise exception 'Driver field is not permitted: %', invalid_key;
  end if;

  if not exists (
    select 1
    from public.profiles p
    join public.drivers d on d.auth_user_id = p.id
    join public.quotes q on q.assigned_driver_id = d.id
    where p.id = v_uid
      and lower(coalesce(p.role, '')) = 'driver'
      and d.active = true
      and q.id = p_job_id and q.test_archived_at is null
  ) then
    raise exception 'Driver is not authorized for this job';
  end if;

  v_acceptance := nullif(btrim(p_changes->>'driver_acceptance_status'), '');
  if p_changes ? 'driver_acceptance_status' and v_acceptance not in ('pending','accepted','rejected') then
    raise exception 'Invalid driver acceptance status';
  end if;

  v_workflow := nullif(btrim(p_changes->>'driver_workflow_status'), '');
  if p_changes ? 'driver_workflow_status' and v_workflow not in ('assigned','en_route_pickup','picked_up','en_route_delivery','delivered') then
    raise exception 'Invalid driver workflow status';
  end if;

  v_status := nullif(btrim(p_changes->>'status'), '');
  if p_changes ? 'status' and (v_status is null or length(v_status) > 40) then
    raise exception 'Invalid job status';
  end if;

  if length(coalesce(p_changes->>'pod_recipient_name','')) > 200
     or length(coalesce(p_changes->>'delivery_recipient_name','')) > 200
     or length(coalesce(p_changes->>'exception_type','')) > 100
     or length(coalesce(p_changes->>'exception_notes','')) > 2000
     or length(coalesce(p_changes->>'pickup_photo_url','')) > 2000
     or length(coalesce(p_changes->>'delivery_photo_url','')) > 2000 then
    raise exception 'Driver update value is too long';
  end if;

  if p_changes ? 'delivery_signature_url' then
    if coalesce(v_status,'') <> 'delivered' or nullif(btrim(p_changes->>'pod_recipient_name'),'') is null then
      raise exception 'A signature requires delivery completion and recipient name';
    end if;
    if not exists (
      select 1 from public.quotes q join public.drivers d on d.id=q.assigned_driver_id
      join storage.objects o on o.bucket_id='delivery-photos' and o.name=p_changes->>'delivery_signature_url'
      where q.id=p_job_id and d.auth_user_id=v_uid and d.active=true
      and o.name ~ ('^'||d.id::text||'/'||q.id::text||'/signature-[0-9]{13}[.]jpg$')
      and q.completed_at is null
    ) then raise exception 'Signature is not valid for this delivery'; end if;
  end if;

  update public.quotes q
  set
    status = case when p_changes ? 'status' then v_status else q.status end,
    driver_acceptance_status = case when p_changes ? 'driver_acceptance_status' then v_acceptance else q.driver_acceptance_status end,
    driver_accepted_at = case
      when v_acceptance = 'accepted' then coalesce(q.driver_accepted_at, now())
      else q.driver_accepted_at
    end,
    driver_rejected_at = case
      when v_acceptance = 'rejected' then coalesce(q.driver_rejected_at, now())
      else q.driver_rejected_at
    end,
    driver_workflow_status = case when p_changes ? 'driver_workflow_status' then v_workflow else q.driver_workflow_status end,
    en_route_pickup_at = case
      when v_workflow = 'en_route_pickup' then coalesce(q.en_route_pickup_at, now())
      else q.en_route_pickup_at
    end,
    picked_up_at = case
      when v_workflow = 'picked_up' then coalesce(q.picked_up_at, now())
      else q.picked_up_at
    end,
    en_route_delivery_at = case
      when v_workflow = 'en_route_delivery' then coalesce(q.en_route_delivery_at, now())
      else q.en_route_delivery_at
    end,
    pickup_photo_url = case when p_changes ? 'pickup_photo_url' then nullif(btrim(p_changes->>'pickup_photo_url'), '') else q.pickup_photo_url end,
    pickup_photo_uploaded_at = case when p_changes ? 'pickup_photo_url' and nullif(btrim(p_changes->>'pickup_photo_url'), '') is not null then coalesce(q.pickup_photo_uploaded_at, now()) else q.pickup_photo_uploaded_at end,
    delivery_photo_url = case when p_changes ? 'delivery_photo_url' then nullif(btrim(p_changes->>'delivery_photo_url'), '') else q.delivery_photo_url end,
    delivery_photo_uploaded_at = case when p_changes ? 'delivery_photo_url' and nullif(btrim(p_changes->>'delivery_photo_url'), '') is not null then coalesce(q.delivery_photo_uploaded_at, now()) else q.delivery_photo_uploaded_at end,
    delivery_signature_url = case when p_changes ? 'delivery_signature_url' then p_changes->>'delivery_signature_url' else q.delivery_signature_url end,
    delivery_signature_uploaded_at = case when p_changes ? 'delivery_signature_url' then now() else q.delivery_signature_uploaded_at end,
    completed_at = case
      when v_workflow = 'delivered' or v_status = 'delivered' then coalesce(q.completed_at, now())
      else q.completed_at
    end,
    pod_recipient_name = case when p_changes ? 'pod_recipient_name' then nullif(btrim(p_changes->>'pod_recipient_name'), '') else q.pod_recipient_name end,
    delivery_recipient_name = case when p_changes ? 'delivery_recipient_name' then nullif(btrim(p_changes->>'delivery_recipient_name'), '') else q.delivery_recipient_name end,
    exception_type = case when p_changes ? 'exception_type' then nullif(btrim(p_changes->>'exception_type'), '') else q.exception_type end,
    exception_notes = case when p_changes ? 'exception_notes' then nullif(btrim(p_changes->>'exception_notes'), '') else q.exception_notes end,
    exception_reported_at = case when (p_changes ? 'exception_type' or p_changes ? 'exception_notes') then coalesce(q.exception_reported_at, now()) else q.exception_reported_at end
  where q.id = p_job_id and q.test_archived_at is null
    and exists (
      select 1 from public.drivers d
      where d.id = q.assigned_driver_id
        and d.auth_user_id = v_uid
        and d.active = true
    )
  returning q.* into updated_job;

  if updated_job.id is null then
    raise exception 'Driver job update failed';
  end if;

  return jsonb_build_object(
    'id', updated_job.id,
    'status', updated_job.status,
    'driver_acceptance_status', updated_job.driver_acceptance_status,
    'driver_workflow_status', updated_job.driver_workflow_status,
    'pickup_photo_url', updated_job.pickup_photo_url,
    'delivery_photo_url', updated_job.delivery_photo_url,
    'delivery_signature_url', updated_job.delivery_signature_url,
    'completed_at', updated_job.completed_at
  );
end;
$function$
;
CREATE OR REPLACE FUNCTION public.driver_update_delivery_stop(p_stop_id uuid, p_status text, p_recipient_name text DEFAULT NULL::text, p_note text DEFAULT NULL::text)
 RETURNS delivery_stops
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  from public.quotes q where q.id = v_stop.quote_id and q.test_archived_at is null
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
$function$
;
CREATE OR REPLACE FUNCTION public.mg_driver_assigned_to_quote(p_quote_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select (select auth.uid()) is not null and exists (
    select 1
    from public.quotes q
    join public.drivers d on d.id = q.assigned_driver_id
    where q.id = p_quote_id and q.test_archived_at is null
      and d.auth_user_id = (select auth.uid())
      and d.active is true
  );
$function$
;
create or replace function public.archive_test_job(p_job_id uuid, p_confirmation text)
returns jsonb language plpgsql security definer set search_path='' as $archive$
declare v_uid uuid := (select auth.uid()); v_job public.quotes%rowtype;
begin
  if v_uid is null or not exists(select 1 from public.profiles p where p.id=v_uid and lower(p.role) in ('admin','staff','dispatcher') and p.team_disabled_at is null) then
    raise exception 'Dispatch access required' using errcode='42501';
  end if;
  if p_confirmation is distinct from 'YES' then raise exception 'Confirm that this is a test job'; end if;
  select * into v_job from public.quotes where id=p_job_id for update;
  if not found then raise exception 'Job not found'; end if;
  if v_job.test_archived_at is not null then return jsonb_build_object('ok',true,'job_number',v_job.job_number); end if;
  if coalesce(lower(v_job.job_category),'general') <> 'general' or v_job.customer_account_id is not null then
    raise exception 'Only standalone general-delivery test jobs are supported. Review other jobs with dispatch.';
  end if;
  if v_job.status='awaiting_reschedule' or exists(select 1 from public.delivery_reschedule_offers where quote_id=p_job_id and state not in ('withdrawn','expired')) then
    raise exception 'Withdraw or review the delivery offer before archiving.';
  end if;
  if exists(select 1 from public.payments where quote_id=p_job_id) or exists(select 1 from public.mg_stripe_transactions where quote_id=p_job_id) or exists(select 1 from public.invoices where job_id=p_job_id) or exists(select 1 from public.invoice_jobs where job_id=p_job_id) then
    raise exception 'This job has financial records. Review with dispatch before removing it from operations.';
  end if;
  update public.quotes set test_archived_at=now(),test_archived_by=v_uid where id=p_job_id;
  return jsonb_build_object('ok',true,'job_number',v_job.job_number);
end;
$archive$;
revoke all on function public.archive_test_job(uuid,text) from public,anon;
grant execute on function public.archive_test_job(uuid,text) to authenticated;
commit;