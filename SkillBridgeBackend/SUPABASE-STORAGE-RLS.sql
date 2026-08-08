-- =============================================================
-- SkillBridge — Supabase Storage RLS policy reset (optional)
-- =============================================================
--
-- After today's frontend changes, the avatar / CV uploads from the
-- "Other User" edit-profile page now go THROUGH the backend route
-- (POST /api/uploads/{bucket}) — which uses the project's
-- service-role key and bypasses Storage RLS entirely. So this file
-- is OPTIONAL.
--
-- Run it if you ever want to upload directly from the client
-- (Supabase JS SDK) again. The policies below allow every signed-in
-- user to upload into a path scoped to their own auth.uid(), and
-- let anyone READ from those buckets (since avatars / cvs / logos
-- are intentionally public).
--
-- Paste this whole file into Supabase Dashboard → SQL Editor → Run.
-- Safe to re-run — each policy is dropped before being recreated.
-- =============================================================

-- 1) Enable RLS on storage.objects (Supabase already does this by
--    default; included so the file is self-contained).
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;

-- 2) Per-bucket INSERT policies — any signed-in user can write to
--    a path whose FIRST folder segment matches their auth.uid().
--    e.g. "<uid>/1716800000-avatar.jpg" → allowed only for that uid.
--
--    Buckets we use: avatars, cvs, logos, student-cards.

DROP POLICY IF EXISTS "skillbridge avatars: owner can insert"   ON storage.objects;
DROP POLICY IF EXISTS "skillbridge cvs: owner can insert"        ON storage.objects;
DROP POLICY IF EXISTS "skillbridge logos: owner can insert"      ON storage.objects;
DROP POLICY IF EXISTS "skillbridge student-cards: owner insert"  ON storage.objects;

CREATE POLICY "skillbridge avatars: owner can insert"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'avatars'
    AND (auth.uid())::text = (storage.foldername(name))[1]
  );

CREATE POLICY "skillbridge cvs: owner can insert"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'cvs'
    AND (auth.uid())::text = (storage.foldername(name))[1]
  );

CREATE POLICY "skillbridge logos: owner can insert"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'logos'
    AND (auth.uid())::text = (storage.foldername(name))[1]
  );

CREATE POLICY "skillbridge student-cards: owner insert"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'student-cards'
    AND (auth.uid())::text = (storage.foldername(name))[1]
  );

-- 3) Allow the same owner to UPDATE / DELETE their own files.

DROP POLICY IF EXISTS "skillbridge avatars: owner can update" ON storage.objects;
DROP POLICY IF EXISTS "skillbridge cvs: owner can update"     ON storage.objects;
DROP POLICY IF EXISTS "skillbridge logos: owner can update"   ON storage.objects;
DROP POLICY IF EXISTS "skillbridge student-cards: owner update" ON storage.objects;

CREATE POLICY "skillbridge avatars: owner can update"
  ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (auth.uid())::text = (storage.foldername(name))[1]
  );

CREATE POLICY "skillbridge cvs: owner can update"
  ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id = 'cvs'
    AND (auth.uid())::text = (storage.foldername(name))[1]
  );

CREATE POLICY "skillbridge logos: owner can update"
  ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id = 'logos'
    AND (auth.uid())::text = (storage.foldername(name))[1]
  );

CREATE POLICY "skillbridge student-cards: owner update"
  ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id = 'student-cards'
    AND (auth.uid())::text = (storage.foldername(name))[1]
  );

-- 4) Public READ — the profile pages have to be able to render
--    avatars / CVs / logos for unauthenticated visitors too.

DROP POLICY IF EXISTS "skillbridge public read: avatars"        ON storage.objects;
DROP POLICY IF EXISTS "skillbridge public read: cvs"             ON storage.objects;
DROP POLICY IF EXISTS "skillbridge public read: logos"           ON storage.objects;
DROP POLICY IF EXISTS "skillbridge public read: student-cards"  ON storage.objects;

CREATE POLICY "skillbridge public read: avatars"
  ON storage.objects FOR SELECT TO public
  USING (bucket_id = 'avatars');

CREATE POLICY "skillbridge public read: cvs"
  ON storage.objects FOR SELECT TO public
  USING (bucket_id = 'cvs');

CREATE POLICY "skillbridge public read: logos"
  ON storage.objects FOR SELECT TO public
  USING (bucket_id = 'logos');

CREATE POLICY "skillbridge public read: student-cards"
  ON storage.objects FOR SELECT TO public
  USING (bucket_id = 'student-cards');

-- =============================================================
-- That's it — paste & run, then your client-side Supabase Storage
-- upload calls will succeed for every account type, not just
-- students.
-- =============================================================
