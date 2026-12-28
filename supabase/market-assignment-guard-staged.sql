-- Staged only. Preserve existing Denver assignments while preventing new
-- assignments in planning markets and explicit cross-market assignments.
-- No new public RPCs; the private functions are invoked only by triggers.
begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

create function mg_internal.market_assignment_check(p_quote_id uuid,p_pickup_state text,p_delivery_state text,p_driver_id uuid,p_contractor_id uuid)
returns void language plpgsql security definer set search_path=pg_catalog as $$
declare qmarket text; dmarket text; cmarket text; m public.mg_markets%rowtype;
begin
 if p_driver_id is null and p_contractor_id is null then return; end if;
 select market_id into qmarket from public.mg_quote_markets where quote_id=p_quote_id;
 -- Compatibility for newly created Colorado jobs and legacy Colorado jobs
 -- not yet linked by the market ingestion flow. Never infer Arizona.
 if qmarket is null and upper(trim(coalesce(p_pickup_state,'')))='CO'
 and upper(trim(coalesce(p_delivery_state,'')))='CO' then qmarket:='denver-co'; end if;
 if qmarket is null then raise exception 'Verify the delivery market before assignment' using errcode='23514'; end if;
 select * into m from public.mg_markets where id=qmarket;
 if not found or m.status<>'active' or not m.dispatch_enabled then
  raise exception 'Market is not enabled for dispatch' using errcode='23514';
 end if;
 if upper(trim(coalesce(p_pickup_state,'')))<>m.state or upper(trim(coalesce(p_delivery_state,'')))<>m.state
 or exists(select 1 from public.delivery_stops s where s.quote_id=p_quote_id and upper(trim(coalesce(s.state,'')))<>m.state) then
  raise exception 'Delivery route does not match its assigned market' using errcode='23514';
 end if;
 if p_driver_id is not null then
  select market_id into dmarket from public.mg_driver_markets where driver_id=p_driver_id;
  -- Temporary compatibility for existing Denver accounts; do not authorize
  -- missing memberships in new markets. Explicit mismatches always fail.
  if (dmarket is null and qmarket<>'denver-co') or (dmarket is not null and dmarket<>qmarket) then
   raise exception 'Driver market does not match delivery market' using errcode='23514';
  end if;
 end if;
 if p_contractor_id is not null then
  if not m.contractor_assignment_enabled then raise exception 'Contractor assignment is disabled for this market' using errcode='23514'; end if;
  select market_id into cmarket from public.mg_contractor_markets where contractor_id=p_contractor_id;
  if cmarket is null and qmarket='denver-co' and exists(select 1 from public.master_contractors c where c.id=p_contractor_id and upper(trim(c.state))='CO' and lower(trim(c.market))='denver') then cmarket:='denver-co'; end if;
  if cmarket is distinct from qmarket then raise exception 'Contractor market does not match delivery market' using errcode='23514'; end if;
 end if;
end;
$$;
revoke all on function mg_internal.market_assignment_check(uuid,text,text,uuid,uuid) from public,anon,authenticated,service_role;

create function mg_internal.guard_quote_market_assignment()
returns trigger language plpgsql security definer set search_path=pg_catalog as $$
declare contractor uuid;
begin
 if TG_OP='UPDATE' then
  if new.assigned_driver_id is not distinct from old.assigned_driver_id
   and new.master_contractor_offer_id is not distinct from old.master_contractor_offer_id
   and new.pickup_state is not distinct from old.pickup_state
   and new.delivery_state is not distinct from old.delivery_state then return new; end if;
 end if;
 if new.master_contractor_offer_id is not null then
  select contractor_id into contractor from public.master_contractor_offers where id=new.master_contractor_offer_id and quote_id=new.id;
  if not found then raise exception 'Invalid contractor offer' using errcode='23514'; end if;
 end if;
 perform mg_internal.market_assignment_check(new.id,new.pickup_state,new.delivery_state,new.assigned_driver_id,contractor);
 return new;
end;
$$;
revoke all on function mg_internal.guard_quote_market_assignment() from public,anon,authenticated,service_role;
create trigger mg_market_assignment_guard before insert or update of assigned_driver_id,master_contractor_offer_id,pickup_state,delivery_state
on public.quotes for each row execute function mg_internal.guard_quote_market_assignment();

create function mg_internal.guard_offer_market_assignment()
returns trigger language plpgsql security definer set search_path=pg_catalog as $$
declare q public.quotes%rowtype;
begin
 -- Releases and cancellations must remain possible.
 if lower(coalesce(new.status,'')) in ('released','cancelled','canceled','declined','expired','rejected','void') then return new; end if;
 if TG_OP='UPDATE' then
  if new.contractor_id is not distinct from old.contractor_id and new.quote_id is not distinct from old.quote_id
   and new.selected_driver_id is not distinct from old.selected_driver_id and new.status is not distinct from old.status then return new; end if;
 end if;
 select * into q from public.quotes where id=new.quote_id;
 if not found then raise exception 'Delivery not found' using errcode='23514'; end if;
 perform mg_internal.market_assignment_check(q.id,q.pickup_state,q.delivery_state,new.selected_driver_id,new.contractor_id);
 return new;
end;
$$;
revoke all on function mg_internal.guard_offer_market_assignment() from public,anon,authenticated,service_role;
create trigger mg_market_offer_guard before insert or update of contractor_id,quote_id,selected_driver_id,status
on public.master_contractor_offers for each row execute function mg_internal.guard_offer_market_assignment();
commit;
