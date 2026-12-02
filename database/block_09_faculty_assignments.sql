-- ============================================================
-- College Buddy SMS — Block 9: faculty_assignments Table + RLS Policies
-- Faculty CANNOT assign themselves to subjects. Admin-only INSERT.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.faculty_assignments (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    faculty_id  UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    subject_id  UUID NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
    assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(faculty_id, subject_id)
);

CREATE INDEX IF NOT EXISTS idx_faculty_assignments_faculty_id ON public.faculty_assignments(faculty_id);
CREATE INDEX IF NOT EXISTS idx_faculty_assignments_subject_id ON public.faculty_assignments(subject_id);

ALTER TABLE public.faculty_assignments ENABLE ROW LEVEL SECURITY;

-- Policies
CREATE POLICY "faculty_assignments_select"
    ON public.faculty_assignments FOR SELECT
    TO authenticated
    USING (
        faculty_id = auth.uid()
        OR public.get_my_role() = 'admin'
    );

CREATE POLICY "faculty_assignments_insert_admin"
    ON public.faculty_assignments FOR INSERT
    TO authenticated
    WITH CHECK (public.get_my_role() = 'admin');

CREATE POLICY "faculty_assignments_update_admin"
    ON public.faculty_assignments FOR UPDATE
    TO authenticated
    USING  (public.get_my_role() = 'admin')
    WITH CHECK (public.get_my_role() = 'admin');

CREATE POLICY "faculty_assignments_delete_admin"
    ON public.faculty_assignments FOR DELETE
    TO authenticated
    USING (public.get_my_role() = 'admin');

-- Verify
SELECT tablename, rowsecurity FROM pg_tables
WHERE schemaname = 'public' AND tablename = 'faculty_assignments';
