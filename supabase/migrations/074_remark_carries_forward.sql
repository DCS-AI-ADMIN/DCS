-- Clearing a remark stores an empty note instead of deleting the row.
-- A missing row means "carry the previous remark"; an empty row means "blank from this day on".
create or replace function public.save_remark(p_log_id uuid, p_date date, p_remark text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_log public.internal_fridge_logs;
begin
  select * into v_log from public.internal_fridge_logs where id = p_log_id;
  if v_log.id is null then
    raise exception '搵唔到紀錄' using errcode = 'P0001';
  end if;
  if not public.can_write_yard(v_log.yard_code) then
    raise exception '你冇權限' using errcode = '42501';
  end if;
  perform public.assert_sheet_open(v_log.yard_code, p_date);

  insert into public.fridge_daily_notes (fridge_log_id, yard_code, business_date, remark, updated_at, updated_by)
  values (p_log_id, v_log.yard_code, p_date, left(trim(coalesce(p_remark, '')), 200), now(), auth.uid())
  on conflict (fridge_log_id, business_date) do update set
    remark = excluded.remark,
    updated_at = now(),
    updated_by = auth.uid();
end $$;

revoke all on function public.save_remark(uuid, date, text) from public, anon;
grant execute on function public.save_remark(uuid, date, text) to authenticated;
