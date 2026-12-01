-- 048: fuel day_seq, vehicle_plate, auto variance after refill, cascade balances, 7-day reopen

alter table public.fuel_logs
  add column if not exists day_seq int,
  add column if not exists vehicle_plate text;

-- Backfill day_seq per yard/date by fuel_log_no order
with ranked as (
  select
    fuel_log_id,
    row_number() over (partition by yard_code, business_date order by fuel_log_no) as rn
  from public.fuel_logs
)
update public.fuel_logs fl
set day_seq = ranked.rn
from ranked
where fl.fuel_log_id = ranked.fuel_log_id
  and fl.day_seq is null;

alter table public.fuel_logs
  alter column day_seq set not null;

create unique index if not exists uq_fuel_logs_day_seq
  on public.fuel_logs (yard_code, business_date, day_seq);

-- Default 順差目標 150（venue）
update public.config_entries
set value = '150'::jsonb
where scope = 'venue'
  and scope_ref in ('K', 'T')
  and key = 'fuel.variance_target';

insert into public.config_entries (scope, scope_ref, key, value)
select v.scope, v.scope_ref, v.key, v.value
from (
  values
    ('venue'::public.config_scope, 'K', 'fuel.variance_target', '150'::jsonb),
    ('venue'::public.config_scope, 'T', 'fuel.variance_target', '150'::jsonb)
) as v(scope, scope_ref, key, value)
where not exists (
  select 1 from public.config_entries e
  where e.scope = v.scope
    and e.scope_ref is not distinct from v.scope_ref
    and e.key = v.key
);

create or replace function public.renumber_fuel_day_seq(p_yard text, p_date date)
returns void language plpgsql security definer set search_path = '' as $$
begin
  -- Offset first to avoid unique collisions mid-update
  update public.fuel_logs
  set day_seq = day_seq + 100000
  where yard_code = p_yard and business_date = p_date;

  with ranked as (
    select
      fuel_log_id,
      row_number() over (order by day_seq, fuel_log_no, created_at) as rn
    from public.fuel_logs
    where yard_code = p_yard and business_date = p_date
  )
  update public.fuel_logs fl
  set day_seq = ranked.rn
  from ranked
  where fl.fuel_log_id = ranked.fuel_log_id;
end $$;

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
      v_open_tank + coalesce(sum(tank_delta), 0)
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

create or replace function public.recompute_fuel_balance(p_yard text, p_date date)
returns public.fuel_daily_balances
language plpgsql security definer set search_path = '' as $$
declare
  v_bal public.fuel_daily_balances;
begin
  select * into v_bal from public.ensure_fuel_balance(p_yard, p_date);
  perform public.cascade_fuel_balances(p_yard, p_date);
  select * into v_bal from public.fuel_daily_balances
  where yard_code = p_yard and business_date = p_date;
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
  p_variance_target numeric default null,
  p_vehicle_plate text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_meter numeric(12,2) := 0;
  v_tank numeric(12,2) := 0;
  v_base numeric(12,2);
  v_company text := nullif(btrim(coalesce(p_company_name, '')), '');
  v_seq int;
  v_target numeric(12,2);
  v_closing numeric(12,2);
  v_var_id uuid;
begin
  if not public.can_write_yard(p_yard) then
    raise exception '你冇權限改油表' using errcode = '42501';
  end if;
  perform public.assert_sheet_open(p_yard, p_date);
  perform public.ensure_fuel_balance(p_yard, p_date);

  if v_company is null then
    raise exception '請填公司' using errcode = 'P0001';
  end if;

  -- Manual adjustment / variance no longer exposed in UI; keep RPC for safety but reject new manual variance/adjustment from app path by allowing only consumption/refill.
  if p_entry_type not in ('consumption', 'refill') then
    raise exception '只可以新增用油或入油' using errcode = 'P0001';
  end if;

  if p_entry_type = 'consumption' then
    if p_amount is null or p_amount <= 0 then
      raise exception '用油量要大於 0' using errcode = 'P0001';
    end if;
    v_meter := p_amount;
    v_tank := -p_amount;
  else
    if p_amount is null or p_amount <= 0 then
      raise exception '入油量要大於 0' using errcode = 'P0001';
    end if;
    v_meter := 0;
    v_tank := p_amount;
  end if;

  select coalesce(max(day_seq), 0) + 1 into v_seq
  from public.fuel_logs
  where yard_code = p_yard and business_date = p_date;

  insert into public.fuel_logs (
    yard_code, business_date, day_seq, entry_type, meter_delta, tank_delta,
    company_name, equipment_label, hour_meter, event_time, vehicle_plate,
    supplier_name, equipment_company, note,
    created_by, updated_by
  ) values (
    p_yard, p_date, v_seq, p_entry_type, v_meter, v_tank,
    v_company, nullif(btrim(coalesce(p_equipment_label, '')), ''), p_hour_meter, p_event_time,
    nullif(btrim(coalesce(p_vehicle_plate, '')), ''),
    nullif(btrim(coalesce(p_supplier_name, '')), ''),
    nullif(btrim(coalesce(p_equipment_company, '')), ''),
    nullif(btrim(coalesce(p_note, '')), ''),
    auth.uid(), auth.uid()
  ) returning fuel_log_id into v_id;

  perform public.recompute_fuel_balance(p_yard, p_date);

  -- Auto 順差 after 入油 when tank < target (default 150)
  if p_entry_type = 'refill' then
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
        company_name, variance_target, variance_base, note,
        created_by, updated_by
      ) values (
        p_yard, p_date, v_seq, 'variance', 0, v_target - v_closing,
        '系統', v_target, v_closing, '入油後自動補順差',
        auth.uid(), auth.uid()
      ) returning fuel_log_id into v_var_id;

      perform public.recompute_fuel_balance(p_yard, p_date);
    end if;
  end if;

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
  perform public.renumber_fuel_day_seq(v_log.yard_code, v_log.business_date);
  perform public.recompute_fuel_balance(v_log.yard_code, v_log.business_date);
end $$;

-- Reopen: last 7 HK calendar days; still must reopen from latest closed day backwards
create or replace function public.reopen_day(p_yard text, p_date date)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_today date := (now() at time zone 'Asia/Hong_Kong')::date;
begin
  if not public.is_admin() then
    raise exception '只有管理員可以重開已埋數嘅日子' using errcode = '42501';
  end if;
  if p_date < v_today - 7 then
    raise exception '只可以重開最近 7 日嘅埋數' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.daily_sheets
                 where yard_code = p_yard and business_date = p_date and status = 'closed') then
    raise exception '呢日未埋數' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.daily_sheets
             where yard_code = p_yard and business_date > p_date and status = 'closed') then
    raise exception '之後已經有埋咗數嘅日子，要由最後一日開始重開' using errcode = 'P0001';
  end if;

  update public.daily_sheets
  set status = 'open',
      closed_at = null,
      closed_by = null,
      needs_pdf_regen = true
  where yard_code = p_yard and business_date = p_date;
end $$;

revoke execute on function public.renumber_fuel_day_seq(text, date) from public, anon;
revoke execute on function public.cascade_fuel_balances(text, date) from public, anon;
revoke execute on function public.add_fuel_log(text, date, public.fuel_entry_type, numeric, text, text, numeric, time, text, text, text, numeric, numeric, numeric) from public, anon;
revoke execute on function public.add_fuel_log(text, date, public.fuel_entry_type, numeric, text, text, numeric, time, text, text, text, numeric, numeric, numeric, text) from public, anon;
revoke execute on function public.delete_fuel_log(uuid) from public, anon;
revoke execute on function public.reopen_day(text, date) from public, anon;

grant execute on function public.renumber_fuel_day_seq(text, date) to authenticated;
grant execute on function public.cascade_fuel_balances(text, date) to authenticated;
grant execute on function public.add_fuel_log(text, date, public.fuel_entry_type, numeric, text, text, numeric, time, text, text, text, numeric, numeric, numeric, text) to authenticated;
grant execute on function public.delete_fuel_log(uuid) to authenticated;
grant execute on function public.reopen_day(text, date) to authenticated;
