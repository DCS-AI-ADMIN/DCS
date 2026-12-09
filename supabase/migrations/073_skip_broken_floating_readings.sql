-- 壞櫃 is stored on internal_fridge_logs.custom_fields.broken.
-- 自動數據 must not write an estimate for those cabinets.
create or replace function public.generate_floating_readings(
  p_yard text,
  p_date date,
  p_items jsonb
) returns int
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_item jsonb;
  v_log_id uuid;
  v_slot time;
  v_value numeric;
  v_count int := 0;
  v_exists boolean;
begin
  if not public.can_write_yard(p_yard) then
    raise exception '你冇權限喺呢個場操作' using errcode = '42501';
  end if;
  perform public.assert_sheet_open(p_yard, p_date);

  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    return 0;
  end if;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    begin
      v_log_id := (v_item ->> 'log_id')::uuid;
      v_slot := (v_item ->> 'slot')::time;
      v_value := (v_item ->> 'value')::numeric;
    exception when others then
      continue;
    end;

    if v_log_id is null or v_slot is null or v_value is null then
      continue;
    end if;
    if v_value < -40 or v_value > 40 then
      continue;
    end if;

    if not exists (
      select 1
      from public.internal_fridge_logs l
      where l.id = v_log_id
        and l.yard_code = p_yard
        and l.entry_date <= p_date
        and (l.exit_date is null or l.exit_date >= p_date)
        and coalesce(l.custom_fields->>'broken', 'false') is distinct from 'true'
    ) then
      continue;
    end if;

    select exists (
      select 1
      from public.temperature_readings r
      where r.fridge_log_id = v_log_id
        and r.business_date = p_date
        and r.slot_time = v_slot
        and coalesce(r.is_estimated, false) = false
        and (
          r.value is not null
          or r.status is distinct from 'normal'
          or coalesce(r.confirmed_normal, false)
        )
    ) into v_exists;

    if v_exists then
      continue;
    end if;

    insert into public.temperature_readings (
      fridge_log_id, yard_code, business_date, slot_time, value, status, is_estimated, recorded_at, recorded_by
    ) values (
      v_log_id, p_yard, p_date, v_slot, round(v_value, 1), 'normal', true, now(), auth.uid()
    )
    on conflict (fridge_log_id, business_date, slot_time) do update set
      value = excluded.value,
      status = 'normal',
      is_estimated = true,
      recorded_at = excluded.recorded_at,
      recorded_by = excluded.recorded_by
    where coalesce(public.temperature_readings.is_estimated, false) = true
       or (
         public.temperature_readings.value is null
         and public.temperature_readings.status = 'normal'
         and not coalesce(public.temperature_readings.confirmed_normal, false)
       );

    if found then
      v_count := v_count + 1;
    end if;
  end loop;

  return v_count;
end;
$$;

revoke all on function public.generate_floating_readings(text, date, jsonb) from public;
grant execute on function public.generate_floating_readings(text, date, jsonb) to authenticated;
