-- Persist P.O on internal_fridge_logs.custom_fields without service-role bypass.
-- Open day: any yard writer. Closed day: admin only + rebuild customer sheet + needs_pdf_regen.

create or replace function public.save_log_po(p_log_id uuid, p_po text, p_date date)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_log   public.internal_fridge_logs;
  v_sheet public.daily_sheets;
  v_po    text := left(trim(coalesce(p_po, '')), 60);
begin
  select * into v_log from public.internal_fridge_logs where id = p_log_id for update;
  if v_log.id is null then
    raise exception '搵唔到呢隻櫃' using errcode = 'P0001';
  end if;
  if not public.can_write_yard(v_log.yard_code) then
    raise exception '你冇權限修改呢個場' using errcode = '42501';
  end if;

  select * into v_sheet
  from public.daily_sheets
  where yard_code = v_log.yard_code and business_date = p_date;
  if v_sheet.yard_code is null then
    raise exception '% 未開日', to_char(p_date, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;

  if v_sheet.status = 'closed' then
    if not public.is_admin() then
      raise exception '% 已經埋數，只有管理員可以改 P.O', to_char(p_date, 'DD/MM/YYYY')
        using errcode = 'P0001';
    end if;
  else
    perform public.assert_sheet_open(v_log.yard_code, p_date);
  end if;

  if p_date < v_log.entry_date or (v_log.exit_date is not null and p_date > v_log.exit_date) then
    raise exception '呢隻櫃喺 % 唔在場', to_char(p_date, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;

  update public.internal_fridge_logs
  set custom_fields = case
        when v_po = '' then coalesce(custom_fields, '{}'::jsonb) - 'po'
        else coalesce(custom_fields, '{}'::jsonb) || jsonb_build_object('po', v_po)
      end,
      updated_at = now(),
      updated_by = auth.uid()
  where id = p_log_id;

  if v_sheet.status = 'closed' then
    perform public.rebuild_customer_fridge_logs(v_log.yard_code, p_date, v_log.customer_id);
    update public.daily_sheets
    set needs_pdf_regen = true
    where yard_code = v_log.yard_code and business_date = p_date;
  end if;
end $$;

revoke execute on function public.save_log_po(uuid, text, date) from public, anon;
grant execute on function public.save_log_po(uuid, text, date) to authenticated;
