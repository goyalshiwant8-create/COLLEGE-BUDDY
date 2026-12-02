-- ============================================================
-- College Buddy SMS — Block 2: get_my_role() Helper Function
-- MUST run before any RLS policies that check roles.
-- SECURITY DEFINER bypasses RLS on profiles → no infinite recursion.
-- ============================================================

CREATE OR REPLACE FUNCTION public.get_my_role()
RETURNS public.user_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT role
    FROM public.profiles
    WHERE id = auth.uid();
$$;

-- Restrict access: only authenticated users can call this
REVOKE ALL ON FUNCTION public.get_my_role() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_role() TO authenticated;

-- Verify
SELECT proname, prosecdef, provolatile
FROM pg_proc
WHERE proname = 'get_my_role';
-- Expected: prosecdef = true, provolatile = s (stable)
