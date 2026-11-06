-- 001: extensions, enums, shared functions (arch v0.5 §1.2)
create extension if not exists pgcrypto;
create extension if not exists pg_cron;
create extension if not exists pg_net;

create type app_role               as enum ('admin','staff','readonly');
create type config_scope           as enum ('global','venue','customer');
create type sheet_status           as enum ('open','closed');
create type typhoon_mode           as enum ('none','partial','full');
create type reading_status         as enum ('normal','alarm','defrost','not_visible','tripped','rotating_plug');
                                   -- 正常 / 警報 / 溶雪 / 睇唔到 / 跳制 / 輪插
create type transfer_date_mode     as enum ('before','today','after');
create type transfer_container_type as enum ('reefer','steel');   -- 雪櫃 / 鐵櫃
create type freeze_option          as enum ('freeze','no_freeze'); -- 打凍 / 唔打凍
create type fuel_entry_type        as enum ('refill','consumption','adjustment','variance');
create type pdf_doc_type           as enum ('internal_fridge','customer_fridge','cargo_transfer','fuel');
create type holiday_mode           as enum ('rest','specified_slots');

-- 角色只可以由 service role 寫入 app_metadata，用戶自己改唔到
create or replace function public.current_app_role() returns app_role
language sql stable as $$
  select nullif(auth.jwt() -> 'app_metadata' ->> 'role', '')::app_role
$$;
create or replace function public.is_admin()  returns boolean language sql stable as $$ select public.current_app_role() = 'admin' $$;
create or replace function public.can_write() returns boolean language sql stable as $$ select public.current_app_role() in ('admin','staff') $$;
create or replace function public.can_read()  returns boolean language sql stable as $$ select public.current_app_role() is not null $$;

-- ISO 6346 驗證；私家櫃以 * 開頭，跳過驗證
create or replace function public.is_valid_container_no(p text) returns boolean
language plpgsql immutable as $$
declare
  letters constant text  := 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  vals    constant int[] := array[10,12,13,14,15,16,17,18,19,20,21,23,24,25,26,27,28,29,30,31,32,34,35,36,37,38];
  s int := 0; v int; c text;
begin
  if p like '*%' then return length(p) between 2 and 20; end if;
  if p !~ '^[A-Z]{4}[0-9]{7}$' then return false; end if;
  for i in 1..10 loop
    c := substr(p, i, 1);
    v := case when i <= 4 then vals[position(c in letters)] else c::int end;
    s := s + v * (1 << (i - 1));
  end loop;
  return (s % 11) % 10 = substr(p, 11, 1)::int;
end $$;

-- 0/5 分取整（模式由設定 time.rounding_mode 決定，DB 端用作最後防線）
create or replace function public.round_to_5min(ts timestamptz, mode text default 'nearest')
returns timestamptz language sql immutable as $$
  select case mode
    when 'ceil' then date_trunc('minute', ts)
                     + make_interval(mins => (5 - extract(minute from ts)::int % 5) % 5)
    else to_timestamp(round(extract(epoch from ts) / 300) * 300)
  end
$$;

-- 中文筆劃排序（ICU）
create collation if not exists zh_stroke (provider = icu, locale = 'zh-Hant-TW-u-co-stroke');
