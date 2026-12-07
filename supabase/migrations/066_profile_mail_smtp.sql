-- Per-user Gmail SMTP App Password for outbound PDF mail (fridge / fuel / customer).
-- Secrets are only readable via service role (no authenticated policies).

create table if not exists public.profile_mail_secrets (
  user_id uuid primary key references public.profiles (user_id) on delete cascade,
  smtp_password_cipher text not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (user_id)
);

comment on table public.profile_mail_secrets is
  'Encrypted Gmail App Password for sending day PDFs as the user email. Service-role only.';

alter table public.profile_mail_secrets enable row level security;

-- Intentionally no policies for authenticated/anon: only service role bypasses RLS.
