-- 058: clear cargo_transfer_pairs.empty_fridge_log_id before deleting empty fridge logs
-- (FK cargo_transfer_pairs_empty_fridge_log_id_fkey has no ON DELETE CASCADE)

create or replace function public.revert_cargo_transfer(p_transfer_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_t     public.cargo_transfers;
  v_pair  public.cargo_transfer_pairs;
  v_laden public.internal_fridge_logs;
  v_empty public.internal_fridge_logs;
  v_link  boolean;
  v_reading_count int;
  v_has_empty boolean;
  v_has_laden boolean;
begin
  select * into v_t from public.cargo_transfers where transfer_id = p_transfer_id for update;
  if v_t.transfer_id is null then
    raise exception '搵唔到過貨表' using errcode = 'P0001';
  end if;
  if not public.can_write_yard(v_t.yard_code) then
    raise exception '你冇權限撤回過貨' using errcode = '42501';
  end if;
  if v_t.status <> 'confirmed' then
    raise exception '只可以撤回已確認過貨表' using errcode = 'P0001';
  end if;

  v_link := v_t.container_type = 'reefer' and v_t.date_mode <> 'before';
  if v_link then
    perform public.assert_sheet_open(v_t.yard_code, v_t.transfer_date);
  end if;

  for v_pair in
    select * from public.cargo_transfer_pairs
    where transfer_id = p_transfer_id
    order by pair_no
    for update
  loop
    if v_link then
      if v_pair.empty_fridge_log_id is not null then
        v_empty := null;
        select * into v_empty from public.internal_fridge_logs where id = v_pair.empty_fridge_log_id for update;
        v_has_empty := found;
        if v_has_empty then
          if v_empty.exit_at is not null or v_empty.transferred_out then
            raise exception '過吉櫃 % 已離場／再過貨，唔可以自動撤回', v_empty.container_no
              using errcode = 'P0001';
          end if;
          select count(*) into v_reading_count
          from public.temperature_readings
          where fridge_log_id = v_empty.id
            and value is not null
            and coalesce(is_estimated, false) = false;
          if v_reading_count > 0 then
            raise exception '過吉櫃 % 已有人手溫度讀數，唔可以自動撤回', v_empty.container_no
              using errcode = 'P0001';
          end if;

          -- Drop pair FK first, then dependents without CASCADE, then the log.
          update public.cargo_transfer_pairs
            set empty_fridge_log_id = null
            where id = v_pair.id;

          delete from public.route_positions where fridge_log_id = v_empty.id;
          delete from public.temperature_readings where fridge_log_id = v_empty.id;
          delete from public.fridge_daily_notes where fridge_log_id = v_empty.id;
          delete from public.internal_fridge_logs where id = v_empty.id;
        else
          update public.cargo_transfer_pairs
            set empty_fridge_log_id = null
            where id = v_pair.id;
        end if;
      end if;

      if v_pair.laden_fridge_log_id is not null then
        v_laden := null;
        select * into v_laden from public.internal_fridge_logs where id = v_pair.laden_fridge_log_id for update;
        v_has_laden := found;
        if v_has_laden
           and v_laden.transferred_out
           and v_laden.exit_label = '過貨'
           and v_laden.exit_date is not distinct from v_t.transfer_date then
          update public.internal_fridge_logs set
            exit_date = null,
            exit_at = null,
            exit_label = null,
            freeze_stop_at = null,
            freeze_stop_manual = false,
            transferred_out = false,
            updated_at = now(),
            updated_by = auth.uid()
          where id = v_laden.id;
        end if;
      end if;
    end if;
  end loop;

  update public.cargo_transfers set
    status = 'draft',
    updated_at = now(),
    updated_by = auth.uid()
  where transfer_id = p_transfer_id;
end $$;

revoke execute on function public.revert_cargo_transfer(uuid) from public, anon;
grant execute on function public.revert_cargo_transfer(uuid) to authenticated;
