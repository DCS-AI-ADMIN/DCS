alter table public.daily_sheets
  add column if not exists early_close_at time,
  add column if not exists early_close_reason text,
  add column if not exists early_close_by uuid,
  add column if not exists early_close_set_at timestamptz;

create or replace function public.effective_slots(p_yard text, p_date date, p_holiday boolean)
returns table (slot_time time, label text, sort_order int, nil_on_transfer boolean)
language plpgsql stable security definer set search_path to ''
as $$
#variable_conflict use_column
declare
  o public.schedule_overrides;
  v_holiday boolean := coalesce(p_holiday, false) or extract(dow from p_date) = 0;
  v_cutoff time;
begin
  select ds.early_close_at into v_cutoff from public.daily_sheets ds
  where ds.yard_code = p_yard and ds.business_date = p_date;

  select * into o from public.schedule_overrides where yard_code = p_yard and override_date = p_date;
  if found and o.business_status = 'CLOSED' then
    return;
  end if;
  if found and o.is_custom_temp_schedule then
    return query
      select x.t, to_char(x.t, 'FMHH24:MI'), (row_number() over (order by x.t))::int, false
      from (select distinct unnest(o.custom_temp_slots) as t) x
      where v_cutoff is null or x.t <= v_cutoff;
    return;
  end if;
  return query
    select s.slot_time, s.label, s.sort_order, s.nil_on_transfer
    from public.schedule_slots(p_yard, v_holiday) s
    where v_cutoff is null or s.slot_time <= v_cutoff;
end $$;

create or replace function public.set_early_close(p_yard text, p_date date, p_time time, p_reason text)
returns text language plpgsql security definer set search_path to ''
as $$
declare
  v_sheet public.daily_sheets;
begin
  if not public.can_write_yard(p_yard) then
    raise exception '你冇權限修改呢個場' using errcode = '42501';
  end if;
  select * into v_sheet from public.daily_sheets
  where yard_code = p_yard and business_date = p_date for update;
  if not found then
    raise exception '呢日未開' using errcode = 'P0001';
  end if;
  if v_sheet.closed_at is not null then
    raise exception '呢日已收工，唔可以改營業時間' using errcode = 'P0001';
  end if;

  update public.daily_sheets set
    early_close_at = p_time,
    early_close_reason = case when p_time is null then null else coalesce(nullif(trim(p_reason), ''), '打風') end,
    early_close_by = case when p_time is null then null else auth.uid() end,
    early_close_set_at = case when p_time is null then null else now() end
  where yard_code = p_yard and business_date = p_date;

  return public.sync_day_schedule(p_yard, p_date);
end $$;
revoke all on function public.set_early_close(text, date, time, text) from public, anon;
grant execute on function public.set_early_close(text, date, time, text) to authenticated;
