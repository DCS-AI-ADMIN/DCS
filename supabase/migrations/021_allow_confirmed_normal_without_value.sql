-- 確認全部正常 writes status = 'normal' with no temperature value (confirmed_normal = true).
-- The old check required a value for every normal reading, so the bulk confirm failed.
alter table public.temperature_readings drop constraint temperature_readings_check;
alter table public.temperature_readings add constraint temperature_readings_check
  check (status <> 'normal'::public.reading_status or value is not null or confirmed_normal);
