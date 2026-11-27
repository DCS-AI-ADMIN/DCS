create or replace function public.check_out(
  p_log_id uuid, p_date date, p_exit_time time, p_exit_label text, p_freeze_stop_time time default null
)
returns void language plpgsql security definer set search_path to ''
as $function$
declare
  v_log     public.internal_fridge_logs;
  v_exit    timestamptz := public.hk_ts(p_date, p_exit_time);
  v_default timestamptz;
  v_stop    timestamptz;
begin
  select * into v_log from public.internal_fridge_logs where id = p_log_id for update;
  if v_log.id is null then raise exception '搵唔到紀錄' using errcode = 'P0001'; end if;
  if not public.can_write_yard(v_log.yard_code) then
    raise exception '你冇權限喺呢個場離場' using errcode = '42501';
  end if;
  if v_log.exit_at is not null then raise exception '呢隻櫃已經離場' using errcode = 'P0001'; end if;
  perform public.assert_sheet_open(v_log.yard_code, p_date);
  if v_exit < v_log.entry_at then
    raise exception '離場時間唔可以早過入場時間' using errcode = 'P0001';
  end if;

  v_default := public.default_freeze_stop(v_log.entry_at, v_exit);

  if p_freeze_stop_time is null then
    v_stop := case when v_log.freeze_stop_manual then v_log.freeze_stop_at else v_default end;
  else
    v_stop := public.hk_ts(p_date, p_freeze_stop_time);
    if v_stop < v_log.entry_at then
      raise exception '停凍時間唔可以早過入場時間' using errcode = 'P0001';
    end if;
  end if;

  update public.internal_fridge_logs set
    exit_date          = p_date,
    exit_at            = v_exit,
    exit_label         = nullif(trim(p_exit_label), ''),
    freeze_stop_at     = v_stop,
    freeze_stop_manual = v_stop is distinct from v_default,
    updated_at         = now(),
    updated_by         = auth.uid()
  where id = p_log_id;
end $function$;

revoke all on function public.check_out(uuid, date, time, text, time) from public, anon;
grant execute on function public.check_out(uuid, date, time, text, time) to authenticated;

create or replace function public.undo_check_out(p_log_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_log public.internal_fridge_logs;
begin
  select * into v_log from public.internal_fridge_logs where id = p_log_id for update;
  if v_log.id is null then raise exception '搵唔到紀錄' using errcode = 'P0001'; end if;
  if not public.can_write_yard(v_log.yard_code) then
    raise exception '你冇權限' using errcode = '42501';
  end if;
  if v_log.exit_at is null then raise exception '呢隻櫃仲未離場' using errcode = 'P0001'; end if;
  perform public.assert_sheet_open(v_log.yard_code, v_log.exit_date);
  if exists (select 1 from public.internal_fridge_logs
             where container_no = v_log.container_no and exit_at is null) then
    raise exception '櫃號 % 已經再次入場，唔可以取消離場', v_log.container_no using errcode = 'P0001';
  end if;

  update public.internal_fridge_logs set
    exit_date = null, exit_at = null, exit_label = null,
    freeze_stop_at = null, freeze_stop_manual = false,
    updated_at = now(), updated_by = auth.uid()
  where id = p_log_id;
end $$;

revoke all on function public.undo_check_out(uuid) from public, anon;
grant execute on function public.undo_check_out(uuid) to authenticated;
