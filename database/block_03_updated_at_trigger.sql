-- ============================================================
-- College Buddy SMS — Block 3: set_updated_at() Trigger Function
-- Reusable trigger that auto-updates updated_at on row changes.
-- ============================================================

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;

-- Verify
SELECT proname, prosecdef
FROM pg_proc
WHERE proname = 'set_updated_at';
-- Expected: prosecdef = true
