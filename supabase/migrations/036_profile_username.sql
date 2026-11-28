alter table public.profiles add column if not exists username text;

update public.profiles p
set username = case
  when lower(p.display_name) ~ '^[a-z0-9._-]{3,32}$' then lower(p.display_name)
  else lower(split_part(u.email, '@', 1))
end
from auth.users u
where u.id = p.user_id and p.username is null;

create unique index if not exists profiles_username_key on public.profiles (lower(username));

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (user_id, display_name, username, yard_codes, default_yard)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data ->> 'display_name', ''), split_part(new.email, '@', 1)),
    lower(coalesce(nullif(new.raw_user_meta_data ->> 'username', ''), split_part(new.email, '@', 1))),
    coalesce(
      (select array_agg(x) from jsonb_array_elements_text(new.raw_user_meta_data -> 'yard_codes') x),
      '{}'
    ),
    nullif(new.raw_user_meta_data ->> 'default_yard', '')
  )
  on conflict (user_id) do nothing;
  return new;
end $$;
