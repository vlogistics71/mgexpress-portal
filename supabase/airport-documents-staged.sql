-- STAGED ONLY: review and test on a non-production database before applying.
-- Private airport paperwork; no anonymous or authenticated direct table access.
begin;
create table public.airport_pickups (
  quote_id uuid primary key references public.quotes(id) on delete restrict,
  origin text not null default 'unknown' check (origin in ('domestic','international','unknown','other')),
  token_hash text unique check (token_hash is null or token_hash ~ '^[a-f0-9]{64}$'),
  token_expires_at timestamptz,
  requested_kinds text[] not null default array['awb','release','customs','charges','other']::text[],
  verified_at timestamptz,
  verified_by uuid,
  verification jsonb,
  created_at timestamptz not null default now(),
  check (requested_kinds <@ array['awb','release','customs','charges','other']::text[])
);
create table public.airport_documents (
  id uuid primary key default gen_random_uuid(),
  quote_id uuid not null references public.airport_pickups(quote_id) on delete restrict,
  kind text not null check (kind in ('awb','release','customs','charges','other')),
  storage_path text not null unique,
  mime text not null check (mime in ('application/pdf','image/jpeg','image/png')),
  size_bytes integer not null check (size_bytes between 1 and 2097152),
  state text not null default 'pending' check (state in ('pending','ready')),
  driver_visible boolean not null default false,
  created_at timestamptz not null default now(),
  unique(quote_id,kind)
);
alter table public.airport_pickups enable row level security;
alter table public.airport_documents enable row level security;
revoke all on public.airport_pickups,public.airport_documents from public,anon,authenticated;
grant select,insert,update,delete on public.airport_pickups,public.airport_documents to service_role;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('airport-private-documents','airport-private-documents',false,2097152,array['application/pdf','image/jpeg','image/png']);
-- No client storage policy for this bucket: API mediates all access.
create function public.airport_reserve_document(p_hash text,p_kind text,p_mime text,p_size integer,p_id uuid)
returns table(quote_id uuid,storage_path text) language plpgsql security invoker set search_path='' as $$
declare a public.airport_pickups%rowtype; path text;
begin
 select * into a from public.airport_pickups where token_hash=p_hash for update;
 if not found or a.token_expires_at is null or a.token_expires_at<=now() or a.verified_at is not null then raise exception 'Upload link expired or invalid'; end if;
 if not p_kind=any(a.requested_kinds) then raise exception 'Document type not requested'; end if;
 if exists(select 1 from public.quotes q where q.id=a.quote_id and lower(coalesce(q.status,'')) in ('cancelled','canceled','completed','delivered','closed')) then raise exception 'Job is closed'; end if;
 path:=a.quote_id::text||'/'||p_id::text;
 insert into public.airport_documents(id,quote_id,kind,storage_path,mime,size_bytes) values(p_id,a.quote_id,p_kind,path,p_mime,p_size);
 return query select a.quote_id,path;
end; $$;
revoke all on function public.airport_reserve_document(text,text,text,integer,uuid) from public,anon,authenticated;
grant execute on function public.airport_reserve_document(text,text,text,integer,uuid) to service_role;

-- Register new airport requests using the intake marker, even before staff opens the job.
-- A registered airport job cannot be released by removing its original notes.
create function mg_internal.register_airport_pickup() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if position('AIRPORT PICKUP — DISPATCH VERIFICATION REQUIRED' in coalesce(new.special_instructions,''))>0 then
   insert into public.airport_pickups(quote_id,origin) values(new.id,case
      when new.special_instructions like '%Shipment origin: International import%' then 'international'
      when new.special_instructions like '%Shipment origin: Domestic (U.S.)%' then 'domestic'
      when new.special_instructions like '%Shipment origin:%' then 'unknown' else 'other' end)
   on conflict (quote_id) do nothing;
 end if;
 return new;
end; $$;
revoke all on function mg_internal.register_airport_pickup() from public,anon,authenticated;
create trigger mg_register_airport_pickup after insert or update of special_instructions on public.quotes for each row execute function mg_internal.register_airport_pickup();

create function mg_internal.guard_airport_dispatch() returns trigger language plpgsql security definer set search_path='' as $$
declare a public.airport_pickups%rowtype; guarded boolean; release_attempt boolean;
begin
 select * into a from public.airport_pickups where quote_id=new.id;
 guarded:=found or position('AIRPORT PICKUP — DISPATCH VERIFICATION REQUIRED' in coalesce(new.special_instructions,''))>0;
 if not guarded then return new; end if;
 if tg_op='INSERT' then release_attempt:=new.assigned_driver_id is not null or lower(coalesce(new.status,'')) in ('assigned','in_progress','en_route','picked_up','delivered','completed','closed');
 else
  release_attempt:=(new.assigned_driver_id is not null and new.assigned_driver_id is distinct from old.assigned_driver_id)
     or (new.status is distinct from old.status and lower(coalesce(new.status,'')) in ('assigned','in_progress','en_route','picked_up','delivered','completed','closed'));
  if row(new.pickup_address,new.pickup_city,new.pickup_state,new.pickup_zip) is distinct from row(old.pickup_address,old.pickup_city,old.pickup_state,old.pickup_zip) then
   if new.assigned_driver_id is not null then raise exception 'Unassign driver before changing a verified airport facility'; end if;
   update public.airport_pickups set verified_at=null,verified_by=null,verification=null,token_hash=null,token_expires_at=null where quote_id=new.id;
   a.verified_at:=null;
  end if;
 end if;
 if tg_op='UPDATE' and new.status is distinct from old.status and lower(coalesce(new.status,'')) in ('cancelled','canceled','completed','delivered','closed') then
  update public.airport_pickups set token_hash=null,token_expires_at=null where quote_id=new.id;
 end if;
 if release_attempt and a.verified_at is null then raise exception 'Airport pickup release must be verified by dispatch before assigning or dispatching a driver'; end if;
 return new;
end; $$;
revoke all on function mg_internal.guard_airport_dispatch() from public,anon,authenticated;
create trigger mg_guard_airport_dispatch before insert or update on public.quotes for each row execute function mg_internal.guard_airport_dispatch();

-- Checklist verification and token revocation are atomic with document reservation.
create function public.airport_verify_pickup(p_quote uuid,p_actor uuid,p_checklist jsonb,p_note text,p_share uuid[])
returns void language plpgsql security invoker set search_path='' as $$
declare a public.airport_pickups%rowtype; k text;
begin
 perform 1 from public.quotes where id=p_quote and assigned_driver_id is null and lower(coalesce(status,'')) not in ('cancelled','canceled','completed','delivered','closed') for update;
 if not found then raise exception 'Job is closed or assigned'; end if;
 select * into a from public.airport_pickups where quote_id=p_quote for update;
 if not found then raise exception 'Airport pickup not registered'; end if;
 if exists(select 1 from public.airport_documents where quote_id=p_quote and state<>'ready') then raise exception 'An upload is incomplete'; end if;
 foreach k in array array['facility','ready','authorization','driver_documents'] loop
  if p_checklist->k is distinct from 'true'::jsonb then raise exception 'Complete all required checks'; end if;
 end loop;
 if a.origin in ('international','unknown') then
  foreach k in array array['awb','release','customs','charges'] loop
   if p_checklist->k is distinct from 'true'::jsonb then raise exception 'Confirm all applicable import requirements'; end if;
  end loop;
 end if;
 if length(trim(coalesce(p_note,'')))<10 or length(p_note)>2000 then raise exception 'Record verification details and any not-applicable reasons'; end if;
 if p_share is null or cardinality(p_share)>5 or exists(select 1 from unnest(p_share) as selected(id) where not exists(select 1 from public.airport_documents d where d.id=selected.id and d.quote_id=p_quote and d.state='ready' and d.kind<>'charges')) then raise exception 'Invalid driver document selection'; end if;
 update public.airport_documents set driver_visible=(id=any(p_share)) where quote_id=p_quote;
 update public.airport_pickups set verified_at=now(),verified_by=p_actor,verification=jsonb_build_object('checks',p_checklist,'note',p_note),token_hash=null,token_expires_at=null where quote_id=p_quote;
end; $$;
revoke all on function public.airport_verify_pickup(uuid,uuid,jsonb,text,uuid[]) from public,anon,authenticated;
grant execute on function public.airport_verify_pickup(uuid,uuid,jsonb,text,uuid[]) to service_role;
commit;
