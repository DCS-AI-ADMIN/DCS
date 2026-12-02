-- 061: consolidate 雪櫃/客戶雪櫃/油表 into one shared pdf.export_root.sheets per yard

insert into public.config_entries (scope, scope_ref, key, value)
select
  'venue'::public.config_scope,
  y.code,
  'pdf.export_root.sheets',
  coalesce(
    (
      select e.value
      from public.config_entries e
      where e.scope = 'venue'
        and e.scope_ref = y.code
        and e.key = 'pdf.export_root.internal_fridge'
        and coalesce(e.value #>> '{}', '') <> ''
      limit 1
    ),
    (
      select e.value
      from public.config_entries e
      where e.scope = 'venue'
        and e.scope_ref = y.code
        and e.key = 'pdf.export_root.customer_fridge'
        and coalesce(e.value #>> '{}', '') <> ''
      limit 1
    ),
    (
      select e.value
      from public.config_entries e
      where e.scope = 'venue'
        and e.scope_ref = y.code
        and e.key = 'pdf.export_root.fuel'
        and coalesce(e.value #>> '{}', '') <> ''
      limit 1
    ),
    to_jsonb(''::text)
  )
from public.yards y
where y.is_active
  and not exists (
    select 1
    from public.config_entries e
    where e.scope = 'venue'
      and e.scope_ref = y.code
      and e.key = 'pdf.export_root.sheets'
  );

delete from public.config_entries
where scope = 'venue'
  and key in (
    'pdf.export_root.internal_fridge',
    'pdf.export_root.customer_fridge',
    'pdf.export_root.fuel'
  );
