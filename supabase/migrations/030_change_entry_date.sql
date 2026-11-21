-- 修改入場日期
-- entry_date 決定雪櫃喺邊幾日嘅雪櫃表出現；declared_entry_date 係「只由今日起修改」時
-- 顯示用嘅入場日期，唔會令舊雪櫃表多咗呢隻櫃。
alter table public.internal_fridge_logs add column if not exists declared_entry_date date;

create or replace function public.change_entry_date(
  p_log_id uuid, p_date date, p_new_date date, p_backfill boolean
) returns int language plpgsql security definer set search_path = '' as $$
declare
  v_log      public.internal_fridge_logs;
  v_old      date;
  v_entry_at timestamptz;
  v_day      date;
  v_filled   int := 0;
  v_n        int;
begin
  select * into v_log from public.internal_fridge_logs where id = p_log_id for update;
  if v_log.id is null then
    raise exception '搵唔到呢隻櫃' using errcode = 'P0001';
  end if;
  if not public.can_write_yard(v_log.yard_code) then
    raise exception '你冇權限修改呢個場' using errcode = '42501';
  end if;
  perform public.assert_sheet_open(v_log.yard_code, p_date);

  if p_new_date > p_date or p_new_date < p_date - 7 then
    raise exception '入場日期只可以揀今日起計前 7 日內' using errcode = 'P0001';
  end if;
  if v_log.entry_date > p_date or (v_log.exit_date is not null and v_log.exit_date < p_date) then
    raise exception '呢隻櫃唔喺 % 嘅雪櫃表', to_char(p_date, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;

  v_old := v_log.entry_date;

  if p_backfill and p_new_date < p_date then
    v_entry_at := public.hk_ts(p_new_date, (v_log.entry_at at time zone 'Asia/Hong_Kong')::time);
    if v_log.freeze_stop_at is not null and v_log.freeze_stop_at < v_entry_at then
      raise exception '停凍時間早過新嘅入場時間，請先改停凍時間' using errcode = 'P0001';
    end if;

    for v_day in select generate_series(p_new_date, p_date - 1, interval '1 day')::date loop
      if not exists (select 1 from public.daily_sheets
                     where yard_code = v_log.yard_code and business_date = v_day) then
        raise exception '% 未有雪櫃表，冇得一併修改', to_char(v_day, 'DD/MM/YYYY') using errcode = 'P0001';
      end if;
    end loop;

    delete from public.temperature_readings where fridge_log_id = v_log.id and business_date < p_new_date;
    delete from public.fridge_daily_notes where fridge_log_id = v_log.id and business_date < p_new_date;
    delete from public.customer_fridge_logs where internal_log_id = v_log.id and business_date < p_new_date;

    update public.internal_fridge_logs
    set entry_date = p_new_date, entry_at = v_entry_at, declared_entry_date = null,
        updated_at = now(), updated_by = auth.uid()
    where id = v_log.id;

    for v_day in select generate_series(p_new_date, p_date - 1, interval '1 day')::date loop
      if v_log.set_point is not null and not exists (
        select 1 from public.temperature_readings where fridge_log_id = v_log.id and business_date = v_day
      ) then
        insert into public.temperature_readings
          (fridge_log_id, yard_code, business_date, slot_time, value, status, is_backfilled, recorded_by)
        select v_log.id, v_log.yard_code, v_day, s.slot_time, v_log.set_point, 'normal', true, auth.uid()
        from public.daily_sheet_slots s
        where s.yard_code = v_log.yard_code and s.business_date = v_day;
        get diagnostics v_n = row_count;
        v_filled := v_filled + v_n;
      end if;
      perform public.rebuild_customer_fridge_logs(v_log.yard_code, v_day, v_log.customer_id);
    end loop;

    update public.daily_sheets d
    set needs_pdf_regen = true
    where d.yard_code = v_log.yard_code and d.status = 'closed'
      and d.business_date between least(p_new_date, v_old) and p_date - 1;

    update public.daily_sheets d
    set opening_fridge_count = (
      select count(*) from public.internal_fridge_logs l
      where l.yard_code = d.yard_code and l.entry_date < d.business_date
        and (l.exit_date is null or l.exit_date >= d.business_date))
    where d.yard_code = v_log.yard_code
      and d.business_date between least(p_new_date, v_old) + 1 and p_date;
  else
    update public.internal_fridge_logs
    set declared_entry_date = nullif(p_new_date, v_log.entry_date),
        updated_at = now(), updated_by = auth.uid()
    where id = v_log.id;
  end if;

  perform public.rebuild_customer_fridge_logs(v_log.yard_code, p_date, v_log.customer_id);
  return v_filled;
end $$;

revoke execute on function public.change_entry_date(uuid, date, date, boolean) from public, anon;
grant execute on function public.change_entry_date(uuid, date, date, boolean) to authenticated;

-- 客戶雪櫃表：入場當日判斷改用實際入場日期（declared_entry_date 優先）
create or replace function public.rebuild_customer_fridge_logs(
  p_yard text, p_date date, p_customer_id uuid default null
) returns int language plpgsql security definer set search_path = '' as $$
declare
  v_sheet       public.daily_sheets;
  v_log         public.internal_fridge_logs;
  v_slot        record;
  v_reading     record;
  v_entry_day   date;
  v_entry_t     time;
  v_stop_t      time;
  v_stop_before boolean;
  v_transfer    boolean;
  v_owner_stop  boolean;
  v_owner_start boolean;
  v_last_valid  numeric;
  v_val         numeric;
  v_cells       jsonb;
  v_cell        jsonb;
  v_count       int := 0;
begin
  if not public.can_write_yard(p_yard) then
    raise exception '你冇權限' using errcode = '42501';
  end if;
  select * into v_sheet from public.daily_sheets where yard_code = p_yard and business_date = p_date;
  if v_sheet.yard_code is null then
    raise exception '% 未開日', to_char(p_date, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;

  delete from public.customer_fridge_logs
  where yard_code = p_yard and business_date = p_date
    and (p_customer_id is null or customer_id = p_customer_id);

  for v_log in
    select * from public.internal_fridge_logs
    where yard_code = p_yard and entry_date <= p_date
      and (exit_date is null or exit_date >= p_date)
      and (p_customer_id is null or customer_id = p_customer_id)
  loop
    v_entry_day := coalesce(v_log.declared_entry_date, v_log.entry_date);
    v_entry_t := case when v_entry_day = p_date
                      then (v_log.entry_at at time zone 'Asia/Hong_Kong')::time end;
    v_stop_t := case when v_log.freeze_stop_at is not null
                          and (v_log.freeze_stop_at at time zone 'Asia/Hong_Kong')::date = p_date
                     then (v_log.freeze_stop_at at time zone 'Asia/Hong_Kong')::time end;
    v_stop_before := v_log.freeze_stop_at is not null
                     and (v_log.freeze_stop_at at time zone 'Asia/Hong_Kong')::date < p_date;
    v_transfer := v_log.freeze_start_label = '過貨' and v_entry_day = p_date;

    v_last_valid := null;
    if v_entry_day < p_date then
      select nullif(c.readings ->> '_last', '')::numeric into v_last_valid
      from public.customer_fridge_logs c
      where c.internal_log_id = v_log.id and c.business_date < p_date
      order by c.business_date desc limit 1;
    end if;

    v_cells := '{}'::jsonb;
    for v_slot in
      select s.slot_time, s.forced_label, s.nil_on_transfer,
             lead(s.slot_time) over (order by s.sort_order) as next_time,
             row_number() over (order by s.sort_order) = 1 as is_first
      from public.daily_sheet_slots s
      where s.yard_code = p_yard and s.business_date = p_date
      order by s.sort_order
    loop
      v_owner_stop := v_stop_t is not null
        and (v_slot.is_first or v_stop_t >= v_slot.slot_time)
        and (v_slot.next_time is null or v_stop_t < v_slot.next_time);
      v_owner_start := v_transfer
        and (v_slot.is_first or v_entry_t >= v_slot.slot_time)
        and (v_slot.next_time is null or v_entry_t < v_slot.next_time);

      if v_sheet.typhoon = 'full'
         or (v_sheet.typhoon = 'partial' and v_slot.slot_time >= v_sheet.typhoon_off_time) then
        v_cell := jsonb_build_object('display', '打風', 'source', 'label');
      elsif v_slot.forced_label is not null then
        v_cell := jsonb_build_object('display', v_slot.forced_label, 'source', 'label');
      elsif v_sheet.closed_all_day then
        v_cell := jsonb_build_object('display', '休息', 'source', 'label');
      elsif v_stop_before or (v_stop_t is not null and not v_owner_stop and v_slot.slot_time > v_stop_t) then
        v_cell := jsonb_build_object('display', 'OUT', 'source', 'label');
      elsif v_owner_stop then
        v_cell := jsonb_build_object('display', to_char(v_stop_t, 'FMHH24:MI') || '停', 'source', 'label');
      elsif v_owner_start then
        v_cell := jsonb_build_object('display', to_char(v_entry_t, 'FMHH24:MI') || '打', 'source', 'label');
      elsif v_transfer and v_slot.slot_time < v_entry_t then
        v_cell := case when v_slot.nil_on_transfer
                       then jsonb_build_object('display', 'NIL', 'source', 'label')
                       else jsonb_build_object('display', '', 'source', 'blank') end;
      elsif v_entry_t is not null and v_slot.slot_time < v_entry_t then
        v_cell := jsonb_build_object('display', '', 'source', 'blank');
      else
        v_reading := null;
        select r.value, r.status, r.confirmed_normal into v_reading
        from public.temperature_readings r
        where r.fridge_log_id = v_log.id and r.business_date = p_date and r.slot_time = v_slot.slot_time;

        v_val := null;
        if v_reading.value is not null and v_reading.status = 'normal' then
          v_val := v_reading.value;
          v_last_valid := v_reading.value;
          v_cell := jsonb_build_object('source', 'actual', 'is_fallback', false);
        elsif coalesce(v_reading.confirmed_normal, false)
              and coalesce(v_log.set_point, v_last_valid) is not null then
          v_val := coalesce(v_log.set_point, v_last_valid);
          v_cell := jsonb_build_object('source', 'confirmed', 'is_fallback', true);
        elsif v_log.set_point is not null then
          v_val := v_log.set_point;
          v_cell := jsonb_build_object('source', 'set_point', 'is_fallback', true);
        elsif v_last_valid is not null then
          v_val := v_last_valid;
          v_cell := jsonb_build_object('source', 'previous', 'is_fallback', true);
        else
          v_cell := jsonb_build_object('display', '', 'source', 'no_source', 'is_fallback', true);
        end if;

        if v_val is not null then
          v_cell := v_cell || jsonb_build_object('display', round(v_val, 1)::numeric(4,1)::text);
        end if;
      end if;

      v_cells := v_cells || jsonb_build_object(to_char(v_slot.slot_time, 'HH24:MI'), v_cell);
    end loop;

    v_cells := v_cells || jsonb_build_object('_last', coalesce(v_last_valid::text, ''));

    insert into public.customer_fridge_logs
      (internal_log_id, container_no, customer_id, yard_code, business_date, readings)
    values
      (v_log.id, v_log.container_no, v_log.customer_id, p_yard, p_date, v_cells);
    v_count := v_count + 1;
  end loop;

  return v_count;
end $$;
