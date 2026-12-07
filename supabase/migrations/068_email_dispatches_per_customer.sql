-- Split company pack into separate fridge/fuel rows, and allow one customer doc per customer
-- even when several customers share the same recipient email.

alter table public.email_dispatches
  drop constraint if exists email_dispatches_kind_check;

alter table public.email_dispatches
  add constraint email_dispatches_kind_check
  check (
    kind in (
      'internal_bundle', -- legacy combined pack
      'internal_fridge',
      'fuel',
      'customer_sheet',
      'customer_transfer'
    )
  );

alter table public.email_dispatches
  drop constraint if exists email_dispatches_yard_code_business_date_kind_recipient_key;

alter table public.email_dispatches
  add column if not exists customer_id uuid references public.customers (id) on delete set null;

comment on column public.email_dispatches.customer_id is
  'Null for yard/company packs; set for customer_sheet / customer_transfer so each customer is a separate queue row.';

-- One non-customer pack per kind+recipient (internal_fridge / fuel / legacy internal_bundle)
create unique index if not exists email_dispatches_pack_uniq
  on public.email_dispatches (yard_code, business_date, kind, recipient)
  where customer_id is null;

-- One customer doc per recipient + customer
create unique index if not exists email_dispatches_customer_uniq
  on public.email_dispatches (yard_code, business_date, kind, recipient, customer_id)
  where customer_id is not null;
