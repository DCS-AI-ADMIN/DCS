-- 006: route maps, OCR, PDF, email, audit (§1.10–1.11)
create table public.route_maps (
  id            uuid primary key default gen_random_uuid(),
  yard_code     text not null,
  business_date date not null,
  status        text not null default 'draft' check (status in ('draft','published')),
  updated_at    timestamptz not null default now(),
  updated_by    uuid references auth.users(id),
  unique (yard_code, business_date),
  foreign key (yard_code, business_date) references public.daily_sheets
);

create table public.ocr_uploads (
  id            uuid primary key default gen_random_uuid(),
  route_map_id  uuid not null references public.route_maps(id) on delete cascade,
  storage_path  text not null,            -- ocr-images/{yard}/{date}/...，原圖保留備查
  engine        text not null,            -- 'tesseract' / 'vision'
  raw_text      text,
  candidates    jsonb not null default '[]'::jsonb,   -- [{text, confidence, valid}]
  status        text not null default 'pending' check (status in ('pending','reviewed','applied')),
  created_at timestamptz not null default now(), created_by uuid references auth.users(id)
);

create table public.route_positions (
  id            uuid primary key default gen_random_uuid(),
  route_map_id  uuid not null references public.route_maps(id) on delete cascade,
  yard_code     text not null,             -- trigger 由 route_map 抄過嚟
  bay_code      text not null,
  row_no        int  not null,
  tier          int  not null check (tier between 1 and 9),
  sequence      int  not null,             -- 按底 → 行（大行數先）→ 樓自動計
  fridge_log_id uuid not null references public.internal_fridge_logs(id),
  source        text not null default 'manual' check (source in ('manual','ocr')),
  ocr_upload_id uuid references public.ocr_uploads(id),
  unique (route_map_id, bay_code, row_no, tier),
  unique (route_map_id, fridge_log_id),    -- 重複櫃號提示
  foreign key (yard_code, bay_code) references public.yard_bays
);
-- trigger：檢查 row_no <= bay.row_count，同埋 row_no = 1 時 tier <= first_row_max_tier；
--          fridge_log 嘅 yard_code 必須同 route_map 一樣（唔可以將 T 場嘅櫃擺入 K 場路線圖）

create table public.pdf_documents (
  id               uuid primary key default gen_random_uuid(),
  doc_type         pdf_doc_type not null,
  yard_code        text not null,
  business_date    date not null,
  customer_id      uuid references public.customers(id),
  storage_path     text not null unique,   -- 見 1.12：pdfs/{yard}/{date}/...
  display_name     text not null,          -- 客戶表：{short_code}_K_2026-06-11.pdf；內部表：FRIDGE_K_2026-06-11.pdf
  revision         int  not null default 1,          -- 每覆蓋一次 +1
  generated_at     timestamptz not null default now(),
  generated_by     uuid references auth.users(id),
  unique nulls not distinct (doc_type, yard_code, business_date, customer_id),
  foreign key (yard_code, business_date) references public.daily_sheets
);

create table public.email_dispatches (
  id            uuid primary key default gen_random_uuid(),
  yard_code     text not null references public.yards(code),   -- 寄件 Reply-To 用該場電郵
  business_date date not null,
  kind          text not null check (kind in ('internal_bundle','customer_sheet')),
  recipient     text not null,
  pdf_ids       uuid[] not null,
  status        text not null default 'pending' check (status in ('pending','sent','failed')),
  provider_id   text,
  error         text,
  sent_at       timestamptz,
  unique (yard_code, business_date, kind, recipient)    -- 防止重複寄；每個場埋數後各自寄
);

create table public.audit_logs (               -- 所有核心表通用 trigger
  id         bigint generated always as identity primary key,
  table_name text not null,
  row_pk     text not null,
  action     text not null check (action in ('insert','update','delete')),
  old_row    jsonb,
  new_row    jsonb,
  business_date date,
  is_retroactive boolean not null default false,   -- 改咗已經埋數嘅日子
  changed_at timestamptz not null default now(),
  changed_by uuid
);
create index ix_audit_lookup on public.audit_logs(table_name, row_pk, changed_at desc);
