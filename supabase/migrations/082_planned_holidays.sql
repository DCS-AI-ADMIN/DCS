-- 082: 預先輸入假期日子。開日／埋數開下一日時自動用假期時段（08–21）。
-- T／K 可以獨立或一齊設。日子過咗就刪，唔保留舊紀錄。

create table if not exists public.planned_holidays (
  yard_code     text not null references public.yards(code),
  holiday_date  date not null,
  created_at    timestamptz not null default now(),
  created_by    uuid references auth.users(id),
  primary key (yard_code, holiday_date)
);

create index if not exists planned_holidays_holiday_date_idx
  on public.planned_holidays (holiday_date);

alter table public.planned_holidays enable row level security;

grant select, insert, update, delete on public.planned_holidays to authenticated;

drop policy if exists planned_holidays_select on public.planned_holidays;
create policy planned_holidays_select on public.planned_holidays
  for select to authenticated
  using (public.can_read_yard(yard_code));

drop policy if exists planned_holidays_admin_write on public.planned_holidays;
create policy planned_holidays_admin_write on public.planned_holidays
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create or replace function public.is_planned_holiday(p_yard text, p_date date)
returns boolean language sql stable security definer set search_path to ''
as $$
  select exists (
    select 1 from public.planned_holidays
    where yard_code = p_yard and holiday_date = p_date
  );
$$;

create or replace function public.purge_past_planned_holidays()
returns int language plpgsql security definer set search_path to ''
as $$
declare
  v_count int;
begin
  delete from public.planned_holidays
  where holiday_date < public.hk_today();
  get diagnostics v_count = row_count;
  return v_count;
end $$;

create or replace function public.effective_slots(p_yard text, p_date date, p_holiday boolean)
returns table (slot_time time, label text, sort_order int, nil_on_transfer boolean)
language plpgsql stable security definer set search_path to ''
as $$
#variable_conflict use_column
declare
  o public.schedule_overrides;
  v_holiday boolean := coalesce(p_holiday, false)
    or extract(dow from p_date) = 0
    or public.is_planned_holiday(p_yard, p_date);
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

  v_holiday := v_sheet.is_holiday
    or extract(dow from p_date) = 0
    or public.is_planned_holiday(p_yard, p_date);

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

create or replace function public.save_planned_holidays(p_yards text[], p_dates date[])
returns jsonb language plpgsql security definer set search_path to ''
as $$
declare
  v_yard text;
  v_date date;
  v_sync text;
  v_saved int := 0;
  v_locked text[] := '{}'::text[];
  v_blocked text[] := '{}'::text[];
begin
  if not public.is_admin() then
    raise exception '只有管理員可以改假期' using errcode = '42501';
  end if;
  perform public.purge_past_planned_holidays();
  if p_yards is null or cardinality(p_yards) = 0 then
    raise exception '請揀場' using errcode = 'P0001';
  end if;
  if p_dates is null or cardinality(p_dates) = 0 then
    raise exception '請輸入日子' using errcode = 'P0001';
  end if;

  foreach v_yard in array p_yards loop
    if not exists (select 1 from public.yards where code = v_yard) then
      raise exception '場地無效' using errcode = 'P0001';
    end if;
  end loop;

  foreach v_date in array p_dates loop
    if v_date is null then
      raise exception '請輸入日子' using errcode = 'P0001';
    end if;
    if v_date < public.hk_today() then
      raise exception '% 已過去，唔使再設假期', to_char(v_date, 'DD/MM/YYYY') using errcode = 'P0001';
    end if;
  end loop;

  foreach v_yard in array p_yards loop
    foreach v_date in array p_dates loop
      insert into public.planned_holidays (yard_code, holiday_date, created_by)
      values (v_yard, v_date, auth.uid())
      on conflict (yard_code, holiday_date) do nothing;
      v_saved := v_saved + 1;

      begin
        v_sync := public.sync_day_schedule(v_yard, v_date);
        if v_sync = 'day_closed' then
          v_locked := array_append(v_locked, v_yard || ' ' || to_char(v_date, 'DD/MM'));
        end if;
      exception when others then
        v_blocked := array_append(v_blocked, v_yard || ' ' || to_char(v_date, 'DD/MM') || '：' || sqlerrm);
      end;
    end loop;
  end loop;

  return jsonb_build_object('saved', v_saved, 'locked', to_jsonb(v_locked), 'blocked', to_jsonb(v_blocked));
end $$;

create or replace function public.delete_planned_holiday(p_yard text, p_date date)
returns void language plpgsql security definer set search_path to ''
as $$
begin
  if not public.is_admin() then
    raise exception '只有管理員可以改假期' using errcode = '42501';
  end if;
  delete from public.planned_holidays
  where yard_code = p_yard and holiday_date = p_date;

  if extract(dow from p_date) <> 0 then
    update public.daily_sheets
    set is_holiday = false
    where yard_code = p_yard and business_date = p_date and closed_at is null;
  end if;
  perform public.sync_day_schedule(p_yard, p_date);
end $$;

create or replace function public.open_day(p_yard text, p_date date)
returns date language plpgsql security definer set search_path to ''
as $function$
declare
  v_last  date;
  v_via   text;
  v_count int;
  v_holiday boolean := extract(dow from p_date) = 0 or public.is_planned_holiday(p_yard, p_date);
begin
  if not public.can_write_yard(p_yard) then
    raise exception '你冇權限喺呢個場開日' using errcode = '42501';
  end if;
  if p_date > public.hk_today() + 1 then
    raise exception '唔可以開未來日子' using errcode = 'P0001';
  end if;

  perform public.purge_past_planned_holidays();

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

create or replace function public.finalize_closing(p_yard text, p_date date)
returns date language plpgsql security definer set search_path to ''
as $function$
declare
  v_next  date := p_date + 1;
  v_live  int;
begin
  if not public.can_write_yard(p_yard) then
    raise exception '你冇權限埋數' using errcode = '42501';
  end if;
  perform public.assert_sheet_open(p_yard, p_date);
  if p_date > public.hk_today() then
    raise exception '未到 %，唔可以埋數', to_char(p_date, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;
  if exists (select 1 from public.daily_sheets
             where yard_code = p_yard and business_date < p_date and status = 'open') then
    raise exception '要先埋之前未埋數嘅日子' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.daily_sheets
             where yard_code = p_yard and business_date = p_date
               and coalesce(btrim(operator_name), '') = '') then
    raise exception '請先喺雪櫃表或油表揀使用者名稱先可以埋數' using errcode = 'P0001';
  end if;

  perform public.purge_past_planned_holidays();
  perform public.rebuild_customer_fridge_logs(p_yard, p_date);

  update public.daily_sheets
  set status = 'closed', closed_at = now(), closed_by = auth.uid(), needs_pdf_regen = false
  where yard_code = p_yard and business_date = p_date;

  select count(*) into v_live
  from public.internal_fridge_logs
  where yard_code = p_yard and entry_date <= p_date and (exit_date is null or exit_date > p_date);

  if exists (select 1 from public.daily_sheets where yard_code = p_yard and business_date = v_next) then
    update public.daily_sheets set opening_fridge_count = v_live
    where yard_code = p_yard and business_date = v_next;
  else
    insert into public.daily_sheets (yard_code, business_date, opening_fridge_count, created_via, is_holiday)
    values (
      p_yard, v_next, v_live, 'closing',
      extract(dow from v_next) = 0 or public.is_planned_holiday(p_yard, v_next)
    );
    perform public.sync_day_schedule(p_yard, v_next);
  end if;

  return v_next;
end $function$;

revoke all on function public.is_planned_holiday(text, date) from public, anon;
grant execute on function public.is_planned_holiday(text, date) to authenticated;

revoke all on function public.purge_past_planned_holidays() from public, anon;
grant execute on function public.purge_past_planned_holidays() to authenticated;

revoke all on function public.effective_slots(text, date, boolean) from public, anon;
grant execute on function public.effective_slots(text, date, boolean) to authenticated;

revoke all on function public.sync_day_schedule(text, date) from public, anon, authenticated;

revoke all on function public.save_planned_holidays(text[], date[]) from public, anon;
grant execute on function public.save_planned_holidays(text[], date[]) to authenticated;

revoke all on function public.delete_planned_holiday(text, date) from public, anon;
grant execute on function public.delete_planned_holiday(text, date) to authenticated;

revoke all on function public.open_day(text, date) from public, anon;
grant execute on function public.open_day(text, date) to authenticated;

notify pgrst, 'reload schema';
