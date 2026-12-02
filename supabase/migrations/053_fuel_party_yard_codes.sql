-- Equipment master rows can belong to one or both yards (葵涌 K / 青衣 T).
-- Suppliers and equipment companies stay shared; default covers both yards.
alter table public.fuel_parties
  add column if not exists yard_codes text[] not null default array['K', 'T']::text[];

comment on column public.fuel_parties.yard_codes is
  'Yards where this party appears in suggestions. Mainly used for kind=equipment.';

update public.fuel_parties
set yard_codes = array['K', 'T']::text[]
where yard_codes is null or cardinality(yard_codes) = 0;
