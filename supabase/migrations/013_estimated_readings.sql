-- 013: 系統估算未抄時段（客戶雪櫃表）
-- 估算只由當日實際讀數推算，冇隨機成分，同一組數據重算結果一樣：
--   前後都有實際讀數 → 按時間線性內插
--   只有一邊有       → 用最近嗰個實際讀數
--   當日冇實際讀數   → Set Point → 上一日最後數值 → 冇數據
-- 每格都記低 source / method，客戶表同 PDF 必須標示「估」。

create or replace function public.rebuild_customer_fridge_logs(
  p_yard text, p_date date, p_customer_id uuid default null
) returns int language plpgsql security definer set search_path = '' as $$
declare
  v_sheet       public.daily_sheets;
  v_log         public.internal_fridge_logs;
  v_slot        record;
  v_reading     record;
  v_entry_t     time;
  v_stop_t      time;
  v_stop_before boolean;
  v_transfer    boolean;
  v_owner_stop  boolean;
  v_owner_start boolean;
  v_prev_day    numeric;
  v_last        numeric;
  v_val         numeric;
  v_keys        text[];
  v_times       time[];
  v_kinds       text[];
  v_vals        numeric[];
  v_fixed       jsonb[];
  v_cells       jsonb;
  v_cell        jsonb;
  v_n           int;
  i             int;
  j             int;
  k             int;
  v_count       int := 0;
begin
  if not public.can_write_yard(p_yard) then
    raise exception '你冇權限' using errcode = '42501';
  end if;
  select * into v_sheet from public.daily_sheets where yard_code = p_yard and business_date = p_date;
  if v_sheet.yard_code is null then
    raise exception '% 未開日', to_char(p_date, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;

  delete from public.customer_fridge_logs
  where yard_code = p_yard and business_date = p_date
    and (p_customer_id is null or customer_id = p_customer_id);

  for v_log in
    select * from public.internal_fridge_logs
    where yard_code = p_yard and entry_date <= p_date
      and (exit_date is null or exit_date >= p_date)
      and (p_customer_id is null or customer_id = p_customer_id)
  loop
    v_entry_t := case when v_log.entry_date = p_date
                      then (v_log.entry_at at time zone 'Asia/Hong_Kong')::time end;
    v_stop_t := case when v_log.freeze_stop_at is not null
                          and (v_log.freeze_stop_at at time zone 'Asia/Hong_Kong')::date = p_date
                     then (v_log.freeze_stop_at at time zone 'Asia/Hong_Kong')::time end;
    v_stop_before := v_log.freeze_stop_at is not null
                     and (v_log.freeze_stop_at at time zone 'Asia/Hong_Kong')::date < p_date;
    v_transfer := v_log.freeze_start_label = '過貨' and v_log.entry_date = p_date;

    v_prev_day := null;
    if v_log.entry_date < p_date then
      select nullif(c.readings ->> '_last', '')::numeric into v_prev_day
      from public.customer_fridge_logs c
      where c.internal_log_id = v_log.id and c.business_date < p_date
      order by c.business_date desc limit 1;
    end if;

    v_keys := '{}'; v_times := '{}'; v_kinds := '{}'; v_vals := '{}'; v_fixed := '{}';

    for v_slot in
      select s.slot_time, s.forced_label, s.nil_on_transfer,
             lead(s.slot_time) over (order by s.sort_order) as next_time,
             row_number() over (order by s.sort_order) = 1 as is_first
      from public.daily_sheet_slots s
      where s.yard_code = p_yard and s.business_date = p_date
      order by s.sort_order
    loop
      v_owner_stop := v_stop_t is not null
        and (v_slot.is_first or v_stop_t >= v_slot.slot_time)
        and (v_slot.next_time is null or v_stop_t < v_slot.next_time);
      v_owner_start := v_transfer
        and (v_slot.is_first or v_entry_t >= v_slot.slot_time)
        and (v_slot.next_time is null or v_entry_t < v_slot.next_time);

      v_cell := null;
      v_val := null;
      if v_sheet.typhoon = 'full'
         or (v_sheet.typhoon = 'partial' and v_slot.slot_time >= v_sheet.typhoon_off_time) then
        v_cell := jsonb_build_object('display', '打風', 'source', 'label');
      elsif v_slot.forced_label is not null then
        v_cell := jsonb_build_object('display', v_slot.forced_label, 'source', 'label');
      elsif v_sheet.closed_all_day then
        v_cell := jsonb_build_object('display', '休息', 'source', 'label');
      elsif v_stop_before or (v_stop_t is not null and not v_owner_stop and v_slot.slot_time > v_stop_t) then
        v_cell := jsonb_build_object('display', 'OUT', 'source', 'label');
      elsif v_owner_stop then
        v_cell := jsonb_build_object('display', to_char(v_stop_t, 'FMHH24:MI') || '停', 'source', 'label');
      elsif v_owner_start then
        v_cell := jsonb_build_object('display', to_char(v_entry_t, 'FMHH24:MI') || '打', 'source', 'label');
      elsif v_transfer and v_slot.slot_time < v_entry_t then
        v_cell := case when v_slot.nil_on_transfer
                       then jsonb_build_object('display', 'NIL', 'source', 'label')
                       else jsonb_build_object('display', '', 'source', 'blank') end;
      elsif v_entry_t is not null and v_slot.slot_time < v_entry_t then
        v_cell := jsonb_build_object('display', '', 'source', 'blank');
      else
        select r.value, r.status into v_reading
        from public.temperature_readings r
        where r.fridge_log_id = v_log.id and r.business_date = p_date and r.slot_time = v_slot.slot_time;
        if v_reading.value is not null and v_reading.status = 'normal' then
          v_val := v_reading.value;
        end if;
      end if;

      v_keys  := v_keys  || to_char(v_slot.slot_time, 'HH24:MI');
      v_times := v_times || v_slot.slot_time;
      v_kinds := v_kinds || case when v_cell is not null then 'fixed'
                                 when v_val is not null then 'actual'
                                 else 'need' end;
      v_vals  := v_vals  || v_val;
      v_fixed := v_fixed || v_cell;
    end loop;

    v_n := coalesce(array_length(v_keys, 1), 0);
    v_cells := '{}'::jsonb;
    v_last := v_prev_day;

    for i in 1 .. v_n loop
      if v_kinds[i] = 'fixed' then
        v_cell := v_fixed[i];
      elsif v_kinds[i] = 'actual' then
        v_cell := jsonb_build_object('source', 'actual',
                                     'display', round(v_vals[i], 1)::numeric(4,1)::text);
        v_last := v_vals[i];
      else
        j := null; k := null;
        for x in reverse i - 1 .. 1 loop
          if v_kinds[x] = 'actual' then j := x; exit; end if;
        end loop;
        for x in i + 1 .. v_n loop
          if v_kinds[x] = 'actual' then k := x; exit; end if;
        end loop;

        if j is not null and k is not null then
          v_val := v_vals[j] + (v_vals[k] - v_vals[j])
                   * extract(epoch from (v_times[i] - v_times[j]))
                   / nullif(extract(epoch from (v_times[k] - v_times[j])), 0);
          v_cell := jsonb_build_object('source', 'estimated', 'method', 'interpolated');
        elsif j is not null or k is not null then
          v_val := v_vals[coalesce(j, k)];
          v_cell := jsonb_build_object('source', 'estimated', 'method', 'nearest');
        elsif v_log.set_point is not null then
          v_val := v_log.set_point;
          v_cell := jsonb_build_object('source', 'set_point');
        elsif v_prev_day is not null then
          v_val := v_prev_day;
          v_cell := jsonb_build_object('source', 'previous');
        else
          v_val := null;
          v_cell := jsonb_build_object('display', '', 'source', 'no_source');
        end if;

        if v_val is not null then
          v_cell := v_cell || jsonb_build_object('display', round(v_val, 1)::numeric(4,1)::text);
          v_last := v_val;
        end if;
      end if;

      v_cells := v_cells || jsonb_build_object(v_keys[i], v_cell);
    end loop;

    v_cells := v_cells || jsonb_build_object('_last', coalesce(v_last::text, ''));

    insert into public.customer_fridge_logs
      (internal_log_id, container_no, customer_id, yard_code, business_date, readings)
    values
      (v_log.id, v_log.container_no, v_log.customer_id, p_yard, p_date, v_cells);
    v_count := v_count + 1;
  end loop;

  return v_count;
end $$;

create or replace function public.prepare_closing(p_yard text, p_date date)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_blockers jsonb := '[]'::jsonb;
  v_earlier  date;
  v_missing  jsonb;
  v_no_sp    jsonb;
  v_no_src   jsonb;
begin
  if not public.can_write_yard(p_yard) then
    raise exception '你冇權限埋數' using errcode = '42501';
  end if;
  perform public.assert_sheet_open(p_yard, p_date);
  perform public.rebuild_customer_fridge_logs(p_yard, p_date);

  select min(business_date) into v_earlier
  from public.daily_sheets
  where yard_code = p_yard and business_date < p_date and status = 'open';
  if v_earlier is not null then
    v_blockers := v_blockers || to_jsonb('要先埋 ' || to_char(v_earlier, 'DD/MM/YYYY'));
  end if;
  if p_date > public.hk_today() then
    v_blockers := v_blockers || to_jsonb('未到 ' || to_char(p_date, 'DD/MM/YYYY') || '，唔可以埋數');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'container_no', l.container_no, 'customer', cu.name,
           'slot', to_char(s.slot_time, 'HH24:MI'))
         order by cu.name, l.container_no, s.sort_order), '[]'::jsonb)
  into v_missing
  from public.customer_fridge_logs c
  join public.internal_fridge_logs l on l.id = c.internal_log_id
  join public.customers cu on cu.id = l.customer_id
  join public.daily_sheet_slots s on s.yard_code = c.yard_code and s.business_date = c.business_date
  where c.yard_code = p_yard and c.business_date = p_date
    and (c.readings -> to_char(s.slot_time, 'HH24:MI') ->> 'source')
        in ('actual','estimated','set_point','previous','no_source')
    and not exists (select 1 from public.temperature_readings r
                    where r.fridge_log_id = l.id and r.business_date = p_date and r.slot_time = s.slot_time);

  select coalesce(jsonb_agg(jsonb_build_object('container_no', l.container_no, 'customer', cu.name)
         order by cu.name, l.container_no), '[]'::jsonb)
  into v_no_sp
  from public.internal_fridge_logs l
  join public.customers cu on cu.id = l.customer_id
  where l.yard_code = p_yard and l.entry_date <= p_date
    and (l.exit_date is null or l.exit_date >= p_date)
    and l.set_point is null and not l.is_private;

  select coalesce(jsonb_agg(jsonb_build_object(
           'container_no', c.container_no, 'customer', cu.name, 'slot', e.key)
         order by cu.name, c.container_no, e.key), '[]'::jsonb)
  into v_no_src
  from public.customer_fridge_logs c
  join public.customers cu on cu.id = c.customer_id
  cross join lateral jsonb_each(c.readings) e
  where c.yard_code = p_yard and c.business_date = p_date
    and e.key not like '\_%' and (e.value ->> 'source') = 'no_source';

  return jsonb_build_object(
    'blockers', v_blockers,
    'missing_readings', v_missing,
    'missing_set_point', v_no_sp,
    'no_source', v_no_src
  );
end $$;
