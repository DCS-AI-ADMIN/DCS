-- Private Storage bucket for route OCR screenshots (paths: {yard}/{date}/{id}.jpg).
-- App records full logical path in ocr_uploads.storage_path as ocr-images/{yard}/{date}/...

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'ocr-images',
  'ocr-images',
  false,
  8388608, -- 8 MiB
  array['image/jpeg', 'image/png', 'image/webp']::text[]
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists ocr_images_select_authenticated on storage.objects;
create policy ocr_images_select_authenticated
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'ocr-images'
    and public.can_read_yard(split_part(name, '/', 1))
  );
