-- Add is_estimated column to temperature_readings to distinguish auto-estimated vs manual readings
alter table public.temperature_readings add column if not exists is_estimated boolean not null default false;

-- Update save_reading function to clear is_estimated when manual reading is saved
create or replace function public.save_reading(
  p_log_id uuid,
  p_date date,
  p_slot time,
  p_value numeric,
  p_status public.reading_status,
  p_client_mutation_id uuid default null
)
returns void
language plpgsql security definer set search_path to ''
as $function$
declare
  v_log public.internal_fridge_logs;
  v_closed timestamptz;
begin
  select * into v_log from public.internal_fridge_logs where id = p_log_id;
  if not found then
    raise exception '搵唔到呢隻櫃' using errcode = 'P0001';
  end if;

  if not public.can_write_yard(v_log.yard_code) then
    raise exception '你冇權限修改呢個場' using errcode = '42501';
  end if;

  select closed_at into v_closed from public.daily_sheets
  where yard_code = v_log.yard_code and business_date = p_date;
  if v_closed is not null then
    raise exception '呢日已收工，唔可以再改' using errcode = 'P0001';
  end if;

  -- 抄溫：value 同 status 都係空（normal + null）就當清除
  if p_value is null and p_status = 'normal' then
    delete from public.temperature_readings
    where fridge_log_id = p_log_id and business_date = p_date and slot_time = p_slot;
    return;
  end if;

  insert into public.temperature_readings
    (fridge_log_id, yard_code, business_date, slot_time, value, status, is_estimated, client_mutation_id, recorded_at, recorded_by)
  values
    (p_log_id, v_log.yard_code, p_date, p_slot, p_value, p_status, false, p_client_mutation_id, now(), auth.uid())
  on conflict (fridge_log_id, business_date, slot_time) do update set
    value = excluded.value,
    status = excluded.status,
    is_estimated = false,
    client_mutation_id = excluded.client_mutation_id,
    recorded_at = now(),
    recorded_by = auth.uid();
end;
$function$;
