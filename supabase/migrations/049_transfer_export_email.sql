-- 049: optional transfer email + customer print flag; expand email_dispatches kinds

alter table public.customers
  add column if not exists print_transfer_sheet boolean not null default false;

alter table public.email_dispatches
  drop constraint if exists email_dispatches_kind_check;

alter table public.email_dispatches
  add constraint email_dispatches_kind_check
  check (kind in ('internal_bundle', 'customer_sheet', 'customer_transfer'));

insert into public.config_entries (scope, scope_ref, key, value)
select 'global'::public.config_scope, null, 'transfer.export_root',
       to_jsonb('C:\Users\k\OneDrive\過貨總檔'::text)
where not exists (
  select 1 from public.config_entries e
  where e.scope = 'global' and e.scope_ref is null and e.key = 'transfer.export_root'
);
