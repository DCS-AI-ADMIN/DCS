-- After 順差 exists, later 入油／用油 must still recompute tank closing (e.g. 150+2200=2350).

create or replace function public.sync_auto_fuel_variance(p_yard text, p_date date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_target numeric(12,2);
  v_closing numeric(12,2);
  v_seq int;
  v_has_activity boolean;
begin
  if not public.can_write_yard(p_yard) then
    return;
  end if;

  if not exists (
    select 1 from public.daily_sheets
    where yard_code = p_yard and business_date = p_date and status = 'open'
  ) then
    return;
  end if;

  select exists (
    select 1 from public.fuel_logs
    where yard_code = p_yard and business_date = p_date
  ) or exists (
    select 1 from public.fuel_daily_balances
    where yard_code = p_yard and business_date = p_date
  ) into v_has_activity;

  if not v_has_activity then
    return;
  end if;

  perform public.ensure_fuel_balance(p_yard, p_date);

  -- Keep existing 順差, but always refresh balances so later 入油 counts.
  if exists (
    select 1 from public.fuel_logs
    where yard_code = p_yard and business_date = p_date and entry_type = 'variance'
  ) then
    perform public.cascade_fuel_balances(p_yard, p_date);
    return;
  end if;

  perform public.cascade_fuel_balances(p_yard, p_date);

  begin
    v_target := coalesce(
      (public.resolve_config('fuel.variance_target', p_yard, null))::text::numeric,
      150
    );
  exception when others then
    v_target := 150;
  end;

  if v_target is null or v_target <= 0 then
    return;
  end if;

  select closing_tank into v_closing
  from public.fuel_daily_balances
  where yard_code = p_yard and business_date = p_date;
  v_closing := coalesce(v_closing, 0);

  if v_closing >= v_target then
    return;
  end if;

  select coalesce(max(day_seq), 0) + 1 into v_seq
  from public.fuel_logs
  where yard_code = p_yard and business_date = p_date;

  insert into public.fuel_logs (
    yard_code, business_date, day_seq, entry_type, meter_delta, tank_delta,
    company_name, variance_target, variance_base, note, affects_tank,
    created_by, updated_by
  ) values (
    p_yard, p_date, v_seq, 'variance', 0, v_target - v_closing,
    '系統', v_target, v_closing, '油缸低於目標自動補順差', true,
    auth.uid(), auth.uid()
  );

  perform public.cascade_fuel_balances(p_yard, p_date);
end $$;
