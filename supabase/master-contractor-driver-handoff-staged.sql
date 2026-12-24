-- Phase 3B staged. Apply only after preview and cross-portal validation.
begin;
alter table public.master_contractor_offers drop constraint master_contractor_offers_status_check;
alter table public.master_contractor_offers add constraint master_contractor_offers_status_check check(status in ('offered','accepted','driver_selected','declined','withdrawn','dispatched','released'));
alter table public.master_contractor_offers add column dispatched_at timestamptz, add column dispatched_by uuid, add column released_at timestamptz, add column released_by uuid;
alter table public.quotes add column master_contractor_offer_id uuid unique references public.master_contractor_offers(id) on delete restrict;
alter table public.quotes add constraint mc_quote_direct_pay_zero check(master_contractor_offer_id is null or (driver_pay is not null and driver_pay=0));
create table public.master_contractor_delivery_issues (
 id uuid primary key default gen_random_uuid(),
 offer_id uuid not null references public.master_contractor_offers(id) on delete restrict,
 kind text not null check(kind in ('issue','replacement')),
 note text not null check(char_length(trim(note)) between 1 and 500),
 created_at timestamptz not null default now()
);
create index mc_delivery_issues_offer_idx on public.master_contractor_delivery_issues(offer_id,created_at desc);
alter table public.master_contractor_delivery_issues enable row level security;
revoke all on public.master_contractor_delivery_issues from public,anon,authenticated;
grant select,insert on public.master_contractor_delivery_issues to service_role;

-- Existing client assignment/payroll tools may not change ownership or direct-driver pay on fleet jobs.
create function mg_internal.mc_guard_quote_funding() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='INSERT' then
  if new.master_contractor_offer_id is not null then raise exception 'Contractor funding requires verified handoff'; end if;
  return new;
 end if;
 if tg_op='DELETE' then
  if old.master_contractor_offer_id is not null then raise exception 'Contractor job history must be retained';end if;
  return old;
 end if;
 if new.master_contractor_offer_id is distinct from old.master_contractor_offer_id then
  if current_user<>'service_role' or current_setting('mg.mc_handoff',true) is distinct from old.id::text then raise exception 'Use contractor handoff or release';end if;
 elsif old.master_contractor_offer_id is not null then
  if new.assigned_driver_id is distinct from old.assigned_driver_id or new.driver_pay is distinct from old.driver_pay or new.approved_price is distinct from old.approved_price or new.customer_charge is distinct from old.customer_charge or new.test_archived_at is distinct from old.test_archived_at then raise exception 'Contractor job ownership, price and direct-driver pay are locked'; end if;
  if (to_jsonb(new)-array['status','driver_acceptance_status','driver_accepted_at','driver_rejected_at','driver_workflow_status','en_route_pickup_at','picked_up_at','en_route_delivery_at','pickup_photo_url','pickup_photo_uploaded_at','delivery_photo_url','delivery_photo_uploaded_at','delivery_signature_url','delivery_signature_uploaded_at','completed_at','pod_recipient_name','delivery_recipient_name','exception_type','exception_notes','exception_reported_at','customer_visible_notes','internal_dispatch_notes','payment_status','billing_notes']::text[]) is distinct from (to_jsonb(old)-array['status','driver_acceptance_status','driver_accepted_at','driver_rejected_at','driver_workflow_status','en_route_pickup_at','picked_up_at','en_route_delivery_at','pickup_photo_url','pickup_photo_uploaded_at','delivery_photo_url','delivery_photo_uploaded_at','delivery_signature_url','delivery_signature_uploaded_at','completed_at','pod_recipient_name','delivery_recipient_name','exception_type','exception_notes','exception_reported_at','customer_visible_notes','internal_dispatch_notes','payment_status','billing_notes']::text[]) then raise exception 'Contractor job route and financial terms are locked';end if;
  if old.completed_at is not null and (new.completed_at is distinct from old.completed_at or new.status is distinct from old.status or new.driver_workflow_status is distinct from old.driver_workflow_status) then raise exception 'Completed contractor job requires reconciliation'; end if;
  if new.status in ('ready','ready_to_dispatch','new','pending','waiting_payment') and new.status is distinct from old.status then raise exception 'Use contractor release before redispatch';end if;
 end if;
 return new;
end; $$;
revoke all on function mg_internal.mc_guard_quote_funding() from public,anon,authenticated;
grant execute on function mg_internal.mc_guard_quote_funding() to service_role;
create trigger mc_guard_quote_funding before insert or update or delete on public.quotes for each row execute function mg_internal.mc_guard_quote_funding();

create function public.mc_confirm_handoff(p_quote uuid,p_offer uuid,p_actor uuid) returns boolean
language plpgsql security invoker set search_path='' as $$
declare q public.quotes%rowtype; o public.master_contractor_offers%rowtype; c public.master_contractors%rowtype; a public.master_contractor_access%rowtype;
begin
 select * into q from public.quotes where id=p_quote for update;
 if not found or q.master_contractor_offer_id is not null or not public.mc_offer_eligible(q) then return false;end if;
 select * into o from public.master_contractor_offers where id=p_offer and quote_id=q.id;
 if not found then return false;end if;
 select * into c from public.master_contractors where id=o.contractor_id for update;
 if not found or c.status<>'active' or not(c.w9_verified and c.insurance_verified and c.agreement_verified) or c.insurance_expires is null or c.insurance_expires<(now() at time zone 'America/Denver')::date or c.state<>upper(trim(q.pickup_state)) or lower(trim(c.market))<>lower(trim(q.pickup_city)) then return false;end if;
 select * into a from public.master_contractor_access where contractor_id=c.id for update;
 if not found or not a.enabled or a.email<>lower(trim(c.email)) then return false;end if;
 select * into o from public.master_contractor_offers where id=p_offer and quote_id=q.id and contractor_id=c.id for update;
 if not found or o.status<>'driver_selected' or o.expires_at<=now() or o.quote_fingerprint<>md5(to_jsonb(q)::text) or o.rate<>c.payout_percent or o.selected_driver_id is null then return false;end if;
 perform 1 from public.master_contractor_roster r join public.drivers d on d.id=r.driver_id join public.profiles p on p.id=d.auth_user_id
 where r.contractor_id=c.id and r.driver_id=o.selected_driver_id and r.active and r.approved and d.active and lower(p.role)='driver' and p.team_disabled_at is null for update of r,d;
 if not found then return false;end if;
 if not exists(select 1 from public.master_contractor_payouts p where p.offer_id=o.id and p.quote_id=q.id and p.contractor_id=c.id and p.amount=o.proposed_pay and p.rate=o.rate) then return false;end if;
 perform set_config('mg.mc_handoff',q.id::text,true);
 update public.master_contractor_offers set status='dispatched',dispatched_at=now(),dispatched_by=p_actor,updated_at=now() where id=o.id;
 update public.quotes set master_contractor_offer_id=o.id,assigned_driver_id=o.selected_driver_id,driver_pay=0,status='assigned',driver_acceptance_status='pending',driver_workflow_status='assigned',driver_accepted_at=null,driver_rejected_at=null where id=q.id;
 perform set_config('mg.mc_handoff','',true);
 return true;
end; $$;

-- Release only before acceptance/pickup; no automatic reassignment of in-flight cargo.
create function public.mc_release_handoff(p_quote uuid,p_offer uuid,p_actor uuid) returns boolean
language plpgsql security invoker set search_path='' as $$
declare q public.quotes%rowtype; o public.master_contractor_offers%rowtype;
begin
 select * into q from public.quotes where id=p_quote for update;
 if not found or q.master_contractor_offer_id is distinct from p_offer or q.status<>'assigned' or q.driver_workflow_status is distinct from 'assigned' or coalesce(q.driver_acceptance_status,'pending') not in ('pending','rejected') or q.driver_accepted_at is not null or q.en_route_pickup_at is not null or q.picked_up_at is not null or q.completed_at is not null or q.payment_status<>'paid' then return false;end if;
 select * into o from public.master_contractor_offers where id=p_offer and quote_id=q.id for update;
 if not found or o.status<>'dispatched' then return false;end if;
 perform set_config('mg.mc_handoff',q.id::text,true);
 update public.master_contractor_offers set status='released',released_at=now(),released_by=p_actor,updated_at=now() where id=o.id;
 update public.quotes set master_contractor_offer_id=null,assigned_driver_id=null,driver_pay=null,status='ready',driver_acceptance_status=null,driver_workflow_status=null,driver_accepted_at=null,driver_rejected_at=null where id=q.id;
 perform set_config('mg.mc_handoff','',true);
 return true;
end; $$;

create function public.mc_active_deliveries(p_session text) returns jsonb
language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'job_number',q.job_number,'pickup_city',q.pickup_city,'delivery_city',q.delivery_city,'driver',d.full_name,'status',q.status,'driver_status',q.driver_acceptance_status,'workflow',q.driver_workflow_status,'completed_at',q.completed_at,'pickup_proof',q.pickup_photo_url is not null,'delivery_proof',q.delivery_photo_url is not null,'signature',q.delivery_signature_url is not null,'proposed_pay',o.proposed_pay,'issue_reported',q.exception_reported_at is not null) order by o.dispatched_at desc),'[]'::jsonb)
 from public.master_contractor_access a join public.master_contractor_offers o on o.contractor_id=a.contractor_id join public.quotes q on q.master_contractor_offer_id=o.id join public.drivers d on d.id=o.selected_driver_id
 where a.session_hash=p_session and public.mc_portal_snapshot(p_session) is not null and o.status='dispatched' and q.test_archived_at is null;
$$;
create function public.mc_delivery_issue(p_session text,p_offer uuid,p_kind text,p_note text) returns boolean
language plpgsql security invoker set search_path='' as $$
declare o public.master_contractor_offers%rowtype; q public.quotes%rowtype; a public.master_contractor_access%rowtype;
begin
 select * into o from public.master_contractor_offers where id=p_offer;
 if not found then return false;end if;
 select * into q from public.quotes where id=o.quote_id for update;
 if not found or q.master_contractor_offer_id is distinct from o.id or q.completed_at is not null or q.status in ('cancelled','canceled') then return false;end if;
 select * into a from public.master_contractor_access where contractor_id=o.contractor_id for update;
 if not found or a.session_hash is distinct from p_session or public.mc_portal_snapshot(p_session) is null then return false;end if;
 if (select count(*) from public.master_contractor_delivery_issues where offer_id=o.id and created_at>now()-interval '1 hour')>=10 then return false;end if;
 insert into public.master_contractor_delivery_issues(offer_id,kind,note) values(o.id,p_kind,trim(p_note));
 return true;
end; $$;
revoke all on function public.mc_confirm_handoff(uuid,uuid,uuid),public.mc_release_handoff(uuid,uuid,uuid),public.mc_active_deliveries(text),public.mc_delivery_issue(text,uuid,text,text) from public,anon,authenticated;
grant execute on function public.mc_confirm_handoff(uuid,uuid,uuid),public.mc_release_handoff(uuid,uuid,uuid),public.mc_active_deliveries(text),public.mc_delivery_issue(text,uuid,text,text) to service_role;

-- Preserve existing driver ownership and field allowlist; expose only a boolean funding label.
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
      'contractor_funded', q.master_contractor_offer_id is not null,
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
CREATE OR REPLACE FUNCTION public.mc_planned_payout_rows(p_contractor uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'job_number',q.job_number,'contractor_number',c.contractor_number,'company',c.company_name,'amount',p.amount,'rate',p.rate,'created_at',p.created_at,'status',
 case when o.status='dispatched' and q.master_contractor_offer_id=o.id then
 case when q.status in ('cancelled','canceled') or q.payment_status is distinct from 'paid' or q.driver_acceptance_status='rejected' then 'hold'
 when q.status='delivered' and q.driver_workflow_status='delivered' and q.driver_acceptance_status='accepted' and q.completed_at is not null and q.picked_up_at is not null and nullif(trim(coalesce(q.pod_recipient_name,q.delivery_recipient_name,'')),'') is not null then 'completion_review'
 else 'in_progress' end
 when o.status='driver_selected' and o.expires_at>now() and o.quote_fingerprint=md5(to_jsonb(q)::text) and public.mc_offer_eligible(q)
 and a.enabled and a.email=lower(trim(c.email)) and c.status='active' and c.w9_verified and c.insurance_verified and c.agreement_verified and c.insurance_expires>=(now() at time zone 'America/Denver')::date
 and c.payout_percent=o.rate and c.state=upper(trim(q.pickup_state)) and lower(trim(c.market))=lower(trim(q.pickup_city))
 and exists(select 1 from public.master_contractor_roster r join public.drivers d on d.id=r.driver_id where r.contractor_id=c.id and r.driver_id=o.selected_driver_id and r.active and r.approved and d.active)
 then 'planned' else 'void' end) order by p.created_at desc),'[]'::jsonb)
 from public.master_contractor_payouts p join public.master_contractor_offers o on o.id=p.offer_id join public.quotes q on q.id=p.quote_id join public.master_contractors c on c.id=p.contractor_id left join public.master_contractor_access a on a.contractor_id=c.id
 where p_contractor is null or p.contractor_id=p_contractor;
$function$
;
commit;
