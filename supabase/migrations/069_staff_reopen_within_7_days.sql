-- Staff who can write the yard may reopen a closed day, same 7-day window as admins.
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
      needs_pdf_regen = true
  where yard_code = p_yard and business_date = p_date;
end $$;
