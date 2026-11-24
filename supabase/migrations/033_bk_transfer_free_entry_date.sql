-- BK 可以設定為「過貨」；修改入場日期可以自由揀日子，只有最近 7 日先可以一併修改舊紀錄
alter table public.internal_fridge_logs
  add column if not exists bk_transfer boolean not null default false;

create or replace function public.change_entry_date(
  p_log_id uuid, p_date date, p_new_date date, p_backfill boolean, p_new_time time default null
) returns int language plpgsql security definer set search_path = '' as $$
declare
  v_log      public.internal_fridge_logs;
  v_old      date;
  v_time     time;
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

  if p_new_date > p_date then
    raise exception '入場日期唔可以遲過 %', to_char(p_date, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;
  if p_backfill and p_new_date < p_date - 7 then
    raise exception '7 日前嘅入場日期只可以由今日起修改' using errcode = 'P0001';
  end if;
  if v_log.entry_date > p_date or (v_log.exit_date is not null and v_log.exit_date < p_date) then
    raise exception '呢隻櫃唔喺 % 嘅雪櫃表', to_char(p_date, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;

  v_old := v_log.entry_date;
  v_time := coalesce(p_new_time, (v_log.entry_at at time zone 'Asia/Hong_Kong')::time);

  if p_backfill and p_new_date < p_date then
    v_entry_at := public.hk_ts(p_new_date, v_time);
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
    -- 只由今日起：入場時間照改，日期部分保持 entry_date，唔郁舊雪櫃表
    v_entry_at := public.hk_ts(v_log.entry_date, v_time);
    if v_log.freeze_stop_at is not null and v_log.freeze_stop_at < v_entry_at then
      raise exception '停凍時間早過新嘅入場時間，請先改停凍時間' using errcode = 'P0001';
    end if;

    update public.internal_fridge_logs
    set declared_entry_date = nullif(p_new_date, v_log.entry_date),
        entry_at = v_entry_at,
        updated_at = now(), updated_by = auth.uid()
    where id = v_log.id;
  end if;

  perform public.rebuild_customer_fridge_logs(v_log.yard_code, p_date, v_log.customer_id);
  return v_filled;
end $$;

revoke execute on function public.change_entry_date(uuid, date, date, boolean, time) from public, anon;
grant execute on function public.change_entry_date(uuid, date, date, boolean, time) to authenticated;
