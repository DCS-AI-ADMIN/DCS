-- Admin-managed operator names (no password). The day's operator is picked on the
-- internal fridge sheet and snapshotted onto daily_sheets so PDFs (雪櫃表 / 油表)
-- keep the name even after the operator is removed from the list.
create table if not exists public.operators (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 30),
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create unique index if not exists operators_name_key on public.operators (lower(btrim(name)));

alter table public.operators enable row level security;

drop policy if exists operators_select on public.operators;
create policy operators_select on public.operators for select to authenticated using (true);

drop policy if exists operators_admin_write on public.operators;
create policy operators_admin_write on public.operators for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

alter table public.daily_sheets
  add column if not exists operator_id uuid references public.operators (id) on delete set null,
  add column if not exists operator_name text;

create or replace function public.set_sheet_operator(p_yard text, p_date date, p_operator uuid)
returns text language plpgsql security definer set search_path to ''
as $function$
declare
  v_name text;
begin
  if not public.can_write_yard(p_yard) then
    raise exception '你冇權限改使用者' using errcode = '42501';
  end if;
  perform public.assert_sheet_open(p_yard, p_date);

  if p_operator is not null then
    select name into v_name from public.operators where id = p_operator;
    if v_name is null then
      raise exception '搵唔到呢個使用者' using errcode = 'P0001';
    end if;
  end if;

  update public.daily_sheets
  set operator_id = p_operator, operator_name = v_name
  where yard_code = p_yard and business_date = p_date;

  return v_name;
end $function$;

create or replace function public.finalize_closing(p_yard text, p_date date)
returns date language plpgsql security definer set search_path to ''
as $function$
declare
  v_next  date := p_date + 1;
  v_live  int;
begin
  if not public.can_write_yard(p_yard) then
    raise exception '你冇權限埋數' using errcode = '42501';
  end if;
  perform public.assert_sheet_open(p_yard, p_date);
  if p_date > public.hk_today() then
    raise exception '未到 %，唔可以埋數', to_char(p_date, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;
  if exists (select 1 from public.daily_sheets
             where yard_code = p_yard and business_date < p_date and status = 'open') then
    raise exception '要先埋之前未埋數嘅日子' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.daily_sheets
             where yard_code = p_yard and business_date = p_date
               and coalesce(btrim(operator_name), '') = '') then
    raise exception '請先喺雪櫃表揀使用者名稱先可以埋數' using errcode = 'P0001';
  end if;

  perform public.rebuild_customer_fridge_logs(p_yard, p_date);

  update public.daily_sheets
  set status = 'closed', closed_at = now(), closed_by = auth.uid(), needs_pdf_regen = false
  where yard_code = p_yard and business_date = p_date;

  select count(*) into v_live
  from public.internal_fridge_logs
  where yard_code = p_yard and entry_date <= p_date and (exit_date is null or exit_date > p_date);

  if exists (select 1 from public.daily_sheets where yard_code = p_yard and business_date = v_next) then
    update public.daily_sheets set opening_fridge_count = v_live
    where yard_code = p_yard and business_date = v_next;
  else
    insert into public.daily_sheets (yard_code, business_date, opening_fridge_count, created_via, is_holiday)
    values (p_yard, v_next, v_live, 'closing', extract(dow from v_next) = 0);
    perform public.sync_day_schedule(p_yard, v_next);
  end if;

  return v_next;
end $function$;
