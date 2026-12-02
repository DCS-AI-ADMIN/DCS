-- 038: cargo transfer confirm RPC + laden yard guard (§1.8)

create or replace function public.cargo_pair_laden_yard_ok()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_yard text;
  v_log_yard text;
begin
  if new.laden_fridge_log_id is null then
    return new;
  end if;
  select yard_code into v_yard from public.cargo_transfers where transfer_id = new.transfer_id;
  select yard_code into v_log_yard from public.internal_fridge_logs where id = new.laden_fridge_log_id;
  if v_yard is null or v_log_yard is null then
    raise exception '原重雪櫃紀錄無效' using errcode = 'P0001';
  end if;
  if v_yard <> v_log_yard then
    raise exception '原重櫃必須喺同一個場' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists trg_cargo_pair_laden_yard on public.cargo_transfer_pairs;
create trigger trg_cargo_pair_laden_yard
  before insert or update of laden_fridge_log_id on public.cargo_transfer_pairs
  for each row execute function public.cargo_pair_laden_yard_ok();

create or replace function public.confirm_cargo_transfer(p_transfer_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_t     public.cargo_transfers;
  v_pair  public.cargo_transfer_pairs;
  v_laden public.internal_fridge_logs;
  v_link  boolean;
  v_no    text;
  v_empty text;
  v_other text;
  v_empty_id uuid;
  v_exit  timestamptz;
  v_count int;
begin
  select * into v_t from public.cargo_transfers where transfer_id = p_transfer_id for update;
  if v_t.transfer_id is null then
    raise exception '搵唔到過貨表' using errcode = 'P0001';
  end if;
  if not public.can_write_yard(v_t.yard_code) then
    raise exception '你冇權限確認過貨' using errcode = '42501';
  end if;
  if v_t.status <> 'draft' then
    raise exception '只可以確認草稿過貨表' using errcode = 'P0001';
  end if;

  select count(*) into v_count from public.cargo_transfer_pairs where transfer_id = p_transfer_id;
  if v_count <> v_t.quantity then
    raise exception '配對數目同數量唔一致' using errcode = 'P0001';
  end if;

  v_link := v_t.container_type = 'reefer' and v_t.date_mode <> 'before';
  if v_link then
    perform public.assert_sheet_open(v_t.yard_code, v_t.transfer_date);
  end if;

  v_exit := public.hk_ts(v_t.transfer_date, time '08:00');

  for v_pair in
    select * from public.cargo_transfer_pairs
    where transfer_id = p_transfer_id
    order by pair_no
    for update
  loop
    v_no := upper(regexp_replace(coalesce(v_pair.laden_container_no, ''), '\s', '', 'g'));
    v_empty := upper(regexp_replace(coalesce(v_pair.empty_container_no, ''), '\s', '', 'g'));

    if v_pair.laden_fridge_log_id is null and (v_no is null or v_no = '') then
      raise exception '第 % 對未填原重櫃號', v_pair.pair_no using errcode = 'P0001';
    end if;
    if v_empty is null or v_empty = '' then
      raise exception '第 % 對未填過吉櫃號', v_pair.pair_no using errcode = 'P0001';
    end if;
    if not public.is_valid_container_no(v_empty) then
      raise exception '過吉櫃號 % 格式或者校驗碼唔啱', v_empty using errcode = 'P0001';
    end if;
    if v_pair.freeze_choice is null then
      raise exception '第 % 對未揀打凍設定', v_pair.pair_no using errcode = 'P0001';
    end if;
    if v_pair.set_point is not null and (v_pair.set_point < -40 or v_pair.set_point > 40) then
      raise exception 'Set Point 要喺 -40 至 40 之間' using errcode = 'P0001';
    end if;

    if v_link then
      if v_pair.laden_fridge_log_id is not null then
        select * into v_laden from public.internal_fridge_logs where id = v_pair.laden_fridge_log_id for update;
      else
        if not public.is_valid_container_no(v_no) then
          raise exception '原重櫃號 % 格式或者校驗碼唔啱', v_no using errcode = 'P0001';
        end if;
        select * into v_laden
        from public.internal_fridge_logs
        where yard_code = v_t.yard_code and container_no = v_no and exit_at is null
        for update;
      end if;

      if v_laden.id is null then
        raise exception '原重櫃 % 唔喺 % 場在場', coalesce(nullif(v_no, ''), '?'), v_t.yard_code
          using errcode = 'P0001';
      end if;
      if v_laden.yard_code <> v_t.yard_code then
        raise exception '原重櫃必須喺同一個場' using errcode = 'P0001';
      end if;
      if v_laden.exit_at is not null then
        raise exception '原重櫃 % 已經離場', v_laden.container_no using errcode = 'P0001';
      end if;
      if v_laden.transferred_out then
        raise exception '原重櫃 % 已經過貨', v_laden.container_no using errcode = 'P0001';
      end if;
      if v_exit < v_laden.entry_at then
        raise exception '過貨日 08:00 早過原重櫃 % 入場時間', v_laden.container_no using errcode = 'P0001';
      end if;
      if v_t.customer_id is not null and v_laden.customer_id <> v_t.customer_id then
        raise exception '原重櫃 % 唔屬於呢個客戶', v_laden.container_no using errcode = 'P0001';
      end if;

      update public.internal_fridge_logs set
        exit_date = v_t.transfer_date,
        exit_at = v_exit,
        exit_label = '過貨',
        freeze_stop_at = v_exit,
        freeze_stop_manual = true,
        transferred_out = true,
        updated_at = now(),
        updated_by = auth.uid()
      where id = v_laden.id;

      update public.cargo_transfer_pairs set
        laden_container_no = v_laden.container_no,
        laden_fridge_log_id = v_laden.id
      where id = v_pair.id;

      if v_pair.freeze_choice = 'freeze' then
        if v_t.customer_id is null then
          raise exception '打凍過吉要揀客戶' using errcode = 'P0001';
        end if;
        select yard_code into v_other
        from public.internal_fridge_logs
        where container_no = v_empty and exit_at is null;
        if v_other is not null then
          raise exception '過吉櫃號 % 已經喺 % 場在場', v_empty, v_other using errcode = 'P0001';
        end if;

        insert into public.internal_fridge_logs (
          yard_code, container_no, customer_id, set_point,
          entry_date, entry_at, freeze_start_label, source, source_transfer_pair_id,
          created_by, updated_by
        ) values (
          v_t.yard_code, v_empty, v_t.customer_id, v_pair.set_point,
          v_t.transfer_date, v_exit, '過貨', 'transfer_freeze', v_pair.id,
          auth.uid(), auth.uid()
        ) returning id into v_empty_id;

        update public.cargo_transfer_pairs set
          empty_container_no = v_empty,
          empty_fridge_log_id = v_empty_id
        where id = v_pair.id;
      else
        update public.cargo_transfer_pairs set empty_container_no = v_empty where id = v_pair.id;
      end if;
    else
      if v_no <> '' and not public.is_valid_container_no(v_no) then
        raise exception '原重櫃號 % 格式或者校驗碼唔啱', v_no using errcode = 'P0001';
      end if;
      update public.cargo_transfer_pairs set
        laden_container_no = nullif(v_no, ''),
        empty_container_no = v_empty
      where id = v_pair.id;
    end if;
  end loop;

  update public.cargo_transfers set
    status = 'confirmed',
    updated_at = now(),
    updated_by = auth.uid()
  where transfer_id = p_transfer_id;
end $$;

revoke execute on function public.confirm_cargo_transfer(uuid) from public, anon;
grant execute on function public.confirm_cargo_transfer(uuid) to authenticated;
