insert into public.yards (code, name, address, email, tel, fax, sort_order) values
  ('K', '葵涌港龍', '葵涌貨櫃碼頭南路 HIT8 對面(美旺停車場內)', 'k@dragoncontainer.com.hk', '2744 3811', '2744 3812', 1),
  ('T', '青衣港龍', '（請於設定頁填寫）', 'ac@dragoncontainer.com.hk', '2744 3811', '2432 3006', 2)
on conflict (code) do nothing;

insert into public.reading_slots (yard_code, slot_time, label, sort_order, nil_on_transfer)
select y.code, s.t::time, s.label, s.ord, s.nil
from public.yards y
cross join (values
  ('07:30', '7:30',  1, true),
  ('10:30', '10:30', 2, true),
  ('13:30', '13:30', 3, false),
  ('16:30', '16:30', 4, false),
  ('19:30', '19:30', 5, false),
  ('21:30', '21:30', 6, false)
) as s(t, label, ord, nil)
on conflict do nothing;

insert into public.yard_bays (yard_code, code, route_order) values
  ('K','A2',1), ('K','A3',2), ('K','A4',3), ('K','D8',4),
  ('K','D7',5), ('K','D6',6), ('K','D5',7), ('K','D4',8)
on conflict do nothing;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (user_id, display_name, yard_codes, default_yard)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data ->> 'display_name', ''), split_part(new.email, '@', 1)),
    coalesce(
      (select array_agg(x) from jsonb_array_elements_text(new.raw_user_meta_data -> 'yard_codes') x),
      '{}'
    ),
    nullif(new.raw_user_meta_data ->> 'default_yard', '')
  )
  on conflict (user_id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;

create trigger trg_profiles_updated before update on public.profiles
  for each row execute function public.touch_updated_at();
