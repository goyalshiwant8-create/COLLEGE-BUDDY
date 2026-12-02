-- ============================================================
-- College Buddy SMS — Block 17: Preserve Existing feedback Policies
-- DO NOT DROP AND RECREATE. Uses DO blocks to add only if missing.
-- Your existing feedback submission and admin view WILL keep working.
-- ============================================================

-- Confirm RLS is still on (safe to re-run)
ALTER TABLE public.feedback ENABLE ROW LEVEL SECURITY;

-- Add anonymous INSERT if it doesn't exist yet
DO $$ BEGIN
    CREATE POLICY "feedback_insert_anonymous"
        ON public.feedback FOR INSERT
        TO anon
        WITH CHECK (true);
EXCEPTION
    WHEN duplicate_object THEN
        RAISE NOTICE 'Policy feedback_insert_anonymous already exists — skipped.';
END $$;

-- Add authenticated SELECT if it doesn't exist yet
DO $$ BEGIN
    CREATE POLICY "feedback_select_authenticated"
        ON public.feedback FOR SELECT
        TO authenticated
        USING (true);
EXCEPTION
    WHEN duplicate_object THEN
        RAISE NOTICE 'Policy feedback_select_authenticated already exists — skipped.';
END $$;

-- Add authenticated UPDATE (status changes) if it doesn't exist yet
DO $$ BEGIN
    CREATE POLICY "feedback_update_authenticated"
        ON public.feedback FOR UPDATE
        TO authenticated
        USING (true)
        WITH CHECK (true);
EXCEPTION
    WHEN duplicate_object THEN
        RAISE NOTICE 'Policy feedback_update_authenticated already exists — skipped.';
END $$;

-- Verify all feedback policies
SELECT policyname, cmd, roles
FROM pg_policies
WHERE schemaname = 'public' AND tablename = 'feedback'
ORDER BY policyname;
