-- Production DB is missing columns from older migrations (015 / 023).
-- save_reading (046/051) writes is_estimated, so add it before temps can save.

alter table public.temperature_readings
  add column if not exists confirmed_normal boolean not null default false;

alter table public.temperature_readings
  add column if not exists is_estimated boolean not null default false;

-- Ensure normal readings may be confirmed without a numeric value (021).
alter table public.temperature_readings drop constraint if exists temperature_readings_check;
alter table public.temperature_readings
  add constraint temperature_readings_check
  check (
    status <> 'normal'::public.reading_status
    or value is not null
    or confirmed_normal
  );

notify pgrst, 'reload schema';
