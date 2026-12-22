-- 用油／入油入錯可以改。改完重算油錶／油缸。
-- 緊接嗰筆自動順差：仍然低過目標就按新結餘重計；已經唔再低過目標就留低，要人手刪。

create or replace function public.update_fuel_log(
  p_fuel_log_id uuid,
  p_amount numeric,
  p_company_name text,
  p_equipment_label text default null,
  p_hour_meter numeric default null,
  p_event_time time default null,
  p_vehicle_plate text default null,
  p_supplier_name text default null,
  p_equipment_company text default null,
  p_note text default null,
  p_refill_target text default null,
  p_affects_tank boolean default null
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_log public.fuel_logs;
  v_meter numeric(12,2) := 0;
  v_tank numeric(12,2) := 0;
  v_company text := nullif(btrim(coalesce(p_company_name, '')), '');
  v_refill_target text := nullif(btrim(coalesce(p_refill_target, '')), '');
  v_affects_tank boolean := true;
  v_running numeric(12,2);
  v_target numeric(12,2);
  v_next public.fuel_logs;
  v_row record;
begin
  select * into v_log from public.fuel_logs where fuel_log_id = p_fuel_log_id for update;
  if v_log.fuel_log_id is null then
    raise exception '搵唔到油表紀錄' using errcode = 'P0001';
  end if;
  if not public.can_write_yard(v_log.yard_code) then
    raise exception '你冇權限改油表' using errcode = '42501';
  end if;
  perform public.assert_sheet_open(v_log.yard_code, v_log.business_date);

  if v_log.entry_type not in ('consumption', 'refill') then
    raise exception '只可以修改用油或入油' using errcode = 'P0001';
  end if;
  if v_company is null then
    raise exception '請填公司' using errcode = 'P0001';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception '數量要大於 0' using errcode = 'P0001';
  end if;

  if v_log.entry_type = 'consumption' then
    v_meter := p_amount;
    v_tank := -p_amount;
    v_refill_target := null;
    v_affects_tank := true;
  else
    v_meter := 0;
    v_tank := p_amount;
    if v_refill_target is null then
      v_refill_target := '大油缸';
    end if;
    v_affects_tank := coalesce(p_affects_tank, v_refill_target = '大油缸');
  end if;

  update public.fuel_logs set
    meter_delta = v_meter,
    tank_delta = v_tank,
    company_name = v_company,
    equipment_label = nullif(btrim(coalesce(p_equipment_label, '')), ''),
    hour_meter = p_hour_meter,
    event_time = p_event_time,
    vehicle_plate = nullif(btrim(coalesce(p_vehicle_plate, '')), ''),
    supplier_name = nullif(btrim(coalesce(p_supplier_name, '')), ''),
    equipment_company = nullif(btrim(coalesce(p_equipment_company, '')), ''),
    note = nullif(btrim(coalesce(p_note, '')), ''),
    refill_target = v_refill_target,
    affects_tank = v_affects_tank,
    updated_at = now(),
    updated_by = auth.uid()
  where fuel_log_id = p_fuel_log_id;

  perform public.ensure_fuel_balance(v_log.yard_code, v_log.business_date);

  select opening_tank into v_running
  from public.fuel_daily_balances
  where yard_code = v_log.yard_code and business_date = v_log.business_date;
  v_running := coalesce(v_running, 0);

  for v_row in
    select fuel_log_id, tank_delta, affects_tank
    from public.fuel_logs
    where yard_code = v_log.yard_code and business_date = v_log.business_date
    order by day_seq, fuel_log_no
  loop
    if v_row.affects_tank then
      v_running := v_running + coalesce(v_row.tank_delta, 0);
    end if;
    exit when v_row.fuel_log_id = v_log.fuel_log_id;
  end loop;

  begin
    v_target := coalesce(
      (public.resolve_config('fuel.variance_target', v_log.yard_code, null))::text::numeric,
      150
    );
  exception when others then
    v_target := 150;
  end;

  select * into v_next
  from public.fuel_logs
  where yard_code = v_log.yard_code
    and business_date = v_log.business_date
    and day_seq > v_log.day_seq
  order by day_seq, fuel_log_no
  limit 1;

  if v_next.entry_type = 'variance'
     and v_next.company_name = '系統'
     and v_target is not null
     and v_target > 0
     and v_running < v_target then
    update public.fuel_logs set
      tank_delta = v_target - v_running,
      variance_target = v_target,
      variance_base = v_running,
      updated_at = now(),
      updated_by = auth.uid()
    where fuel_log_id = v_next.fuel_log_id;
  end if;

  perform public.sync_auto_fuel_variance(v_log.yard_code, v_log.business_date);
  perform public.cascade_fuel_balances(v_log.yard_code, v_log.business_date);
end $$;

revoke execute on function public.update_fuel_log(uuid, numeric, text, text, numeric, time, text, text, text, text, text, boolean) from public, anon;
grant execute on function public.update_fuel_log(uuid, numeric, text, text, numeric, time, text, text, text, text, text, boolean) to authenticated;
