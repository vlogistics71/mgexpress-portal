-- Disposable PostgreSQL fixture only. Never run against MG Express production.
\set ON_ERROR_STOP on
select current_database() = 'mg_market_guard_test' as disposable \gset
\if :disposable
\else
\echo 'Wrong database: expected mg_market_guard_test'
\quit 1
\endif
create role anon;
create role authenticated;
create role service_role;
create schema mg_internal;
revoke all on schema mg_internal from public;
create table public.mg_markets(id text primary key,state text not null,status text not null,dispatch_enabled boolean not null,contractor_assignment_enabled boolean not null);
create table public.mg_quote_markets(quote_id uuid primary key,market_id text not null);
create table public.mg_driver_markets(driver_id uuid primary key,market_id text not null);
create table public.mg_contractor_markets(contractor_id uuid primary key,market_id text not null);
create table public.master_contractors(id uuid primary key,state text,market text);
create table public.quotes(id uuid primary key,pickup_state text,delivery_state text,assigned_driver_id uuid,master_contractor_offer_id uuid,status text);
create table public.master_contractor_offers(id uuid primary key,quote_id uuid references public.quotes(id),contractor_id uuid,selected_driver_id uuid,status text);
create table public.delivery_stops(id uuid primary key,quote_id uuid references public.quotes(id),state text,status text);
insert into mg_markets values ('denver-co','CO','active',true,true),('phoenix-az','AZ','planning',false,false);
insert into mg_driver_markets values ('00000000-0000-0000-0000-000000000101','denver-co'),('00000000-0000-0000-0000-000000000102','phoenix-az');
insert into master_contractors values ('00000000-0000-0000-0000-000000000201','CO','Denver'),('00000000-0000-0000-0000-000000000202','AZ','Phoenix');
insert into mg_contractor_markets values ('00000000-0000-0000-0000-000000000201','denver-co'),('00000000-0000-0000-0000-000000000202','phoenix-az');
insert into quotes values
 ('00000000-0000-0000-0000-000000000001','CO','CO',null,null,'ready'),
 ('00000000-0000-0000-0000-000000000002','AZ','AZ',null,null,'ready'),
 ('00000000-0000-0000-0000-000000000003','CO','CO','00000000-0000-0000-0000-000000000103',null,'assigned'),
 ('00000000-0000-0000-0000-000000000004','CO','CO',null,null,'ready'),
 ('00000000-0000-0000-0000-000000000005','CO','CO',null,null,'ready');
insert into mg_quote_markets values ('00000000-0000-0000-0000-000000000001','denver-co'),('00000000-0000-0000-0000-000000000002','phoenix-az');
-- Legacy incompatible offer and an unassigned route with a wrong-state stop.
insert into master_contractor_offers values ('00000000-0000-0000-0000-000000000301','00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000202',null,'offered');
insert into delivery_stops values ('00000000-0000-0000-0000-000000000401','00000000-0000-0000-0000-000000000005','AZ','pending');
\ir ../supabase/market-assignment-guard-staged.sql
create function pg_temp.expect_block(command text) returns void language plpgsql as $$
begin
 begin
  execute command;
 exception when check_violation then return;
 end;
 raise exception 'Expected guard rejection: %', command;
end;
$$;
-- Direct Denver assignment and a same-market stop succeed.
update quotes set assigned_driver_id='00000000-0000-0000-0000-000000000101' where id='00000000-0000-0000-0000-000000000001';
insert into delivery_stops values ('00000000-0000-0000-0000-000000000402','00000000-0000-0000-0000-000000000001','CO','pending');
select pg_temp.expect_block($q$update quotes set assigned_driver_id='00000000-0000-0000-0000-000000000102' where id='00000000-0000-0000-0000-000000000001'$q$);
select pg_temp.expect_block($q$update quotes set assigned_driver_id='00000000-0000-0000-0000-000000000102' where id='00000000-0000-0000-0000-000000000002'$q$);
select pg_temp.expect_block($q$update delivery_stops set state='AZ' where id='00000000-0000-0000-0000-000000000402'$q$);
select pg_temp.expect_block($q$insert into delivery_stops values ('00000000-0000-0000-0000-000000000403','00000000-0000-0000-0000-000000000001','AZ','pending')$q$);
select pg_temp.expect_block($q$update quotes set assigned_driver_id='00000000-0000-0000-0000-000000000101' where id='00000000-0000-0000-0000-000000000005'$q$);
-- Legacy driver can complete an existing job and be unassigned; withdrawal of
-- a legacy invalid offer is permitted but cannot change its identity.
update quotes set status='completed' where id='00000000-0000-0000-0000-000000000003';
update quotes set assigned_driver_id=null where id='00000000-0000-0000-0000-000000000003';
select pg_temp.expect_block($q$update master_contractor_offers set status='withdrawn',contractor_id='00000000-0000-0000-0000-000000000201' where id='00000000-0000-0000-0000-000000000301'$q$);
update master_contractor_offers set status='withdrawn' where id='00000000-0000-0000-0000-000000000301';
-- Contractor offer, accept, select, handoff, release.
insert into master_contractor_offers values ('00000000-0000-0000-0000-000000000302','00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000201',null,'offered');
select pg_temp.expect_block($q$update quotes set delivery_state='AZ' where id='00000000-0000-0000-0000-000000000004'$q$);
select pg_temp.expect_block($q$insert into delivery_stops values ('00000000-0000-0000-0000-000000000404','00000000-0000-0000-0000-000000000004','AZ','pending')$q$);
update master_contractor_offers set status='accepted' where id='00000000-0000-0000-0000-000000000302';
select pg_temp.expect_block($q$update master_contractor_offers set status='driver_selected',selected_driver_id='00000000-0000-0000-0000-000000000102' where id='00000000-0000-0000-0000-000000000302'$q$);
update master_contractor_offers set status='driver_selected',selected_driver_id='00000000-0000-0000-0000-000000000101' where id='00000000-0000-0000-0000-000000000302';
begin;
update master_contractor_offers set status='dispatched' where id='00000000-0000-0000-0000-000000000302';
update quotes set assigned_driver_id='00000000-0000-0000-0000-000000000101',master_contractor_offer_id='00000000-0000-0000-0000-000000000302' where id='00000000-0000-0000-0000-000000000004';
commit;
begin;
update master_contractor_offers set status='released' where id='00000000-0000-0000-0000-000000000302';
update quotes set assigned_driver_id=null,master_contractor_offer_id=null where id='00000000-0000-0000-0000-000000000004';
commit;
do $$ begin
 if has_function_privilege('anon','mg_internal.market_assignment_check(uuid,text,text,uuid,uuid)','EXECUTE') or has_function_privilege('authenticated','mg_internal.market_assignment_check(uuid,text,text,uuid,uuid)','EXECUTE') or has_function_privilege('service_role','mg_internal.market_assignment_check(uuid,text,text,uuid,uuid)','EXECUTE') then raise exception 'Guard helper must not be callable by browser or service roles';end if;
 if (select status from master_contractor_offers where id='00000000-0000-0000-0000-000000000301')<>'withdrawn' then raise exception 'Legacy withdrawal failed';end if;
 if (select assigned_driver_id from quotes where id='00000000-0000-0000-0000-000000000004') is not null then raise exception 'Release failed';end if;
end $$;
\echo 'Isolated market guard fixtures passed'
