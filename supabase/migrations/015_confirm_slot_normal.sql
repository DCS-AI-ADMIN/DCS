-- 「全部正常」: a yard worker who has walked the containers confirms every
-- container still unread for one slot is normal. Each confirmation is stored
-- per container with who confirmed it and when, so it is auditable.
alter table public.temperature_readings
  add column if not exists confirmed_normal boolean not null default false;

-- A manual entry always replaces a bulk confirmation.
create or replace function public.save_reading(
  p_log_id uuid, p_date date, p_slot time,
  p_value numeric, p_status public.reading_status, p_client_mutation_id uuid default null
) returns void language plpgsql security definer set search_path = '' as $$
declare v_log public.internal_fridge_logs;
begin
  select * into v_log from public.internal_fridge_logs where id = p_log_id;
  if v_log.id is null then raise exception '搵唔到紀錄' using errcode = 'P0001'; end if;
  if not public.can_write_yard(v_log.yard_code) then
    raise exception '你冇權限抄溫' using errcode = '42501';
  end if;
  perform public.assert_sheet_open(v_log.yard_code, p_date);
  if p_date < v_log.entry_date or (v_log.exit_date is not null and p_date > v_log.exit_date) then
    raise exception '呢隻櫃喺 % 唔在場', to_char(p_date, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.daily_sheet_slots
                 where yard_code = v_log.yard_code and business_date = p_date and slot_time = p_slot) then
    raise exception '冇呢個抄溫時段' using errcode = 'P0001';
  end if;
  if p_value is not null and (p_value < -40 or p_value > 40) then
    raise exception '溫度要喺 -40 至 40 之間' using errcode = 'P0001';
  end if;

  if p_value is null and p_status = 'normal' then
    delete from public.temperature_readings
    where fridge_log_id = p_log_id and business_date = p_date and slot_time = p_slot;
    return;
  end if;

  insert into public.temperature_readings
    (fridge_log_id, yard_code, business_date, slot_time, value, status, confirmed_normal,
     client_mutation_id, recorded_at, recorded_by)
  values
    (p_log_id, v_log.yard_code, p_date, p_slot, p_value, p_status, false,
     p_client_mutation_id, now(), auth.uid())
  on conflict (fridge_log_id, business_date, slot_time) do update set
    value = excluded.value, status = excluded.status, confirmed_normal = false,
    client_mutation_id = excluded.client_mutation_id,
    recorded_at = now(), recorded_by = auth.uid();
end $$;

create or replace function public.confirm_slot_normal(p_yard text, p_date date, p_slot time)
returns int language plpgsql security definer set search_path = '' as $$
declare
  v_slot   public.daily_sheet_slots;
  v_sheet  public.daily_sheets;
  v_at     timestamptz := (p_date + p_slot) at time zone 'Asia/Hong_Kong';
  v_count  int;
begin
  if not public.can_write_yard(p_yard) then
    raise exception '你冇權限抄溫' using errcode = '42501';
  end if;
  perform public.assert_sheet_open(p_yard, p_date);

  select * into v_slot from public.daily_sheet_slots
  where yard_code = p_yard and business_date = p_date and slot_time = p_slot;
  if v_slot.yard_code is null then
    raise exception '冇呢個抄溫時段' using errcode = 'P0001';
  end if;
  if v_slot.forced_label is not null then
    raise exception '% 已標「%」，唔使抄溫', to_char(p_slot, 'HH24:MI'), v_slot.forced_label using errcode = 'P0001';
  end if;
  select * into v_sheet from public.daily_sheets where yard_code = p_yard and business_date = p_date;
  if v_sheet.closed_all_day or v_sheet.typhoon = 'full'
     or (v_sheet.typhoon = 'partial' and p_slot >= v_sheet.typhoon_off_time) then
    raise exception '呢個時段唔使抄溫' using errcode = 'P0001';
  end if;
  if v_at > now() then
    raise exception '未到 % ，唔可以預先確認', to_char(p_slot, 'HH24:MI') using errcode = 'P0001';
  end if;

  insert into public.temperature_readings
    (fridge_log_id, yard_code, business_date, slot_time, value, status, confirmed_normal, recorded_at, recorded_by)
  select l.id, p_yard, p_date, p_slot, null, 'normal', true, now(), auth.uid()
  from public.internal_fridge_logs l
  where l.yard_code = p_yard
    and l.entry_at <= v_at
    and (l.exit_at is null or l.exit_at > v_at)
    and (l.freeze_stop_at is null or l.freeze_stop_at > v_at)
    and not exists (select 1 from public.temperature_readings r
                    where r.fridge_log_id = l.id and r.business_date = p_date and r.slot_time = p_slot);
  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- Customer sheet: a confirmed slot shows the Set Point (or last valid reading)
-- with source 'confirmed'; unconfirmed gaps keep the existing fallback rule.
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
      elsif v_transfer and v_slot.slot_time < v_entry_t then
        v_cell := case when v_slot.nil_on_transfer
                       then jsonb_build_object('display', 'NIL', 'source', 'label')
                       else jsonb_build_object('display', '', 'source', 'blank') end;
      elsif v_entry_t is not null and v_slot.slot_time < v_entry_t then
        v_cell := jsonb_build_object('display', '', 'source', 'blank');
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
      (internal_log_id, container_no, customer_id, yard_code, business_date, readings)
    values
      (v_log.id, v_log.container_no, v_log.customer_id, p_yard, p_date, v_cells);
    v_count := v_count + 1;
  end loop;

  return v_count;
end $$;

revoke execute on function public.confirm_slot_normal(text, date, time) from public, anon;
grant execute on function public.confirm_slot_normal(text, date, time) to authenticated;
