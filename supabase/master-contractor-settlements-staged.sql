begin;
create table public.mc_settlements (
 id uuid primary key default gen_random_uuid(),
 contractor_id uuid not null references public.master_contractors(id) on delete restrict,
 week_start date not null,
 company_snapshot text not null,
 number_snapshot bigint not null,
 approved_by uuid not null,
 approved_at timestamptz not null default now(),
 paid_at timestamptz,
 recorded_by uuid,
 payment_method text check(payment_method in ('ach','check','other')),
 payment_reference text,
 check(extract(isodow from week_start)=1),
 check((paid_at is null and recorded_by is null and payment_method is null and payment_reference is null) or (paid_at is not null and recorded_by is not null and payment_method is not null and char_length(trim(payment_reference)) between 1 and 160))
);
create unique index mc_unique_payment_reference on public.mc_settlements(lower(trim(payment_reference))) where payment_reference is not null;
create table public.mc_settlement_items (
 payout_id uuid primary key references public.master_contractor_payouts(id) on delete restrict,
 settlement_id uuid not null references public.mc_settlements(id) on delete restrict,
 quote_id uuid not null unique references public.quotes(id) on delete restrict,
 job_number text,
 completed_at timestamptz not null,
 customer_charge numeric(12,2) not null check(customer_charge>=0),
 amount numeric(12,2) not null check(amount>0),
 rate numeric(5,2) not null
);
create index mc_settlement_items_batch_idx on public.mc_settlement_items(settlement_id);
alter table public.mc_settlements enable row level security;
alter table public.mc_settlement_items enable row level security;
revoke all on public.mc_settlements,public.mc_settlement_items from public,anon,authenticated;
grant select,insert,update on public.mc_settlements to service_role;
grant select,insert on public.mc_settlement_items to service_role;

-- Recheck actual delivery, original funding and unresolved refund state, not browser totals.
create function public.mc_settlement_eligible(p_id uuid) returns boolean
language sql stable security invoker set search_path='' as $$
 select coalesce((select o.status='dispatched' and q.master_contractor_offer_id=o.id
 and q.assigned_driver_id=o.selected_driver_id and q.driver_pay=0 and q.status='delivered'
 and q.driver_workflow_status='delivered' and q.driver_acceptance_status='accepted'
 and q.completed_at is not null and q.picked_up_at is not null
 and nullif(trim(coalesce(q.pod_recipient_name,q.delivery_recipient_name,'')),'') is not null
 and q.payment_status='paid' and q.test_archived_at is null
 and c.status='active' and c.w9_verified and c.agreement_verified and c.insurance_verified
 and c.insurance_expires >= (now() at time zone 'America/Denver')::date
 and not exists(select 1 from public.mc_refund_attempts x where x.quote_id=q.id and x.state='unresolved')
 and p.amount=o.proposed_pay and p.rate=o.rate
 from public.master_contractor_payouts p join public.master_contractor_offers o on o.id=p.offer_id
 join public.quotes q on q.id=p.quote_id join public.master_contractors c on c.id=p.contractor_id where p.id=p_id),false);
$$;

create function public.mc_approve_settlement(p_contractor uuid,p_week date,p_ids uuid[],p_actor uuid) returns uuid
language plpgsql security invoker set search_path='' as $$
declare s uuid; c public.master_contractors%rowtype; n integer; pid uuid;
begin
 if p_week is null or extract(isodow from p_week)<>1 or p_week>(now() at time zone 'America/Denver')::date or coalesce(cardinality(p_ids),0) not between 1 and 200 or p_actor is null then raise exception 'Invalid settlement selection';end if;
 -- Lock quotes in consistent order before checking refund or assignment state.
 perform 1 from public.quotes q join public.master_contractor_payouts p on p.quote_id=q.id where p.id=any(p_ids) order by q.id for update of q;
 select * into c from public.master_contractors where id=p_contractor for update;
 if not found then raise exception 'Unknown contractor';end if;
 perform 1 from public.master_contractor_payouts p where p.id=any(p_ids) order by p.id for update of p;
 select count(*) into n from public.master_contractor_payouts p join public.quotes q on q.id=p.quote_id
 where p.id=any(p_ids) and p.contractor_id=c.id and (q.completed_at at time zone 'America/Denver')::date between p_week and p_week+6
 and public.mc_settlement_eligible(p.id) and not exists(select 1 from public.mc_settlement_items i where i.payout_id=p.id or i.quote_id=p.quote_id);
 if n<>cardinality(p_ids) then raise exception 'One or more deliveries changed, are ineligible, or already settled';end if;
 insert into public.mc_settlements(contractor_id,week_start,company_snapshot,number_snapshot,approved_by)
 values(c.id,p_week,c.company_name,c.contractor_number,p_actor) returning id into s;
 insert into public.mc_settlement_items(payout_id,settlement_id,quote_id,job_number,completed_at,customer_charge,amount,rate)
 select p.id,s,q.id,q.job_number,q.completed_at,coalesce(q.customer_charge,q.approved_price),p.amount,p.rate from public.master_contractor_payouts p join public.quotes q on q.id=p.quote_id where p.id=any(p_ids);
 return s;
end; $$;

-- Record only a payment made outside this application. This never initiates a transfer.
create function public.mc_record_settlement_paid(p_settlement uuid,p_actor uuid,p_method text,p_reference text) returns boolean
language plpgsql security invoker set search_path='' as $$
declare s public.mc_settlements%rowtype;
begin
 if p_actor is null or p_method not in ('ach','check','other') or p_reference is null or char_length(trim(p_reference)) not between 1 and 160 then return false;end if;
 perform 1 from public.quotes q join public.mc_settlement_items i on i.quote_id=q.id where i.settlement_id=p_settlement order by q.id for update of q;
 select * into s from public.mc_settlements where id=p_settlement for update;
 if not found or s.paid_at is not null then return false;end if;
 perform 1 from public.master_contractors where id=s.contractor_id for update;
 if not exists(select 1 from public.mc_settlement_items where settlement_id=s.id) or exists(select 1 from public.mc_settlement_items i where i.settlement_id=s.id and not public.mc_settlement_eligible(i.payout_id)) then return false;end if;
 update public.mc_settlements set paid_at=now(),recorded_by=p_actor,payment_method=p_method,payment_reference=trim(p_reference) where id=s.id;
 return true;
end; $$;

create function public.mc_settlement_dashboard(p_contractor uuid,p_week date) returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object(
 'contractors',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'number',c.contractor_number,'company',c.company_name) order by c.contractor_number) from public.master_contractors c where p_contractor is null or c.id=p_contractor),'[]'::jsonb),
 'deliveries',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'contractor_id',p.contractor_id,'job_number',q.job_number,'completed_at',q.completed_at,'amount',p.amount,'rate',p.rate,'customer_charge',coalesce(q.customer_charge,q.approved_price),'status',case when public.mc_settlement_eligible(p.id) then 'pending' else 'hold' end) order by q.completed_at,q.id)
 from public.master_contractor_payouts p join public.quotes q on q.id=p.quote_id join public.master_contractor_offers o on o.id=p.offer_id
 where (p_contractor is null or p.contractor_id=p_contractor) and o.status='dispatched' and q.master_contractor_offer_id=o.id and q.completed_at is not null
 and (q.completed_at at time zone 'America/Denver')::date between p_week and p_week+6 and not exists(select 1 from public.mc_settlement_items i where i.payout_id=p.id or i.quote_id=p.quote_id)),'[]'::jsonb),
 'settlements',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'contractor_id',s.contractor_id,'company',s.company_snapshot,'number',s.number_snapshot,'week_start',s.week_start,'approved_at',s.approved_at,'paid_at',s.paid_at,'payment_method',s.payment_method,'payment_reference',s.payment_reference,
 'status',case when s.paid_at is not null then 'paid' when exists(select 1 from public.mc_settlement_items i where i.settlement_id=s.id and not public.mc_settlement_eligible(i.payout_id)) then 'hold' else 'approved' end,
 'review_required',exists(select 1 from public.mc_settlement_items i where i.settlement_id=s.id and not public.mc_settlement_eligible(i.payout_id)),
 'items',(select jsonb_agg(jsonb_build_object('job_number',i.job_number,'completed_at',i.completed_at,'amount',i.amount,'rate',i.rate,'customer_charge',i.customer_charge) order by i.completed_at,i.quote_id) from public.mc_settlement_items i where i.settlement_id=s.id))
 order by s.approved_at desc) from public.mc_settlements s where (p_contractor is null or s.contractor_id=p_contractor) and s.week_start=p_week),'[]'::jsonb));
$$;

-- Contractor session is resolved server-side. Hide MG Express customer prices and payment reference.
create function public.mc_my_settlements(p_session text,p_week date) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare cid uuid; d jsonb;
begin
 if public.mc_portal_snapshot(p_session) is null then return null;end if;
 select contractor_id into cid from public.master_contractor_access where session_hash=p_session and enabled and session_expires>now();
 if cid is null then return null;end if;
 d:=public.mc_settlement_dashboard(cid,p_week);
 return jsonb_build_object('deliveries',coalesce((select jsonb_agg(x-'customer_charge'-'contractor_id') from jsonb_array_elements(d->'deliveries') x),'[]'::jsonb),
 'settlements',coalesce((select jsonb_agg((x-'payment_reference'-'contractor_id'-'items')||jsonb_build_object('items',coalesce((select jsonb_agg(y-'customer_charge') from jsonb_array_elements(x->'items') y),'[]'::jsonb))) from jsonb_array_elements(d->'settlements') x),'[]'::jsonb));
end; $$;

-- Approved or recorded-paid costs only; withheld amounts remain unknown in finance.
create function public.mc_finance_costs(p_ids uuid[]) returns jsonb
language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('quote_id',i.quote_id,'amount',i.amount)), '[]'::jsonb)
 from public.mc_settlement_items i join public.mc_settlements s on s.id=i.settlement_id
 where i.quote_id=any(p_ids) and (s.paid_at is not null or not exists(select 1 from public.mc_settlement_items j where j.settlement_id=s.id and not public.mc_settlement_eligible(j.payout_id)));
$$;
revoke all on function public.mc_settlement_eligible(uuid),public.mc_approve_settlement(uuid,date,uuid[],uuid),public.mc_record_settlement_paid(uuid,uuid,text,text),public.mc_settlement_dashboard(uuid,date),public.mc_my_settlements(text,date),public.mc_finance_costs(uuid[]) from public,anon,authenticated;
grant execute on function public.mc_settlement_eligible(uuid),public.mc_approve_settlement(uuid,date,uuid[],uuid),public.mc_record_settlement_paid(uuid,uuid,text,text),public.mc_settlement_dashboard(uuid,date),public.mc_my_settlements(text,date),public.mc_finance_costs(uuid[]) to service_role;
commit;
