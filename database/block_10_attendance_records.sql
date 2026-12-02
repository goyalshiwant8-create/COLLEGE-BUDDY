-- ============================================================
-- College Buddy SMS — Block 10: attendance_records Table + RLS Policies
-- Students can ONLY view their own attendance (Read-Only).
-- Faculty can ONLY view and mark attendance for their assigned subjects.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.attendance_records (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id  UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    subject_id  UUID NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
    marked_by   UUID          REFERENCES public.profiles(id) ON DELETE SET NULL,
    date        DATE NOT NULL,
    status      TEXT NOT NULL DEFAULT 'present'
                    CHECK (status IN ('present', 'absent', 'late')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(student_id, subject_id, date)
);

CREATE INDEX IF NOT EXISTS idx_attendance_student_id ON public.attendance_records(student_id);
CREATE INDEX IF NOT EXISTS idx_attendance_subject_id ON public.attendance_records(subject_id);
CREATE INDEX IF NOT EXISTS idx_attendance_date       ON public.attendance_records(date);

CREATE OR REPLACE TRIGGER attendance_updated_at
    BEFORE UPDATE ON public.attendance_records
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.attendance_records ENABLE ROW LEVEL SECURITY;

-- DROP old policies if existing
DROP POLICY IF EXISTS "attendance_select_own_or_staff"                        ON public.attendance_records;
DROP POLICY IF EXISTS "attendance_select_own_or_assigned_faculty_or_admin"   ON public.attendance_records;
DROP POLICY IF EXISTS "attendance_insert_admin"                              ON public.attendance_records;
DROP POLICY IF EXISTS "attendance_insert_faculty_assigned"                   ON public.attendance_records;
DROP POLICY IF EXISTS "attendance_update_admin"                              ON public.attendance_records;
DROP POLICY IF EXISTS "attendance_update_faculty_assigned"                   ON public.attendance_records;
DROP POLICY IF EXISTS "attendance_delete_admin"                              ON public.attendance_records;

-- 1. SELECT: Students see ONLY their own records; Faculty see ONLY their assigned subjects; Admin sees all
CREATE POLICY "attendance_select_own_or_assigned_faculty_or_admin"
    ON public.attendance_records FOR SELECT
    TO authenticated
    USING (
        student_id = auth.uid()
        OR public.get_my_role() = 'admin'
        OR (
            public.get_my_role() = 'faculty'
            AND EXISTS (
                SELECT 1 FROM public.faculty_assignments fa
                WHERE fa.faculty_id = auth.uid()
                  AND fa.subject_id = attendance_records.subject_id
            )
        )
    );

-- 2. INSERT: Admin always allowed
CREATE POLICY "attendance_insert_admin"
    ON public.attendance_records FOR INSERT
    TO authenticated
    WITH CHECK (public.get_my_role() = 'admin');

-- 3. INSERT: Faculty only for their assigned subjects
CREATE POLICY "attendance_insert_faculty_assigned"
    ON public.attendance_records FOR INSERT
    TO authenticated
    WITH CHECK (
        public.get_my_role() = 'faculty'
        AND marked_by = auth.uid()
        AND EXISTS (
            SELECT 1 FROM public.faculty_assignments fa
            WHERE fa.faculty_id = auth.uid()
              AND fa.subject_id = attendance_records.subject_id
        )
    );

-- 4. UPDATE: Admin always allowed
CREATE POLICY "attendance_update_admin"
    ON public.attendance_records FOR UPDATE
    TO authenticated
    USING  (public.get_my_role() = 'admin')
    WITH CHECK (public.get_my_role() = 'admin');

-- 5. UPDATE: Faculty only for their assigned subjects
CREATE POLICY "attendance_update_faculty_assigned"
    ON public.attendance_records FOR UPDATE
    TO authenticated
    USING (
        public.get_my_role() = 'faculty'
        AND EXISTS (
            SELECT 1 FROM public.faculty_assignments fa
            WHERE fa.faculty_id = auth.uid()
              AND fa.subject_id = attendance_records.subject_id
        )
    )
    WITH CHECK (
        public.get_my_role() = 'faculty'
        AND EXISTS (
            SELECT 1 FROM public.faculty_assignments fa
            WHERE fa.faculty_id = auth.uid()
              AND fa.subject_id = attendance_records.subject_id
        )
    );

-- 6. DELETE: Admin only
CREATE POLICY "attendance_delete_admin"
    ON public.attendance_records FOR DELETE
    TO authenticated
    USING (public.get_my_role() = 'admin');

-- Verify
SELECT tablename, rowsecurity FROM pg_tables
WHERE schemaname = 'public' AND tablename = 'attendance_records';
