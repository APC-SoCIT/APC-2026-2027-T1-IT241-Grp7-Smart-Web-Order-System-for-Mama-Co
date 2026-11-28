-- Product images: adds an image column and a public storage bucket for product photos.
-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.

ALTER TABLE products ADD COLUMN IF NOT EXISTS image_url TEXT;

-- Public bucket for product photos (max 5 MB, images only)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('product-images', 'product-images', true, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE SET public = true,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Anyone can view product photos; the admin page (which uses the public key) can upload/replace/remove them.
DROP POLICY IF EXISTS "product-images read"   ON storage.objects;
DROP POLICY IF EXISTS "product-images upload" ON storage.objects;
DROP POLICY IF EXISTS "product-images update" ON storage.objects;
DROP POLICY IF EXISTS "product-images delete" ON storage.objects;
CREATE POLICY "product-images read"   ON storage.objects FOR SELECT USING (bucket_id = 'product-images');
CREATE POLICY "product-images upload" ON storage.objects FOR INSERT WITH CHECK (bucket_id = 'product-images');
CREATE POLICY "product-images update" ON storage.objects FOR UPDATE USING (bucket_id = 'product-images');
CREATE POLICY "product-images delete" ON storage.objects FOR DELETE USING (bucket_id = 'product-images');
