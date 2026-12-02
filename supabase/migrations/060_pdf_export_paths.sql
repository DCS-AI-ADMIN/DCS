-- 060: per-venue PDF export root paths (雪櫃表 / 客戶雪櫃表 / 油表 / 過貨表)
-- Replaces unused global transfer.export_root with venue-scoped pdf.export_root.* keys.

insert into public.config_entries (scope, scope_ref, key, value)
select
  'venue'::public.config_scope,
  y.code,
  'pdf.export_root.transfer',
  g.value
from public.yards y
cross join lateral (
  select e.value
  from public.config_entries e
  where e.scope = 'global'
    and e.scope_ref is null
    and e.key = 'transfer.export_root'
  limit 1
) g
where y.is_active
  and not exists (
    select 1
    from public.config_entries e
    where e.scope = 'venue'
      and e.scope_ref = y.code
      and e.key = 'pdf.export_root.transfer'
  );

delete from public.config_entries
where scope = 'global'
  and scope_ref is null
  and key = 'transfer.export_root';
