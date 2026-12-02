-- 入油設備 master + per-log affects_tank so only 大油缸 changes large-tank balance.

alter table public.fuel_parties drop constraint if exists fuel_parties_kind_check;
alter table public.fuel_parties
  add constraint fuel_parties_kind_check
  check (kind in ('supplier', 'equipment_company', 'equipment', 'refill_target'));

insert into public.fuel_parties (kind, name, is_default, is_active, yard_codes)
values ('refill_target', '大油缸', true, true, array['K', 'T']::text[])
on conflict (kind, name) do update
set is_default = excluded.is_default,
    is_active = true,
    yard_codes = excluded.yard_codes;

alter table public.fuel_logs
  add column if not exists refill_target text,
  add column if not exists affects_tank boolean not null default true;

comment on column public.fuel_logs.refill_target is
  '入油對象（大油缸／發電機…）；用油列為 null';
comment on column public.fuel_logs.affects_tank is
  'false = 入油唔計入大油缸結餘（例如發電機），tank_delta 仍保留作出油／來油顯示';

-- Backfill: historical refills counted toward tank.
update public.fuel_logs
set affects_tank = true
where affects_tank is distinct from true;

create or replace function public.cascade_fuel_balances(p_yard text, p_from date)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_row record;
  v_prev_meter numeric(12,2);
  v_prev_tank numeric(12,2);
  v_open_meter numeric(12,2);
  v_open_tank numeric(12,2);
  v_close_meter numeric(12,2);
  v_close_tank numeric(12,2);
begin
  select closing_meter, closing_tank into v_prev_meter, v_prev_tank
  from public.fuel_daily_balances
  where yard_code = p_yard and business_date < p_from
  order by business_date desc
  limit 1;

  for v_row in
    select business_date
    from public.fuel_daily_balances
    where yard_code = p_yard and business_date >= p_from
    order by business_date
  loop
    v_open_meter := coalesce(v_prev_meter, 0);
    v_open_tank := coalesce(v_prev_tank, 0);

    update public.fuel_daily_balances set
      opening_meter = v_open_meter,
      opening_tank = v_open_tank
    where yard_code = p_yard and business_date = v_row.business_date;

    select
      v_open_meter + coalesce(sum(meter_delta), 0),
      v_open_tank + coalesce(sum(case when affects_tank then tank_delta else 0 end), 0)
    into v_close_meter, v_close_tank
    from public.fuel_logs
    where yard_code = p_yard and business_date = v_row.business_date;

    update public.fuel_daily_balances set
      closing_meter = v_close_meter,
      closing_tank = v_close_tank,
      computed_at = now()
    where yard_code = p_yard and business_date = v_row.business_date;

    update public.daily_sheets
    set needs_pdf_regen = true
    where yard_code = p_yard
      and business_date = v_row.business_date
      and status = 'closed';

    v_prev_meter := v_close_meter;
    v_prev_tank := v_close_tank;
  end loop;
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
  v_target numeric(12,2);
  v_closing numeric(12,2);
  v_var_id uuid;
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
    -- Only 大油缸 updates large-tank closing balance.
    v_affects_tank := coalesce(p_affects_tank, v_refill_target = '大油缸');
  end if;

  select coalesce(max(day_seq), 0) + 1 into v_seq
  from public.fuel_logs
  where yard_code = p_yard and business_date = p_date;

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

  perform public.recompute_fuel_balance(p_yard, p_date);

  -- Auto 順差 only when 入油 into 大油缸 (affects tank) and closing < target
  if p_entry_type = 'refill' and v_affects_tank then
    begin
      v_target := coalesce(
        p_variance_target,
        (public.resolve_config('fuel.variance_target', p_yard, null))::text::numeric,
        150
      );
    exception when others then
      v_target := coalesce(p_variance_target, 150);
    end;
    select closing_tank into v_closing
    from public.fuel_daily_balances
    where yard_code = p_yard and business_date = p_date;
    v_closing := coalesce(v_closing, 0);

    if v_closing < v_target then
      delete from public.fuel_logs
      where yard_code = p_yard and business_date = p_date and entry_type = 'variance';

      select coalesce(max(day_seq), 0) + 1 into v_seq
      from public.fuel_logs
      where yard_code = p_yard and business_date = p_date;

      insert into public.fuel_logs (
        yard_code, business_date, day_seq, entry_type, meter_delta, tank_delta,
        company_name, variance_target, variance_base, note, affects_tank,
        created_by, updated_by
      ) values (
        p_yard, p_date, v_seq, 'variance', 0, v_target - v_closing,
        '系統', v_target, v_closing, '入油後自動補順差', true,
        auth.uid(), auth.uid()
      ) returning fuel_log_id into v_var_id;

      perform public.recompute_fuel_balance(p_yard, p_date);
    end if;
  end if;

  return v_id;
end $$;
