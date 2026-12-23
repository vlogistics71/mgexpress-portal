-- Staged only. Contractor sign-in is separate from Supabase Auth staff/driver identities.
begin;
create table public.master_contractor_access (
 contractor_id uuid primary key references public.master_contractors(id) on delete restrict,
 email text not null,
 enabled boolean not null default true,
 invite_hash text unique check(invite_hash is null or invite_hash ~ '^[a-f0-9]{64}$'),
 invite_expires timestamptz,
 session_hash text unique check(session_hash is null or session_hash ~ '^[a-f0-9]{64}$'),
 session_expires timestamptz,
 issued_by uuid not null,
 issued_at timestamptz not null default now()
);
create table public.master_contractor_driver_requests (
 id uuid primary key default gen_random_uuid(),
 contractor_id uuid not null references public.master_contractors(id) on delete restrict,
 full_name text not null check(char_length(trim(full_name)) between 1 and 160),
 email text not null check(char_length(email) between 3 and 200),
 vehicle_type text not null check(char_length(trim(vehicle_type)) between 1 and 100),
 status text not null default 'pending' check(status in ('pending','reviewed')),
 created_at timestamptz not null default now(),
 reviewed_at timestamptz,
 reviewed_by uuid
);
create unique index mc_pending_driver_email on public.master_contractor_driver_requests(contractor_id,lower(email)) where status='pending';
alter table public.master_contractor_access enable row level security;
alter table public.master_contractor_driver_requests enable row level security;
revoke all on public.master_contractor_access,public.master_contractor_driver_requests from public,anon,authenticated;
grant select,insert,update on public.master_contractor_access,public.master_contractor_driver_requests to service_role;

-- Only active partners with current, verified onboarding can get or retain access.
create function public.mc_issue_invite(p_id uuid,p_actor uuid,p_hash text) returns text
language plpgsql security invoker set search_path='' as $$
declare c public.master_contractors%rowtype; a public.master_contractor_access%rowtype;
begin
 select * into c from public.master_contractors where id=p_id for update;
 if not found or c.status<>'active' or not(c.w9_verified and c.insurance_verified and c.agreement_verified) or c.insurance_expires is null or c.insurance_expires<(now() at time zone 'America/Denver')::date then raise exception 'Contractor onboarding not active'; end if;
 select * into a from public.master_contractor_access where contractor_id=p_id for update;
 if found and a.enabled and a.issued_at>now()-interval '60 seconds' then raise exception 'Invite recently issued'; end if;
 insert into public.master_contractor_access(contractor_id,email,enabled,invite_hash,invite_expires,issued_by,issued_at)
 values(c.id,lower(trim(c.email)),true,p_hash,now()+interval '30 minutes',p_actor,now())
 on conflict(contractor_id) do update set email=excluded.email,enabled=true,invite_hash=excluded.invite_hash,invite_expires=excluded.invite_expires,session_hash=null,session_expires=null,issued_by=excluded.issued_by,issued_at=excluded.issued_at;
 return lower(trim(c.email));
end; $$;
create function public.mc_redeem_invite(p_invite text,p_session text) returns boolean
language plpgsql security invoker set search_path='' as $$
declare a public.master_contractor_access%rowtype; c public.master_contractors%rowtype;
begin
 select * into a from public.master_contractor_access where invite_hash=p_invite;
 if not found then return false; end if;
 select * into c from public.master_contractors where id=a.contractor_id for update;
 if not found or c.status<>'active' or not(c.w9_verified and c.insurance_verified and c.agreement_verified) or c.insurance_expires is null or c.insurance_expires<(now() at time zone 'America/Denver')::date then return false; end if;
 select * into a from public.master_contractor_access where contractor_id=c.id for update;
 if not found or not a.enabled or a.email<>lower(trim(c.email)) or a.invite_hash is distinct from p_invite or a.invite_expires is null or a.invite_expires<=now() then return false; end if;
 update public.master_contractor_access set invite_hash=null,invite_expires=null,session_hash=p_session,session_expires=now()+interval '8 hours' where contractor_id=c.id;
 return true;
end; $$;
-- All contractor data reads use the session hash, not a client-supplied contractor ID.
create function public.mc_portal_snapshot(p_session text) returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('contractor',jsonb_build_object('number',c.contractor_number,'company',c.company_name,'market',c.market,'state',c.state,'email',c.email,'payout_percent',c.payout_percent),
 'drivers',coalesce((select jsonb_agg(jsonb_build_object('name',d.full_name,'vehicle',d.vehicle_type,'approved',r.approved,'active',d.active) order by d.full_name) from public.master_contractor_roster r join public.drivers d on d.id=r.driver_id where r.contractor_id=c.id and r.active),'[]'::jsonb),
 'requests',coalesce((select jsonb_agg(jsonb_build_object('name',r.full_name,'email',r.email,'vehicle',r.vehicle_type,'status',r.status) order by r.created_at desc) from public.master_contractor_driver_requests r where r.contractor_id=c.id),'[]'::jsonb))
 from public.master_contractor_access a join public.master_contractors c on c.id=a.contractor_id
 where a.session_hash=p_session and a.enabled and a.session_expires>now() and a.email=lower(trim(c.email)) and c.status='active' and c.w9_verified and c.insurance_verified and c.agreement_verified and c.insurance_expires>=(now() at time zone 'America/Denver')::date;
$$;
create function public.mc_request_driver(p_session text,p_name text,p_email text,p_vehicle text) returns boolean
language plpgsql security invoker set search_path='' as $$
declare a public.master_contractor_access%rowtype; c public.master_contractors%rowtype;
begin
 select * into a from public.master_contractor_access where session_hash=p_session;
 if not found then return false; end if;
 select * into c from public.master_contractors where id=a.contractor_id for update;
 if not found then return false; end if;
 select * into a from public.master_contractor_access where contractor_id=c.id for update;
 if not found or a.session_hash is distinct from p_session or public.mc_portal_snapshot(p_session) is null then return false; end if;
 if (select count(*) from public.master_contractor_driver_requests where contractor_id=c.id and created_at>now()-interval '24 hours')>=10 then raise exception 'Daily request limit reached'; end if;
 insert into public.master_contractor_driver_requests(contractor_id,full_name,email,vehicle_type) values(c.id,p_name,lower(p_email),p_vehicle);
 return true;
end; $$;
-- Changes in eligibility or registered contact invalidate prior sessions and invitations.
create function mg_internal.mc_revoke_on_change() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if row(new.status,new.email,new.w9_verified,new.insurance_verified,new.agreement_verified,new.insurance_expires) is distinct from row(old.status,old.email,old.w9_verified,old.insurance_verified,old.agreement_verified,old.insurance_expires) then
  update public.master_contractor_access set enabled=false,invite_hash=null,invite_expires=null,session_hash=null,session_expires=null where contractor_id=new.id;
 end if;
 return new;
end; $$;
revoke all on function mg_internal.mc_revoke_on_change() from public,anon,authenticated;
grant execute on function mg_internal.mc_revoke_on_change() to service_role;
create trigger mc_revoke_on_change after update on public.master_contractors for each row execute function mg_internal.mc_revoke_on_change();
revoke all on function public.mc_issue_invite(uuid,uuid,text),public.mc_redeem_invite(text,text),public.mc_portal_snapshot(text),public.mc_request_driver(text,text,text,text) from public,anon,authenticated;
grant execute on function public.mc_issue_invite(uuid,uuid,text),public.mc_redeem_invite(text,text),public.mc_portal_snapshot(text),public.mc_request_driver(text,text,text,text) to service_role;
commit;
