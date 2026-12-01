-- Reopening a closed day leaves archived PDFs stale; flag for re-archive after next close / manual regen.
create or replace function public.reopen_day(p_yard text, p_date date)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception '只有管理員可以重開已埋數嘅日子' using errcode = '42501';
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
