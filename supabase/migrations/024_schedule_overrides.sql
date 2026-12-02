-- 024: schedule overrides (§ holiday / shortened / closed business days)
-- Restores DDL that was previously applied only via Supabase MCP (repo had comments).
-- Idempotent where practical so re-applying on an already-migrated DB is safe.
-- 025+ replace effective_slots / sync_day_schedule; keep pre-Sunday-force versions here.

do $$ begin
  create type public.business_status as enum ('NORMAL', 'SHORTENED', 'CLOSED');
exception when duplicate_object then null;
end $$;

alter table public.daily_sheets add column if not exists business_status public.business_status not null default 'NORMAL';
alter table public.daily_sheets add column if not exists business_start time;
alter table public.daily_sheets add column if not exists business_end time;
alter table public.daily_sheets add column if not exists is_custom_schedule boolean not null default false;

create table if not exists public.schedule_overrides (
  yard_code               text not null references public.yards(code),
  override_date           date not null,
  business_status         public.business_status not null default 'NORMAL',
  business_start          time,
  business_end            time,
  is_custom_temp_schedule boolean not null default false,
  custom_temp_slots       time[] not null default '{}'::time[],
  note                    text,
  created_at              timestamptz not null default now(),
  created_by              uuid references auth.users(id),
  updated_at              timestamptz not null default now(),
  updated_by              uuid references auth.users(id),
  primary key (yard_code, override_date),
  check (
    business_status <> 'SHORTENED'
    or (business_start is not null and business_end is not null and business_start < business_end)
  ),
  check (not is_custom_temp_schedule or cardinality(custom_temp_slots) >= 1)
);

alter table public.schedule_overrides enable row level security;

drop policy if exists schedule_overrides_select on public.schedule_overrides;
create policy schedule_overrides_select on public.schedule_overrides
  for select to authenticated
  using (public.can_read_yard(yard_code));

drop policy if exists schedule_overrides_admin_write on public.schedule_overrides;
create policy schedule_overrides_admin_write on public.schedule_overrides
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- Pre-025: holiday flag comes from caller / sheet; Sundays not forced here.
create or replace function public.effective_slots(p_yard text, p_date date, p_holiday boolean)
returns table (slot_time time, label text, sort_order int, nil_on_transfer boolean)
language plpgsql stable security definer set search_path to ''
as $$
#variable_conflict use_column
declare
  o public.schedule_overrides;
  v_holiday boolean := coalesce(p_holiday, false);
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
  return query select s.slot_time, s.label, s.sort_order, s.nil_on_transfer
  from public.schedule_slots(p_yard, v_holiday) s;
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

  v_holiday := v_sheet.is_holiday;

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

create or replace function public.save_schedule_override(
  p_yard text,
  p_start date,
  p_end date,
  p_status public.business_status,
  p_business_start time,
  p_business_end time,
  p_custom boolean,
  p_slots text[],
  p_note text
) returns jsonb language plpgsql security definer set search_path to ''
as $$
declare
  d date;
  v_slots time[] := '{}'::time[];
  v_sync text;
  v_synced int := 0;
  v_locked text[] := '{}'::text[];
  v_slot text;
begin
  if not public.is_admin() then
    raise exception '只有管理員可以改假期時段' using errcode = '42501';
  end if;
  if p_yard is null or not exists (select 1 from public.yards where code = p_yard) then
    raise exception '場地無效' using errcode = 'P0001';
  end if;
  if p_start is null or p_end is null or p_end < p_start then
    raise exception '日期範圍唔啱' using errcode = 'P0001';
  end if;
  if p_status = 'SHORTENED' and (p_business_start is null or p_business_end is null or p_business_start >= p_business_end) then
    raise exception '縮短營業要填正確開工同收工時間' using errcode = 'P0001';
  end if;

  if coalesce(p_custom, false) and p_status <> 'CLOSED' then
    if p_slots is null or cardinality(p_slots) = 0 then
      raise exception '自訂時段最少要有 1 個量溫時間' using errcode = 'P0001';
    end if;
    if cardinality(p_slots) > 12 then
      raise exception '自訂時段最多 12 個' using errcode = 'P0001';
    end if;
    foreach v_slot in array p_slots loop
      v_slots := array_append(v_slots, v_slot::time);
    end loop;
    select array_agg(distinct x order by x) into v_slots from unnest(v_slots) x;
  end if;

  d := p_start;
  while d <= p_end loop
    insert into public.schedule_overrides as so (
      yard_code, override_date, business_status, business_start, business_end,
      is_custom_temp_schedule, custom_temp_slots, note, created_by, updated_by
    ) values (
      p_yard, d, p_status,
      case when p_status = 'SHORTENED' then p_business_start end,
      case when p_status = 'SHORTENED' then p_business_end end,
      coalesce(p_custom, false) and p_status <> 'CLOSED',
      case when coalesce(p_custom, false) and p_status <> 'CLOSED' then v_slots else '{}'::time[] end,
      nullif(btrim(coalesce(p_note, '')), ''),
      auth.uid(), auth.uid()
    )
    on conflict (yard_code, override_date) do update set
      business_status = excluded.business_status,
      business_start = excluded.business_start,
      business_end = excluded.business_end,
      is_custom_temp_schedule = excluded.is_custom_temp_schedule,
      custom_temp_slots = excluded.custom_temp_slots,
      note = excluded.note,
      updated_at = now(),
      updated_by = auth.uid();

    v_sync := public.sync_day_schedule(p_yard, d);
    if v_sync = 'synced' then
      v_synced := v_synced + 1;
    elsif v_sync = 'day_closed' then
      v_locked := array_append(v_locked, to_char(d, 'DD/MM'));
    end if;

    d := d + 1;
  end loop;

  return jsonb_build_object('synced', v_synced, 'locked', to_jsonb(v_locked));
end $$;

create or replace function public.delete_schedule_override(p_yard text, p_date date)
returns void language plpgsql security definer set search_path to ''
as $$
begin
  if not public.is_admin() then
    raise exception '只有管理員可以改假期時段' using errcode = '42501';
  end if;
  delete from public.schedule_overrides
  where yard_code = p_yard and override_date = p_date;
  perform public.sync_day_schedule(p_yard, p_date);
end $$;

-- Open day: create sheet, then sync slots from override / holiday plan.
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

  perform public.sync_day_schedule(p_yard, p_date);

  return p_date;
end $function$;

-- Holiday toggle: update flag, then sync (respects overrides; keeps slots with readings).
create or replace function public.set_day_holiday(p_yard text, p_date date, p_holiday boolean)
returns void language plpgsql security definer set search_path to ''
as $function$
declare
  v_closed timestamptz;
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

  update public.daily_sheets set is_holiday = p_holiday
  where yard_code = p_yard and business_date = p_date;

  perform public.sync_day_schedule(p_yard, p_date);
end $function$;

revoke all on function public.effective_slots(text, date, boolean) from public, anon;
grant execute on function public.effective_slots(text, date, boolean) to authenticated;

revoke all on function public.sync_day_schedule(text, date) from public, anon, authenticated;

revoke all on function public.save_schedule_override(text, date, date, public.business_status, time, time, boolean, text[], text) from public, anon;
grant execute on function public.save_schedule_override(text, date, date, public.business_status, time, time, boolean, text[], text) to authenticated;

revoke all on function public.delete_schedule_override(text, date) from public, anon;
grant execute on function public.delete_schedule_override(text, date) to authenticated;

revoke all on function public.open_day(text, date) from public, anon;
grant execute on function public.open_day(text, date) to authenticated;

revoke all on function public.set_day_holiday(text, date, boolean) from public, anon;
grant execute on function public.set_day_holiday(text, date, boolean) to authenticated;
