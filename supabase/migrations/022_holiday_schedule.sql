-- Applied via Supabase MCP as migration "holiday_schedule".
alter table public.daily_sheets add column if not exists is_holiday boolean not null default false;

alter table public.reading_slots
  add column if not exists holiday_slot_time time,
  add column if not exists holiday_label text,
  add column if not exists holiday_skip boolean not null default false;

update public.reading_slots set holiday_slot_time = '08:30', holiday_label = '8:30' where slot_time = '07:30';
update public.reading_slots set holiday_slot_time = '20:30', holiday_label = '20:30' where slot_time = '21:30';
update public.reading_slots set holiday_skip = true where slot_time = '19:30';

create or replace function public.schedule_slots(p_yard text, p_holiday boolean)
returns table (slot_time time, label text, sort_order int, nil_on_transfer boolean)
language sql stable security definer set search_path to ''
as $$
  select
    case when p_holiday then coalesce(r.holiday_slot_time, r.slot_time) else r.slot_time end,
    case when p_holiday then coalesce(r.holiday_label, r.label) else r.label end,
    r.sort_order,
    r.nil_on_transfer
  from public.reading_slots r
  where r.yard_code = p_yard and r.is_active and not (p_holiday and r.holiday_skip)
$$;

create or replace function public.open_day(p_yard text, p_date date)
returns date language plpgsql security definer set search_path to ''
as $function$
declare
  v_last  date;
  v_via   text;
  v_count int;
  v_holiday boolean := extract(dow from p_date) = 0;
begin
  if not public.can_write_yard(p_yard) then
    raise exception '你冇權限喺呢個場開日' using errcode = '42501';
  end if;
  if p_date > public.hk_today() + 1 then
    raise exception '唔可以開未來日子' using errcode = 'P0001';
  end if;

  select max(business_date) into v_last from public.daily_sheets where yard_code = p_yard;
  if v_last is null then
    v_via := 'bootstrap';
  elsif p_date = v_last + 1 then
    v_via := 'backfill';
  else
    raise exception '只可以開 % 之後嘅下一日', to_char(v_last, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;

  select count(*) into v_count
  from public.internal_fridge_logs
  where yard_code = p_yard and entry_date < p_date and (exit_date is null or exit_date >= p_date);

  insert into public.daily_sheets (yard_code, business_date, opening_fridge_count, created_via, is_holiday)
  values (p_yard, p_date, v_count, v_via, v_holiday);

  insert into public.daily_sheet_slots (yard_code, business_date, slot_time, label, sort_order, nil_on_transfer)
  select p_yard, p_date, s.slot_time, s.label, s.sort_order, s.nil_on_transfer
  from public.schedule_slots(p_yard, v_holiday) s;

  return p_date;
end $function$;

create or replace function public.set_day_holiday(p_yard text, p_date date, p_holiday boolean)
returns void language plpgsql security definer set search_path to ''
as $function$
declare
  v_closed timestamptz;
  v_blocked text;
begin
  if not public.can_write_yard(p_yard) then
    raise exception '你冇權限修改呢個場' using errcode = '42501';
  end if;

  select closed_at into v_closed from public.daily_sheets
  where yard_code = p_yard and business_date = p_date for update;
  if not found then
    raise exception '呢日未開' using errcode = 'P0001';
  end if;
  if v_closed is not null then
    raise exception '呢日已收工，唔可以改假期' using errcode = 'P0001';
  end if;

  select string_agg(distinct d.label, '、') into v_blocked
  from public.daily_sheet_slots d
  where d.yard_code = p_yard and d.business_date = p_date
    and d.slot_time not in (select s.slot_time from public.schedule_slots(p_yard, p_holiday) s)
    and exists (select 1 from public.temperature_readings t
                where t.yard_code = d.yard_code and t.business_date = d.business_date and t.slot_time = d.slot_time);
  if v_blocked is not null then
    raise exception '% 已有溫度紀錄，唔可以切換', v_blocked using errcode = 'P0001';
  end if;

  delete from public.daily_sheet_slots d
  where d.yard_code = p_yard and d.business_date = p_date
    and d.slot_time not in (select s.slot_time from public.schedule_slots(p_yard, p_holiday) s);

  insert into public.daily_sheet_slots (yard_code, business_date, slot_time, label, sort_order, nil_on_transfer)
  select p_yard, p_date, s.slot_time, s.label, s.sort_order, s.nil_on_transfer
  from public.schedule_slots(p_yard, p_holiday) s
  on conflict (yard_code, business_date, slot_time) do update
    set label = excluded.label, sort_order = excluded.sort_order;

  update public.daily_sheets set is_holiday = p_holiday
  where yard_code = p_yard and business_date = p_date;
end $function$;

revoke all on function public.set_day_holiday(text, date, boolean) from public, anon;
grant execute on function public.set_day_holiday(text, date, boolean) to authenticated;
revoke all on function public.schedule_slots(text, boolean) from public, anon;
grant execute on function public.schedule_slots(text, boolean) to authenticated;
