alter table public.yard_bays
  add column if not exists is_temporary boolean not null default false,
  add column if not exists extra_rows int not null default 0;

do $$ begin
  alter table public.yard_bays add constraint yard_bays_extra_rows_check check (extra_rows between 0 and 10);
exception when duplicate_object then null; end $$;

create or replace function public.route_positions_validate()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_map  public.route_maps;
  v_bay  public.yard_bays;
  v_log  public.internal_fridge_logs;
begin
  select * into v_map from public.route_maps where id = new.route_map_id;
  new.yard_code := v_map.yard_code;
  new.sequence := coalesce(new.sequence, 0);

  select * into v_bay from public.yard_bays where yard_code = v_map.yard_code and code = new.bay_code;
  if v_bay.code is null or not v_bay.is_active then
    raise exception '冇 % 呢個底', new.bay_code using errcode = 'P0001';
  end if;
  if new.row_no < 1 or new.row_no > v_bay.row_count + v_bay.extra_rows then
    raise exception '% 只有 % 行', v_bay.code, v_bay.row_count + v_bay.extra_rows using errcode = 'P0001';
  end if;
  if new.tier > v_bay.max_tier then
    raise exception '% 最多 % 樓', v_bay.code, v_bay.max_tier using errcode = 'P0001';
  end if;
  if new.row_no = 1 and new.tier > v_bay.first_row_max_tier then
    raise exception '% 第 1 行最多 % 樓', v_bay.code, v_bay.first_row_max_tier using errcode = 'P0001';
  end if;

  select * into v_log from public.internal_fridge_logs where id = new.fridge_log_id;
  if v_log.yard_code is distinct from v_map.yard_code then
    raise exception '呢隻櫃唔係 % 場', v_map.yard_code using errcode = 'P0001';
  end if;
  return new;
end $$;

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
    and p.row_no <= b.row_count + b.extra_rows
    and p.tier <= case when p.row_no = 1 then least(b.first_row_max_tier, b.max_tier) else b.max_tier end;
  get diagnostics v_count = row_count;

  perform public.renumber_route(v_map_id);
  return v_count;
end $$;

create or replace function public.add_temp_bay(
  p_yard text, p_code text, p_rows int, p_max_tier int, p_after text default null
) returns text language plpgsql security definer set search_path = '' as $$
declare
  v_code  text := upper(btrim(p_code));
  v_bay   public.yard_bays;
  v_order int;
begin
  if not public.can_write_yard(p_yard) then
    raise exception '你冇權限加底' using errcode = '42501';
  end if;
  if v_code !~ '^[A-Z0-9-]{1,6}$' then
    raise exception '底號只可以用英文字母、數字，最多 6 個字' using errcode = 'P0001';
  end if;
  if p_rows < 1 or p_rows > 30 then
    raise exception '行數要喺 1 至 30 之間' using errcode = 'P0001';
  end if;
  if p_max_tier < 1 or p_max_tier > 9 then
    raise exception '樓數要喺 1 至 9 之間' using errcode = 'P0001';
  end if;

  select * into v_bay from public.yard_bays where yard_code = p_yard and code = v_code;
  if v_bay.code is not null and v_bay.is_active then
    raise exception '已經有 % 呢個底', v_code using errcode = 'P0001';
  end if;
  if v_bay.code is not null and not v_bay.is_temporary then
    raise exception '% 係停用咗嘅正式底，請叫管理員開返', v_code using errcode = 'P0001';
  end if;

  if p_after is null then
    select coalesce(max(route_order), 0) + 1 into v_order from public.yard_bays where yard_code = p_yard;
  else
    select route_order + 1 into v_order from public.yard_bays where yard_code = p_yard and code = p_after;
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
    set is_active = true, row_count = p_rows, max_tier = p_max_tier,
        first_row_max_tier = p_max_tier, extra_rows = 0, route_order = v_order
    where yard_code = p_yard and code = v_code;
  else
    insert into public.yard_bays
      (yard_code, code, route_order, row_count, max_tier, first_row_max_tier, is_active, is_temporary)
    values (p_yard, v_code, v_order, p_rows, p_max_tier, p_max_tier, true, true);
  end if;

  perform public.renumber_route(m.id) from public.route_maps m
  where m.yard_code = p_yard and m.business_date >= (now() at time zone 'Asia/Hong_Kong')::date - 1;
  return v_code;
end $$;

create or replace function public.add_temp_row(p_yard text, p_bay text)
returns int language plpgsql security definer set search_path = '' as $$
declare v_bay public.yard_bays;
begin
  if not public.can_write_yard(p_yard) then
    raise exception '你冇權限加行' using errcode = '42501';
  end if;
  select * into v_bay from public.yard_bays where yard_code = p_yard and code = p_bay and is_active;
  if v_bay.code is null then
    raise exception '冇 % 呢個底', p_bay using errcode = 'P0001';
  end if;
  if v_bay.row_count + v_bay.extra_rows >= 30 then
    raise exception '% 已經有 30 行，唔可以再加', p_bay using errcode = 'P0001';
  end if;
  if v_bay.extra_rows >= 10 then
    raise exception '% 最多臨時加 10 行', p_bay using errcode = 'P0001';
  end if;
  update public.yard_bays set extra_rows = extra_rows + 1
  where yard_code = p_yard and code = p_bay;
  return v_bay.row_count + v_bay.extra_rows + 1;
end $$;

create or replace function public.route_temp_cleanup()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_bay  public.yard_bays;
  v_from date;
  v_max  int;
begin
  if tg_op = 'UPDATE' and old.bay_code = new.bay_code and old.row_no = new.row_no then
    return null;
  end if;

  select * into v_bay from public.yard_bays where yard_code = old.yard_code and code = old.bay_code;
  if v_bay.code is null or not v_bay.is_active then return null; end if;
  if not v_bay.is_temporary and (v_bay.extra_rows = 0 or old.row_no <= v_bay.row_count) then
    return null;
  end if;

  select m.business_date into v_from from public.route_maps m where m.id = old.route_map_id;
  v_from := coalesce(v_from, (now() at time zone 'Asia/Hong_Kong')::date);

  select max(p.row_no) into v_max
  from public.route_positions p
  join public.route_maps m on m.id = p.route_map_id
  where p.yard_code = old.yard_code and p.bay_code = old.bay_code and m.business_date >= v_from;

  if v_bay.is_temporary then
    if v_max is null then
      update public.yard_bays set is_active = false, extra_rows = 0
      where yard_code = v_bay.yard_code and code = v_bay.code;
    end if;
  else
    update public.yard_bays
    set extra_rows = greatest(0, least(extra_rows, coalesce(v_max, 0) - row_count))
    where yard_code = v_bay.yard_code and code = v_bay.code;
  end if;
  return null;
end $$;

drop trigger if exists route_temp_cleanup on public.route_positions;
create trigger route_temp_cleanup
  after delete or update of bay_code, row_no on public.route_positions
  for each row execute function public.route_temp_cleanup();

do $$
declare f text;
begin
  foreach f in array array[
    'add_temp_bay(text, text, int, int, text)',
    'add_temp_row(text, text)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  revoke execute on function public.route_temp_cleanup() from public, anon, authenticated;
end $$;
