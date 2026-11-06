-- 004: transfer system (§1.8)
create table public.cargo_transfers (
  transfer_id    uuid primary key default gen_random_uuid(),
  transfer_no    bigint generated always as identity unique,   -- 人睇嘅自動編號
  yard_code      text not null references public.yards(code),  -- 原重同過吉都要喺同一個場
  customer_id    uuid references public.customers(id),         -- 手動輸入時係 null
  customer_name  text not null,                                -- 快照或者手動輸入
  transfer_date  date not null,
  date_mode      transfer_date_mode not null,
  quantity       int  not null check (quantity between 1 and 999),
  container_type transfer_container_type not null,
  status         text not null default 'draft' check (status in ('draft','confirmed','cancelled')),
  custom_fields  jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(), created_by uuid references auth.users(id),
  updated_at timestamptz not null default now(), updated_by uuid references auth.users(id),
  check (date_mode <> 'after' or transfer_date <= (created_at at time zone 'Asia/Hong_Kong')::date + 1)
);

create table public.cargo_transfer_pairs (
  id                  uuid primary key default gen_random_uuid(),
  transfer_id         uuid not null references public.cargo_transfers(transfer_id) on delete cascade,
  pair_no             int  not null check (pair_no > 0),
  laden_container_no  text check (laden_container_no is null or public.is_valid_container_no(laden_container_no)),  -- 原重
  laden_fridge_log_id uuid references public.internal_fridge_logs(id),   -- 揀咗雪櫃表入面嘅櫃先會有
  empty_container_no  text check (empty_container_no is null or public.is_valid_container_no(empty_container_no)),  -- 過吉
  freeze_choice       freeze_option,
  set_point           numeric(4,1),                                     -- 可以後補
  empty_fridge_log_id uuid references public.internal_fridge_logs(id),   -- 打凍之後匯入
  custom_fields       jsonb not null default '{}'::jsonb,
  unique (transfer_id, pair_no),
  unique (laden_fridge_log_id)                                          -- 同一隻原重唔可以過貨兩次
);
alter table public.internal_fridge_logs
  add constraint fk_ifl_transfer_pair foreign key (source_transfer_pair_id)
  references public.cargo_transfer_pairs(id) on delete set null;
-- rpc confirm_cargo_transfer(transfer_id)：一個 transaction 內完成原重停凍 08:00、OUT、標「過貨」，
-- 同時將過吉打凍櫃匯入「同一個場」嘅雪櫃表；鐵櫃同 date_mode='before' 就唔連動
-- trigger：laden_fridge_log_id 嘅 yard_code 必須等於 cargo_transfers.yard_code
-- 過貨表 PDF = 1 客戶 × 1 場 × 1 日（Q24）
