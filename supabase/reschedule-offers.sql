
create table if not exists public.delivery_reschedule_offers (
 id uuid primary key default gen_random_uuid(),
 quote_id uuid not null references public.quotes(id) on delete restrict,
 token_hash text not null unique check(length(token_hash)=64),
 state text not null default 'pending' check(state in ('pending','accepted','declined','withdrawn','confirmed','review')),
 pickup_date date not null, pickup_time time not null, deliver_by time not null,
 expires_at timestamptz not null, amount_cents integer not null check(amount_cents between 1 and 10000000),
 reason text not null, message text not null, recipient_email text not null,
 previous_status text, previous_payment_status text,
 created_by uuid not null, created_at timestamptz not null default now(),
 accepted_at timestamptz, confirmed_at timestamptz, sent_at timestamptz,
 stripe_session_id text, review_reason text,
 check(deliver_by>pickup_time)
);
alter table public.delivery_reschedule_offers enable row level security;
revoke all on public.delivery_reschedule_offers from public,anon,authenticated;
grant select,insert,update on public.delivery_reschedule_offers to service_role;
create unique index if not exists mg_one_active_reschedule on public.delivery_reschedule_offers(quote_id) where state in ('pending','accepted','review');
create or replace function mg_internal.guard_reschedule_quote() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if old.status='awaiting_reschedule' and not (current_user in ('service_role','postgres') and coalesce(current_setting('mg.reschedule_write',true),'')='yes') then
  if tg_op='DELETE' then raise exception 'Withdraw the reschedule offer before deleting this job.'; end if;
  if (to_jsonb(new)-array['internal_dispatch_notes','internal_notes','exception_notes','exception_type','exception_reported_at']) is distinct from (to_jsonb(old)-array['internal_dispatch_notes','internal_notes','exception_notes','exception_type','exception_reported_at']) then
   raise exception 'This job has a reschedule offer. Manage the offer before editing or dispatching it.';
  end if;
 end if;
 if tg_op='DELETE' then return old; end if; return new;
end; $$;
drop trigger if exists mg_guard_reschedule_quote on public.quotes;
create trigger mg_guard_reschedule_quote before update or delete on public.quotes for each row execute function mg_internal.guard_reschedule_quote();
revoke execute on function mg_internal.guard_reschedule_quote() from public,anon,authenticated;
create or replace function public.mg_reschedule_action(p_action text,p_quote uuid,p_offer uuid,p_data jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare q public.quotes; o public.delivery_reschedule_offers; pickup_at timestamptz; cutoff timestamptz; now_at timestamptz:=clock_timestamp(); cents integer; notes text;
begin
 select * into q from public.quotes where id=p_quote for update;
 if not found then raise exception 'Job not found'; end if;
 if p_action<>'create' and p_offer is null then raise exception 'Offer required'; end if;
 if p_offer is not null then select * into o from public.delivery_reschedule_offers where id=p_offer and quote_id=p_quote for update; if not found then raise exception 'Offer not found'; end if; end if;
 perform set_config('mg.reschedule_write','yes',true);
 if p_action='create' then
  if lower(coalesce(q.status,'')) not in ('new','pending','pending_approval','approved','waiting_payment','awaiting_payment','unpaid','review','awaiting_reschedule','quoted','quote') or lower(coalesce(q.payment_status,'')) not in ('','pending','unpaid','waiting_payment','awaiting_payment') or q.assigned_driver_id is not null or q.picked_up_at is not null or q.completed_at is not null or q.customer_account_id is not null or q.customer_name like 'TEST JOB%' or coalesce(q.internal_dispatch_notes,'') like '%[TEST JOB]%' or q.return_required is true or lower(coalesce(q.job_category,''))='legal' or exists(select 1 from public.delivery_stops where quote_id=q.id) then raise exception 'Only unpaid, unassigned single-stop delivery jobs are eligible'; end if;
  if exists(select 1 from public.mg_stripe_transactions where quote_id=q.id and transaction_type='charge' and transaction_status='succeeded') or exists(select 1 from public.payments where quote_id=q.id and lower(coalesce(payment_status,'')) in ('paid','succeeded','completed')) then raise exception 'A recorded payment exists; review it before rescheduling'; end if;
  if exists(select 1 from public.delivery_reschedule_offers where quote_id=q.id and state in ('pending','accepted','review')) then raise exception 'Manage the existing offer first'; end if;
  pickup_at:=((p_data->>'pickup_date')::date+(p_data->>'pickup_time')::time) at time zone 'America/Denver';
  cutoff:=(p_data->>'expires_at')::timestamptz;
  if pickup_at<=now_at or cutoff>pickup_at-interval '30 minutes' or cutoff>now_at+interval '24 hours' or cutoff<now_at+interval '35 minutes' or (p_data->>'deliver_by')::time<=(p_data->>'pickup_time')::time then raise exception 'Choose an expiration within 24 hours, at least 35 minutes from now and 30 minutes before pickup'; end if;
  cents:=(p_data->>'amount_cents')::integer;
  insert into public.delivery_reschedule_offers(quote_id,token_hash,pickup_date,pickup_time,deliver_by,expires_at,amount_cents,reason,message,recipient_email,created_by,previous_status,previous_payment_status)
  values(q.id,p_data->>'token_hash',(p_data->>'pickup_date')::date,(p_data->>'pickup_time')::time,(p_data->>'deliver_by')::time,cutoff,cents,p_data->>'reason',p_data->>'message',p_data->>'recipient_email',(p_data->>'actor')::uuid,q.status,q.payment_status) returning * into o;
  update public.quotes set status='awaiting_reschedule' where id=q.id;
 elsif p_action='accept' then
  if q.status is distinct from 'awaiting_reschedule' or o.state not in ('pending','accepted') or o.expires_at<now_at+interval '31 minutes' then raise exception 'Offer expired or unavailable'; end if;
  update public.delivery_reschedule_offers set state='accepted',accepted_at=coalesce(accepted_at,now_at) where id=o.id returning * into o;
 elsif p_action='session' then
  if o.state not in ('accepted','confirmed') or (o.stripe_session_id is not null and o.stripe_session_id<>p_data->>'session_id') then raise exception 'Checkout no longer available'; end if;
  update public.delivery_reschedule_offers set stripe_session_id=p_data->>'session_id' where id=o.id returning * into o;
 elsif p_action='decline' then
  if q.status is distinct from 'awaiting_reschedule' or o.state<>'pending' or o.expires_at<=now_at then raise exception 'Offer no longer available to decline'; end if;
  update public.delivery_reschedule_offers set state='declined' where id=o.id returning * into o;
 elsif p_action='withdraw' then
  if q.status is distinct from 'awaiting_reschedule' or o.state not in ('pending','accepted','declined') or (o.state='accepted' and o.expires_at>now_at) then raise exception 'Active checkout or payment review prevents withdrawal'; end if;
  update public.delivery_reschedule_offers set state='withdrawn' where id=o.id returning * into o;
  update public.quotes set status='pending' where id=q.id;
 elsif p_action='review' then
  if o.state in ('pending','accepted','declined') and q.status='awaiting_reschedule' and not exists(select 1 from public.delivery_reschedule_offers where quote_id=q.id and id<>o.id and state in ('pending','accepted','review')) then
   update public.delivery_reschedule_offers set state='review',review_reason=left(p_data->>'reason',500) where id=o.id returning * into o;
  else
   update public.delivery_reschedule_offers set review_reason=left(p_data->>'reason',500) where id=o.id returning * into o;
   update public.quotes set internal_dispatch_notes=concat_ws(E'\n',nullif(internal_dispatch_notes,''),'[RESCHEDULE PAYMENT REVIEW] Verify payment for prior offer '||o.id::text) where id=q.id and position('[RESCHEDULE PAYMENT REVIEW] Verify payment for prior offer '||o.id::text in coalesce(internal_dispatch_notes,''))=0;
  end if;
 elsif p_action='confirm' then
  if o.state='confirmed' and o.stripe_session_id=p_data->>'session_id' then return jsonb_build_object('offer',to_jsonb(o),'already_confirmed',true); end if;
  if q.status is distinct from 'awaiting_reschedule' or o.state<>'accepted' or (o.stripe_session_id is not null and o.stripe_session_id<>p_data->>'session_id') or (p_data->>'amount_cents')::integer<>o.amount_cents or nullif(p_data->>'session_id','') is null or (p_data->>'paid_at')::timestamptz is null or (p_data->>'paid_at')::timestamptz>o.expires_at or ((o.pickup_date+o.pickup_time) at time zone 'America/Denver')<=now_at or lower(coalesce(q.payment_status,'')) not in ('','pending','unpaid','waiting_payment','awaiting_payment') then raise exception 'Offer payment requires dispatch review'; end if;
  notes:=regexp_replace(coalesce(q.special_instructions,''),'(?im)^(Preferred pickup time|Pickup time|Preferred delivery time|Delivery time|Deliver by time|Deliver by|Requested pickup date|Preferred date|Requested pickup time):[^\n]*(\n|$)','','g');
  notes:=concat_ws(E'\n',nullif(btrim(notes),''),'Requested pickup date: '||o.pickup_date::text,'Preferred pickup time: '||to_char(o.pickup_time,'HH12:MI AM'),'Deliver by time: '||to_char(o.deliver_by,'HH12:MI AM'));
  update public.delivery_reschedule_offers set state='confirmed',confirmed_at=now_at,stripe_session_id=p_data->>'session_id' where id=o.id returning * into o;
  update public.quotes set scheduled_date=o.pickup_date,requested_pickup_time=o.pickup_time,estimated_delivery_time=o.deliver_by,estimated_delivery_start=(o.pickup_date+o.pickup_time) at time zone 'America/Denver',estimated_delivery_end=(o.pickup_date+o.deliver_by) at time zone 'America/Denver',special_instructions=notes,approved_price=o.amount_cents/100.0,customer_charge=o.amount_cents/100.0,payment_status='paid',status='ready_to_dispatch' where id=q.id;
 else raise exception 'Unsupported action'; end if;
 return jsonb_build_object('offer',to_jsonb(o),'already_confirmed',false);
end; $$;
revoke all on function public.mg_reschedule_action(text,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.mg_reschedule_action(text,uuid,uuid,jsonb) to service_role;

-- Prevent the independent multi-stop editor from partially changing a held quote.
create or replace function mg_internal.guard_reschedule_stops() returns trigger language plpgsql security invoker set search_path='' as $$
declare qid uuid; qstatus text;
begin
 qid:=case when tg_op='DELETE' then old.quote_id else new.quote_id end;
 select status into qstatus from public.quotes where id=qid for update;
 if qstatus='awaiting_reschedule' then raise exception 'Withdraw the reschedule offer before editing the route'; end if;
 if tg_op='DELETE' then return old; end if; return new;
end; $$;
drop trigger if exists mg_guard_reschedule_stops on public.delivery_stops;
create trigger mg_guard_reschedule_stops before insert or update or delete on public.delivery_stops for each row execute function mg_internal.guard_reschedule_stops();
revoke execute on function mg_internal.guard_reschedule_stops() from public,anon,authenticated;
