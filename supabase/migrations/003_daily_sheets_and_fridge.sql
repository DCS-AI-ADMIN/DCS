-- 003: daily sheets, internal & customer fridge logs (§1.5–1.7)
create table public.daily_sheets (
  yard_code            text not null references public.yards(code),
  business_date        date not null,
  status               sheet_status not null default 'open',
  opening_fridge_count int  not null default 0,          -- 今日在場（由上日埋數計出）
  typhoon              typhoon_mode not null default 'none',
  typhoon_off_time     time,                             -- 即日打風：放工時間
  closed_all_day       boolean not null default false,   -- 全日未營業
  created_via          text not null check (created_via in ('closing','backfill','bootstrap')),
  holiday_period_id    uuid references public.holiday_periods(id),
  needs_pdf_regen      boolean not null default false,   -- 追溯修改之後設為 true
  morning_signer_id    uuid references public.profiles(user_id),  -- 雪櫃表「早更簽署」
  night_signer_id      uuid references public.profiles(user_id),  -- 雪櫃表「夜更簽署」
  fuel_signer_id       uuid references public.profiles(user_id),  -- 油表「簽署」（樣本：���／義／健／柯／ETHAN）
  closed_at            timestamptz,
  closed_by            uuid references auth.users(id),
  custom_fields        jsonb not null default '{}'::jsonb,
  primary key (yard_code, business_date),
  check (typhoon <> 'partial' or typhoon_off_time is not null),
  check ((status = 'closed') = (closed_at is not null))
);
-- K 場同 T 場可以喺唔同日子：例如 K 已經埋咗 31/10，T 仲喺 30/10 補數，互不影響

create table public.daily_sheet_slots (        -- 開日時從 reading_slots 加假期規則做快照
  yard_code       text not null,
  business_date   date not null,
  slot_time       time not null,
  label           text not null,
  sort_order      int  not null,
  nil_on_transfer boolean not null,
  forced_label    text,                        -- '打風' / '休息'（顯示用覆寫）
  primary key (yard_code, business_date, slot_time),
  foreign key (yard_code, business_date) references public.daily_sheets on delete cascade
);

create table public.internal_fridge_logs (
  id                      uuid primary key default gen_random_uuid(),
  yard_code               text not null references public.yards(code),
  container_no            text not null check (public.is_valid_container_no(container_no)),
  is_private              boolean generated always as (container_no like '*%') stored,
  customer_id             uuid not null references public.customers(id),
  set_point               numeric(4,1),
  entry_date              date not null,
  entry_at                timestamptz not null,
  freeze_start_label      text,          -- '過貨'（由過貨打凍匯入）
  freeze_stop_at          timestamptz,
  freeze_stop_manual      boolean not null default false,   -- true = 用戶手動改過，離場時唔會再自動覆蓋
  exit_date               date,
  exit_at                 timestamptz,
  exit_label              text,          -- '過貨'
  source                  text not null default 'check_in' check (source in ('check_in','transfer_freeze')),
  source_transfer_pair_id uuid,          -- FK 喺 1.8 補上
  transferred_out         boolean not null default false,   -- 原重櫃已經過貨
  custom_fields           jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(), created_by uuid references auth.users(id),
  updated_at timestamptz not null default now(), updated_by uuid references auth.users(id),
  check (freeze_stop_at is null or freeze_stop_at >= entry_at),   -- 唯一硬性限制；其餘由用戶自由修改
  check (exit_at is null or exit_at >= entry_at),
  check ((exit_at is null) = (exit_date is null)),
  foreign key (yard_code, entry_date) references public.daily_sheets,
  foreign key (yard_code, exit_date)  references public.daily_sheets
);

-- 規格問題 B：停凍預設值 = min(離場時間, 離場當日嘅入場時刻)，而且唔早過入���時間
create or replace function public.default_freeze_stop(p_entry_at timestamptz, p_exit_at timestamptz)
returns timestamptz language sql immutable as $$
  select greatest(
    p_entry_at,
    least(
      p_exit_at,
      ((p_exit_at at time zone 'Asia/Hong_Kong')::date
        + (p_entry_at at time zone 'Asia/Hong_Kong')::time) at time zone 'Asia/Hong_Kong'
    )
  )
$$;
-- 例子：6/1 11:00 入場
--   6/5 15:00 離場 → 停凍 6/5 11:00
--   6/5 09:00 離場 → 停凍 6/5 09:00
--   6/1 15:00 即日離場 → 停凍 6/1 11:00
-- trigger：離場（exit_at 由 null 變有值）而 freeze_stop_manual = false 時，自動寫入預設值；
-- 用戶喺 UI 改停凍時間就設 freeze_stop_manual = true，並記入 audit_logs。
-- UI 提供「重設為預設值」按鈕（將 freeze_stop_manual 改返 false 並重算）。
-- 全域唯一（唔分場）：同一隻櫃唔可以同時喺 K 場同 T 場在場；要轉場就先喺原場離場
create unique index uq_container_on_site on public.internal_fridge_logs(container_no) where exit_at is null;
create index ix_ifl_dates on public.internal_fridge_logs(yard_code, entry_date, exit_date);
create index ix_ifl_customer on public.internal_fridge_logs(customer_id);

create table public.temperature_readings (
  id                 uuid primary key default gen_random_uuid(),
  fridge_log_id      uuid not null references public.internal_fridge_logs(id) on delete cascade,
  yard_code          text not null,     -- trigger 由 fridge_log 抄過嚟，唔畀改
  business_date      date not null,
  slot_time          time not null,
  value              numeric(4,1),
  status             reading_status not null default 'normal',
  is_backfilled      boolean not null default false,
  client_mutation_id uuid unique,      -- 離線同步去重（idempotency）
  recorded_at        timestamptz not null default now(),
  recorded_by        uuid references auth.users(id),
  foreign key (yard_code, business_date, slot_time) references public.daily_sheet_slots,
  unique (fridge_log_id, business_date, slot_time),
  check (status not in ('normal') or value is not null),
  check (value is null or value between -40 and 40)
);

create table public.fridge_daily_notes (       -- 備註：只喺內部表最右欄顯示
  fridge_log_id uuid not null references public.internal_fridge_logs(id) on delete cascade,
  yard_code     text not null,
  business_date date not null,
  remark        text not null,
  updated_at    timestamptz not null default now(),
  updated_by    uuid references auth.users(id),
  primary key (fridge_log_id, business_date),
  foreign key (yard_code, business_date) references public.daily_sheets
);

create table public.customer_fridge_logs (
  id              uuid primary key default gen_random_uuid(),
  internal_log_id uuid not null references public.internal_fridge_logs(id) on delete cascade,
  container_no    text not null,
  customer_id     uuid not null references public.customers(id),
  yard_code       text not null,
  business_date   date not null,
  readings        jsonb not null default '{}'::jsonb,
  -- {"07:30": {"display": "-18.0", "source": "actual|set_point|previous|label|blank"}, ...}
  generated_at    timestamptz not null default now(),
  custom_fields   jsonb not null default '{}'::jsonb,
  unique (internal_log_id, business_date),
  foreign key (yard_code, business_date) references public.daily_sheets
);
create index ix_cfl_customer_date on public.customer_fridge_logs(yard_code, customer_id, business_date);
-- 同一個客戶喺 K、T 兩個場都有櫃，就出兩張客戶雪櫃表（FROM 分別係葵涌港龍、青衣港龍）
-- 只可以由 security definer 嘅 rpc rebuild_customer_fridge_logs(p_yard, p_date, p_customer_id default null) 寫入
-- 觸發時機：溫度保存、離場、埋數、追溯修改
