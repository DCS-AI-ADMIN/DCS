alter table public.internal_fridge_logs
  add column if not exists bk_at timestamptz,
  add column if not exists bk_remind_at timestamptz;

create index if not exists internal_fridge_logs_bk_remind_idx
  on public.internal_fridge_logs (yard_code, bk_remind_at)
  where bk_remind_at is not null and exit_date is null;
