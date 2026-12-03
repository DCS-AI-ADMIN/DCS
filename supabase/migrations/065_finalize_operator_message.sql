-- Clarify that the day's operator can be set on fridge or fuel before 埋數.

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
    values (p_yard, v_next, v_live, 'closing', extract(dow from v_next) = 0);
    perform public.sync_day_schedule(p_yard, v_next);
  end if;

  return v_next;
end $function$;
