-- Additive ledger; existing payments, invoices and quotes are unchanged.
begin;
create table public.mg_stripe_transactions (
  stripe_id text primary key check (stripe_id ~ '^(ch|re)_[A-Za-z0-9_]+$'),
  quote_id uuid not null, -- retain the original reference even if dispatch deletes the job
  job_number text not null,
  payment_intent_id text not null check (payment_intent_id ~ '^pi_[A-Za-z0-9_]+$'),
  transaction_type text not null check (transaction_type in ('charge','refund')),
  amount_cents bigint not null check (amount_cents > 0),
  fee_cents bigint,
  currency text not null check (currency = 'usd'),
  transaction_status text not null check (transaction_status in ('succeeded','pending','requires_action','failed','canceled')),
  created_at timestamptz not null,
  verified_at timestamptz not null default now(),
  check ((transaction_type='charge' and stripe_id like 'ch_%' and transaction_status='succeeded') or (transaction_type='refund' and stripe_id like 're_%'))
);
create index mg_stripe_transactions_quote_idx on public.mg_stripe_transactions(quote_id);
create index mg_stripe_transactions_created_idx on public.mg_stripe_transactions(created_at);
alter table public.mg_stripe_transactions enable row level security;
revoke all on public.mg_stripe_transactions from public, anon, authenticated;
grant select on public.mg_stripe_transactions to authenticated;
grant select,insert,update on public.mg_stripe_transactions to service_role;
create policy mg_stripe_transactions_dispatch_read on public.mg_stripe_transactions for select to authenticated using (
  exists (select 1 from public.profiles p where p.id=(select auth.uid()) and lower(p.role) in ('admin','staff','dispatcher') and p.team_disabled_at is null)
);
create function public.mg_record_stripe_transactions(p_rows jsonb)
returns integer language plpgsql security invoker set search_path='' as $$
declare row_count integer;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows)>101 then raise exception 'Invalid ledger batch'; end if;
  insert into public.mg_stripe_transactions as t(stripe_id,quote_id,job_number,payment_intent_id,transaction_type,amount_cents,fee_cents,currency,transaction_status,created_at)
  select r.stripe_id,r.quote_id,r.job_number,r.payment_intent_id,r.transaction_type,r.amount_cents,r.fee_cents,r.currency,r.transaction_status,r.created_at
  from jsonb_to_recordset(p_rows) as r(stripe_id text,quote_id uuid,job_number text,payment_intent_id text,transaction_type text,amount_cents bigint,fee_cents bigint,currency text,transaction_status text,created_at timestamptz)
  on conflict(stripe_id) do update set fee_cents=coalesce(excluded.fee_cents,t.fee_cents),transaction_status=excluded.transaction_status,verified_at=now()
  where t.quote_id=excluded.quote_id and t.payment_intent_id=excluded.payment_intent_id and t.transaction_type=excluded.transaction_type and t.amount_cents=excluded.amount_cents and t.currency=excluded.currency and t.created_at=excluded.created_at;
  get diagnostics row_count = ROW_COUNT;
  if row_count<>jsonb_array_length(p_rows) then raise exception 'Ledger identity mismatch'; end if;
  return row_count;
end;
$$;
revoke all on function public.mg_record_stripe_transactions(jsonb) from public, anon, authenticated;
grant execute on function public.mg_record_stripe_transactions(jsonb) to service_role;
commit;
