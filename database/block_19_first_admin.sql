-- ============================================================
-- College Buddy SMS — Block 19: Promote First Admin User
-- Run ONLY after:
--   1. Creating your admin user in Supabase Dashboard -> Authentication -> Users
--   2. Copying the UUID shown after account creation
--
-- Replace <PASTE-UUID-HERE> with the actual UUID.
-- ============================================================

UPDATE public.profiles
SET
    role      = 'admin',
    full_name = 'System Administrator',
    erp_id    = 'ADMIN001'
WHERE id = '<PASTE-UUID-HERE>';

-- Verify
SELECT id, role, full_name, erp_id, email
FROM public.profiles
WHERE id = '<PASTE-UUID-HERE>';
-- Expected: role = admin
