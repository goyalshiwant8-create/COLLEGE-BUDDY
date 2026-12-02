-- ============================================================
-- College Buddy SMS — Block 18: Full Verification Suite
-- Run after blocks 01 through 17 in Supabase SQL Editor.
-- Confirms:
--   1. All 12 public tables exist.
--   2. RLS is enabled on every table.
--   3. Students have STRICT READ-ONLY permissions on academic tables.
--   4. Faculty write access is properly scoped.
--   5. Security Definer functions and triggers are intact.
--   6. Private Storage bucket 'course-materials' is created.
-- ============================================================

-- 1. All public tables
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public'
ORDER BY table_name;
/*
Expected 12 tables:
  assignments
  attendance_records
  classes
  faculty_assignments
  feedback
  marks
  notes
  profiles
  student_enrollments
  subjects
  submissions
  timetable_slots
*/

-- 2. RLS enabled on every table (all rowsecurity MUST be true)
SELECT tablename, rowsecurity
FROM pg_tables
WHERE schemaname = 'public'
ORDER BY tablename;

-- 3. Confirm Students have ZERO write policies on academic tables
--    (Should return 0 rows for INSERT/UPDATE/DELETE where role is student)
SELECT tablename, policyname, cmd, roles
FROM pg_policies
WHERE schemaname = 'public'
  AND cmd IN ('INSERT', 'UPDATE', 'DELETE')
  AND (
      policyname ILIKE '%student%'
      OR roles::text ILIKE '%student%'
  )
  AND tablename IN ('assignments', 'attendance_records', 'marks', 'notes', 'timetable_slots', 'submissions');

-- 4. All active RLS policies
SELECT tablename, policyname, cmd, roles
FROM pg_policies
WHERE schemaname = 'public'
ORDER BY tablename, policyname;

-- 5. Functions created with SECURITY DEFINER
SELECT proname, prosecdef, provolatile
FROM pg_proc
WHERE proname IN ('get_my_role', 'handle_new_user', 'set_updated_at')
ORDER BY proname;
/*
Expected:
  get_my_role     | true | s (stable)
  handle_new_user | true | v (volatile)
  set_updated_at  | true | v (volatile)
*/

-- 6. Trigger on auth.users for automated profile provisioning
SELECT trigger_name, event_object_schema, event_object_table, action_timing
FROM information_schema.triggers
WHERE trigger_name = 'on_auth_user_created';

-- 7. Verification of Storage Bucket
SELECT id, name, public, file_size_limit
FROM storage.buckets
WHERE id = 'course-materials';
-- Expected: public = false (Private)

-- 8. Storage RLS Policies
SELECT policyname, cmd, roles
FROM pg_policies
WHERE schemaname = 'storage' AND tablename = 'objects'
ORDER BY policyname;

-- 9. Key Performance Indexes
SELECT indexname, tablename
FROM pg_indexes
WHERE schemaname = 'public'
  AND indexname LIKE 'idx_%'
ORDER BY tablename, indexname;
