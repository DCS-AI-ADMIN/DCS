-- 079: 客戶雪櫃表今日入場、未入場時段顯示 NIL（同內部雪櫃表一致）。
-- 入場當日判斷用實際 entry_date；declared_entry_date 只係顯示用。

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
  v_last_valid  numeric;
  v_val         numeric;
  v_cells       jsonb;
  v_cell        jsonb;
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

    v_last_valid := null;
    if v_log.entry_date < p_date then
      select nullif(c.readings ->> '_last', '')::numeric into v_last_valid
      from public.customer_fridge_logs c
      where c.internal_log_id = v_log.id and c.business_date < p_date
      order by c.business_date desc limit 1;
    end if;

    v_cells := '{}'::jsonb;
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
      elsif v_entry_t is not null and v_slot.slot_time < v_entry_t then
        v_cell := jsonb_build_object('display', 'NIL', 'source', 'label');
      else
        v_reading := null;
        select r.value, r.status, r.confirmed_normal into v_reading
        from public.temperature_readings r
        where r.fridge_log_id = v_log.id and r.business_date = p_date and r.slot_time = v_slot.slot_time;

        v_val := null;
        if v_reading.value is not null and v_reading.status = 'normal' then
          v_val := v_reading.value;
          v_last_valid := v_reading.value;
          v_cell := jsonb_build_object('source', 'actual', 'is_fallback', false);
        elsif coalesce(v_reading.confirmed_normal, false)
              and coalesce(v_log.set_point, v_last_valid) is not null then
          v_val := coalesce(v_log.set_point, v_last_valid);
          v_cell := jsonb_build_object('source', 'confirmed', 'is_fallback', true);
        elsif v_log.set_point is not null then
          v_val := v_log.set_point;
          v_cell := jsonb_build_object('source', 'set_point', 'is_fallback', true);
        elsif v_last_valid is not null then
          v_val := v_last_valid;
          v_cell := jsonb_build_object('source', 'previous', 'is_fallback', true);
        else
          v_cell := jsonb_build_object('display', '', 'source', 'no_source', 'is_fallback', true);
        end if;

        if v_val is not null then
          v_cell := v_cell || jsonb_build_object('display', round(v_val, 1)::numeric(4,1)::text);
        end if;
      end if;

      v_cells := v_cells || jsonb_build_object(to_char(v_slot.slot_time, 'HH24:MI'), v_cell);
    end loop;

    v_cells := v_cells || jsonb_build_object('_last', coalesce(v_last_valid::text, ''));

    insert into public.customer_fridge_logs
      (internal_log_id, container_no, customer_id, yard_code, business_date, readings, custom_fields)
    values
      (v_log.id, v_log.container_no, v_log.customer_id, p_yard, p_date, v_cells,
       coalesce(v_log.custom_fields, '{}'::jsonb));
    v_count := v_count + 1;
  end loop;

  return v_count;
end $$;

-- 已產生客戶表：入場前空白格改做 NIL
update public.customer_fridge_logs c
set readings = patched.readings
from (
  select
    c2.id,
    (
      select jsonb_object_agg(
        e.key,
        case
          when e.key <> '_last'
           and e.value ->> 'source' = 'blank'
           and l.entry_date = c2.business_date
           and e.key::time < (l.entry_at at time zone 'Asia/Hong_Kong')::time
          then jsonb_build_object('display', 'NIL', 'source', 'label')
          else e.value
        end
      )
      from jsonb_each(c2.readings) e
    ) as readings
  from public.customer_fridge_logs c2
  join public.internal_fridge_logs l on l.id = c2.internal_log_id
  where l.entry_date = c2.business_date
) patched
where c.id = patched.id;

update public.daily_sheets d
set needs_pdf_regen = true
where d.status = 'closed'
  and d.business_date >= ((now() at time zone 'Asia/Hong_Kong')::date - 7)
  and exists (
    select 1
    from public.customer_fridge_logs c
    join public.internal_fridge_logs l on l.id = c.internal_log_id
    where c.yard_code = d.yard_code
      and c.business_date = d.business_date
      and l.entry_date = c.business_date
      and exists (
        select 1
        from jsonb_each(c.readings) e
        where e.key <> '_last'
          and e.value ->> 'display' = 'NIL'
          and e.key::time < (l.entry_at at time zone 'Asia/Hong_Kong')::time
      )
  );
