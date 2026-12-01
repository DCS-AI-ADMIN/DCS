-- 039: fuel party seeds + day operations (§1.9)

insert into public.fuel_parties (kind, name, is_default, is_active)
values
  ('supplier', '金財', true, true),
  ('equipment_company', '港龍', true, true)
on conflict (kind, name) do update
set is_default = excluded.is_default, is_active = true;

create or replace function public.ensure_fuel_balance(p_yard text, p_date date)
returns public.fuel_daily_balances
language plpgsql security definer set search_path = '' as $$
declare
  v_bal public.fuel_daily_balances;
  v_prev public.fuel_daily_balances;
  v_open_meter numeric(12,2) := 0;
  v_open_tank numeric(12,2) := 0;
begin
  if not public.can_write_yard(p_yard) then
    raise exception '你冇權限改油表' using errcode = '42501';
  end if;
  perform public.assert_sheet_open(p_yard, p_date);

  select * into v_bal from public.fuel_daily_balances
  where yard_code = p_yard and business_date = p_date;
  if v_bal.yard_code is not null then
    return v_bal;
  end if;

  select * into v_prev from public.fuel_daily_balances
  where yard_code = p_yard and business_date < p_date
  order by business_date desc
  limit 1;
  if v_prev.yard_code is not null then
    v_open_meter := coalesce(v_prev.closing_meter, v_prev.opening_meter);
    v_open_tank := coalesce(v_prev.closing_tank, v_prev.opening_tank);
  end if;

  insert into public.fuel_daily_balances (yard_code, business_date, opening_meter, opening_tank, closing_meter, closing_tank, computed_at)
  values (p_yard, p_date, v_open_meter, v_open_tank, v_open_meter, v_open_tank, now())
  returning * into v_bal;
  return v_bal;
end $$;

create or replace function public.recompute_fuel_balance(p_yard text, p_date date)
returns public.fuel_daily_balances
language plpgsql security definer set search_path = '' as $$
declare
  v_bal public.fuel_daily_balances;
  v_meter numeric(12,2);
  v_tank numeric(12,2);
begin
  select * into v_bal from public.ensure_fuel_balance(p_yard, p_date);
  select
    v_bal.opening_meter + coalesce(sum(meter_delta), 0),
    v_bal.opening_tank + coalesce(sum(tank_delta), 0)
  into v_meter, v_tank
  from public.fuel_logs
  where yard_code = p_yard and business_date = p_date;

  update public.fuel_daily_balances set
    closing_meter = v_meter,
    closing_tank = v_tank,
    computed_at = now()
  where yard_code = p_yard and business_date = p_date
  returning * into v_bal;
  return v_bal;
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
  p_variance_target numeric default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_meter numeric(12,2) := 0;
  v_tank numeric(12,2) := 0;
  v_base numeric(12,2);
  v_company text := nullif(btrim(coalesce(p_company_name, '')), '');
begin
  if not public.can_write_yard(p_yard) then
    raise exception '你冇權限改油表' using errcode = '42501';
  end if;
  perform public.assert_sheet_open(p_yard, p_date);
  perform public.ensure_fuel_balance(p_yard, p_date);

  if v_company is null then
    raise exception '請填公司' using errcode = 'P0001';
  end if;

  if p_entry_type = 'consumption' then
    if p_amount is null or p_amount <= 0 then
      raise exception '用油量要大於 0' using errcode = 'P0001';
    end if;
    v_meter := p_amount;
    v_tank := -p_amount;
  elsif p_entry_type = 'refill' then
    if p_amount is null or p_amount <= 0 then
      raise exception '入油量要大於 0' using errcode = 'P0001';
    end if;
    v_meter := 0;
    v_tank := p_amount;
  elsif p_entry_type = 'adjustment' then
    v_meter := coalesce(p_meter_delta, 0);
    v_tank := coalesce(p_tank_delta, 0);
    if v_meter = 0 and v_tank = 0 then
      raise exception '調整至少要改油錶或油缸其一' using errcode = 'P0001';
    end if;
  elsif p_entry_type = 'variance' then
    if exists (
      select 1 from public.fuel_logs
      where yard_code = p_yard and business_date = p_date and entry_type = 'variance'
    ) then
      raise exception '一日只可以有一筆順差' using errcode = 'P0001';
    end if;
    if p_variance_target is null then
      raise exception '請填順差目標' using errcode = 'P0001';
    end if;
    select closing_tank into v_base
    from public.recompute_fuel_balance(p_yard, p_date);
    v_base := coalesce(v_base, 0);
    v_meter := 0;
    v_tank := p_variance_target - v_base;
  else
    raise exception '唔支援嘅油表類型' using errcode = 'P0001';
  end if;

  insert into public.fuel_logs (
    yard_code, business_date, entry_type, meter_delta, tank_delta,
    company_name, equipment_label, hour_meter, event_time,
    supplier_name, equipment_company, variance_target, variance_base, note,
    created_by, updated_by
  ) values (
    p_yard, p_date, p_entry_type, v_meter, v_tank,
    v_company, nullif(btrim(coalesce(p_equipment_label, '')), ''), p_hour_meter, p_event_time,
    nullif(btrim(coalesce(p_supplier_name, '')), ''),
    nullif(btrim(coalesce(p_equipment_company, '')), ''),
    case when p_entry_type = 'variance' then p_variance_target else null end,
    case when p_entry_type = 'variance' then v_base else null end,
    nullif(btrim(coalesce(p_note, '')), ''),
    auth.uid(), auth.uid()
  ) returning fuel_log_id into v_id;

  perform public.recompute_fuel_balance(p_yard, p_date);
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
  perform public.assert_sheet_open(v_log.yard_code, v_log.business_date);
  delete from public.fuel_logs where fuel_log_id = p_fuel_log_id;
  perform public.recompute_fuel_balance(v_log.yard_code, v_log.business_date);
end $$;

revoke execute on function public.ensure_fuel_balance(text, date) from public, anon;
revoke execute on function public.recompute_fuel_balance(text, date) from public, anon;
revoke execute on function public.add_fuel_log(text, date, public.fuel_entry_type, numeric, text, text, numeric, time, text, text, text, numeric, numeric, numeric) from public, anon;
revoke execute on function public.delete_fuel_log(uuid) from public, anon;
grant execute on function public.ensure_fuel_balance(text, date) to authenticated;
grant execute on function public.recompute_fuel_balance(text, date) to authenticated;
grant execute on function public.add_fuel_log(text, date, public.fuel_entry_type, numeric, text, text, numeric, time, text, text, text, numeric, numeric, numeric) to authenticated;
grant execute on function public.delete_fuel_log(uuid) to authenticated;
