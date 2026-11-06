-- 008 set search_path = '' on current_app_role(), so the unqualified ::app_role cast stopped resolving.
create or replace function public.current_app_role()
returns public.app_role language sql stable set search_path = '' as $$
  select nullif(auth.jwt() -> 'app_metadata' ->> 'role', '')::public.app_role
$$;
