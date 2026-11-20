-- Admin bay management: resize (evicting overflow containers), add and remove permanent bays.
-- Evicted containers simply lose their route_positions row on today's and future maps, so they
-- show up again as 「未有櫃位」 on the route map page.

create or replace function public.admin_bay_overflow_count(
  p_yard text, p_code text, p_rows int, p_max_tier int, p_first_tier int
) returns int language plpgsql stable security definer set search_path = '' as $$
declare
  v_bay   public.yard_bays;
  v_today date := (now() at time zone 'Asia/Hong_Kong')::date;
  v_count int;
begin
  if not public.is_admin() then
    raise exception '只有管理員可以改底位' using errcode = '42501';
  end if;
  select * into v_bay from public.yard_bays where yard_code = p_yard and code = p_code and is_active;
  if v_bay.code is null then
    raise exception '冇 % 呢個底', p_code using errcode = 'P0001';
  end if;

  select count(*) into v_count
  from public.route_positions p
  join public.route_maps m on m.id = p.route_map_id
  where p.yard_code = p_yard and p.bay_code = p_code and m.business_date >= v_today
    and (p_rows is null
         or p.row_no > p_rows + v_bay.extra_rows
         or p.tier > p_max_tier
         or (p.row_no = 1 and p.tier > p_first_tier));
  return v_count;
end $$;

create or replace function public.admin_save_bay(
  p_yard text, p_code text, p_rows int, p_max_tier int, p_first_tier int
) returns int language plpgsql security definer set search_path = '' as $$
declare
  v_bay     public.yard_bays;
  v_today   date := (now() at time zone 'Asia/Hong_Kong')::date;
  v_removed int;
begin
  if not public.is_admin() then
    raise exception '只有管理員可以改底位' using errcode = '42501';
  end if;
  if p_rows < 1 or p_rows > 30 then
    raise exception '行數要喺 1 至 30 之間' using errcode = 'P0001';
  end if;
  if p_max_tier < 1 or p_max_tier > 9 then
    raise exception '最高樓數要喺 1 至 9 之間' using errcode = 'P0001';
  end if;
  if p_first_tier < 1 or p_first_tier > p_max_tier then
    raise exception '第 1 行樓數要喺 1 至最高樓數之間' using errcode = 'P0001';
  end if;

  select * into v_bay from public.yard_bays
  where yard_code = p_yard and code = p_code and is_active for update;
  if v_bay.code is null then
    raise exception '冇 % 呢個底', p_code using errcode = 'P0001';
  end if;

  delete from public.route_positions p
  using public.route_maps m
  where m.id = p.route_map_id
    and p.yard_code = p_yard and p.bay_code = p_code and m.business_date >= v_today
    and (p.row_no > p_rows + v_bay.extra_rows
         or p.tier > p_max_tier
         or (p.row_no = 1 and p.tier > p_first_tier));
  get diagnostics v_removed = row_count;

  -- route_temp_cleanup may have trimmed extra_rows or hidden a temp bay while evicting; keep the
  -- bay visible since the admin is explicitly editing it.
  update public.yard_bays
  set row_count = p_rows,
      max_tier = p_max_tier,
      first_row_max_tier = p_first_tier,
      extra_rows = greatest(0, least(extra_rows, 30 - p_rows)),
      is_active = true
  where yard_code = p_yard and code = p_code;

  perform public.renumber_route(m.id) from public.route_maps m
  where m.yard_code = p_yard and m.business_date >= v_today - 1;
  return v_removed;
end $$;

create or replace function public.admin_add_bay(
  p_yard text, p_code text, p_rows int, p_max_tier int, p_first_tier int, p_after text default null
) returns text language plpgsql security definer set search_path = '' as $$
declare
  v_code  text := upper(btrim(p_code));
  v_bay   public.yard_bays;
  v_order int;
begin
  if not public.is_admin() then
    raise exception '只有管理員可以加底' using errcode = '42501';
  end if;
  if not exists (select 1 from public.yards where code = p_yard) then
    raise exception '冇 % 呢個場', p_yard using errcode = 'P0001';
  end if;
  if v_code !~ '^[A-Z0-9-]{1,6}$' then
    raise exception '底號只可以用英文字母、數字，最多 6 個字' using errcode = 'P0001';
  end if;
  if p_rows < 1 or p_rows > 30 then
    raise exception '行數要喺 1 至 30 之間' using errcode = 'P0001';
  end if;
  if p_max_tier < 1 or p_max_tier > 9 then
    raise exception '最高樓數要喺 1 至 9 之間' using errcode = 'P0001';
  end if;
  if p_first_tier < 1 or p_first_tier > p_max_tier then
    raise exception '第 1 行樓數要喺 1 至最高樓數之間' using errcode = 'P0001';
  end if;

  select * into v_bay from public.yard_bays where yard_code = p_yard and code = v_code;
  if v_bay.code is not null and v_bay.is_active then
    raise exception '已經有 % 呢個底', v_code using errcode = 'P0001';
  end if;

  if p_after is null or p_after = '' then
    select coalesce(max(route_order), 0) + 1 into v_order
    from public.yard_bays where yard_code = p_yard and is_active;
  else
    select route_order + 1 into v_order
    from public.yard_bays where yard_code = p_yard and code = p_after and is_active;
    if v_order is null then
      raise exception '冇 % 呢個底', p_after using errcode = 'P0001';
    end if;
  end if;

  if v_bay.code is not null then
    update public.yard_bays set route_order = -1 where yard_code = p_yard and code = v_code;
  end if;
  update public.yard_bays set route_order = route_order + 100000
  where yard_code = p_yard and route_order >= v_order;
  update public.yard_bays set route_order = route_order - 99999
  where yard_code = p_yard and route_order >= 100000;

  if v_bay.code is not null then
    update public.yard_bays
    set is_active = true, is_temporary = false, row_count = p_rows, max_tier = p_max_tier,
        first_row_max_tier = p_first_tier, extra_rows = 0, route_order = v_order
    where yard_code = p_yard and code = v_code;
  else
    insert into public.yard_bays
      (yard_code, code, route_order, row_count, max_tier, first_row_max_tier, is_active, is_temporary)
    values (p_yard, v_code, v_order, p_rows, p_max_tier, p_first_tier, true, false);
  end if;

  perform public.renumber_route(m.id) from public.route_maps m
  where m.yard_code = p_yard and m.business_date >= (now() at time zone 'Asia/Hong_Kong')::date - 1;
  return v_code;
end $$;

create or replace function public.admin_remove_bay(p_yard text, p_code text)
returns int language plpgsql security definer set search_path = '' as $$
declare
  v_today   date := (now() at time zone 'Asia/Hong_Kong')::date;
  v_removed int;
begin
  if not public.is_admin() then
    raise exception '只有管理員可以刪底' using errcode = '42501';
  end if;
  if not exists (select 1 from public.yard_bays where yard_code = p_yard and code = p_code and is_active) then
    raise exception '冇 % 呢個底', p_code using errcode = 'P0001';
  end if;

  delete from public.route_positions p
  using public.route_maps m
  where m.id = p.route_map_id
    and p.yard_code = p_yard and p.bay_code = p_code and m.business_date >= v_today;
  get diagnostics v_removed = row_count;

  update public.yard_bays set is_active = false, extra_rows = 0
  where yard_code = p_yard and code = p_code;

  perform public.renumber_route(m.id) from public.route_maps m
  where m.yard_code = p_yard and m.business_date >= v_today - 1;
  return v_removed;
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'admin_bay_overflow_count(text, text, int, int, int)',
    'admin_save_bay(text, text, int, int, int)',
    'admin_add_bay(text, text, int, int, int, text)',
    'admin_remove_bay(text, text)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
