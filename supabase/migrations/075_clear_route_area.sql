-- Clear one bay, or one row of a bay, then renumber the walk order once.
create or replace function public.clear_route_area(
  p_yard text,
  p_date date,
  p_bay text,
  p_row int default null
) returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_map uuid;
  v_count int;
begin
  if not public.can_write_yard(p_yard) then
    raise exception '你冇權限改路線圖' using errcode = '42501';
  end if;
  if p_row is not null and p_row < 1 then
    raise exception '行數唔啱' using errcode = 'P0001';
  end if;
  if not exists (
    select 1 from public.yard_bays
    where yard_code = p_yard and code = p_bay and is_active
  ) then
    raise exception '冇 % 呢個底', p_bay using errcode = 'P0001';
  end if;

  select id into v_map
  from public.route_maps
  where yard_code = p_yard and business_date = p_date;
  if v_map is null then
    return 0;
  end if;

  delete from public.route_positions
  where route_map_id = v_map
    and bay_code = p_bay
    and (p_row is null or row_no = p_row);
  get diagnostics v_count = row_count;

  perform public.renumber_route(v_map);
  update public.route_maps
  set status = 'draft', updated_at = now(), updated_by = auth.uid()
  where id = v_map;
  return v_count;
end $$;

revoke all on function public.clear_route_area(text, date, text, int) from public, anon;
grant execute on function public.clear_route_area(text, date, text, int) to authenticated;
