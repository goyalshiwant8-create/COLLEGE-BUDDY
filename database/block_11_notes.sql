-- ============================================================
-- College Buddy SMS — Block 11: notes Table + RLS Policies
-- Faculty can only upload & manage notes for THEIR assigned subjects.
-- Students have strictly READ-ONLY access to notes for their enrolled classes.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.notes (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    subject_id   UUID NOT NULL REFERENCES public.subjects(id)  ON DELETE CASCADE,
    uploaded_by  UUID NOT NULL REFERENCES public.profiles(id)  ON DELETE CASCADE,
    title        TEXT NOT NULL,
    description  TEXT,
    file_url     TEXT,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notes_subject_id  ON public.notes(subject_id);
CREATE INDEX IF NOT EXISTS idx_notes_uploaded_by ON public.notes(uploaded_by);

CREATE OR REPLACE TRIGGER notes_updated_at
    BEFORE UPDATE ON public.notes
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.notes ENABLE ROW LEVEL SECURITY;

-- DROP old policies if existing
DROP POLICY IF EXISTS "notes_select_enrolled_or_staff"                         ON public.notes;
DROP POLICY IF EXISTS "notes_select_enrolled_or_assigned_faculty_or_admin"    ON public.notes;
DROP POLICY IF EXISTS "notes_insert_admin"                                     ON public.notes;
DROP POLICY IF EXISTS "notes_insert_faculty_assigned"                          ON public.notes;
DROP POLICY IF EXISTS "notes_update_own"                                       ON public.notes;
DROP POLICY IF EXISTS "notes_delete_own_or_admin"                              ON public.notes;

-- 1. SELECT: Students see notes for enrolled class subjects; Faculty see notes for assigned subjects; Admin sees all
CREATE POLICY "notes_select_enrolled_or_assigned_faculty_or_admin"
    ON public.notes FOR SELECT
    TO authenticated
    USING (
        public.get_my_role() = 'admin'
        OR (
            public.get_my_role() = 'faculty'
            AND EXISTS (
                SELECT 1 FROM public.faculty_assignments fa
                WHERE fa.faculty_id = auth.uid()
                  AND fa.subject_id = notes.subject_id
            )
        )
        OR (
            public.get_my_role() = 'student'
            AND EXISTS (
                SELECT 1
                FROM public.student_enrollments se
                JOIN public.subjects s ON s.class_id = se.class_id
                WHERE se.student_id = auth.uid()
                  AND s.id = notes.subject_id
            )
        )
    );

-- 2. INSERT: Admin for any subject
CREATE POLICY "notes_insert_admin"
    ON public.notes FOR INSERT
    TO authenticated
    WITH CHECK (
        public.get_my_role() = 'admin'
        AND uploaded_by = auth.uid()
    );

-- 3. INSERT: Faculty only for their assigned subjects
CREATE POLICY "notes_insert_faculty_assigned"
    ON public.notes FOR INSERT
    TO authenticated
    WITH CHECK (
        public.get_my_role() = 'faculty'
        AND uploaded_by = auth.uid()
        AND EXISTS (
            SELECT 1 FROM public.faculty_assignments fa
            WHERE fa.faculty_id = auth.uid()
              AND fa.subject_id = notes.subject_id
        )
    );

-- 4. UPDATE: Uploader (assigned faculty/admin) can edit their own notes
CREATE POLICY "notes_update_own"
    ON public.notes FOR UPDATE
    TO authenticated
    USING (
        uploaded_by = auth.uid()
        AND public.get_my_role() IN ('admin', 'faculty')
    )
    WITH CHECK (
        uploaded_by = auth.uid()
        AND public.get_my_role() IN ('admin', 'faculty')
    );

-- 5. DELETE: Uploader can delete their own; Admin can delete any
CREATE POLICY "notes_delete_own_or_admin"
    ON public.notes FOR DELETE
    TO authenticated
    USING (
        uploaded_by = auth.uid()
        OR public.get_my_role() = 'admin'
    );

-- Verify
SELECT tablename, rowsecurity FROM pg_tables
WHERE schemaname = 'public' AND tablename = 'notes';
