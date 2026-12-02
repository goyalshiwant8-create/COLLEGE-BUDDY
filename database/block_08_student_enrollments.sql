-- ============================================================
-- College Buddy SMS — Block 8: student_enrollments Table + RLS Policies
-- Students CANNOT self-enroll. Admin-only INSERT/UPDATE/DELETE.
-- Faculty can only view enrollments for classes they are assigned to teach.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.student_enrollments (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id   UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    class_id     UUID NOT NULL REFERENCES public.classes(id)  ON DELETE CASCADE,
    roll_number  TEXT,
    enrolled_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(student_id, class_id),
    UNIQUE(class_id, roll_number)
);

CREATE INDEX IF NOT EXISTS idx_enrollments_student_id ON public.student_enrollments(student_id);
CREATE INDEX IF NOT EXISTS idx_enrollments_class_id   ON public.student_enrollments(class_id);

ALTER TABLE public.student_enrollments ENABLE ROW LEVEL SECURITY;

-- DROP old policies if existing
DROP POLICY IF EXISTS "enrollments_select_own_or_staff"                        ON public.student_enrollments;
DROP POLICY IF EXISTS "enrollments_select_own_or_assigned_faculty_or_admin"   ON public.student_enrollments;
DROP POLICY IF EXISTS "enrollments_insert_admin"                              ON public.student_enrollments;
DROP POLICY IF EXISTS "enrollments_update_admin"                              ON public.student_enrollments;
DROP POLICY IF EXISTS "enrollments_delete_admin"                              ON public.student_enrollments;

-- 1. SELECT: Students see only their own enrollment; Faculty see enrollments ONLY for classes they teach; Admin sees all
CREATE POLICY "enrollments_select_own_or_assigned_faculty_or_admin"
    ON public.student_enrollments FOR SELECT
    TO authenticated
    USING (
        student_id = auth.uid()
        OR public.get_my_role() = 'admin'
        OR (
            public.get_my_role() = 'faculty'
            AND EXISTS (
                SELECT 1
                FROM public.faculty_assignments fa
                JOIN public.subjects s ON s.id = fa.subject_id
                WHERE fa.faculty_id = auth.uid()
                  AND s.class_id = student_enrollments.class_id
            )
        )
    );

-- 2. INSERT: Admin only
CREATE POLICY "enrollments_insert_admin"
    ON public.student_enrollments FOR INSERT
    TO authenticated
    WITH CHECK (public.get_my_role() = 'admin');

-- 3. UPDATE: Admin only
CREATE POLICY "enrollments_update_admin"
    ON public.student_enrollments FOR UPDATE
    TO authenticated
    USING  (public.get_my_role() = 'admin')
    WITH CHECK (public.get_my_role() = 'admin');

-- 4. DELETE: Admin only
CREATE POLICY "enrollments_delete_admin"
    ON public.student_enrollments FOR DELETE
    TO authenticated
    USING (public.get_my_role() = 'admin');

-- Verify
SELECT tablename, rowsecurity FROM pg_tables
WHERE schemaname = 'public' AND tablename = 'student_enrollments';
