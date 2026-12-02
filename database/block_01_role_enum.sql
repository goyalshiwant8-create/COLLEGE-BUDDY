-- ============================================================
-- College Buddy SMS — Block 1: Role Enum Type
-- Run this FIRST in Supabase Dashboard → SQL Editor
-- Safe to re-run: DO block catches duplicate object error
-- ============================================================

DO $$ BEGIN
    CREATE TYPE public.user_role AS ENUM ('admin', 'faculty', 'student');
EXCEPTION
    WHEN duplicate_object THEN
        RAISE NOTICE 'Type user_role already exists — skipped.';
END $$;

-- Verify
SELECT typname, enumlabel
FROM pg_type t
JOIN pg_enum e ON t.oid = e.enumtypid
WHERE typname = 'user_role'
ORDER BY e.enumsortorder;
