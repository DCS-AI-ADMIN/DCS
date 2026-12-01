-- resolve_config: customer → venue → global. Seed per-yard fuel.variance_target defaults.

create or replace function public.resolve_config(
  p_key text,
  p_yard text default null,
  p_customer_id uuid default null
) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_value jsonb;
begin
  if p_customer_id is not null then
    select value into v_value
    from public.config_entries
    where key = p_key and scope = 'customer' and scope_ref = p_customer_id::text
    limit 1;
    if found then return v_value; end if;
  end if;

  if p_yard is not null then
    select value into v_value
    from public.config_entries
    where key = p_key and scope = 'venue' and scope_ref = p_yard
    limit 1;
    if found then return v_value; end if;
  end if;

  select value into v_value
  from public.config_entries
  where key = p_key and scope = 'global' and scope_ref is null
  limit 1;
  return v_value;
end $$;

revoke execute on function public.resolve_config(text, text, uuid) from public, anon;
grant execute on function public.resolve_config(text, text, uuid) to authenticated;

-- Default variance targets (can be overridden per yard in config_entries).
insert into public.config_entries (scope, scope_ref, key, value)
select v.scope, v.scope_ref, v.key, v.value
from (
  values
    ('venue'::public.config_scope, 'K', 'fuel.variance_target', '0'::jsonb),
    ('venue'::public.config_scope, 'T', 'fuel.variance_target', '0'::jsonb)
) as v(scope, scope_ref, key, value)
where not exists (
  select 1
  from public.config_entries e
  where e.scope = v.scope
    and e.scope_ref is not distinct from v.scope_ref
    and e.key = v.key
);
