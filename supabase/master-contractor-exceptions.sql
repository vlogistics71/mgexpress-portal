begin;
-- Durable, private audit for contractor assignment exceptions.
create table public.mc_assignment_events (
 id uuid primary key default gen_random_uuid(),
 offer_id uuid not null references public.master_contractor_offers(id) on delete restrict,
 actor_id uuid not null, kind text not null check(kind in ('cancel','replace')),
 previous_driver_id uuid not null, next_driver_id uuid,
 previous_status text, previous_acceptance text, previous_workflow text,
 reason text not null check(char_length(trim(reason)) between 1 and 1000),
 custody_resolution text not null check(char_length(trim(custody_resolution)) between 1 and 1000),
 previous_workflow_evidence jsonb not null,
 created_at timestamptz not null default now()
);
alter table public.mc_assignment_events enable row level security;
revoke all on public.mc_assignment_events from public,anon,authenticated;
grant select,insert on public.mc_assignment_events to service_role;
create index mc_assignment_events_offer_idx on public.mc_assignment_events(offer_id,created_at desc);

-- Reserve refund before calling Stripe. Unknown outcomes remain locked for reconciliation.
create table public.mc_refund_attempts (
 id uuid primary key default gen_random_uuid(),
 quote_id uuid not null references public.quotes(id) on delete restrict,
 request_id text not null, actor_id uuid not null,
 amount_cents bigint not null check(amount_cents>0),
 reason text not null, state text not null default 'unresolved' check(state in ('unresolved','recorded','failed')),
 stripe_refund_id text unique, created_at timestamptz not null default now(), recorded_at timestamptz,
 unique(quote_id,request_id)
);
create unique index mc_refund_one_unresolved on public.mc_refund_attempts(quote_id) where state='unresolved';
alter table public.mc_refund_attempts enable row level security;
revoke all on public.mc_refund_attempts from public,anon,authenticated;
grant select,insert,update on public.mc_refund_attempts to service_role;

create function public.mc_reserve_refund(p_quote uuid,p_request text,p_actor uuid,p_amount bigint,p_reason text) returns boolean
language plpgsql security invoker set search_path='' as $$
declare q public.quotes%rowtype;
begin
 select * into q from public.quotes where id=p_quote for update;
 if not found or coalesce(q.payment_status,'') not in ('paid','partially_refunded') or p_amount<=0 then return false;end if;
 if q.master_contractor_offer_id is not null and q.status not in ('cancelled','canceled','delivered','completed') then return false;end if;
 if exists(select 1 from public.mc_refund_attempts where quote_id=q.id and (state='unresolved' or request_id=p_request)) then return false;end if;
 insert into public.mc_refund_attempts(quote_id,request_id,actor_id,amount_cents,reason) values(q.id,p_request,p_actor,p_amount,p_reason);
 update public.master_contractor_offers set status='withdrawn',updated_at=now() where quote_id=q.id and status in ('offered','accepted','driver_selected');
 return true;
end; $$;
create function public.mc_record_refund(p_quote uuid,p_request text,p_stripe text,p_status text,p_audit text) returns boolean
language plpgsql security invoker set search_path='' as $$
declare q public.quotes%rowtype;
begin
 if p_status not in ('refunded','partially_refunded') or nullif(trim(p_stripe),'') is null then return false;end if;
 select * into q from public.quotes where id=p_quote for update;
 if not found then return false;end if;
 perform 1 from public.mc_refund_attempts where quote_id=q.id and request_id=p_request and state='unresolved' for update;
 if not found then return false;end if;
 if q.master_contractor_offer_id is not null then
  update public.quotes set payment_status=p_status,billing_notes=concat_ws(E'\n',nullif(billing_notes,''),p_audit) where id=q.id;
 else
  update public.quotes set payment_status=p_status,special_instructions=concat_ws(E'\n',nullif(special_instructions,''),p_audit) where id=q.id;
 end if;
 update public.mc_refund_attempts set state='recorded',stripe_refund_id=p_stripe,recorded_at=now() where quote_id=q.id and request_id=p_request;
 return true;
end; $$;

-- Privileged exception operation: explicit verification of stopped driver/custody.
-- Replacement is same contractor, strictly before pickup, with original financial terms.
create function public.mc_resolve_assignment(p_quote uuid,p_offer uuid,p_actor uuid,p_action text,p_driver uuid,p_reason text,p_custody text) returns boolean
language plpgsql security invoker set search_path='' as $$
declare q public.quotes%rowtype; o public.master_contractor_offers%rowtype; c public.master_contractors%rowtype; a public.master_contractor_access%rowtype; picked boolean;
begin
 if p_action not in ('cancel','replace') or p_reason is null or char_length(trim(p_reason)) not between 1 and 1000 or p_custody is null or char_length(trim(p_custody)) not between 1 and 1000 then return false;end if;
 select * into q from public.quotes where id=p_quote for update;
 if not found or q.master_contractor_offer_id is distinct from p_offer or q.assigned_driver_id is null or q.completed_at is not null or q.status in ('cancelled','canceled','completed','delivered') then return false;end if;
 select * into o from public.master_contractor_offers where id=p_offer and quote_id=q.id;
 if not found or o.status<>'dispatched' then return false;end if;
 select * into c from public.master_contractors where id=o.contractor_id for update;
 if not found then return false;end if;
 select * into a from public.master_contractor_access where contractor_id=c.id for update;
 select * into o from public.master_contractor_offers where id=p_offer and quote_id=q.id for update;
 if not found or o.status<>'dispatched' or q.assigned_driver_id is distinct from o.selected_driver_id then return false;end if;
 picked:=q.picked_up_at is not null or q.en_route_delivery_at is not null or q.pickup_photo_uploaded_at is not null or q.pickup_photo_url is not null or q.delivery_photo_url is not null or q.delivery_signature_url is not null or q.driver_workflow_status in ('picked_up','en_route_delivery','delivered') or q.status in ('picked_up','en_route_to_delivery','en_route_delivery','in_transit','arrived_delivery','arrived_at_delivery');
 if p_action='replace' then
  if coalesce(picked,false) or p_driver is null or p_driver=q.assigned_driver_id or q.payment_status is distinct from 'paid' or c.status<>'active' or not(c.w9_verified and c.insurance_verified and c.agreement_verified) or c.insurance_expires is null or c.insurance_expires<(now() at time zone 'America/Denver')::date or a.enabled is distinct from true or a.email is distinct from lower(trim(c.email)) then return false;end if;
  perform 1 from public.master_contractor_roster r join public.drivers d on d.id=r.driver_id join public.profiles p on p.id=d.auth_user_id where r.contractor_id=c.id and r.driver_id=p_driver and r.active and r.approved and d.active and lower(p.role)='driver' and p.team_disabled_at is null for update of r,d;
  if not found then return false;end if;
 else
  if p_driver is not null then return false;end if;
  -- After pickup require explicit return/authorized handoff evidence; no blind cancellation.
  if coalesce(picked,false) and char_length(trim(p_custody))<20 then return false;end if;
 end if;
 insert into public.mc_assignment_events(offer_id,actor_id,kind,previous_driver_id,next_driver_id,previous_status,previous_acceptance,previous_workflow,reason,custody_resolution,previous_workflow_evidence)
 values(o.id,p_actor,p_action,q.assigned_driver_id,p_driver,q.status,q.driver_acceptance_status,q.driver_workflow_status,trim(p_reason),trim(p_custody),jsonb_build_object('driver_accepted_at',q.driver_accepted_at,'driver_rejected_at',q.driver_rejected_at,'en_route_pickup_at',q.en_route_pickup_at,'picked_up_at',q.picked_up_at,'en_route_delivery_at',q.en_route_delivery_at,'pickup_photo_url',q.pickup_photo_url,'delivery_photo_url',q.delivery_photo_url,'delivery_signature_url',q.delivery_signature_url,'exception_notes',q.exception_notes));
 perform set_config('mg.mc_resolution',q.id::text,true);
 if p_action='cancel' then
  -- Retain the funding marker and original offer for settlement review. Remove driver access.
  update public.quotes set assigned_driver_id=null,status='cancelled',closed_at=now(),exception_type='contractor_cancellation',exception_notes=trim(p_reason),exception_reported_at=now() where id=q.id;
 else
  update public.master_contractor_offers set selected_driver_id=p_driver,updated_at=now() where id=o.id;
  update public.quotes set assigned_driver_id=p_driver,status='assigned',driver_acceptance_status='pending',driver_workflow_status='assigned',driver_accepted_at=null,driver_rejected_at=null,en_route_pickup_at=null,exception_type=null,exception_notes=null,exception_reported_at=null where id=q.id;
 end if;
 perform set_config('mg.mc_resolution','',true);
 return true;
end; $$;
revoke all on function public.mc_reserve_refund(uuid,text,uuid,bigint,text),public.mc_record_refund(uuid,text,text,text,text),public.mc_resolve_assignment(uuid,uuid,uuid,text,uuid,text,text) from public,anon,authenticated;
grant execute on function public.mc_reserve_refund(uuid,text,uuid,bigint,text),public.mc_record_refund(uuid,text,text,text,text),public.mc_resolve_assignment(uuid,uuid,uuid,text,uuid,text,text) to service_role;
CREATE OR REPLACE FUNCTION public.mc_offer_eligible(q quotes)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select coalesce(q.status in ('ready','ready_to_dispatch') and q.payment_status='paid' and q.assigned_driver_id is null and q.test_archived_at is null and q.completed_at is null and q.picked_up_at is null
 and q.driver_accepted_at is null and q.driver_workflow_status is distinct from 'picked_up'
 and not exists(select 1 from public.mc_refund_attempts x where x.quote_id=q.id and x.state in ('unresolved','recorded'))
 and q.approved_price>0 and nullif(trim(q.pickup_city),'') is not null and nullif(trim(q.delivery_city),'') is not null
 and upper(trim(q.pickup_state))=upper(trim(q.delivery_state))
 and q.job_category in ('general','auto_parts')
 and coalesce(q.return_required,false)=false
 and not exists(select 1 from public.delivery_stops ds where ds.quote_id=q.id)
 and coalesce(q.customer_name,'') not ilike 'TEST JOB%'
 and coalesce(q.special_instructions,'') not ilike '%[TEST JOB]%'
 and concat_ws(' ',q.pickup_address,q.pickup_business_name,q.delivery_address,q.delivery_business_name,q.special_instructions) not ilike '%AIRPORT%'
 and coalesce(q.internal_dispatch_notes,'') not ilike '%AIRPORT%',false);
$function$
;
CREATE OR REPLACE FUNCTION mg_internal.mc_guard_quote_funding()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
  if current_user='service_role' and current_setting('mg.mc_resolution',true)=old.id::text then return new;end if;
  if new.status in ('cancelled','canceled') and new.status is distinct from old.status then raise exception 'Use contractor cancellation with custody verification';end if;
  if old.status in ('cancelled','canceled') and new.status is distinct from old.status then raise exception 'Cancelled contractor history is locked';end if;
  if new.assigned_driver_id is distinct from old.assigned_driver_id or new.driver_pay is distinct from old.driver_pay or new.approved_price is distinct from old.approved_price or new.customer_charge is distinct from old.customer_charge or new.test_archived_at is distinct from old.test_archived_at then raise exception 'Contractor job ownership, price and direct-driver pay are locked'; end if;
  if (to_jsonb(new)-array['status','driver_acceptance_status','driver_accepted_at','driver_rejected_at','driver_workflow_status','en_route_pickup_at','picked_up_at','en_route_delivery_at','pickup_photo_url','pickup_photo_uploaded_at','delivery_photo_url','delivery_photo_uploaded_at','delivery_signature_url','delivery_signature_uploaded_at','completed_at','pod_recipient_name','delivery_recipient_name','exception_type','exception_notes','exception_reported_at','customer_visible_notes','internal_dispatch_notes','payment_status','billing_notes']::text[]) is distinct from (to_jsonb(old)-array['status','driver_acceptance_status','driver_accepted_at','driver_rejected_at','driver_workflow_status','en_route_pickup_at','picked_up_at','en_route_delivery_at','pickup_photo_url','pickup_photo_uploaded_at','delivery_photo_url','delivery_photo_uploaded_at','delivery_signature_url','delivery_signature_uploaded_at','completed_at','pod_recipient_name','delivery_recipient_name','exception_type','exception_notes','exception_reported_at','customer_visible_notes','internal_dispatch_notes','payment_status','billing_notes']::text[]) then raise exception 'Contractor job route and financial terms are locked';end if;
  if old.completed_at is not null and (new.completed_at is distinct from old.completed_at or new.status is distinct from old.status or new.driver_workflow_status is distinct from old.driver_workflow_status) then raise exception 'Completed contractor job requires reconciliation'; end if;
  if new.status in ('ready','ready_to_dispatch','new','pending','waiting_payment') and new.status is distinct from old.status then raise exception 'Use contractor release before redispatch';end if;
 end if;
 return new;
end; $function$
;
create function public.mc_replacement_drivers(p_quote uuid,p_offer uuid) returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'name',d.full_name,'vehicle',d.vehicle_type) order by d.full_name),'[]'::jsonb)
 from public.master_contractor_offers o join public.quotes q on q.master_contractor_offer_id=o.id join public.master_contractor_roster r on r.contractor_id=o.contractor_id join public.drivers d on d.id=r.driver_id join public.profiles p on p.id=d.auth_user_id
 where o.id=p_offer and q.id=p_quote and o.status='dispatched' and q.assigned_driver_id is distinct from d.id and r.active and r.approved and d.active and lower(p.role)='driver' and p.team_disabled_at is null;
$$;
revoke all on function public.mc_replacement_drivers(uuid,uuid) from public,anon,authenticated;
grant execute on function public.mc_replacement_drivers(uuid,uuid) to service_role;
create function public.mc_fail_refund(p_quote uuid,p_request text,p_stripe text) returns boolean
language plpgsql security invoker set search_path='' as $$
begin
 perform 1 from public.quotes where id=p_quote for update;
 if not found or nullif(trim(p_stripe),'') is null then return false;end if;
 update public.mc_refund_attempts set state='failed',stripe_refund_id=p_stripe,recorded_at=now() where quote_id=p_quote and request_id=p_request and state='unresolved';
 return found;
end; $$;
revoke all on function public.mc_fail_refund(uuid,text,text) from public,anon,authenticated;
grant execute on function public.mc_fail_refund(uuid,text,text) to service_role;
CREATE OR REPLACE FUNCTION public.mc_planned_payout_rows(p_contractor uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'job_number',q.job_number,'contractor_number',c.contractor_number,'company',c.company_name,'amount',p.amount,'rate',p.rate,'created_at',p.created_at,'status',
 case when o.status='dispatched' and q.master_contractor_offer_id=o.id then
 case when q.status in ('cancelled','canceled') or q.payment_status is distinct from 'paid' or q.driver_acceptance_status='rejected' or exists(select 1 from public.mc_refund_attempts x where x.quote_id=q.id and x.state='unresolved') then 'hold'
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
