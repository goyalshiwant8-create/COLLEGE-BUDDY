-- ============================================================
-- College Buddy SMS — Block 12: submissions Table Preservation
-- Preserves existing submissions table and data intact.
-- STRICT SECURITY UPDATE: Students can NEVER insert, upload, or submit assignments.
-- Faculty can only view/grade submissions for their assigned subjects.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.submissions (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    subject_id    UUID NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
    title         TEXT NOT NULL,
    file_url      TEXT,
    status        TEXT NOT NULL DEFAULT 'submitted'
                      CHECK (status IN ('submitted', 'graded', 'returned')),
    grade         TEXT,
    feedback_note TEXT,
    submitted_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_submissions_student_id ON public.submissions(student_id);
CREATE INDEX IF NOT EXISTS idx_submissions_subject_id ON public.submissions(subject_id);
CREATE INDEX IF NOT EXISTS idx_submissions_status     ON public.submissions(status);

CREATE OR REPLACE TRIGGER submissions_updated_at
    BEFORE UPDATE ON public.submissions
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.submissions ENABLE ROW LEVEL SECURITY;

-- DROP old policies
DROP POLICY IF EXISTS "submissions_select_own_or_staff"                        ON public.submissions;
DROP POLICY IF EXISTS "submissions_select_own_or_assigned_faculty_or_admin"   ON public.submissions;
DROP POLICY IF EXISTS "submissions_insert_student"                            ON public.submissions;
DROP POLICY IF EXISTS "submissions_insert_admin"                              ON public.submissions;
DROP POLICY IF EXISTS "submissions_update_admin"                              ON public.submissions;
DROP POLICY IF EXISTS "submissions_update_faculty_assigned"                   ON public.submissions;
DROP POLICY IF EXISTS "submissions_delete_admin"                              ON public.submissions;

-- 1. SELECT: Students see ONLY their own; Faculty see ONLY their assigned subjects; Admin sees all
CREATE POLICY "submissions_select_own_or_assigned_faculty_or_admin"
    ON public.submissions FOR SELECT
    TO authenticated
    USING (
        student_id = auth.uid()
        OR public.get_my_role() = 'admin'
        OR (
            public.get_my_role() = 'faculty'
            AND EXISTS (
                SELECT 1 FROM public.faculty_assignments fa
                WHERE fa.faculty_id = auth.uid()
                  AND fa.subject_id = submissions.subject_id
            )
        )
    );

-- 2. INSERT: Admin only — STUDENTS CANNOT INSERT OR UPLOAD ANY SUBMISSIONS
CREATE POLICY "submissions_insert_admin"
    ON public.submissions FOR INSERT
    TO authenticated
    WITH CHECK (public.get_my_role() = 'admin');

-- 3. UPDATE: Admin can update any submission
CREATE POLICY "submissions_update_admin"
    ON public.submissions FOR UPDATE
    TO authenticated
    USING  (public.get_my_role() = 'admin')
    WITH CHECK (public.get_my_role() = 'admin');

-- 4. UPDATE: Faculty can grade submissions for their assigned subjects only
CREATE POLICY "submissions_update_faculty_assigned"
    ON public.submissions FOR UPDATE
    TO authenticated
    USING (
        public.get_my_role() = 'faculty'
        AND EXISTS (
            SELECT 1 FROM public.faculty_assignments fa
            WHERE fa.faculty_id = auth.uid()
              AND fa.subject_id = submissions.subject_id
        )
    )
    WITH CHECK (
        public.get_my_role() = 'faculty'
        AND EXISTS (
            SELECT 1 FROM public.faculty_assignments fa
            WHERE fa.faculty_id = auth.uid()
              AND fa.subject_id = submissions.subject_id
        )
        AND student_id = submissions.student_id
        AND subject_id = submissions.subject_id
    );

-- 5. DELETE: Admin only
CREATE POLICY "submissions_delete_admin"
    ON public.submissions FOR DELETE
    TO authenticated
    USING (public.get_my_role() = 'admin');

-- Verify
SELECT tablename, rowsecurity FROM pg_tables
WHERE schemaname = 'public' AND tablename = 'submissions';
