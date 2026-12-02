-- Make temperature saves reliable:
-- 1) Conflict only when the client sent an expected recorded_at (optimistic lock).
-- 2) Compare timestamps at millisecond precision to avoid false conflicts.
-- 3) Clearer open-day / closed-day errors via assert_sheet_open.
-- 4) Avoid global client_mutation_id unique collisions on upserts.

alter table public.temperature_readings
  drop constraint if exists temperature_readings_client_mutation_id_key;

create unique index if not exists uq_temperature_readings_mutation
  on public.temperature_readings (client_mutation_id)
  where client_mutation_id is not null;

drop function if exists public.save_reading(uuid, date, time, numeric, public.reading_status, uuid);
drop function if exists public.save_reading(uuid, date, time, numeric, public.reading_status, uuid, timestamptz, boolean);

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

  perform public.assert_sheet_open(v_log.yard_code, p_date);

  select recorded_at into v_existing
  from public.temperature_readings
  where fridge_log_id = p_log_id and business_date = p_date and slot_time = p_slot;

  -- Optimistic lock only when the client actually has a version to compare.
  if not coalesce(p_force, false)
     and p_expected_recorded_at is not null
     and v_existing is not null
     and date_trunc('milliseconds', v_existing) is distinct from date_trunc('milliseconds', p_expected_recorded_at)
  then
    raise exception 'CONFLICT: 呢格已被其他人改過，請重載或強制覆寫'
      using errcode = 'P0002';
  end if;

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

notify pgrst, 'reload schema';
