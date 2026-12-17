CREATE OR REPLACE FUNCTION public.dispatch_edit_job_route(p_quote_id uuid, p_expected_quote jsonb, p_expected_stops jsonb, p_patch jsonb, p_stops jsonb, p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare q public.quotes; actual_stops jsonb; cols text; drop_count integer; result_quote public.quotes;
 allowed constant text[] := array['customer_name','customer_email','customer_phone','company','company_name','pickup_address','pickup_business_name','pickup_suite_floor','pickup_zip','pickup_city','pickup_state','pickup_contact_name','pickup_contact_phone','pickup_instructions','delivery_address','delivery_business_name','delivery_suite_floor','delivery_zip','delivery_city','delivery_state','delivery_recipient_name','delivery_contact_name','delivery_contact_phone','delivery_instructions','job_category','vehicle_type','delivery_speed','delivery_type','service_level','package_type','package_weight','piece_count','weight','special_instructions','return_required','return_location_type','return_timing','return_address','return_suite_floor','return_zip','approved_price','driver_pay','estimated_miles','quoted_route_miles','preferred_pickup_time','preferred_delivery_time'];
begin
 if p_quote_id is null or p_actor is null or jsonb_typeof(p_patch) is distinct from 'object' or jsonb_typeof(p_stops) is distinct from 'array' or jsonb_typeof(p_expected_quote) is distinct from 'object' or jsonb_typeof(p_expected_stops) is distinct from 'array' then raise exception 'INVALID_EDIT' using errcode='22023'; end if;
 select * into q from public.quotes where id=p_quote_id for update;
 if not found then raise exception 'JOB_NOT_FOUND' using errcode='P0002'; end if;
 if to_jsonb(q) is distinct from to_jsonb(jsonb_populate_record(null::public.quotes,p_expected_quote)) then raise exception 'JOB_CHANGED' using errcode='40001'; end if;
 perform 1 from public.delivery_stops where quote_id=p_quote_id order by sequence for update;
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'updated_at',updated_at,'status',status) order by sequence),'[]'::jsonb) into actual_stops from public.delivery_stops where quote_id=p_quote_id;
 if actual_stops is distinct from (select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'updated_at',r.updated_at,'status',r.status) order by ord),'[]'::jsonb) from jsonb_array_elements(p_expected_stops) with ordinality e(item,ord) cross join lateral jsonb_to_record(e.item) r(id uuid,updated_at timestamptz,status text)) then raise exception 'JOB_CHANGED' using errcode='40001'; end if;
 if lower(coalesce(q.status,'')) in ('cancelled','canceled','completed','delivered','closed','in_transit','picked_up') or lower(coalesce(q.driver_workflow_status,'')) in ('picked_up','en_route_delivery','in_transit','delivered','complete_delivery','completed','cancelled','canceled') or q.completed_at is not null or q.picked_up_at is not null or exists(select 1 from public.delivery_stops where quote_id=p_quote_id and status<>'pending') then raise exception 'ROUTE_LOCKED' using errcode='55000'; end if;
 if p_patch ? 'approved_price' and (p_patch->>'approved_price')::numeric is distinct from q.approved_price and lower(coalesce(q.payment_status,'')) in ('paid','refunded','partially_refunded') then raise exception 'PRICE_LOCKED' using errcode='55000'; end if;
 if p_patch ? 'driver_pay' and (q.assigned_driver_id is not null or q.driver_accepted_at is not null or q.picked_up_at is not null or q.completed_at is not null or lower(coalesce(q.status,'')) not in ('pending','waiting_payment','ready','ready_to_dispatch','quoted','approved','pending_approval','ready_for_dispatch') or lower(coalesce(q.payment_status,'')) in ('paid','refunded','partially_refunded') or not (p_patch ? 'approved_price') or (p_patch->>'approved_price')::numeric is not distinct from coalesce(q.approved_price,q.customer_charge) or coalesce((p_patch->>'approved_price')::numeric,0)<=0 or coalesce((p_patch->>'driver_pay')::numeric,0)<=0) then raise exception 'DRIVER_PAY_LOCKED' using errcode='55000'; end if;
 if exists(select 1 from jsonb_object_keys(p_patch) k where not(k=any(allowed)) or not exists(select 1 from pg_catalog.pg_attribute a where a.attrelid='public.quotes'::regclass and a.attname=k and a.attnum>0 and not a.attisdropped and a.attgenerated='' and a.attidentity='')) then raise exception 'INVALID_EDIT_FIELDS' using errcode='22023'; end if;
 drop_count:=jsonb_array_length(p_stops)-1;
 if jsonb_array_length(p_stops)>0 and (drop_count<1 or drop_count>25 or exists(select 1 from jsonb_array_elements(p_stops) with ordinality e(item,ord) where (item->>'sequence') is distinct from (ord-1)::text or (item->>'stop_type') is distinct from case when ord=1 then 'pickup' else 'drop' end or nullif(btrim(item->>'address'),'') is null)) then raise exception 'INVALID_STOPS' using errcode='22023'; end if;
 select string_agg(format('%1$I = r.%1$I',k),', ') into cols from jsonb_object_keys(p_patch) k;
 if cols is not null then execute format('update public.quotes q set %s from jsonb_populate_record(null::public.quotes,$1) r where q.id=$2 returning q.*',cols) using p_patch,p_quote_id into result_quote; else result_quote:=q; end if;
 if jsonb_array_length(p_stops)>0 then
 insert into public.delivery_stops(quote_id,stop_type,sequence,address,suite_floor,city,state,zip,business_name,contact_name,contact_phone,instructions,deliver_by,leg_miles,status,updated_by,updated_at)
 select p_quote_id,r.stop_type,r.sequence,r.address,r.suite_floor,r.city,r.state,r.zip,r.business_name,r.contact_name,r.contact_phone,r.instructions,r.deliver_by,r.leg_miles,'pending',p_actor,now()
 from jsonb_to_recordset(p_stops) r(stop_type text,sequence int,address text,suite_floor text,city text,state text,zip text,business_name text,contact_name text,contact_phone text,instructions text,deliver_by time,leg_miles numeric)
 on conflict(quote_id,sequence) do update set address=excluded.address,suite_floor=excluded.suite_floor,city=excluded.city,state=excluded.state,zip=excluded.zip,business_name=excluded.business_name,contact_name=excluded.contact_name,contact_phone=excluded.contact_phone,instructions=excluded.instructions,deliver_by=excluded.deliver_by,leg_miles=excluded.leg_miles,updated_by=excluded.updated_by,updated_at=excluded.updated_at;
 delete from public.delivery_stops where quote_id=p_quote_id and sequence>drop_count;
 else
 delete from public.delivery_stops where quote_id=p_quote_id;
 end if;
 return jsonb_build_object('quote',to_jsonb(result_quote),'stops',(select coalesce(jsonb_agg(to_jsonb(s) order by sequence),'[]'::jsonb) from public.delivery_stops s where s.quote_id=p_quote_id));
end;
$function$
;
revoke all on function public.dispatch_edit_job_route(uuid,jsonb,jsonb,jsonb,jsonb,uuid) from public, anon, authenticated;
grant execute on function public.dispatch_edit_job_route(uuid,jsonb,jsonb,jsonb,jsonb,uuid) to service_role;
