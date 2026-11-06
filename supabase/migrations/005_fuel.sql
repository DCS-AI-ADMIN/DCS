-- 005: fuel log (§1.9)
create table public.fuel_parties (             -- 供應商 / 設備公司主檔
  id         uuid primary key default gen_random_uuid(),
  kind       text not null check (kind in ('supplier','equipment_company')),
  name       text not null,
  is_default boolean not null default false,
  is_active  boolean not null default true,
  unique (kind, name)
);
create unique index uq_fuel_party_default on public.fuel_parties(kind) where is_default;
-- 種子：supplier=金財(default), equipment_company=港龍(default)

create table public.fuel_logs (
  fuel_log_id       uuid primary key default gen_random_uuid(),
  fuel_log_no       bigint generated always as identity unique,
  yard_code         text not null,                     -- 每個場各自一個油缸同油錶
  business_date     date not null,
  entry_type        fuel_entry_type not null,
  -- 按 Excel 公式（第 6.2 節）：
  --   consumption（自用／出油）：meter_delta = +x，tank_delta = −x   → 油錶係累計出油錶
  --   refill（來油，金財入缸）：  meter_delta = 0， tank_delta = +x
  --   variance（順差）：          meter_delta = 0， tank_delta = +x
  meter_delta       numeric(12,2) not null default 0,
  tank_delta        numeric(12,2) not null default 0,
  company_name      text not null,                     -- 「公司」欄：港龍／金財
  equipment_label   text,                              -- 「設備」欄：K10、K11（吊機）、鏟車、發電機
  hour_meter        numeric(10,1),                     -- 「機鐘」欄：獨立顯示，例如 35990
  event_time        time,                              -- 「時間」欄，取整到 0/5 分
  supplier_name     text,
  equipment_company text,
  variance_target   numeric(12,2),                     -- 只有順差行先有：目標值快照
  variance_base     numeric(12,2),                     -- 只有順差行先有：補數前原油量
  note              text,
  custom_fields     jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(), created_by uuid references auth.users(id),
  updated_at timestamptz not null default now(), updated_by uuid references auth.users(id),
  check (entry_type <> 'variance' or (variance_target is not null and variance_base is not null)),
  foreign key (yard_code, business_date) references public.daily_sheets
);
create unique index uq_one_variance_per_day on public.fuel_logs(yard_code, business_date) where entry_type = 'variance';

create table public.fuel_daily_balances (
  yard_code     text not null,
  business_date date not null,
  opening_meter numeric(12,2) not null,   -- 上日結餘
  opening_tank  numeric(12,2) not null,
  closing_meter numeric(12,2),            -- 今日結餘（埋數時寫入）
  closing_tank  numeric(12,2),
  computed_at   timestamptz,
  primary key (yard_code, business_date),
  foreign key (yard_code, business_date) references public.daily_sheets
);
-- 如果某個場冇油缸，喺 yards.modules 唔包含 'fuel' 就唔會開油表
