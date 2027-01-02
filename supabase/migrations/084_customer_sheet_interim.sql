-- 084: 未埋數日子可寄中途客戶雪櫃表；同夜晚正式 customer_sheet 分開，避免被當成已寄。

alter table public.email_dispatches
  drop constraint if exists email_dispatches_kind_check;

alter table public.email_dispatches
  add constraint email_dispatches_kind_check
  check (
    kind in (
      'internal_bundle',
      'internal_fridge',
      'fuel',
      'customer_sheet',
      'customer_transfer',
      'customer_sheet_interim'
    )
  );
