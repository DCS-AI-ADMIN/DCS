-- 002: users, customers, yards, config center (§1.3–1.4)
create table public.profiles (
  user_id       uuid primary key references auth.users(id) on delete cascade,
  display_name  text not null,
  phone         text,
  yard_codes    text[] not null default '{}',   -- staff 可寫嘅場，例如 {K} 或 {K,T}；admin 唔受限制
  default_yard  text,                           -- 登入後預設場
  is_active     boolean not null default true,
  custom_fields jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);  -- role 唔存喺呢度，以 app_metadata 為準，避免同 JWT 不一致

-- 場：預設 K、T 兩個，各自獨立開日、埋數、油缸同 PDF（✅ Q21）
create table public.yards (
  code          text primary key check (code ~ '^[A-Z]{1,3}$'),  -- 'K'、'T'
  name          text not null,              -- 文件 FROM：葵涌港龍、青衣港龍
  address       text not null,              -- PDF 抬頭地址
  email         text not null,              -- k@dragoncontainer.com.hk / t@...
  tel           text,
  fax           text,                       -- K 2744 3812、T 2432 3006
  sort_order    int  not null default 0,
  modules       text[] not null default '{fridge,transfer,fuel,route_map}',  -- 該場開放嘅功能
  is_active     boolean not null default true,
  custom_fields jsonb not null default '{}'::jsonb
);
-- 種子：('K','葵涌港龍',...,sort_order 1)、('T','青衣港龍',...,sort_order 2)
alter table public.profiles add constraint fk_profile_default_yard
  foreign key (default_yard) references public.yards(code);

create table public.customers (
  id                   uuid primary key default gen_random_uuid(),
  name                 text not null collate zh_stroke unique,
  short_code           text not null unique
                       check (short_code ~ '^[A-Z0-9][A-Z0-9_-]{0,19}$'),  -- 英文簡寫，用做 PDF 檔名；只限 admin 修改
  is_vip               boolean not null default false,
  vip_order            int,
  print_customer_sheet boolean not null default false,  -- 需要列印客戶雪櫃表
  po_required          boolean not null default false,   -- true = 客戶雪櫃表多一欄 P.O（例如 領匯(M)）
  po_requirement       text,
  doc_title            text,                -- 文件 TO: 抬頭，例如「東成 (偉成)」、「亞洲鮮品」；null 就��� name
  fax                  text,                -- 樣本：東成 2770 7686
  tel                  text,                -- 樣本：亞洲 27830302 / 90338495 黃
  emails               text[] not null default '{}',
  is_active            boolean not null default true,
  custom_fields        jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(), created_by uuid references auth.users(id),
  updated_at timestamptz not null default now(), updated_by uuid references auth.users(id),
  constraint vip_needs_order check (not is_vip or vip_order is not null)
);
create unique index uq_vip_order on public.customers(vip_order) where is_vip;

-- 底位：每個場各自一套
create table public.yard_bays (
  yard_code          text not null references public.yards(code),
  code               text not null,                       -- A2, A3, A4, D8 ...
  route_order        int  not null,                       -- 抄溫次序（場內）
  row_count          int  not null default 3 check (row_count between 1 and 30),
  max_tier           int  not null default 4 check (max_tier between 1 and 9),
  first_row_max_tier int  not null default 3,
  is_active          boolean not null default true,
  custom_fields      jsonb not null default '{}'::jsonb,
  primary key (yard_code, code),
  unique (yard_code, route_order),
  check (first_row_max_tier <= max_tier)
);
-- 種子：K 場 A2(1) A3(2) A4(3) D8(4) D7(5) D6(6) D5(7) D4(8)；T 場底位由 admin 喺設定頁加

create table public.config_entries (
  id         uuid primary key default gen_random_uuid(),
  scope      config_scope not null,
  scope_ref  text,        -- global: null ; venue: yards.code（例如 'K'）; customer: customers.id
  key        text not null,   -- 例如 'fuel.variance_target'、'mail.send_time'
  value      jsonb not null,
  version    int  not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id),
  unique nulls not distinct (scope, scope_ref, key),
  check ((scope = 'global') = (scope_ref is null))
);
-- 例子：fuel.variance_target 可以 K、T 各設一個值；mail.send_time 用 global 就兩個場共用

create table public.config_history (
  id         bigint generated always as identity primary key,
  entry_id   uuid,
  scope      config_scope not null,
  scope_ref  text,
  key        text not null,
  version    int  not null,
  old_value  jsonb,
  new_value  jsonb,
  action     text not null check (action in ('insert','update','delete','rollback')),
  changed_at timestamptz not null default now(),
  changed_by uuid references auth.users(id)
);
-- trigger：config_entries 每次 insert/update/delete 都寫一行 history，同時 version + 1
-- rpc rollback_config(history_id)：將 old_value 寫返入去，action 記做 'rollback'
-- rpc resolve_config(key, yard_code, customer_id default null)：解析次序 customer → venue(yard) → global

create table public.field_definitions (        -- 動態欄位定義（custom_fields 嘅 schema）
  id           uuid primary key default gen_random_uuid(),
  target_table text not null check (target_table in
                 ('internal_fridge_logs','customer_fridge_logs','cargo_transfers','fuel_logs','customers')),
  field_key    text not null check (field_key ~ '^[a-z][a-z0-9_]{0,40}$'),
  label        text not null,
  data_type    text not null check (data_type in ('text','number','date','boolean','select')),
  options      jsonb not null default '[]'::jsonb,
  is_required  boolean not null default false,
  show_in_pdf  boolean not null default false,
  sort_order   int not null default 0,
  is_active    boolean not null default true,
  unique (target_table, field_key)
);

create table public.reading_slots (            -- 抄溫時間點主檔（每個場一套，種子兩場相同）
  yard_code        text not null references public.yards(code),
  slot_time        time not null,              -- 07:30, 10:30, 13:30, 16:30, 19:30, 21:30
  label            text not null,
  sort_order       int  not null,
  nil_on_transfer  boolean not null default false,  -- 過貨打凍櫃喺呢個時段顯示 NIL（07:30、10:30）
  is_active        boolean not null default true,
  primary key (yard_code, slot_time)
);

create table public.holiday_periods (          -- 新年休息
  id              uuid primary key default gen_random_uuid(),
  name            text not null,
  yard_code       text references public.yards(code),   -- null = 兩個場都適用
  start_date      date not null,
  end_date        date not null,
  mode            holiday_mode not null,
  specified_slots time[] not null default '{}',
  check (end_date >= start_date),
  check (mode = 'rest' or cardinality(specified_slots) > 0)
);  -- trigger 防止同一個場（或者 null 同任何場）日期區間重疊
