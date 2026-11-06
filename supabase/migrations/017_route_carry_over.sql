create or replace function public.prefill_route(p_yard text, p_date date)
returns int language plpgsql security definer set search_path = '' as $$
declare
  v_prev   uuid;
  v_map_id uuid;
  v_count  int;
begin
  if not public.can_write_yard(p_yard) then return 0; end if;
  if exists (select 1 from public.route_maps where yard_code = p_yard and business_date = p_date) then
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
    and p.row_no <= b.row_count
    and p.tier <= case when p.row_no = 1 then least(b.first_row_max_tier, b.max_tier) else b.max_tier end;
  get diagnostics v_count = row_count;

  perform public.renumber_route(v_map_id);
  return v_count;
end $$;

create or replace function public.clear_route(p_yard text, p_date date)
returns int language plpgsql security definer set search_path = '' as $$
declare v_count int;
begin
  if not public.can_write_yard(p_yard) then
    raise exception '你冇權限改路線圖' using errcode = '42501';
  end if;
  delete from public.route_positions p
  using public.route_maps m
  where m.id = p.route_map_id and m.yard_code = p_yard and m.business_date = p_date;
  get diagnostics v_count = row_count;
  update public.route_maps set status = 'draft', updated_at = now(), updated_by = auth.uid()
  where yard_code = p_yard and business_date = p_date;
  return v_count;
end $$;

create or replace function public.update_set_point(p_log_id uuid, p_set_point numeric)
returns void language plpgsql security definer set search_path = '' as $$
declare v_log public.internal_fridge_logs;
begin
  select * into v_log from public.internal_fridge_logs where id = p_log_id;
  if v_log.id is null then raise exception '搵唔到紀錄' using errcode = 'P0001'; end if;
  if not public.can_write_yard(v_log.yard_code) then
    raise exception '你冇權限改 Set Point' using errcode = '42501';
  end if;
  if p_set_point is not null and (p_set_point < -40 or p_set_point > 40) then
    raise exception 'Set Point 要喺 -40 至 40 之間' using errcode = 'P0001';
  end if;
  update public.internal_fridge_logs
  set set_point = p_set_point, updated_at = now(), updated_by = auth.uid()
  where id = p_log_id;
end $$;

create or replace function public.route_drop_departed()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_from date;
  v_map  uuid;
begin
  v_from := least(
    case when new.exit_at is not null and old.exit_at is null then new.exit_date end,
    case when new.freeze_stop_at is not null and new.freeze_stop_at is distinct from old.freeze_stop_at
         then (new.freeze_stop_at at time zone 'Asia/Hong_Kong')::date end
  );
  if v_from is null then return new; end if;

  for v_map in
    delete from public.route_positions p
    using public.route_maps m
    where m.id = p.route_map_id and p.fridge_log_id = new.id and m.business_date >= v_from
    returning p.route_map_id
  loop
    perform public.renumber_route(v_map);
  end loop;
  return new;
end $$;

drop trigger if exists route_drop_departed on public.internal_fridge_logs;
create trigger route_drop_departed
  after update of exit_at, freeze_stop_at on public.internal_fridge_logs
  for each row execute function public.route_drop_departed();

do $$
declare f text;
begin
  foreach f in array array[
    'prefill_route(text, date)',
    'clear_route(text, date)',
    'update_set_point(uuid, numeric)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  revoke execute on function public.route_drop_departed() from public, anon, authenticated;
end $$;
