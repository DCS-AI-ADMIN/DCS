alter function public.current_app_role()                        set search_path = '';
alter function public.is_admin()                                set search_path = '';
alter function public.can_write()                               set search_path = '';
alter function public.can_read()                                set search_path = '';
alter function public.is_valid_container_no(text)               set search_path = '';
alter function public.round_to_5min(timestamptz, text)          set search_path = '';
alter function public.default_freeze_stop(timestamptz, timestamptz) set search_path = '';

-- RLS policies evaluate these as the calling role, so `authenticated` keeps EXECUTE;
-- they only reveal booleans about the caller's own permissions.
revoke execute on function public.can_read_yard(text)  from public, anon;
revoke execute on function public.can_write_yard(text) from public, anon;
grant  execute on function public.can_read_yard(text)  to authenticated;
grant  execute on function public.can_write_yard(text) to authenticated;

-- pg_net is not relocatable; nothing depends on it yet, so reinstall it in `extensions`.
drop extension if exists pg_net;
create extension if not exists pg_net schema extensions;
