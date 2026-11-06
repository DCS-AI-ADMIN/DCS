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
  if new.row_no < 1 or new.row_no > v_bay.row_count then
    raise exception '% 只有 % 行', v_bay.code, v_bay.row_count using errcode = 'P0001';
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

drop trigger if exists route_positions_validate on public.route_positions;
create trigger route_positions_validate
  before insert or update on public.route_positions
  for each row execute function public.route_positions_validate();

create or replace function public.renumber_route(p_map_id uuid)
returns void language sql security definer set search_path = '' as $$
  update public.route_positions p
  set sequence = o.seq
  from (
    select rp.id, row_number() over (order by b.route_order, rp.row_no desc, rp.tier) as seq
    from public.route_positions rp
    join public.yard_bays b on b.yard_code = rp.yard_code and b.code = rp.bay_code
    where rp.route_map_id = p_map_id
  ) o
  where p.id = o.id and p.sequence is distinct from o.seq;
$$;

create or replace function public.ensure_route_map(p_yard text, p_date date)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not public.can_write_yard(p_yard) then
    raise exception '你冇權限改路線圖' using errcode = '42501';
  end if;
  if not exists (select 1 from public.daily_sheets where yard_code = p_yard and business_date = p_date) then
    raise exception '% 未開日', to_char(p_date, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;
  insert into public.route_maps (yard_code, business_date, updated_by)
  values (p_yard, p_date, auth.uid())
  on conflict (yard_code, business_date) do nothing;
  select id into v_id from public.route_maps where yard_code = p_yard and business_date = p_date;
  return v_id;
end $$;

create or replace function public.place_route_position(
  p_yard text, p_date date, p_bay text, p_row int, p_tier int, p_log_id uuid,
  p_source text default 'manual', p_ocr_upload_id uuid default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_map_id  uuid := public.ensure_route_map(p_yard, p_date);
  v_log     public.internal_fridge_logs;
  v_taken   public.route_positions;
  v_id      uuid;
begin
  select * into v_log from public.internal_fridge_logs where id = p_log_id;
  if v_log.id is null then
    raise exception '搵唔到呢隻櫃' using errcode = 'P0001';
  end if;
  if v_log.entry_date > p_date or (v_log.exit_date is not null and v_log.exit_date < p_date) then
    raise exception '% 喺 % 唔在場', v_log.container_no, to_char(p_date, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;

  select * into v_taken from public.route_positions where route_map_id = v_map_id and fridge_log_id = p_log_id;
  if v_taken.id is not null then
    raise exception '% 已經擺咗喺 % 第 % 行 % 樓', v_log.container_no, v_taken.bay_code, v_taken.row_no, v_taken.tier
      using errcode = 'P0001';
  end if;

  select * into v_taken from public.route_positions
  where route_map_id = v_map_id and bay_code = p_bay and row_no = p_row and tier = p_tier;
  if v_taken.id is not null then
    raise exception '% 第 % 行 % 樓已經有櫃', p_bay, p_row, p_tier using errcode = 'P0001';
  end if;

  insert into public.route_positions (route_map_id, bay_code, row_no, tier, fridge_log_id, source, ocr_upload_id)
  values (v_map_id, p_bay, p_row, p_tier, p_log_id, p_source, p_ocr_upload_id)
  returning id into v_id;

  perform public.renumber_route(v_map_id);
  update public.route_maps set updated_at = now(), updated_by = auth.uid(), status = 'draft' where id = v_map_id;
  return v_id;
end $$;

create or replace function public.remove_route_position(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_pos public.route_positions;
begin
  select * into v_pos from public.route_positions where id = p_id;
  if v_pos.id is null then return; end if;
  if not public.can_write_yard(v_pos.yard_code) then
    raise exception '你冇權限改路線圖' using errcode = '42501';
  end if;
  delete from public.route_positions where id = p_id;
  perform public.renumber_route(v_pos.route_map_id);
  update public.route_maps set updated_at = now(), updated_by = auth.uid(), status = 'draft'
  where id = v_pos.route_map_id;
end $$;

create or replace function public.set_route_status(p_yard text, p_date date, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_write_yard(p_yard) then
    raise exception '你冇權限改路線圖' using errcode = '42501';
  end if;
  if p_status not in ('draft', 'published') then
    raise exception '狀態唔啱' using errcode = 'P0001';
  end if;
  update public.route_maps set status = p_status, updated_at = now(), updated_by = auth.uid()
  where yard_code = p_yard and business_date = p_date;
  if not found then
    raise exception '路線圖未有櫃' using errcode = 'P0001';
  end if;
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'ensure_route_map(text, date)',
    'place_route_position(text, date, text, int, int, uuid, text, uuid)',
    'remove_route_position(uuid)',
    'set_route_status(text, date, text)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  revoke execute on function public.renumber_route(uuid) from public, anon, authenticated;
end $$;
