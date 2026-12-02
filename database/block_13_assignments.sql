-- ============================================================
-- College Buddy SMS — Block 13: assignments Table + RLS Policies
-- Faculty can create, publish, and manage assignments & questions for assigned subjects.
-- Students have STRICT READ-ONLY access to view assignments & questions for their enrolled classes.
-- Students CANNOT create, upload, or submit assignments.
-- Statuses: 'draft', 'published', 'closed' (NO 'submitted' status).
-- ============================================================

CREATE TABLE IF NOT EXISTS public.assignments (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    subject_id     UUID NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
    class_id       UUID NOT NULL REFERENCES public.classes(id)  ON DELETE CASCADE,
    created_by     UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    title          TEXT NOT NULL,
    description    TEXT,
    questions      TEXT, -- Faculty-provided questions, problems, or prompts
    reference_url  TEXT, -- Optional reference link or PDF URL in storage
    due_date       TIMESTAMPTZ,
    total_marks    INTEGER NOT NULL DEFAULT 100 CHECK (total_marks > 0),
    status         TEXT NOT NULL DEFAULT 'published'
                       CHECK (status IN ('draft', 'published', 'closed')),
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_assignments_subject_id ON public.assignments(subject_id);
CREATE INDEX IF NOT EXISTS idx_assignments_class_id   ON public.assignments(class_id);
CREATE INDEX IF NOT EXISTS idx_assignments_created_by ON public.assignments(created_by);
CREATE INDEX IF NOT EXISTS idx_assignments_status     ON public.assignments(status);

CREATE OR REPLACE TRIGGER assignments_updated_at
    BEFORE UPDATE ON public.assignments
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.assignments ENABLE ROW LEVEL SECURITY;

-- DROP old policies if existing
DROP POLICY IF EXISTS "assignments_select_student_enrolled"                   ON public.assignments;
DROP POLICY IF EXISTS "assignments_select_faculty_assigned"                   ON public.assignments;
DROP POLICY IF EXISTS "assignments_select_admin"                              ON public.assignments;
DROP POLICY IF EXISTS "assignments_insert_faculty_assigned"                   ON public.assignments;
DROP POLICY IF EXISTS "assignments_update_faculty_assigned"                   ON public.assignments;
DROP POLICY IF EXISTS "assignments_delete_faculty_assigned"                   ON public.assignments;
DROP POLICY IF EXISTS "assignments_admin_all"                                 ON public.assignments;

-- 1. SELECT: Students can view published/closed assignments for classes they are enrolled in (READ-ONLY)
CREATE POLICY "assignments_select_student_enrolled"
    ON public.assignments FOR SELECT
    TO authenticated
    USING (
        public.get_my_role() = 'student'
        AND status IN ('published', 'closed')
        AND EXISTS (
            SELECT 1 FROM public.student_enrollments se
            WHERE se.student_id = auth.uid()
              AND se.class_id = assignments.class_id
        )
    );

-- 2. SELECT: Faculty can view assignments for their assigned subjects
CREATE POLICY "assignments_select_faculty_assigned"
    ON public.assignments FOR SELECT
    TO authenticated
    USING (
        public.get_my_role() = 'faculty'
        AND EXISTS (
            SELECT 1 FROM public.faculty_assignments fa
            WHERE fa.faculty_id = auth.uid()
              AND fa.subject_id = assignments.subject_id
        )
    );

-- 3. SELECT: Admin can view all assignments
CREATE POLICY "assignments_select_admin"
    ON public.assignments FOR SELECT
    TO authenticated
    USING (public.get_my_role() = 'admin');

-- 4. INSERT: Faculty can publish assignments ONLY for their assigned subjects
--    Students have NO insert permissions
CREATE POLICY "assignments_insert_faculty_assigned"
    ON public.assignments FOR INSERT
    TO authenticated
    WITH CHECK (
        public.get_my_role() = 'faculty'
        AND created_by = auth.uid()
        AND EXISTS (
            SELECT 1 FROM public.faculty_assignments fa
            WHERE fa.faculty_id = auth.uid()
              AND fa.subject_id = assignments.subject_id
        )
    );

-- 5. UPDATE: Faculty can update assignments for their assigned subjects
--    Students have NO update permissions
CREATE POLICY "assignments_update_faculty_assigned"
    ON public.assignments FOR UPDATE
    TO authenticated
    USING (
        public.get_my_role() = 'faculty'
        AND EXISTS (
            SELECT 1 FROM public.faculty_assignments fa
            WHERE fa.faculty_id = auth.uid()
              AND fa.subject_id = assignments.subject_id
        )
    )
    WITH CHECK (
        public.get_my_role() = 'faculty'
        AND EXISTS (
            SELECT 1 FROM public.faculty_assignments fa
            WHERE fa.faculty_id = auth.uid()
              AND fa.subject_id = assignments.subject_id
        )
    );

-- 6. DELETE: Faculty can delete assignments they created for their assigned subjects
CREATE POLICY "assignments_delete_faculty_assigned"
    ON public.assignments FOR DELETE
    TO authenticated
    USING (
        public.get_my_role() = 'faculty'
        AND created_by = auth.uid()
        AND EXISTS (
            SELECT 1 FROM public.faculty_assignments fa
            WHERE fa.faculty_id = auth.uid()
              AND fa.subject_id = assignments.subject_id
        )
    );

-- 7. ALL: Admin full management
CREATE POLICY "assignments_admin_all"
    ON public.assignments FOR ALL
    TO authenticated
    USING (public.get_my_role() = 'admin')
    WITH CHECK (public.get_my_role() = 'admin');

-- Verify
SELECT tablename, rowsecurity FROM pg_tables
WHERE schemaname = 'public' AND tablename = 'assignments';
