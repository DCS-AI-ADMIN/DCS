-- Optimistic concurrency for temperature cell saves.
-- Client sends the recorded_at it last saw; mismatch → CONFLICT (unless p_force).

drop function if exists public.save_reading(uuid, date, time, numeric, public.reading_status, uuid);

create or replace function public.save_reading(
  p_log_id uuid,
  p_date date,
  p_slot time,
  p_value numeric,
  p_status public.reading_status,
  p_client_mutation_id uuid default null,
  p_expected_recorded_at timestamptz default null,
  p_force boolean default false
)
returns timestamptz
language plpgsql security definer set search_path to ''
as $function$
declare
  v_log public.internal_fridge_logs;
  v_closed timestamptz;
  v_existing timestamptz;
  v_recorded timestamptz;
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

  select recorded_at into v_existing
  from public.temperature_readings
  where fridge_log_id = p_log_id and business_date = p_date and slot_time = p_slot;

  if not coalesce(p_force, false)
     and v_existing is distinct from p_expected_recorded_at then
    raise exception 'CONFLICT: 呢格已被其他人改過，請重載或強制覆寫'
      using errcode = 'P0002';
  end if;

  -- 抄溫：value 同 status 都係空（normal + null）就當清除
  if p_value is null and p_status = 'normal' then
    delete from public.temperature_readings
    where fridge_log_id = p_log_id and business_date = p_date and slot_time = p_slot;
    return null;
  end if;

  v_recorded := now();

  insert into public.temperature_readings
    (fridge_log_id, yard_code, business_date, slot_time, value, status, is_estimated, client_mutation_id, recorded_at, recorded_by)
  values
    (p_log_id, v_log.yard_code, p_date, p_slot, p_value, p_status, false, p_client_mutation_id, v_recorded, auth.uid())
  on conflict (fridge_log_id, business_date, slot_time) do update set
    value = excluded.value,
    status = excluded.status,
    is_estimated = false,
    client_mutation_id = excluded.client_mutation_id,
    recorded_at = excluded.recorded_at,
    recorded_by = excluded.recorded_by;

  return v_recorded;
end;
$function$;

revoke all on function public.save_reading(uuid, date, time, numeric, public.reading_status, uuid, timestamptz, boolean) from public;
grant execute on function public.save_reading(uuid, date, time, numeric, public.reading_status, uuid, timestamptz, boolean) to authenticated;
