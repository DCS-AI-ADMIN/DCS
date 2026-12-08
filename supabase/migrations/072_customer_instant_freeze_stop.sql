-- 072: 每客戶「即時停凍」，預設關閉。
-- 開啟後，呢個客戶嘅雪櫃離場預設停凍時間 = 實際離場時間，
-- 唔再卡喺入場時刻（不能超時）；客人願意按實時離場付超時費用。

alter table public.customers
  add column if not exists instant_freeze_stop boolean not null default false;

comment on column public.customers.instant_freeze_stop is
  '開啟後，雪櫃離場預設即時停凍：停凍跟實離場時間，即使已超入場時刻。';
