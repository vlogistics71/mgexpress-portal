-- Phase 3A: additive, manually reviewed migration; do not auto-run on deploy.
-- Legacy records and policies remain untouched. This is a classification layer,
-- not authorization to dispatch in a new market.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

create table public.mg_markets (
  id text primary key check (id ~ '^[a-z][a-z0-9-]{2,39}$'),
  name text not null,
  state text not null check (state ~ '^[A-Z]{2}$'),
  time_zone text not null,
  status text not null check (status in ('active','planning')),
  proposed_service_cities text[] not null default '{}',
  public_quotes_enabled boolean not null default false,
  dispatch_enabled boolean not null default false,
  contractor_assignment_enabled boolean not null default false,
  payments_enabled boolean not null default false,
  created_at timestamptz not null default now(),
  constraint mg_markets_planning_disabled check (
    status <> 'planning' or not (public_quotes_enabled or dispatch_enabled or contractor_assignment_enabled or payments_enabled)
  ),
  constraint mg_markets_legacy_only check (
    id = 'denver-co' or (status = 'planning' and not public_quotes_enabled
      and not dispatch_enabled and not contractor_assignment_enabled and not payments_enabled)
  )
);

create table public.mg_quote_markets (
  quote_id uuid primary key references public.quotes(id) on delete cascade,
  market_id text not null references public.mg_markets(id),
  source text not null check(source in ('legacy_co','dispatch_verified')),
  created_at timestamptz not null default now(),
  constraint mg_quote_markets_legacy_only check (market_id = 'denver-co')
);

create table public.mg_driver_markets (
  driver_id uuid primary key references public.drivers(id) on delete cascade,
  market_id text not null references public.mg_markets(id),
  source text not null check(source in ('legacy_denver','dispatch_verified')),
  created_at timestamptz not null default now()
);

create table public.mg_contractor_markets (
  contractor_id uuid primary key references public.master_contractors(id) on delete cascade,
  market_id text not null references public.mg_markets(id),
  source text not null check(source in ('legacy_denver','dispatch_verified')),
  created_at timestamptz not null default now()
);

create table public.mg_sales_lead_markets (
  lead_id uuid primary key references public.sales_leads(id) on delete cascade,
  market_id text not null references public.mg_markets(id),
  source text not null check(source = 'dispatch_verified'),
  created_at timestamptz not null default now()
);

alter table public.mg_markets enable row level security;
alter table public.mg_quote_markets enable row level security;
alter table public.mg_driver_markets enable row level security;
alter table public.mg_contractor_markets enable row level security;
alter table public.mg_sales_lead_markets enable row level security;

-- No browser roles have access. The application must use authenticated,
-- authorized server endpoints before introducing reads or writes.
revoke all on public.mg_markets, public.mg_quote_markets, public.mg_driver_markets,
  public.mg_contractor_markets, public.mg_sales_lead_markets from public, anon, authenticated, service_role;
grant select on public.mg_markets to service_role;
grant select, insert, update, delete on public.mg_quote_markets, public.mg_driver_markets,
  public.mg_contractor_markets, public.mg_sales_lead_markets to service_role;

create index mg_quote_markets_market_idx on public.mg_quote_markets(market_id);
create index mg_driver_markets_market_idx on public.mg_driver_markets(market_id);
create index mg_contractor_markets_market_idx on public.mg_contractor_markets(market_id);
create index mg_sales_lead_markets_market_idx on public.mg_sales_lead_markets(market_id);

insert into public.mg_markets
(id,name,state,time_zone,status,proposed_service_cities,public_quotes_enabled,dispatch_enabled,contractor_assignment_enabled,payments_enabled)
values
('denver-co','Denver','CO','America/Denver','active','{}',true,true,true,true),
('phoenix-az','Phoenix','AZ','America/Phoenix','planning',array['Phoenix','Tempe','Scottsdale','Mesa'],false,false,false,false);

-- Classify the existing Colorado operation, not a newly inferred geofence.
-- Blank, cross-state, or inconsistent stops are intentionally left unassigned.
insert into public.mg_quote_markets(quote_id,market_id,source)
select q.id,'denver-co','legacy_co' from public.quotes q
where upper(trim(coalesce(q.pickup_state,'')))='CO'
  and upper(trim(coalesce(q.delivery_state,'')))='CO'
  and not exists (select 1 from public.delivery_stops s where s.quote_id=q.id
    and upper(trim(coalesce(s.state,'')))<>'CO');

-- Only explicit Denver service areas, excluding applications and ambiguous entries.
insert into public.mg_driver_markets(driver_id,market_id,source)
select d.id,'denver-co','legacy_denver' from public.drivers d
where lower(trim(split_part(coalesce(d.service_area,''),'||',1))) in ('denver','denver metro');

insert into public.mg_contractor_markets(contractor_id,market_id,source)
select c.id,'denver-co','legacy_denver' from public.master_contractors c
where upper(trim(coalesce(c.state,'')))='CO' and lower(trim(coalesce(c.market,'')))='denver';

commit;
