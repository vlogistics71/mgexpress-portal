-- Planning settings only. Never used by quote, payment or assignment flows.
begin;
set local lock_timeout='5s';
set local statement_timeout='60s';
create table public.mg_market_settings (
 market_id text primary key references public.mg_markets(id),
 opening_time time(0) not null default '07:00',
 closing_time time(0) not null default '17:00',
 service_cities text[] not null,
 updated_at timestamptz not null default now(),
 updated_by uuid,
 constraint mg_market_settings_phoenix_only check (market_id='phoenix-az'),
 constraint mg_market_settings_hours check (opening_time<closing_time and closing_time-opening_time>=interval '1 hour' and extract(second from opening_time)=0 and extract(second from closing_time)=0),
 constraint mg_market_settings_coverage check (cardinality(service_cities) between 1 and 6 and array_position(service_cities,null) is null and service_cities <@ array['Phoenix','Tempe','Scottsdale','Mesa','Chandler','Glendale']::text[])
);
alter table public.mg_market_settings enable row level security;
revoke all on public.mg_market_settings from public,anon,authenticated,service_role;
grant select,update on public.mg_market_settings to service_role;
insert into public.mg_market_settings(market_id,service_cities)
values('phoenix-az',array['Phoenix','Tempe','Scottsdale','Mesa']);
commit;
