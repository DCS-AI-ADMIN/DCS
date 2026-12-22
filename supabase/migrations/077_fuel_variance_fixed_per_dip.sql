-- 每次出油令油缸低於目標，另加一筆固定順差，補回目標。
-- 已寫入的順差數字唔會再加大；之後再跌低就再加一筆。
-- 入油唔會令已有順差消失。出油入錯刪走後，剩餘順差仍要人手刪除。

drop index if exists public.uq_one_variance_per_day;

create or replace function public.apply_fuel_variance_gaps(p_yard text, p_date date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_target numeric(12,2);
  v_tank numeric(12,2);
  v_log record;
  v_seq int;
  v_next_type public.fuel_entry_type;
  v_gap numeric(12,2);
begin
  if not exists (
    select 1 from public.daily_sheets
    where yard_code = p_yard and business_date = p_date and status = 'open'
  ) then
    return;
  end if;

  -- ensure_fuel_balance checks the caller; migration repair already has a balance row.
  if not exists (
    select 1 from public.fuel_daily_balances
    where yard_code = p_yard and business_date = p_date
  ) then
    perform public.ensure_fuel_balance(p_yard, p_date);
  end if;

  begin
    v_target := coalesce(
      (public.resolve_config('fuel.variance_target', p_yard, null))::text::numeric,
      150
    );
  exception when others then
    v_target := 150;
  end;

  if v_target is null or v_target <= 0 then
    perform public.cascade_fuel_balances(p_yard, p_date);
    return;
  end if;

  select opening_tank into v_tank
  from public.fuel_daily_balances
  where yard_code = p_yard and business_date = p_date;
  v_tank := coalesce(v_tank, 0);

  -- Snapshot order first: later inserts must not change this walk.
  for v_log in
    select fuel_log_id, day_seq, entry_type, tank_delta, affects_tank
    from public.fuel_logs
    where yard_code = p_yard and business_date = p_date
    order by day_seq, fuel_log_no
  loop
    if v_log.affects_tank then
      v_tank := v_tank + coalesce(v_log.tank_delta, 0);
    end if;

    if v_log.entry_type = 'variance' or not v_log.affects_tank then
      continue;
    end if;

    if v_tank >= v_target then
      continue;
    end if;

    -- day_seq may have shifted after an earlier insert; use the live value.
    select day_seq into v_seq
    from public.fuel_logs
    where fuel_log_id = v_log.fuel_log_id;

    select entry_type into v_next_type
    from public.fuel_logs
    where yard_code = p_yard
      and business_date = p_date
      and day_seq > v_seq
    order by day_seq, fuel_log_no
    limit 1;

    -- Already has a fixed 順差 immediately after this dip. Do not enlarge it.
    if v_next_type = 'variance' then
      continue;
    end if;

    v_gap := v_target - v_tank;

    update public.fuel_logs
    set day_seq = day_seq + 100000
    where yard_code = p_yard
      and business_date = p_date
      and day_seq > v_seq;

    insert into public.fuel_logs (
      yard_code, business_date, day_seq, entry_type, meter_delta, tank_delta,
      company_name, variance_target, variance_base, note, affects_tank,
      created_by, updated_by
    ) values (
      p_yard, p_date, v_seq + 1, 'variance', 0, v_gap,
      '系統', v_target, v_tank, '油缸低於目標自動補順差', true,
      auth.uid(), auth.uid()
    );

    update public.fuel_logs
    set day_seq = day_seq - 100000 + 1
    where yard_code = p_yard
      and business_date = p_date
      and day_seq > 100000;

    v_tank := v_target;
  end loop;

  perform public.cascade_fuel_balances(p_yard, p_date);
end $$;

create or replace function public.sync_auto_fuel_variance(p_yard text, p_date date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if session_user not in ('postgres', 'supabase_admin')
     and not public.can_write_yard(p_yard) then
    return;
  end if;

  perform public.apply_fuel_variance_gaps(p_yard, p_date);
end $$;

revoke execute on function public.apply_fuel_variance_gaps(text, date) from public, anon, authenticated;
revoke execute on function public.sync_auto_fuel_variance(text, date) from public, anon;
grant execute on function public.sync_auto_fuel_variance(text, date) to authenticated;

-- Open days may still hold one enlarged 順差 from the old one-row rule.
-- Rebuild those rows from the day's 用油／入油. Closed days stay as recorded.
do $$
declare
  v_day record;
begin
  delete from public.fuel_logs fl
  using public.daily_sheets ds
  where fl.yard_code = ds.yard_code
    and fl.business_date = ds.business_date
    and ds.status = 'open'
    and fl.entry_type = 'variance';

  for v_day in
    select ds.yard_code, ds.business_date
    from public.daily_sheets ds
    where ds.status = 'open'
      and (
        exists (
          select 1 from public.fuel_logs fl
          where fl.yard_code = ds.yard_code
            and fl.business_date = ds.business_date
        )
        or exists (
          select 1 from public.fuel_daily_balances b
          where b.yard_code = ds.yard_code
            and b.business_date = ds.business_date
        )
      )
  loop
    perform public.renumber_fuel_day_seq(v_day.yard_code, v_day.business_date);
    perform public.apply_fuel_variance_gaps(v_day.yard_code, v_day.business_date);
  end loop;
end $$;
