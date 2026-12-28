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

-- Validate any active offer as well as the actual assignment when a route changes.
create function mg_internal.market_check_open_offers(p_quote_id uuid,p_pickup_state text,p_delivery_state text)
returns void language plpgsql security definer set search_path=pg_catalog as $$
declare o record;
begin
 for o in select contractor_id,selected_driver_id from public.master_contractor_offers
  where quote_id=p_quote_id and status in ('offered','accepted','driver_selected','dispatched')
 loop
  perform mg_internal.market_assignment_check(p_quote_id,p_pickup_state,p_delivery_state,o.selected_driver_id,o.contractor_id);
 end loop;
end;
$$;
revoke all on function mg_internal.market_check_open_offers(uuid,text,text) from public,anon,authenticated,service_role;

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
 if TG_OP='UPDATE' then
  if new.pickup_state is distinct from old.pickup_state or new.delivery_state is distinct from old.delivery_state then
   perform mg_internal.market_check_open_offers(new.id,new.pickup_state,new.delivery_state);
  end if;
 end if;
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
 -- Terminal transitions must not prevent releasing or withdrawing legacy jobs.
 -- Never allow an identity change to masquerade as a terminal transition.
 if TG_OP='UPDATE' then
  if new.contractor_id is distinct from old.contractor_id or new.quote_id is distinct from old.quote_id then
   raise exception 'Offer identity cannot be changed' using errcode='23514';
  end if;
  if new.status in ('released','withdrawn','declined') then
   if new.selected_driver_id is distinct from old.selected_driver_id then
    raise exception 'Terminal offer cannot change driver' using errcode='23514';
   end if;
   return new;
  end if;
  if new.selected_driver_id is not distinct from old.selected_driver_id and new.status is not distinct from old.status then return new; end if;
 elsif new.status in ('released','withdrawn','declined') then
  raise exception 'Cannot create a terminal offer' using errcode='23514';
 end if;
 -- Serialize assignment and route checks on the parent. Lock contention may
 -- require transaction retry; do not bypass the guard on a deadlock.
 select * into q from public.quotes where id=new.quote_id for update;
 if not found then raise exception 'Delivery not found' using errcode='23514'; end if;
 perform mg_internal.market_assignment_check(q.id,q.pickup_state,q.delivery_state,new.selected_driver_id,new.contractor_id);
 return new;
end;
$$;
revoke all on function mg_internal.guard_offer_market_assignment() from public,anon,authenticated,service_role;
create trigger mg_market_offer_guard before insert or update of contractor_id,quote_id,selected_driver_id,status
on public.master_contractor_offers for each row execute function mg_internal.guard_offer_market_assignment();
-- AFTER sees the newly inserted/updated stop rather than its previous state.
-- Stop deletions and workflow-only updates remain possible.
create function mg_internal.guard_stop_market_assignment()
returns trigger language plpgsql security definer set search_path=pg_catalog as $$
declare q public.quotes%rowtype; contractor uuid;
begin
 if TG_OP='UPDATE' then
  if new.quote_id is not distinct from old.quote_id and new.state is not distinct from old.state then return new; end if;
 end if;
 select * into q from public.quotes where id=new.quote_id for update;
 if not found then raise exception 'Delivery not found' using errcode='23514'; end if;
 if q.master_contractor_offer_id is not null then
  select contractor_id into contractor from public.master_contractor_offers where id=q.master_contractor_offer_id and quote_id=q.id;
  if not found then raise exception 'Invalid contractor offer' using errcode='23514'; end if;
 end if;
 perform mg_internal.market_assignment_check(q.id,q.pickup_state,q.delivery_state,q.assigned_driver_id,contractor);
 perform mg_internal.market_check_open_offers(q.id,q.pickup_state,q.delivery_state);
 return new;
end;
$$;
revoke all on function mg_internal.guard_stop_market_assignment() from public,anon,authenticated,service_role;
create trigger mg_market_stop_guard after insert or update of quote_id,state on public.delivery_stops
for each row execute function mg_internal.guard_stop_market_assignment();
commit;
