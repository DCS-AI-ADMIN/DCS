-- 010: fridge day operations (open day, check-in / check-out, readings, remarks)
-- 多表連動嘅寫入全部經 security definer RPC，喺單一 transaction 完成（arch §2）

create or replace function public.hk_today()
returns date language sql stable set search_path = '' as $$
  select (now() at time zone 'Asia/Hong_Kong')::date
$$;

create or replace function public.hk_ts(p_date date, p_time time)
returns timestamptz language sql immutable set search_path = '' as $$
  select public.round_to_5min((p_date + p_time) at time zone 'Asia/Hong_Kong', 'nearest')
$$;

-- 開日：第一張係 bootstrap；之後只可以開「最後一日 + 1」（埋數流程喺之後 Phase 取代）
create or replace function public.open_day(p_yard text, p_date date)
returns date language plpgsql security definer set search_path = '' as $$
declare
  v_last  date;
  v_via   text;
  v_count int;
begin
  if not public.can_write_yard(p_yard) then
    raise exception '你冇權限喺呢個場開日' using errcode = '42501';
  end if;
  if p_date > public.hk_today() + 1 then
    raise exception '唔可以開未來日子' using errcode = 'P0001';
  end if;

  select max(business_date) into v_last from public.daily_sheets where yard_code = p_yard;
  if v_last is null then
    v_via := 'bootstrap';
  elsif p_date = v_last + 1 then
    v_via := 'backfill';
  else
    raise exception '只可以開 % 之後嘅下一日', to_char(v_last, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;

  select count(*) into v_count
  from public.internal_fridge_logs
  where yard_code = p_yard and entry_date < p_date and (exit_date is null or exit_date >= p_date);

  insert into public.daily_sheets (yard_code, business_date, opening_fridge_count, created_via)
  values (p_yard, p_date, v_count, v_via);

  insert into public.daily_sheet_slots (yard_code, business_date, slot_time, label, sort_order, nil_on_transfer)
  select yard_code, p_date, slot_time, label, sort_order, nil_on_transfer
  from public.reading_slots
  where yard_code = p_yard and is_active;

  return p_date;
end $$;

create or replace function public.assert_sheet_open(p_yard text, p_date date)
returns void language plpgsql stable security definer set search_path = '' as $$
declare v_status public.sheet_status;
begin
  select status into v_status from public.daily_sheets where yard_code = p_yard and business_date = p_date;
  if v_status is null then
    raise exception '% 未開日', to_char(p_date, 'DD/MM/YYYY') using errcode = 'P0001';
  elsif v_status = 'closed' then
    raise exception '% 已經埋數，唔可以再改', to_char(p_date, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;
end $$;

create or replace function public.check_in(
  p_yard text, p_date date, p_container_no text, p_customer_id uuid,
  p_set_point numeric, p_entry_time time
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_no    text := upper(regexp_replace(coalesce(p_container_no, ''), '\s', '', 'g'));
  v_other text;
  v_id    uuid;
begin
  if not public.can_write_yard(p_yard) then
    raise exception '你冇權限喺呢個場入場' using errcode = '42501';
  end if;
  perform public.assert_sheet_open(p_yard, p_date);

  if not public.is_valid_container_no(v_no) then
    raise exception '櫃號 % 格式或者校驗碼唔啱', v_no using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.customers where id = p_customer_id and is_active) then
    raise exception '請揀有效客戶' using errcode = 'P0001';
  end if;
  if p_set_point is not null and (p_set_point < -40 or p_set_point > 40) then
    raise exception 'Set Point 要喺 -40 至 40 之間' using errcode = 'P0001';
  end if;

  select yard_code into v_other from public.internal_fridge_logs where container_no = v_no and exit_at is null;
  if v_other is not null then
    raise exception '櫃號 % 已經喺 % 場在場', v_no, v_other using errcode = 'P0001';
  end if;

  insert into public.internal_fridge_logs
    (yard_code, container_no, customer_id, set_point, entry_date, entry_at, created_by, updated_by)
  values
    (p_yard, v_no, p_customer_id, p_set_point, p_date, public.hk_ts(p_date, p_entry_time), auth.uid(), auth.uid())
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.check_out(
  p_log_id uuid, p_date date, p_exit_time time, p_exit_label text
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_log  public.internal_fridge_logs;
  v_exit timestamptz := public.hk_ts(p_date, p_exit_time);
begin
  select * into v_log from public.internal_fridge_logs where id = p_log_id for update;
  if v_log.id is null then raise exception '搵唔到紀錄' using errcode = 'P0001'; end if;
  if not public.can_write_yard(v_log.yard_code) then
    raise exception '你冇權限喺呢個場離場' using errcode = '42501';
  end if;
  if v_log.exit_at is not null then raise exception '呢隻櫃已經離場' using errcode = 'P0001'; end if;
  perform public.assert_sheet_open(v_log.yard_code, p_date);
  if v_exit < v_log.entry_at then
    raise exception '離場時間唔可以早過入場時間' using errcode = 'P0001';
  end if;

  update public.internal_fridge_logs set
    exit_date      = p_date,
    exit_at        = v_exit,
    exit_label     = nullif(trim(p_exit_label), ''),
    freeze_stop_at = case when freeze_stop_manual then freeze_stop_at
                          else public.default_freeze_stop(entry_at, v_exit) end,
    updated_at     = now(),
    updated_by     = auth.uid()
  where id = p_log_id;
end $$;

create or replace function public.undo_check_out(p_log_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_log public.internal_fridge_logs;
begin
  select * into v_log from public.internal_fridge_logs where id = p_log_id for update;
  if v_log.id is null then raise exception '搵唔到紀錄' using errcode = 'P0001'; end if;
  if not public.can_write_yard(v_log.yard_code) then
    raise exception '你冇權限' using errcode = '42501';
  end if;
  if v_log.exit_at is null then raise exception '呢隻櫃仲未離場' using errcode = 'P0001'; end if;
  perform public.assert_sheet_open(v_log.yard_code, v_log.exit_date);
  if exists (select 1 from public.internal_fridge_logs
             where container_no = v_log.container_no and exit_at is null) then
    raise exception '櫃號 % 已經再次入場，唔可以取消離場', v_log.container_no using errcode = 'P0001';
  end if;

  update public.internal_fridge_logs set
    exit_date = null, exit_at = null, exit_label = null,
    freeze_stop_at = case when freeze_stop_manual then freeze_stop_at else null end,
    updated_at = now(), updated_by = auth.uid()
  where id = p_log_id;
end $$;

-- 只可以刪除即日入場而且未有溫度紀錄嘅櫃（入錯櫃用）
create or replace function public.delete_check_in(p_log_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_log public.internal_fridge_logs;
begin
  select * into v_log from public.internal_fridge_logs where id = p_log_id for update;
  if v_log.id is null then raise exception '搵唔到紀錄' using errcode = 'P0001'; end if;
  if not public.can_write_yard(v_log.yard_code) then
    raise exception '你冇權限' using errcode = '42501';
  end if;
  perform public.assert_sheet_open(v_log.yard_code, v_log.entry_date);
  if v_log.exit_at is not null then raise exception '已經離場嘅櫃唔可以刪除' using errcode = 'P0001'; end if;
  if v_log.source <> 'check_in' then raise exception '過貨匯入嘅櫃唔可以喺度刪除' using errcode = 'P0001'; end if;
  if exists (select 1 from public.temperature_readings where fridge_log_id = p_log_id) then
    raise exception '已經有溫度紀錄，請改用離場' using errcode = 'P0001';
  end if;
  delete from public.internal_fridge_logs where id = p_log_id;
end $$;

-- 抄溫：value 同 status 都係空（normal + null）就當清除
create or replace function public.save_reading(
  p_log_id uuid, p_date date, p_slot time,
  p_value numeric, p_status public.reading_status, p_client_mutation_id uuid default null
) returns void language plpgsql security definer set search_path = '' as $$
declare v_log public.internal_fridge_logs;
begin
  select * into v_log from public.internal_fridge_logs where id = p_log_id;
  if v_log.id is null then raise exception '搵唔到紀錄' using errcode = 'P0001'; end if;
  if not public.can_write_yard(v_log.yard_code) then
    raise exception '你冇權限抄溫' using errcode = '42501';
  end if;
  perform public.assert_sheet_open(v_log.yard_code, p_date);
  if p_date < v_log.entry_date or (v_log.exit_date is not null and p_date > v_log.exit_date) then
    raise exception '呢隻櫃喺 % 唔在場', to_char(p_date, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.daily_sheet_slots
                 where yard_code = v_log.yard_code and business_date = p_date and slot_time = p_slot) then
    raise exception '冇呢個抄溫時段' using errcode = 'P0001';
  end if;
  if p_value is not null and (p_value < -40 or p_value > 40) then
    raise exception '溫度要喺 -40 至 40 之間' using errcode = 'P0001';
  end if;

  if p_value is null and p_status = 'normal' then
    delete from public.temperature_readings
    where fridge_log_id = p_log_id and business_date = p_date and slot_time = p_slot;
    return;
  end if;

  insert into public.temperature_readings
    (fridge_log_id, yard_code, business_date, slot_time, value, status, client_mutation_id, recorded_at, recorded_by)
  values
    (p_log_id, v_log.yard_code, p_date, p_slot, p_value, p_status, p_client_mutation_id, now(), auth.uid())
  on conflict (fridge_log_id, business_date, slot_time) do update set
    value = excluded.value, status = excluded.status,
    client_mutation_id = excluded.client_mutation_id,
    recorded_at = now(), recorded_by = auth.uid();
end $$;

create or replace function public.save_remark(p_log_id uuid, p_date date, p_remark text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_log public.internal_fridge_logs;
begin
  select * into v_log from public.internal_fridge_logs where id = p_log_id;
  if v_log.id is null then raise exception '搵唔到紀錄' using errcode = 'P0001'; end if;
  if not public.can_write_yard(v_log.yard_code) then
    raise exception '你冇權限' using errcode = '42501';
  end if;
  perform public.assert_sheet_open(v_log.yard_code, p_date);

  if nullif(trim(p_remark), '') is null then
    delete from public.fridge_daily_notes where fridge_log_id = p_log_id and business_date = p_date;
  else
    insert into public.fridge_daily_notes (fridge_log_id, yard_code, business_date, remark, updated_at, updated_by)
    values (p_log_id, v_log.yard_code, p_date, left(trim(p_remark), 200), now(), auth.uid())
    on conflict (fridge_log_id, business_date) do update set
      remark = excluded.remark, updated_at = now(), updated_by = auth.uid();
  end if;
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'open_day(text, date)',
    'assert_sheet_open(text, date)',
    'check_in(text, date, text, uuid, numeric, time)',
    'check_out(uuid, date, time, text)',
    'undo_check_out(uuid)',
    'delete_check_in(uuid)',
    'save_reading(uuid, date, time, numeric, public.reading_status, uuid)',
    'save_remark(uuid, date, text)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
