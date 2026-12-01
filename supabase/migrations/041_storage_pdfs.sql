-- Private Storage bucket for generated PDFs (paths: {yard}/{date}/{file}.pdf).
-- App records full logical path in pdf_documents.storage_path as pdfs/{yard}/{date}/...

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'pdfs',
  'pdfs',
  false,
  26214400, -- 25 MiB
  array['application/pdf']::text[]
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Authenticated users may download objects under yards they can read.
-- Writes stay service-role only (bypass RLS).
drop policy if exists pdfs_select_authenticated on storage.objects;
create policy pdfs_select_authenticated
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'pdfs'
    and public.can_read_yard(split_part(name, '/', 1))
  );
