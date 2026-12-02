-- ============================================================
-- College Buddy SMS — Block 7: subjects Table + RLS Policies
-- ============================================================

CREATE TABLE IF NOT EXISTS public.subjects (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    class_id    UUID NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    code        TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(class_id, code)
);

CREATE INDEX IF NOT EXISTS idx_subjects_class_id ON public.subjects(class_id);

ALTER TABLE public.subjects ENABLE ROW LEVEL SECURITY;

-- Policies
CREATE POLICY "subjects_select_authenticated"
    ON public.subjects FOR SELECT
    TO authenticated
    USING (true);

CREATE POLICY "subjects_insert_admin"
    ON public.subjects FOR INSERT
    TO authenticated
    WITH CHECK (public.get_my_role() = 'admin');

CREATE POLICY "subjects_update_admin"
    ON public.subjects FOR UPDATE
    TO authenticated
    USING  (public.get_my_role() = 'admin')
    WITH CHECK (public.get_my_role() = 'admin');

CREATE POLICY "subjects_delete_admin"
    ON public.subjects FOR DELETE
    TO authenticated
    USING (public.get_my_role() = 'admin');

-- Verify
SELECT tablename, rowsecurity FROM pg_tables
WHERE schemaname = 'public' AND tablename = 'subjects';
