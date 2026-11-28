-- KAYAN MIX tracker — private photo bucket (trade-ins, maintenance, purchase invoices)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 3145728, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

create policy "kayan staff read photos" on storage.objects for select to authenticated
  using (bucket_id = 'photos' and public.is_staff());
create policy "kayan staff upload photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and public.is_staff());
create policy "kayan owner delete photos" on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and public.is_owner());
