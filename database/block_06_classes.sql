-- ============================================================
-- College Buddy SMS — Block 6: classes Table + RLS Policies
-- ============================================================

CREATE TABLE IF NOT EXISTS public.classes (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name        TEXT NOT NULL,
    course      TEXT NOT NULL DEFAULT 'BCA',
    year        SMALLINT NOT NULL CHECK (year BETWEEN 1 AND 6),
    section     TEXT NOT NULL DEFAULT 'A',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(course, year, section)
);

CREATE INDEX IF NOT EXISTS idx_classes_course_year ON public.classes(course, year);

ALTER TABLE public.classes ENABLE ROW LEVEL SECURITY;

-- Policies
CREATE POLICY "classes_select_authenticated"
    ON public.classes FOR SELECT
    TO authenticated
    USING (true);

CREATE POLICY "classes_insert_admin"
    ON public.classes FOR INSERT
    TO authenticated
    WITH CHECK (public.get_my_role() = 'admin');

CREATE POLICY "classes_update_admin"
    ON public.classes FOR UPDATE
    TO authenticated
    USING  (public.get_my_role() = 'admin')
    WITH CHECK (public.get_my_role() = 'admin');

CREATE POLICY "classes_delete_admin"
    ON public.classes FOR DELETE
    TO authenticated
    USING (public.get_my_role() = 'admin');

-- Verify
SELECT tablename, rowsecurity FROM pg_tables
WHERE schemaname = 'public' AND tablename = 'classes';
