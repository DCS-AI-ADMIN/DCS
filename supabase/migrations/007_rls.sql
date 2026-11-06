-- 007: RLS policies (§1.13)
-- admin 可以寫任何場；staff 只可以寫 profiles.yard_codes 入面嘅場；viewer 一律唔可以寫
create or replace function public.can_write_yard(p_yard text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or (public.can_write() and exists (
            select 1 from public.profiles
            where user_id = auth.uid() and is_active and p_yard = any(yard_codes)))
$$;

alter table public.internal_fridge_logs enable row level security;
create policy ifl_select on public.internal_fridge_logs for select to authenticated using (public.can_read());
create policy ifl_insert on public.internal_fridge_logs for insert to authenticated with check (public.can_write_yard(yard_code));
create policy ifl_update on public.internal_fridge_logs for update to authenticated
  using (public.can_write_yard(yard_code)) with check (public.can_write_yard(yard_code));  -- with check 防止將櫃改去另一個場
create policy ifl_delete on public.internal_fridge_logs for delete to authenticated using (public.is_admin());
