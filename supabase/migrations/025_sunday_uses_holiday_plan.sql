-- Sundays always use the Sunday/holiday reading plan, even when business status is NORMAL.

create or replace function public.effective_slots(p_yard text, p_date date, p_holiday boolean)
returns table (slot_time time, label text, sort_order int, nil_on_transfer boolean)
language plpgsql stable security definer set search_path to ''
as $$
#variable_conflict use_column
declare
  o public.schedule_overrides;
  v_holiday boolean := coalesce(p_holiday, false) or extract(dow from p_date) = 0;
begin
  select * into o from public.schedule_overrides where yard_code = p_yard and override_date = p_date;
  if found and o.business_status = 'CLOSED' then
    return;
  end if;
  if found and o.is_custom_temp_schedule then
    return query
      select x.t, to_char(x.t, 'FMHH24:MI'), (row_number() over (order by x.t))::int, false
      from (select distinct unnest(o.custom_temp_slots) as t) x;
    return;
  end if;
  return query select s.slot_time, s.label, s.sort_order, s.nil_on_transfer from public.schedule_slots(p_yard, v_holiday) s;
end $$;

create or replace function public.sync_day_schedule(p_yard text, p_date date)
returns text language plpgsql security definer set search_path to ''
as $$
declare
  v_sheet public.daily_sheets;
  o public.schedule_overrides;
  v_status public.business_status := 'NORMAL';
  v_blocked text;
  v_holiday boolean;
begin
  select * into v_sheet from public.daily_sheets
  where yard_code = p_yard and business_date = p_date for update;
  if not found then return 'not_opened'; end if;
  if v_sheet.closed_at is not null then return 'day_closed'; end if;

  v_holiday := v_sheet.is_holiday or extract(dow from p_date) = 0;

  select * into o from public.schedule_overrides where yard_code = p_yard and override_date = p_date;
  if found then v_status := o.business_status; end if;

  select string_agg(distinct d.label, '、') into v_blocked
  from public.daily_sheet_slots d
  where d.yard_code = p_yard and d.business_date = p_date
    and d.slot_time not in (select e.slot_time from public.effective_slots(p_yard, p_date, v_holiday) e)
    and exists (select 1 from public.temperature_readings t
                where t.yard_code = d.yard_code and t.business_date = d.business_date and t.slot_time = d.slot_time);
  if v_blocked is not null then
    raise exception '% 日 % 已有溫度紀錄，唔可以改時段', to_char(p_date, 'DD/MM'), v_blocked using errcode = 'P0001';
  end if;

  delete from public.daily_sheet_slots d
  where d.yard_code = p_yard and d.business_date = p_date
    and d.slot_time not in (select e.slot_time from public.effective_slots(p_yard, p_date, v_holiday) e);

  insert into public.daily_sheet_slots (yard_code, business_date, slot_time, label, sort_order, nil_on_transfer)
  select p_yard, p_date, e.slot_time, e.label, e.sort_order, e.nil_on_transfer
  from public.effective_slots(p_yard, p_date, v_holiday) e
  on conflict (yard_code, business_date, slot_time) do update
    set label = excluded.label, sort_order = excluded.sort_order;

  update public.daily_sheets set
    is_holiday = v_holiday,
    business_status = v_status,
    business_start = case when v_status = 'SHORTENED' then o.business_start end,
    business_end = case when v_status = 'SHORTENED' then o.business_end end,
    is_custom_schedule = coalesce(o.is_custom_temp_schedule, false) and v_status <> 'CLOSED',
    closed_all_day = case when v_status = 'CLOSED' then true
                          when v_sheet.business_status = 'CLOSED' then false
                          else closed_all_day end
  where yard_code = p_yard and business_date = p_date;

  return 'synced';
end $$;
revoke all on function public.sync_day_schedule(text, date) from public, anon, authenticated;
