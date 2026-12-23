-- Staged phase 3 pilot: offers and driver nominations only. Never writes quotes or payroll.
begin;
create table public.master_contractor_offers (
 id uuid primary key default gen_random_uuid(),
 quote_id uuid not null references public.quotes(id) on delete restrict,
 contractor_id uuid not null references public.master_contractors(id) on delete restrict,
 quote_fingerprint text not null,
 status text not null default 'offered' check(status in ('offered','accepted','driver_selected','declined','withdrawn')),
 selected_driver_id uuid references public.drivers(id) on delete restrict,
 proposed_pay numeric(12,2) not null check(proposed_pay>0),
 rate numeric(5,2) not null check(rate>0 and rate<=100),
 expires_at timestamptz not null,
 created_by uuid not null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check(status<>'driver_selected' or selected_driver_id is not null)
);
create unique index mc_one_open_offer on public.master_contractor_offers(quote_id) where status in ('offered','accepted','driver_selected');
create index mc_offers_contractor_idx on public.master_contractor_offers(contractor_id,created_at desc);
alter table public.master_contractor_offers enable row level security;
revoke all on public.master_contractor_offers from public,anon,authenticated;
grant select,insert,update on public.master_contractor_offers to service_role;

create function public.mc_offer_eligible(q public.quotes) returns boolean
language sql stable security invoker set search_path='' as $$
 select coalesce(q.status in ('ready','ready_to_dispatch') and q.payment_status='paid' and q.assigned_driver_id is null and q.test_archived_at is null and q.completed_at is null and q.picked_up_at is null
 and q.driver_accepted_at is null and q.driver_workflow_status is distinct from 'picked_up'
 and q.approved_price>0 and nullif(trim(q.pickup_city),'') is not null and nullif(trim(q.delivery_city),'') is not null
 and upper(trim(q.pickup_state))=upper(trim(q.delivery_state))
 and q.job_category in ('general','auto_parts')
 and coalesce(q.return_required,false)=false
 and not exists(select 1 from public.delivery_stops ds where ds.quote_id=q.id)
 and coalesce(q.customer_name,'') not ilike 'TEST JOB%'
 and coalesce(q.special_instructions,'') not ilike '%[TEST JOB]%'
 and concat_ws(' ',q.pickup_address,q.pickup_business_name,q.delivery_address,q.delivery_business_name,q.special_instructions) not ilike '%AIRPORT%'
 and coalesce(q.internal_dispatch_notes,'') not ilike '%AIRPORT%',false);
$$;

create function public.mc_create_offer(p_quote uuid,p_contractor uuid,p_actor uuid) returns uuid
language plpgsql security invoker set search_path='' as $$
declare q public.quotes%rowtype; c public.master_contractors%rowtype; a public.master_contractor_access%rowtype; offer_id uuid;
begin
 select * into q from public.quotes where id=p_quote for update;
 if not found or not public.mc_offer_eligible(q) then raise exception 'JOB_NOT_ELIGIBLE'; end if;
 select * into c from public.master_contractors where id=p_contractor for update;
 if not found or c.status<>'active' or not(c.w9_verified and c.insurance_verified and c.agreement_verified) or c.insurance_expires is null or c.insurance_expires<(now() at time zone 'America/Denver')::date or upper(trim(q.pickup_state))<>c.state or lower(trim(q.pickup_city))<>lower(trim(c.market)) then raise exception 'CONTRACTOR_NOT_ELIGIBLE'; end if;
 select * into a from public.master_contractor_access where contractor_id=c.id for update;
 if not found or not a.enabled or a.email<>lower(trim(c.email)) then raise exception 'CONTRACTOR_ACCESS_REQUIRED'; end if;
 if not exists(select 1 from public.master_contractor_roster r join public.drivers d on d.id=r.driver_id where r.contractor_id=c.id and r.active and r.approved and d.active) then raise exception 'APPROVED_DRIVER_REQUIRED'; end if;
 update public.master_contractor_offers set status='withdrawn',updated_at=now() where quote_id=q.id and status in ('offered','accepted','driver_selected') and (expires_at<=now() or quote_fingerprint<>md5(to_jsonb(q)::text));
 insert into public.master_contractor_offers(quote_id,contractor_id,quote_fingerprint,proposed_pay,rate,expires_at,created_by)
 values(q.id,c.id,md5(to_jsonb(q)::text),round(q.approved_price*c.payout_percent/100,2),c.payout_percent,now()+interval '30 minutes',p_actor) returning id into offer_id;
 return offer_id;
end; $$;
create function public.mc_offer_list(p_session text) returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'job_number',q.job_number,'pickup_city',q.pickup_city,'delivery_city',q.delivery_city,'state',q.pickup_state,'vehicle',q.vehicle_type,'pickup_at',q.estimated_delivery_start,'delivery_by',q.estimated_delivery_end,'proposed_pay',o.proposed_pay,'status',o.status,'expires_at',o.expires_at,'driver',d.full_name) order by o.created_at desc),'[]'::jsonb)
 from public.master_contractor_access a join public.master_contractor_offers o on o.contractor_id=a.contractor_id join public.quotes q on q.id=o.quote_id left join public.drivers d on d.id=o.selected_driver_id
 where a.session_hash=p_session and public.mc_portal_snapshot(p_session) is not null and o.status in ('offered','accepted','driver_selected') and o.expires_at>now() and o.quote_fingerprint=md5(to_jsonb(q)::text) and public.mc_offer_eligible(q)
 and exists(select 1 from public.master_contractors c where c.id=o.contractor_id and c.state=upper(trim(q.pickup_state)) and lower(trim(c.market))=lower(trim(q.pickup_city)) and c.payout_percent=o.rate);
$$;
create function public.mc_offer_drivers(p_session text) returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'name',d.full_name,'vehicle',d.vehicle_type) order by d.full_name),'[]'::jsonb)
 from public.master_contractor_access a join public.master_contractor_roster r on r.contractor_id=a.contractor_id join public.drivers d on d.id=r.driver_id
 where a.session_hash=p_session and public.mc_portal_snapshot(p_session) is not null and r.active and r.approved and d.active;
$$;
create function public.mc_respond_offer(p_session text,p_offer uuid,p_action text,p_driver uuid default null) returns boolean
language plpgsql security invoker set search_path='' as $$
declare o public.master_contractor_offers%rowtype; q public.quotes%rowtype; c public.master_contractors%rowtype; a public.master_contractor_access%rowtype;
begin
 select * into o from public.master_contractor_offers where id=p_offer;
 if not found then return false; end if;
 select * into q from public.quotes where id=o.quote_id for update;
 if not found or not public.mc_offer_eligible(q) then return false; end if;
 select * into c from public.master_contractors where id=o.contractor_id for update;
 if not found then return false; end if;
 select * into a from public.master_contractor_access where contractor_id=c.id for update;
 if not found or a.session_hash is distinct from p_session or public.mc_portal_snapshot(p_session) is null then return false; end if;
 select * into o from public.master_contractor_offers where id=p_offer and contractor_id=c.id for update;
 if not found or o.expires_at<=now() or o.quote_fingerprint<>md5(to_jsonb(q)::text) or c.state<>upper(trim(q.pickup_state)) or lower(trim(c.market))<>lower(trim(q.pickup_city)) or c.payout_percent<>o.rate then return false; end if;
 if p_action='accept' and o.status='offered' then
  update public.master_contractor_offers set status='accepted',updated_at=now() where id=o.id;
 elsif p_action='decline' and o.status in ('offered','accepted','driver_selected') then
  update public.master_contractor_offers set status='declined',updated_at=now() where id=o.id;
 elsif p_action='select_driver' and o.status='accepted' and p_driver is not null then
  perform 1 from public.master_contractor_roster r join public.drivers d on d.id=r.driver_id where r.contractor_id=c.id and r.driver_id=p_driver and r.active and r.approved and d.active for update of r,d;
  if not found then return false; end if;
  update public.master_contractor_offers set status='driver_selected',selected_driver_id=p_driver,updated_at=now() where id=o.id;
 else return false;
 end if;
 return true;
end; $$;
revoke all on function public.mc_offer_eligible(public.quotes),public.mc_create_offer(uuid,uuid,uuid),public.mc_offer_list(text),public.mc_offer_drivers(text),public.mc_respond_offer(text,uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.mc_offer_eligible(public.quotes),public.mc_create_offer(uuid,uuid,uuid),public.mc_offer_list(text),public.mc_offer_drivers(text),public.mc_respond_offer(text,uuid,text,uuid) to service_role;

-- Separate contractor payment planning ledger. No direct driver pay writes.
-- Deliberately has NO payable or paid status until final fulfillment is implemented.
create table public.master_contractor_payouts (
 id uuid primary key default gen_random_uuid(),
 offer_id uuid not null unique references public.master_contractor_offers(id) on delete restrict,
 quote_id uuid not null references public.quotes(id) on delete restrict,
 contractor_id uuid not null references public.master_contractors(id) on delete restrict,
 amount numeric(12,2) not null check(amount>0),
 rate numeric(5,2) not null check(rate>0 and rate<=100),
 created_at timestamptz not null default now()
);
create index mc_payouts_contractor_idx on public.master_contractor_payouts(contractor_id,created_at desc);
alter table public.master_contractor_payouts enable row level security;
revoke all on public.master_contractor_payouts from public,anon,authenticated;
grant select,insert on public.master_contractor_payouts to service_role;

create function mg_internal.mc_record_planned_payout() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.status='driver_selected' and old.status='accepted' then
  insert into public.master_contractor_payouts(offer_id,quote_id,contractor_id,amount,rate)
  values(new.id,new.quote_id,new.contractor_id,new.proposed_pay,new.rate) on conflict(offer_id) do nothing;
 end if;
 return new;
end; $$;
revoke all on function mg_internal.mc_record_planned_payout() from public,anon,authenticated;
grant execute on function mg_internal.mc_record_planned_payout() to service_role;
create trigger mc_record_planned_payout after update of status on public.master_contractor_offers for each row execute function mg_internal.mc_record_planned_payout();

create function public.mc_planned_payout_rows(p_contractor uuid default null) returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'job_number',q.job_number,'contractor_number',c.contractor_number,'company',c.company_name,'amount',p.amount,'rate',p.rate,'created_at',p.created_at,'status',
 case when o.status='driver_selected' and o.expires_at>now() and o.quote_fingerprint=md5(to_jsonb(q)::text) and public.mc_offer_eligible(q)
 and a.enabled and a.email=lower(trim(c.email)) and c.status='active' and c.w9_verified and c.insurance_verified and c.agreement_verified and c.insurance_expires>=(now() at time zone 'America/Denver')::date
 and c.payout_percent=o.rate and c.state=upper(trim(q.pickup_state)) and lower(trim(c.market))=lower(trim(q.pickup_city))
 and exists(select 1 from public.master_contractor_roster r join public.drivers d on d.id=r.driver_id where r.contractor_id=c.id and r.driver_id=o.selected_driver_id and r.active and r.approved and d.active)
 then 'planned' else 'void' end) order by p.created_at desc),'[]'::jsonb)
 from public.master_contractor_payouts p join public.master_contractor_offers o on o.id=p.offer_id join public.quotes q on q.id=p.quote_id join public.master_contractors c on c.id=p.contractor_id left join public.master_contractor_access a on a.contractor_id=c.id
 where p_contractor is null or p.contractor_id=p_contractor;
$$;

create function public.mc_my_planned_payouts(p_session text) returns jsonb language sql stable security invoker set search_path='' as $$
 select public.mc_planned_payout_rows(a.contractor_id)
 from public.master_contractor_access a where a.session_hash=p_session and public.mc_portal_snapshot(p_session) is not null;
$$;
revoke all on function public.mc_planned_payout_rows(uuid),public.mc_my_planned_payouts(text) from public,anon,authenticated;
grant execute on function public.mc_planned_payout_rows(uuid),public.mc_my_planned_payouts(text) to service_role;
commit;
