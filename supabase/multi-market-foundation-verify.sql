-- Read-only checks to run immediately after applying the staged migration.
select id,status,public_quotes_enabled,dispatch_enabled,contractor_assignment_enabled,payments_enabled
from public.mg_markets order by id;

select c.relname,c.relrowsecurity,
  has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE') as anon_any_access,
  has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE') as authenticated_any_access
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relname in
('mg_markets','mg_quote_markets','mg_driver_markets','mg_contractor_markets','mg_sales_lead_markets')
order by c.relname;

select 'orders' as entity,count(*) as linked,(select count(*) from public.quotes)-count(*) as unassigned from public.mg_quote_markets
union all select 'drivers',count(*),(select count(*) from public.drivers)-count(*) from public.mg_driver_markets
union all select 'contractors',count(*),(select count(*) from public.master_contractors)-count(*) from public.mg_contractor_markets
union all select 'sales_leads',count(*),(select count(*) from public.sales_leads)-count(*) from public.mg_sales_lead_markets;

select count(*) as non_denver_quote_links from public.mg_quote_markets where market_id <> 'denver-co';

-- Expected: both markets; Phoenix planning with all four switches false;
-- five tables with RLS true and both browser access flags false; no non-Denver quote links.
-- Unassigned records remain in the original tables, available to the existing workflows.
-- Compare linked counts to the immediately preceding preflight; do not assume fixed counts.
