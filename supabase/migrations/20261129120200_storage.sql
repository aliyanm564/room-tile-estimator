-- Storage buckets and policies.
--   quote-photos  (PRIVATE): customer photos attached to submitted quotes, stored at
--                 <company_id>/<quote_id>/<room_index>-<position>.jpg. Uploaded only by our server
--                 (secret key) after EXIF stripping + resizing. Companies view them through
--                 short-lived signed URLs created with their own session (the read policy below).
--                 Deleted after 30 days by the cleanup job through the Storage API.
--   public-assets (PUBLIC read): product images and company logos at <company_id>/...
--                 No SELECT policy for anon, so the bucket can't be listed; files are read by URL.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('quote-photos', 'quote-photos', false, 10485760, array['image/jpeg']),
  ('public-assets', 'public-assets', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- quote-photos: members (and platform admins) may read their company's files, which is also what
-- lets them create signed URLs. No insert/update/delete policies: only the server writes.
create policy "Members read their company's quote photos"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'quote-photos'
    and (
      (storage.foldername(name))[1] in (select c::text from private.my_company_ids() as c)
      or (select private.is_platform_admin())
    )
  );

-- public-assets: members manage files under their own company's folder (dashboard phase).
-- SELECT is needed for upsert and for listing their own folder.
create policy "Members read their company's public assets"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'public-assets'
    and (storage.foldername(name))[1] in (select c::text from private.my_company_ids() as c)
  );

create policy "Members upload their company's public assets"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'public-assets'
    and (storage.foldername(name))[1] in (select c::text from private.my_company_ids() as c)
  );

create policy "Members update their company's public assets"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'public-assets'
    and (storage.foldername(name))[1] in (select c::text from private.my_company_ids() as c)
  )
  with check (
    bucket_id = 'public-assets'
    and (storage.foldername(name))[1] in (select c::text from private.my_company_ids() as c)
  );

create policy "Members delete their company's public assets"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'public-assets'
    and (storage.foldername(name))[1] in (select c::text from private.my_company_ids() as c)
  );
