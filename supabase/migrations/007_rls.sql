-- 007: RLS policies (§1.13)
-- K 場 / T 場獨立運作：
--   admin    = 所有場 讀 + 寫
--   staff    = 只可以讀寫 profiles.yard_codes 入面嘅場
--   readonly = 只可以讀 profiles.yard_codes 入面嘅場，一律唔可以寫
-- 系統自動產生嘅資料（客戶雪櫃表、PDF、電郵、audit）只由 server（service role）寫入，service role 唔受 RLS 限制。

create or replace function public.can_read_yard(p_yard text)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_admin()
      or (public.can_read() and exists (
            select 1 from public.profiles
            where user_id = auth.uid() and is_active and p_yard = any(yard_codes)))
$$;

create or replace function public.can_write_yard(p_yard text)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_admin()
      or (public.can_write() and exists (
            select 1 from public.profiles
            where user_id = auth.uid() and is_active and p_yard = any(yard_codes)))
$$;

-- 1) 日常操作表：同場 staff 可寫，admin 先可以刪
do $$
declare t text;
begin
  foreach t in array array[
    'daily_sheets','daily_sheet_slots','internal_fridge_logs','temperature_readings',
    'fridge_daily_notes','cargo_transfers','fuel_logs','fuel_daily_balances',
    'route_maps','route_positions'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.can_read_yard(yard_code))', t || '_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.can_write_yard(yard_code))', t || '_insert', t);
    -- with check 防止將紀錄改去另一個場
    execute format('create policy %I on public.%I for update to authenticated using (public.can_write_yard(yard_code)) with check (public.can_write_yard(yard_code))', t || '_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using (public.is_admin())', t || '_delete', t);
  end loop;
end $$;

-- 2) 系統產生嘅場地資料：只可讀，寫入由 server 負責
do $$
declare t text;
begin
  foreach t in array array['customer_fridge_logs','pdf_documents','email_dispatches'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.can_read_yard(yard_code))', t || '_select', t);
  end loop;
end $$;

-- 3) 場地設定（櫃位、讀數時段）：同場可讀，只有 admin 可寫
do $$
declare t text;
begin
  foreach t in array array['yard_bays','reading_slots'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.can_read_yard(yard_code))', t || '_select', t);
    execute format('create policy %I on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t || '_admin_write', t);
  end loop;
end $$;

-- holiday_periods.yard_code 可以係 null（全部場適用）
alter table public.holiday_periods enable row level security;
create policy holiday_periods_select on public.holiday_periods for select to authenticated
  using (public.can_read() and (yard_code is null or public.can_read_yard(yard_code)));
create policy holiday_periods_admin_write on public.holiday_periods for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- 4) 全域主檔（場地、客戶、設定、自訂欄位、油表對象）：登入用戶可讀，只有 admin 可寫
do $$
declare t text;
begin
  foreach t in array array['yards','customers','config_entries','field_definitions','fuel_parties'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.can_read())', t || '_select', t);
    execute format('create policy %I on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t || '_admin_write', t);
  end loop;
end $$;

-- 5) 子表：權限跟返母表
alter table public.cargo_transfer_pairs enable row level security;
create policy cargo_transfer_pairs_select on public.cargo_transfer_pairs for select to authenticated
  using (exists (select 1 from public.cargo_transfers t
                 where t.transfer_id = cargo_transfer_pairs.transfer_id and public.can_read_yard(t.yard_code)));
create policy cargo_transfer_pairs_insert on public.cargo_transfer_pairs for insert to authenticated
  with check (exists (select 1 from public.cargo_transfers t
                      where t.transfer_id = cargo_transfer_pairs.transfer_id and public.can_write_yard(t.yard_code)));
create policy cargo_transfer_pairs_update on public.cargo_transfer_pairs for update to authenticated
  using (exists (select 1 from public.cargo_transfers t
                 where t.transfer_id = cargo_transfer_pairs.transfer_id and public.can_write_yard(t.yard_code)))
  with check (exists (select 1 from public.cargo_transfers t
                      where t.transfer_id = cargo_transfer_pairs.transfer_id and public.can_write_yard(t.yard_code)));
create policy cargo_transfer_pairs_delete on public.cargo_transfer_pairs for delete to authenticated
  using (exists (select 1 from public.cargo_transfers t
                 where t.transfer_id = cargo_transfer_pairs.transfer_id and public.can_write_yard(t.yard_code)));

alter table public.ocr_uploads enable row level security;
create policy ocr_uploads_select on public.ocr_uploads for select to authenticated
  using (exists (select 1 from public.route_maps r
                 where r.id = ocr_uploads.route_map_id and public.can_read_yard(r.yard_code)));
create policy ocr_uploads_insert on public.ocr_uploads for insert to authenticated
  with check (exists (select 1 from public.route_maps r
                      where r.id = ocr_uploads.route_map_id and public.can_write_yard(r.yard_code)));
create policy ocr_uploads_update on public.ocr_uploads for update to authenticated
  using (exists (select 1 from public.route_maps r
                 where r.id = ocr_uploads.route_map_id and public.can_write_yard(r.yard_code)))
  with check (exists (select 1 from public.route_maps r
                      where r.id = ocr_uploads.route_map_id and public.can_write_yard(r.yard_code)));

-- 6) 用戶資料：自己可讀自己；yard_codes / 角色只有 admin 可改（防止自己加權限）
alter table public.profiles enable row level security;
create policy profiles_select on public.profiles for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
create policy profiles_admin_write on public.profiles for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- 7) 歷史 / 審計：只有 admin 可讀；寫入由 trigger（security definer）負責
alter table public.config_history enable row level security;
create policy config_history_select on public.config_history for select to authenticated using (public.is_admin());

alter table public.audit_logs enable row level security;
create policy audit_logs_select on public.audit_logs for select to authenticated using (public.is_admin());
