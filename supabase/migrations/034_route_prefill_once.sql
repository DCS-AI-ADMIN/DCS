alter table public.route_maps
  add column if not exists prefilled boolean not null default false;

update public.route_maps m set prefilled = true
where exists (select 1 from public.route_positions p where p.route_map_id = m.id);

create or replace function public.prefill_route(p_yard text, p_date date)
returns int language plpgsql security definer set search_path = '' as $$
declare
  v_prev   uuid;
  v_map_id uuid;
  v_count  int;
begin
  if not public.can_write_yard(p_yard) then return 0; end if;
  if exists (
    select 1 from public.route_maps m
    where m.yard_code = p_yard and m.business_date = p_date
      and (m.prefilled or exists (select 1 from public.route_positions p where p.route_map_id = m.id))
  ) then
    return 0;
  end if;
  if not exists (select 1 from public.daily_sheets where yard_code = p_yard and business_date = p_date) then
    return 0;
  end if;

  select m.id into v_prev from public.route_maps m
  where m.yard_code = p_yard and m.business_date < p_date
    and exists (select 1 from public.route_positions p where p.route_map_id = m.id)
  order by m.business_date desc limit 1;

  v_map_id := public.ensure_route_map(p_yard, p_date);
  if v_prev is null then return 0; end if;

  insert into public.route_positions (route_map_id, bay_code, row_no, tier, fridge_log_id, source)
  select v_map_id, p.bay_code, p.row_no, p.tier, p.fridge_log_id, 'manual'
  from public.route_positions p
  join public.internal_fridge_logs l on l.id = p.fridge_log_id
  join public.yard_bays b on b.yard_code = p_yard and b.code = p.bay_code and b.is_active
  where p.route_map_id = v_prev
    and l.entry_date <= p_date
    and (l.exit_date is null or l.exit_date > p_date)
    and (l.freeze_stop_at is null or (l.freeze_stop_at at time zone 'Asia/Hong_Kong')::date > p_date)
    and p.row_no <= b.row_count + b.extra_rows
    and p.tier <= case when p.row_no = 1 then least(b.first_row_max_tier, b.max_tier) else b.max_tier end
  on conflict do nothing;
  get diagnostics v_count = row_count;

  update public.route_maps set prefilled = true where id = v_map_id;
  perform public.renumber_route(v_map_id);
  return v_count;
end $$;

revoke execute on function public.prefill_route(text, date) from public, anon;
grant execute on function public.prefill_route(text, date) to authenticated;
