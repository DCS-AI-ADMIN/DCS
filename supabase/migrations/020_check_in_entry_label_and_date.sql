alter table public.internal_fridge_logs add column if not exists entry_label text;

drop function if exists public.check_in(text, date, text, uuid, numeric, time);

create function public.check_in(
  p_yard text, p_date date, p_container_no text, p_customer_id uuid,
  p_set_point numeric, p_entry_time time,
  p_entry_date date default null, p_entry_label text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_no    text := upper(regexp_replace(coalesce(p_container_no, ''), '\s', '', 'g'));
  v_entry date := coalesce(p_entry_date, p_date);
  v_label text := nullif(btrim(coalesce(p_entry_label, '')), '');
  v_other text;
  v_id    uuid;
begin
  if not public.can_write_yard(p_yard) then
    raise exception '你冇權限喺呢個場入場' using errcode = '42501';
  end if;
  perform public.assert_sheet_open(p_yard, p_date);

  if v_entry > p_date or v_entry < p_date - 7 then
    raise exception '入場日期只可以揀過去 7 日內' using errcode = 'P0001';
  end if;
  if v_label is not null and v_label <> '過貨' then
    raise exception '入場標籤唔啱' using errcode = 'P0001';
  end if;
  if not public.is_valid_container_no(v_no) then
    raise exception '櫃號 % 格式或者校驗碼唔啱', v_no using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.customers where id = p_customer_id and is_active) then
    raise exception '請揀有效客戶' using errcode = 'P0001';
  end if;
  if p_set_point is not null and (p_set_point < -40 or p_set_point > 40) then
    raise exception 'Set Point 要喺 -40 至 40 之間' using errcode = 'P0001';
  end if;

  select yard_code into v_other from public.internal_fridge_logs where container_no = v_no and exit_at is null;
  if v_other is not null then
    raise exception '櫃號 % 已經喺 % 場在場', v_no, v_other using errcode = 'P0001';
  end if;

  insert into public.internal_fridge_logs
    (yard_code, container_no, customer_id, set_point, entry_date, entry_at, entry_label, created_by, updated_by)
  values
    (p_yard, v_no, p_customer_id, p_set_point, v_entry,
     public.hk_ts(v_entry, coalesce(p_entry_time, time '00:00')), v_label, auth.uid(), auth.uid())
  returning id into v_id;
  return v_id;
end $$;

revoke execute on function public.check_in(text, date, text, uuid, numeric, time, date, text) from public, anon;
grant execute on function public.check_in(text, date, text, uuid, numeric, time, date, text) to authenticated;
