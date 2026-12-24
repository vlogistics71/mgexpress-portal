begin;
alter table public.quotes drop constraint quotes_delivery_type_check;
alter table public.quotes add constraint quotes_delivery_type_check check (delivery_type is null or delivery_type in ('business_to_business','business_to_residential','residential_to_business','residential_to_residential','airport_pickup'));
commit;
