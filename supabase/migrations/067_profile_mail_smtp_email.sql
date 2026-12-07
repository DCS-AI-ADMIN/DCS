-- Allow SMTP login email to differ from account email (e.g. company k@ vs Gmail dcs.k.lui@gmail.com).

alter table public.profile_mail_secrets
  add column if not exists smtp_email text;

comment on column public.profile_mail_secrets.smtp_email is
  'Gmail / Google Workspace address used for SMTP auth. Falls back to auth email when null.';
