-- Staged migration; do not enable CONTRACTOR_PASSWORD_ENABLED before rollback-only SQL tests and security review.
begin;
alter table public.master_contractor_access add column password_hash text check(password_hash is null or password_hash ~ '^scrypt-v1:[a-f0-9]{32}:[a-f0-9]{64}$');
alter table public.master_contractor_access add column login_window timestamptz, add column login_attempts integer not null default 0 check(login_attempts>=0), add column recovery_at timestamptz;
create table public.mc_auth_throttle (kind text primary key check(kind in ('login','setup','recovery')), window_at timestamptz not null, attempts integer not null check(attempts>=0));
alter table public.mc_auth_throttle enable row level security;
revoke all on public.mc_auth_throttle from public,anon,authenticated;
grant select,insert,update on public.mc_auth_throttle to service_role;
-- Global bounds prevent expensive hash work or mail abuse across guessed account numbers.
create function public.mc_auth_budget(p_kind text) returns boolean language plpgsql security invoker set search_path='' as $$
declare n integer;
begin
 if p_kind not in ('login','setup','recovery') then return false;end if;
 insert into public.mc_auth_throttle(kind,window_at,attempts) values(p_kind,now(),1)
 on conflict(kind) do update set attempts=case when public.mc_auth_throttle.window_at<=now()-interval '1 minute' then 1 else least(public.mc_auth_throttle.attempts+1,1000) end,window_at=case when public.mc_auth_throttle.window_at<=now()-interval '1 minute' then now() else public.mc_auth_throttle.window_at end
 returning attempts into n;
 return n<=case when p_kind='login' then 60 when p_kind='setup' then 20 else 10 end;
end;$$;
-- Return credential hash only to the existing trusted server, after reserving a bounded attempt.
create function public.mc_password_lookup(p_number bigint) returns jsonb language plpgsql security invoker set search_path='' as $$
declare c public.master_contractors%rowtype; a public.master_contractor_access%rowtype;
begin
 select * into c from public.master_contractors where contractor_number=p_number for update;
 if not found then return null;end if;
 select * into a from public.master_contractor_access where contractor_id=c.id for update;
 if not found or not a.enabled or a.email<>lower(trim(c.email)) or c.status<>'active' or not(c.w9_verified and c.insurance_verified and c.agreement_verified) or c.insurance_expires is null or c.insurance_expires<(now() at time zone 'America/Denver')::date then return null;end if;
 if a.login_window is null or a.login_window<=now()-interval '15 minutes' then a.login_window:=now();a.login_attempts:=0;end if;
 if a.login_attempts>=5 then return null;end if;
 update public.master_contractor_access set login_window=a.login_window,login_attempts=a.login_attempts+1 where contractor_id=c.id;
 if a.password_hash is null then return null;end if;
 return jsonb_build_object('id',c.id,'credential',a.password_hash);
end;$$;
-- CAS under contractor/access locks prevents stale hash verification from creating a session after revocation/reset.
create function public.mc_password_session(p_id uuid,p_credential text,p_session text) returns boolean language plpgsql security invoker set search_path='' as $$
declare c public.master_contractors%rowtype; a public.master_contractor_access%rowtype;
begin
 select * into c from public.master_contractors where id=p_id for update;
 if not found then return false;end if;
 select * into a from public.master_contractor_access where contractor_id=c.id for update;
 if not found or not a.enabled or a.email<>lower(trim(c.email)) or c.status<>'active' or not(c.w9_verified and c.insurance_verified and c.agreement_verified) or c.insurance_expires is null or c.insurance_expires<(now() at time zone 'America/Denver')::date or a.password_hash is null or a.password_hash is distinct from p_credential then return false;end if;
 update public.master_contractor_access set session_hash=p_session,session_expires=now()+interval '8 hours',login_window=null,login_attempts=0 where contractor_id=c.id;
 return true;
end;$$;
create function public.mc_set_password(p_invite text,p_credential text) returns boolean language plpgsql security invoker set search_path='' as $$
declare c public.master_contractors%rowtype; a public.master_contractor_access%rowtype;
begin
 if p_credential is null or p_credential !~ '^scrypt-v1:[a-f0-9]{32}:[a-f0-9]{64}$' then return false;end if;
 select * into a from public.master_contractor_access where invite_hash=p_invite;
 if not found then return false;end if;
 select * into c from public.master_contractors where id=a.contractor_id for update;
 if not found then return false;end if;
 select * into a from public.master_contractor_access where contractor_id=c.id for update;
 if not found or not a.enabled or a.email<>lower(trim(c.email)) or c.status<>'active' or not(c.w9_verified and c.insurance_verified and c.agreement_verified) or c.insurance_expires is null or c.insurance_expires<(now() at time zone 'America/Denver')::date or a.invite_hash is distinct from p_invite or a.invite_expires is null or a.invite_expires<=now() then return false;end if;
 update public.master_contractor_access set password_hash=p_credential,invite_hash=null,invite_expires=null,session_hash=null,session_expires=null,login_window=null,login_attempts=0 where contractor_id=c.id;
 return true;
end;$$;
-- Recovery does not revoke a working session/password until the emailed token is actually redeemed.
create function public.mc_password_recovery(p_number bigint,p_hash text) returns text language plpgsql security invoker set search_path='' as $$
declare c public.master_contractors%rowtype; a public.master_contractor_access%rowtype;
begin
 select * into c from public.master_contractors where contractor_number=p_number for update;
 if not found then return null;end if;
 select * into a from public.master_contractor_access where contractor_id=c.id for update;
 if not found or not a.enabled or a.email<>lower(trim(c.email)) or c.status<>'active' or not(c.w9_verified and c.insurance_verified and c.agreement_verified) or c.insurance_expires is null or c.insurance_expires<(now() at time zone 'America/Denver')::date or (a.recovery_at is not null and a.recovery_at>now()-interval '15 minutes') or (a.invite_hash is not null and a.invite_expires>now()) then return null;end if;
 update public.master_contractor_access set invite_hash=p_hash,invite_expires=now()+interval '30 minutes',recovery_at=now() where contractor_id=c.id;
 return a.email;
end;$$;
-- All access revocations and business-email changes invalidate the old credential.
create function mg_internal.mc_password_revoke() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if not new.enabled or new.email is distinct from old.email then new.password_hash:=null;new.login_window:=null;new.login_attempts:=0;new.recovery_at:=null;end if;
 return new;
end;$$;
create trigger mc_password_revoke before update on public.master_contractor_access for each row execute function mg_internal.mc_password_revoke();
revoke all on function mg_internal.mc_password_revoke() from public,anon,authenticated;
grant execute on function mg_internal.mc_password_revoke() to service_role;
revoke all on function public.mc_auth_budget(text),public.mc_password_lookup(bigint),public.mc_password_session(uuid,text,text),public.mc_set_password(text,text),public.mc_password_recovery(bigint,text) from public,anon,authenticated;
grant execute on function public.mc_auth_budget(text),public.mc_password_lookup(bigint),public.mc_password_session(uuid,text,text),public.mc_set_password(text,text),public.mc_password_recovery(bigint,text) to service_role;
commit;