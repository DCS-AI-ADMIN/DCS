-- 083: 未埋數唔可以開下一日；23:51 倒數後可自動埋數。
-- 自動埋數只可以由 service role 呼叫；取消倒數由在線寫入用戶執行。

alter table public.daily_sheets
  add column if not exists auto_close_cancelled_on date,
  add column if not exists auto_closed boolean not null default false,
  add column if not exists auto_close_mail_pending boolean not null default false;

create or replace function public.hk_now()
returns timestamp language sql stable set search_path = '' as $$
  select (now() at time zone 'Asia/Hong_Kong')
$$;

create or replace function public.assert_sheet_open(p_yard text, p_date date)
returns void language plpgsql stable security definer set search_path = '' as $$
declare
  v_status public.sheet_status;
  v_earlier date;
begin
  select status into v_status from public.daily_sheets where yard_code = p_yard and business_date = p_date;
  if v_status is null then
    raise exception '% 未開日', to_char(p_date, 'DD/MM/YYYY') using errcode = 'P0001';
  elsif v_status = 'closed' then
    raise exception '% 已經埋數，唔可以再改', to_char(p_date, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;

  select min(business_date) into v_earlier
  from public.daily_sheets
  where yard_code = p_yard and business_date < p_date and status = 'open';
  if v_earlier is not null then
    raise exception '要先埋 %，先可以改呢日', to_char(v_earlier, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;
end $$;

create or replace function public.open_day(p_yard text, p_date date)
returns date language plpgsql security definer set search_path to ''
as $function$
declare
  v_last  date;
  v_last_status public.sheet_status;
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
    select status into v_last_status
    from public.daily_sheets
    where yard_code = p_yard and business_date = v_last;
    if v_last_status is distinct from 'closed' then
      raise exception '% 未埋數，唔可以開下一日雪櫃表或油表', to_char(v_last, 'DD/MM/YYYY') using errcode = 'P0001';
    end if;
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

create or replace function public.cancel_auto_close(p_yard text, p_date date)
returns void language plpgsql security definer set search_path to ''
as $function$
declare
  v_now timestamp := public.hk_now();
begin
  if not public.can_write_yard(p_yard) then
    raise exception '你冇權限取消自動埋數' using errcode = '42501';
  end if;
  if v_now::time < time '23:51' then
    raise exception '而家未到自動埋數倒數時間' using errcode = 'P0001';
  end if;
  if not exists (
    select 1 from public.daily_sheets
    where yard_code = p_yard and business_date = p_date and status = 'open'
  ) then
    raise exception '呢日未開或者已經埋數' using errcode = 'P0001';
  end if;

  update public.daily_sheets
  set auto_close_cancelled_on = v_now::date
  where yard_code = p_yard and business_date = p_date and status = 'open';
end $function$;

create or replace function public.auto_finalize_closing(p_yard text, p_date date)
returns date language plpgsql security definer set search_path to ''
as $function$
declare
  v_next date := p_date + 1;
  v_live int;
  v_status public.sheet_status;
  v_cancelled date;
  v_today date := public.hk_today();
begin
  if p_date >= v_today then
    raise exception '未到翌日，唔可以自動埋 %', to_char(p_date, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;

  select status, auto_close_cancelled_on
    into v_status, v_cancelled
  from public.daily_sheets
  where yard_code = p_yard and business_date = p_date;

  if v_status is null then
    raise exception '% 未開日', to_char(p_date, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;
  if v_status = 'closed' then
    return v_next;
  end if;
  if v_cancelled is not distinct from (v_today - 1) then
    raise exception '% 已取消自動埋數', to_char(p_date, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.daily_sheets
    where yard_code = p_yard and business_date < p_date and status = 'open'
  ) then
    raise exception '要先埋之前未埋數嘅日子' using errcode = 'P0001';
  end if;

  update public.daily_sheets
  set operator_name = '未設定',
      operator_id = null
  where yard_code = p_yard
    and business_date = p_date
    and coalesce(btrim(operator_name), '') = '';

  perform public.purge_past_planned_holidays();
  perform public.rebuild_customer_fridge_logs(p_yard, p_date);

  update public.daily_sheets
  set status = 'closed',
      closed_at = now(),
      closed_by = auth.uid(),
      needs_pdf_regen = false,
      auto_closed = true,
      auto_close_mail_pending = true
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

create or replace function public.mark_auto_close_mail_done(p_yard text, p_date date)
returns void language plpgsql security definer set search_path to ''
as $function$
begin
  update public.daily_sheets
  set auto_close_mail_pending = false
  where yard_code = p_yard and business_date = p_date;
end $function$;

create or replace function public.reopen_day(p_yard text, p_date date)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_today date := (now() at time zone 'Asia/Hong_Kong')::date;
begin
  if not public.can_write_yard(p_yard) then
    raise exception '你冇權限重開呢日嘅埋數' using errcode = '42501';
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
      needs_pdf_regen = true,
      auto_closed = false,
      auto_close_mail_pending = false,
      auto_close_cancelled_on = null
  where yard_code = p_yard and business_date = p_date;
end $$;

create or replace function public.sync_auto_fuel_variance(p_yard text, p_date date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role'
     and session_user not in ('postgres', 'supabase_admin')
     and not public.can_write_yard(p_yard) then
    return;
  end if;

  perform public.apply_fuel_variance_gaps(p_yard, p_date);
end $$;

revoke execute on function public.sync_auto_fuel_variance(text, date) from public, anon;
grant execute on function public.sync_auto_fuel_variance(text, date) to authenticated, service_role;

revoke all on function public.hk_now() from public, anon;
grant execute on function public.hk_now() to authenticated, service_role;

revoke all on function public.cancel_auto_close(text, date) from public, anon;
grant execute on function public.cancel_auto_close(text, date) to authenticated;

revoke all on function public.auto_finalize_closing(text, date) from public, anon, authenticated;
grant execute on function public.auto_finalize_closing(text, date) to service_role;

revoke all on function public.mark_auto_close_mail_done(text, date) from public, anon, authenticated;
grant execute on function public.mark_auto_close_mail_done(text, date) to service_role;

revoke all on function public.open_day(text, date) from public, anon;
grant execute on function public.open_day(text, date) to authenticated;

revoke all on function public.reopen_day(text, date) from public, anon;
grant execute on function public.reopen_day(text, date) to authenticated;

notify pgrst, 'reload schema';
