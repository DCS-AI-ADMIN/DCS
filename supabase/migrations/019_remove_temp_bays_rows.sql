create or replace function public.remove_temp_bay(p_yard text, p_bay text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_bay   public.yard_bays;
  v_today date := (now() at time zone 'Asia/Hong_Kong')::date;
  v_count int;
begin
  if not public.can_write_yard(p_yard) then
    raise exception '你冇權限取消底' using errcode = '42501';
  end if;
  select * into v_bay from public.yard_bays where yard_code = p_yard and code = p_bay and is_active;
  if v_bay.code is null then
    raise exception '冇 % 呢個底', p_bay using errcode = 'P0001';
  end if;
  if not v_bay.is_temporary then
    raise exception '% 係正式底，唔可以取消', p_bay using errcode = 'P0001';
  end if;

  select count(*) into v_count
  from public.route_positions p
  join public.route_maps m on m.id = p.route_map_id
  where p.yard_code = p_yard and p.bay_code = p_bay and m.business_date >= v_today;
  if v_count > 0 then
    raise exception '% 仲有 % 隻櫃，請先移走先可以取消', p_bay, v_count using errcode = 'P0001';
  end if;

  update public.yard_bays set is_active = false, extra_rows = 0
  where yard_code = p_yard and code = p_bay;

  perform public.renumber_route(m.id) from public.route_maps m
  where m.yard_code = p_yard and m.business_date >= v_today - 1;
  return p_bay;
end $$;

create or replace function public.remove_temp_row(p_yard text, p_bay text)
returns int language plpgsql security definer set search_path = '' as $$
declare
  v_bay   public.yard_bays;
  v_today date := (now() at time zone 'Asia/Hong_Kong')::date;
  v_last  int;
  v_count int;
begin
  if not public.can_write_yard(p_yard) then
    raise exception '你冇權限取消行' using errcode = '42501';
  end if;
  select * into v_bay from public.yard_bays where yard_code = p_yard and code = p_bay and is_active;
  if v_bay.code is null then
    raise exception '冇 % 呢個底', p_bay using errcode = 'P0001';
  end if;
  if v_bay.extra_rows <= 0 then
    raise exception '% 冇臨時行', p_bay using errcode = 'P0001';
  end if;

  v_last := v_bay.row_count + v_bay.extra_rows;
  select count(*) into v_count
  from public.route_positions p
  join public.route_maps m on m.id = p.route_map_id
  where p.yard_code = p_yard and p.bay_code = p_bay and p.row_no = v_last and m.business_date >= v_today;
  if v_count > 0 then
    raise exception '% 第 % 行仲有 % 隻櫃，請先移走先可以取消', p_bay, v_last, v_count using errcode = 'P0001';
  end if;

  update public.yard_bays set extra_rows = extra_rows - 1
  where yard_code = p_yard and code = p_bay;
  return v_last;
end $$;

revoke execute on function public.remove_temp_bay(text, text) from public, anon;
revoke execute on function public.remove_temp_row(text, text) from public, anon;
grant execute on function public.remove_temp_bay(text, text) to authenticated;
grant execute on function public.remove_temp_row(text, text) to authenticated;
