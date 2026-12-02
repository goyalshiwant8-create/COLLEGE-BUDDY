-- ============================================================
-- College Buddy SMS — Block 20: Google Drive Integration & Storage Review
-- Compatible with EXISTING Supabase Database:
-- 1. google_drive_tokens (id INTEGER CHECK id = 1, refresh_token TEXT, updated_at TIMESTAMPTZ)
-- 2. notes (already has drive_file_id TEXT)
-- 3. Adds safe index and optional file metadata columns without replacing any table
-- ============================================================

-- 1. Ensure index exists on notes.drive_file_id for fast lookups during downloads
CREATE INDEX IF NOT EXISTS idx_notes_drive_file_id ON public.notes(drive_file_id);

-- 2. Optional: Add additional file metadata columns to public.notes if not already present
-- (Safe and idempotent: uses ADD COLUMN IF NOT EXISTS)
ALTER TABLE public.notes
    ADD COLUMN IF NOT EXISTS file_name TEXT,
    ADD COLUMN IF NOT EXISTS file_size BIGINT,
    ADD COLUMN IF NOT EXISTS mime_type TEXT DEFAULT 'application/pdf';

-- 3. Confirm Row Level Security on existing google_drive_tokens
-- Protects refresh tokens from unauthorized access by students or faculty.
ALTER TABLE public.google_drive_tokens ENABLE ROW LEVEL SECURITY;

-- Idempotent RLS: Drop and re-create admin-only access policies for google_drive_tokens
DROP POLICY IF EXISTS "gdrive_tokens_admin_select" ON public.google_drive_tokens;
DROP POLICY IF EXISTS "gdrive_tokens_admin_insert" ON public.google_drive_tokens;
DROP POLICY IF EXISTS "gdrive_tokens_admin_update" ON public.google_drive_tokens;
DROP POLICY IF EXISTS "gdrive_tokens_admin_delete" ON public.google_drive_tokens;

CREATE POLICY "gdrive_tokens_admin_select"
    ON public.google_drive_tokens FOR SELECT
    TO authenticated
    USING (public.get_my_role() = 'admin');

CREATE POLICY "gdrive_tokens_admin_insert"
    ON public.google_drive_tokens FOR INSERT
    TO authenticated
    WITH CHECK (public.get_my_role() = 'admin');

CREATE POLICY "gdrive_tokens_admin_update"
    ON public.google_drive_tokens FOR UPDATE
    TO authenticated
    USING  (public.get_my_role() = 'admin')
    WITH CHECK (public.get_my_role() = 'admin');

CREATE POLICY "gdrive_tokens_admin_delete"
    ON public.google_drive_tokens FOR DELETE
    TO authenticated
    USING (public.get_my_role() = 'admin');

-- ============================================================
-- 4. Verification Check
-- ============================================================
-- Check google_drive_tokens structure
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'google_drive_tokens';

-- Check notes columns
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public' 
  AND table_name = 'notes'
  AND column_name IN ('drive_file_id', 'file_name', 'file_size', 'mime_type');
