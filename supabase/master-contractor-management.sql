-- Phase 1: separate contractor records and roster. No changes to quotes, drivers or payroll.
-- Apply only after review. No contractor login access is granted in this phase.
begin;
create table public.master_contractors (
 id uuid primary key default gen_random_uuid(),
 contractor_number bigint generated always as identity (start with 101) unique,
 company_name text not null check(char_length(trim(company_name)) between 1 and 160),
 owner_name text not null check(char_length(trim(owner_name)) between 1 and 160),
 email text not null check(char_length(email) between 3 and 200),
 phone text not null default '' check(char_length(phone)<=40),
 market text not null check(char_length(trim(market)) between 1 and 100),
 state text not null check(state ~ '^[A-Z]{2}$'),
 service_area text not null default '' check(char_length(service_area)<=500),
 payout_percent numeric(5,2) not null check(payout_percent>0 and payout_percent<=100),
 status text not null default 'pending' check(status in ('pending','active','inactive')),
 w9_verified boolean not null default false,
 insurance_verified boolean not null default false,
 insurance_expires date,
 agreement_verified boolean not null default false,
 notes text not null default '' check(char_length(notes)<=2000),
 created_by uuid not null,
 updated_by uuid not null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check(status<>'active' or (w9_verified and insurance_verified and insurance_expires is not null and agreement_verified))
);
create table public.master_contractor_roster (
 id uuid primary key default gen_random_uuid(),
 contractor_id uuid not null references public.master_contractors(id) on delete restrict,
 driver_id uuid not null references public.drivers(id) on delete restrict,
 approved boolean not null default false,
 active boolean not null default true,
 created_by uuid not null,
 created_at timestamptz not null default now(),
 unique(contractor_id,driver_id)
);
create unique index master_contractor_one_active_roster on public.master_contractor_roster(driver_id) where active;
alter table public.master_contractors enable row level security;
alter table public.master_contractor_roster enable row level security;
revoke all on public.master_contractors,public.master_contractor_roster from public,anon,authenticated;
grant select,insert,update on public.master_contractors,public.master_contractor_roster to service_role;
revoke all on sequence public.master_contractors_contractor_number_seq from public,anon,authenticated;
grant usage,select on sequence public.master_contractors_contractor_number_seq to service_role;
commit;
