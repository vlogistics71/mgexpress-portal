-- Phase 4: private recruitment pipeline; no live driver/contractor accounts.
begin;
set local lock_timeout='5s';
set local statement_timeout='60s';
create table public.mg_market_recruits (
 id uuid primary key default gen_random_uuid(),
 market_id text not null references public.mg_markets(id),
 kind text not null check(kind in ('driver','contractor')),
 contact_name text not null check(char_length(trim(contact_name)) between 1 and 160),
 company_name text check(company_name is null or char_length(trim(company_name)) between 1 and 160),
 email text not null check(char_length(email) between 3 and 200 and email=lower(trim(email))),
 phone text not null default '' check(char_length(phone)<=40),
 vehicle_type text check(vehicle_type in ('car','suv','cargo_van','other')),
 fleet_size smallint,
 stage text not null default 'new' check(stage in ('new','contacted','reviewing','ready_for_review','not_proceeding')),
 created_by uuid not null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 constraint mg_recruit_type_fields check(
 (kind='contractor' and company_name is not null and fleet_size is not null and fleet_size between 2 and 5 and vehicle_type is null)
 or (kind='driver' and company_name is null and fleet_size is null and vehicle_type is not null)),
 unique(market_id,kind,email)
);
alter table public.mg_market_recruits enable row level security;
revoke all on public.mg_market_recruits from public,anon,authenticated,service_role;
grant select,insert,update on public.mg_market_recruits to service_role;
create index mg_recruits_market_stage_idx on public.mg_market_recruits(market_id,stage);
commit;
