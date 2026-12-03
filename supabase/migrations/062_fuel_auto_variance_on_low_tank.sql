-- Auto 順差 whenever 大油缸結餘 < target (after 用油 or 入油), not only after 入油.
-- Keeps at most one variance row per day; removes it when tank is already at/above target.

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

  delete from public.fuel_logs
  where yard_code = p_yard and business_date = p_date and entry_type = 'variance';

  perform public.renumber_fuel_day_seq(p_yard, p_date);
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

create or replace function public.add_fuel_log(
  p_yard text,
  p_date date,
  p_entry_type public.fuel_entry_type,
  p_amount numeric,
  p_company_name text,
  p_equipment_label text default null,
  p_hour_meter numeric default null,
  p_event_time time default null,
  p_supplier_name text default null,
  p_equipment_company text default null,
  p_note text default null,
  p_meter_delta numeric default null,
  p_tank_delta numeric default null,
  p_variance_target numeric default null,
  p_vehicle_plate text default null,
  p_refill_target text default null,
  p_affects_tank boolean default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_meter numeric(12,2) := 0;
  v_tank numeric(12,2) := 0;
  v_company text := nullif(btrim(coalesce(p_company_name, '')), '');
  v_seq int;
  v_refill_target text := nullif(btrim(coalesce(p_refill_target, '')), '');
  v_affects_tank boolean := true;
begin
  if not public.can_write_yard(p_yard) then
    raise exception '你冇權限改油表' using errcode = '42501';
  end if;
  perform public.assert_sheet_open(p_yard, p_date);
  perform public.ensure_fuel_balance(p_yard, p_date);

  if v_company is null then
    raise exception '請填公司' using errcode = 'P0001';
  end if;

  if p_entry_type not in ('consumption', 'refill') then
    raise exception '只可以新增用油或入油' using errcode = 'P0001';
  end if;

  if p_entry_type = 'consumption' then
    if p_amount is null or p_amount <= 0 then
      raise exception '用油量要大於 0' using errcode = 'P0001';
    end if;
    v_meter := p_amount;
    v_tank := -p_amount;
    v_refill_target := null;
    v_affects_tank := true;
  else
    if p_amount is null or p_amount <= 0 then
      raise exception '入油量要大於 0' using errcode = 'P0001';
    end if;
    v_meter := 0;
    v_tank := p_amount;
    if v_refill_target is null then
      v_refill_target := '大油缸';
    end if;
    v_affects_tank := coalesce(p_affects_tank, v_refill_target = '大油缸');
  end if;

  select coalesce(max(day_seq), 0) + 1 into v_seq
  from public.fuel_logs
  where yard_code = p_yard and business_date = p_date
    and entry_type <> 'variance';

  -- Drop auto variance before insert so day_seq stays contiguous for user rows.
  delete from public.fuel_logs
  where yard_code = p_yard and business_date = p_date and entry_type = 'variance';

  insert into public.fuel_logs (
    yard_code, business_date, day_seq, entry_type, meter_delta, tank_delta,
    company_name, equipment_label, hour_meter, event_time, vehicle_plate,
    supplier_name, equipment_company, note, refill_target, affects_tank,
    created_by, updated_by
  ) values (
    p_yard, p_date, v_seq, p_entry_type, v_meter, v_tank,
    v_company, nullif(btrim(coalesce(p_equipment_label, '')), ''), p_hour_meter, p_event_time,
    nullif(btrim(coalesce(p_vehicle_plate, '')), ''),
    nullif(btrim(coalesce(p_supplier_name, '')), ''),
    nullif(btrim(coalesce(p_equipment_company, '')), ''),
    nullif(btrim(coalesce(p_note, '')), ''),
    v_refill_target,
    v_affects_tank,
    auth.uid(), auth.uid()
  ) returning fuel_log_id into v_id;

  -- Rebuild 順差 from current tank vs target (用油／入油都適用).
  perform public.sync_auto_fuel_variance(p_yard, p_date);

  return v_id;
end $$;

create or replace function public.delete_fuel_log(p_fuel_log_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_log public.fuel_logs;
begin
  select * into v_log from public.fuel_logs where fuel_log_id = p_fuel_log_id for update;
  if v_log.fuel_log_id is null then
    raise exception '搵唔到油表紀錄' using errcode = 'P0001';
  end if;
  if not public.can_write_yard(v_log.yard_code) then
    raise exception '你冇權限改油表' using errcode = '42501';
  end if;
  if v_log.entry_type = 'variance' then
    raise exception '自動順差唔可以人手刪除' using errcode = 'P0001';
  end if;
  perform public.assert_sheet_open(v_log.yard_code, v_log.business_date);
  delete from public.fuel_logs where fuel_log_id = p_fuel_log_id;
  perform public.renumber_fuel_day_seq(v_log.yard_code, v_log.business_date);
  perform public.sync_auto_fuel_variance(v_log.yard_code, v_log.business_date);
end $$;

revoke execute on function public.sync_auto_fuel_variance(text, date) from public, anon;
grant execute on function public.sync_auto_fuel_variance(text, date) to authenticated;
