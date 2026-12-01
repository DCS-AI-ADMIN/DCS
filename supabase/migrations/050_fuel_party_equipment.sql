-- Allow equipment labels (K10 / 鏟車…) as fuel_parties master rows.
alter table public.fuel_parties drop constraint if exists fuel_parties_kind_check;
alter table public.fuel_parties
  add constraint fuel_parties_kind_check
  check (kind in ('supplier', 'equipment_company', 'equipment'));
