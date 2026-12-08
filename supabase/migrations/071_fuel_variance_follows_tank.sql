-- 出油令油缸結餘低於目標（預設 150）先自動補回目標。
-- 之後入油唔會令已有順差消失（064：已有順差就只更新結餘，唔刪行）。
-- 錯誤出油刪走之後，順差留低，要人手刪除。

create or replace function public.delete_fuel_log(p_fuel_log_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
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
  perform public.sync_auto_fuel_variance(v_log.yard_code, v_log.business_date);
end $$;
