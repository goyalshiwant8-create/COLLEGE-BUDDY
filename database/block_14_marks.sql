-- ============================================================
-- College Buddy SMS — Block 14: marks Table + RLS Policies
-- Official Academic Evaluation & Gradebook.
-- Faculty can enter and update marks ONLY for students in their assigned subjects.
-- Students have STRICT READ-ONLY access to view their own marks.
-- Students CANNOT modify, insert, or delete marks.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.marks (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id      UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    subject_id      UUID NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
    exam_type       TEXT NOT NULL
                        CHECK (exam_type IN ('Internal 1', 'Internal 2', 'Mid Term', 'End Term', 'Practical', 'Assignment')),
    marks_obtained  NUMERIC(5, 2) NOT NULL CHECK (marks_obtained >= 0),
    max_marks       NUMERIC(5, 2) NOT NULL CHECK (max_marks > 0),
    remarks         TEXT,
    entered_by      UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(student_id, subject_id, exam_type),
    CONSTRAINT check_marks_range CHECK (marks_obtained <= max_marks)
);

CREATE INDEX IF NOT EXISTS idx_marks_student_id ON public.marks(student_id);
CREATE INDEX IF NOT EXISTS idx_marks_subject_id ON public.marks(subject_id);
CREATE INDEX IF NOT EXISTS idx_marks_exam_type  ON public.marks(exam_type);

CREATE OR REPLACE TRIGGER marks_updated_at
    BEFORE UPDATE ON public.marks
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.marks ENABLE ROW LEVEL SECURITY;

-- DROP old policies if existing
DROP POLICY IF EXISTS "marks_select_own_or_assigned_faculty_or_admin"         ON public.marks;
DROP POLICY IF EXISTS "marks_insert_faculty_assigned"                         ON public.marks;
DROP POLICY IF EXISTS "marks_update_faculty_assigned"                         ON public.marks;
DROP POLICY IF EXISTS "marks_delete_admin"                                    ON public.marks;
DROP POLICY IF EXISTS "marks_admin_all"                                       ON public.marks;

-- 1. SELECT: Students see ONLY their own marks; Faculty see marks for their assigned subjects; Admin sees all
CREATE POLICY "marks_select_own_or_assigned_faculty_or_admin"
    ON public.marks FOR SELECT
    TO authenticated
    USING (
        student_id = auth.uid()
        OR public.get_my_role() = 'admin'
        OR (
            public.get_my_role() = 'faculty'
            AND EXISTS (
                SELECT 1 FROM public.faculty_assignments fa
                WHERE fa.faculty_id = auth.uid()
                  AND fa.subject_id = marks.subject_id
            )
        )
    );

-- 2. INSERT: Faculty can insert marks ONLY for their assigned subjects
--    Students have NO insert permissions
CREATE POLICY "marks_insert_faculty_assigned"
    ON public.marks FOR INSERT
    TO authenticated
    WITH CHECK (
        public.get_my_role() = 'faculty'
        AND entered_by = auth.uid()
        AND EXISTS (
            SELECT 1 FROM public.faculty_assignments fa
            WHERE fa.faculty_id = auth.uid()
              AND fa.subject_id = marks.subject_id
        )
    );

-- 3. UPDATE: Faculty can update marks ONLY for their assigned subjects
--    Students have NO update permissions
CREATE POLICY "marks_update_faculty_assigned"
    ON public.marks FOR UPDATE
    TO authenticated
    USING (
        public.get_my_role() = 'faculty'
        AND EXISTS (
            SELECT 1 FROM public.faculty_assignments fa
            WHERE fa.faculty_id = auth.uid()
              AND fa.subject_id = marks.subject_id
        )
    )
    WITH CHECK (
        public.get_my_role() = 'faculty'
        AND EXISTS (
            SELECT 1 FROM public.faculty_assignments fa
            WHERE fa.faculty_id = auth.uid()
              AND fa.subject_id = marks.subject_id
        )
        AND student_id = marks.student_id
        AND subject_id = marks.subject_id
    );

-- 4. DELETE: Admin only
CREATE POLICY "marks_delete_admin"
    ON public.marks FOR DELETE
    TO authenticated
    USING (public.get_my_role() = 'admin');

-- 5. ALL: Admin full management
CREATE POLICY "marks_admin_all"
    ON public.marks FOR ALL
    TO authenticated
    USING (public.get_my_role() = 'admin')
    WITH CHECK (public.get_my_role() = 'admin');

-- Verify
SELECT tablename, rowsecurity FROM pg_tables
WHERE schemaname = 'public' AND tablename = 'marks';
