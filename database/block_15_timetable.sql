-- ============================================================
-- College Buddy SMS — Block 15: timetable_slots Table + RLS Policies
-- Academic Timetable & Class Schedule.
-- Conflict prevention on (class_id, day_of_week, slot_index) and (faculty_id, day_of_week, slot_index).
-- Students have STRICT READ-ONLY access to their enrolled class timetable.
-- Faculty can manage their assigned timetable slots.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.timetable_slots (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    class_id     UUID NOT NULL REFERENCES public.classes(id)  ON DELETE CASCADE,
    subject_id   UUID NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
    faculty_id   UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    day_of_week  TEXT NOT NULL
                     CHECK (day_of_week IN ('Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday')),
    slot_index   SMALLINT NOT NULL CHECK (slot_index BETWEEN 1 AND 10),
    start_time   TIME NOT NULL,
    end_time     TIME NOT NULL,
    room_number  TEXT,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(class_id, day_of_week, slot_index),
    UNIQUE(faculty_id, day_of_week, slot_index),
    CONSTRAINT check_time_sequence CHECK (start_time < end_time)
);

CREATE INDEX IF NOT EXISTS idx_timetable_class_id   ON public.timetable_slots(class_id);
CREATE INDEX IF NOT EXISTS idx_timetable_subject_id ON public.timetable_slots(subject_id);
CREATE INDEX IF NOT EXISTS idx_timetable_faculty_id ON public.timetable_slots(faculty_id);
CREATE INDEX IF NOT EXISTS idx_timetable_day        ON public.timetable_slots(day_of_week);

CREATE OR REPLACE TRIGGER timetable_updated_at
    BEFORE UPDATE ON public.timetable_slots
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.timetable_slots ENABLE ROW LEVEL SECURITY;

-- DROP old policies if existing
DROP POLICY IF EXISTS "timetable_select_student_enrolled"                     ON public.timetable_slots;
DROP POLICY IF EXISTS "timetable_select_faculty_assigned"                     ON public.timetable_slots;
DROP POLICY IF EXISTS "timetable_select_admin"                                ON public.timetable_slots;
DROP POLICY IF EXISTS "timetable_manage_faculty_assigned"                     ON public.timetable_slots;
DROP POLICY IF EXISTS "timetable_admin_all"                                   ON public.timetable_slots;

-- 1. SELECT: Students can view the timetable for classes they are enrolled in (READ-ONLY)
CREATE POLICY "timetable_select_student_enrolled"
    ON public.timetable_slots FOR SELECT
    TO authenticated
    USING (
        public.get_my_role() = 'student'
        AND EXISTS (
            SELECT 1 FROM public.student_enrollments se
            WHERE se.student_id = auth.uid()
              AND se.class_id = timetable_slots.class_id
        )
    );

-- 2. SELECT: Faculty can view timetable slots for classes they teach
CREATE POLICY "timetable_select_faculty_assigned"
    ON public.timetable_slots FOR SELECT
    TO authenticated
    USING (
        public.get_my_role() = 'faculty'
        AND (
            faculty_id = auth.uid()
            OR EXISTS (
                SELECT 1 FROM public.faculty_assignments fa
                JOIN public.subjects s ON s.id = fa.subject_id
                WHERE fa.faculty_id = auth.uid()
                  AND s.class_id = timetable_slots.class_id
            )
        )
    );

-- 3. SELECT: Admin can view all timetable slots
CREATE POLICY "timetable_select_admin"
    ON public.timetable_slots FOR SELECT
    TO authenticated
    USING (public.get_my_role() = 'admin');

-- 4. INSERT/UPDATE: Faculty can manage slots for their assigned subjects
CREATE POLICY "timetable_manage_faculty_assigned"
    ON public.timetable_slots FOR ALL
    TO authenticated
    USING (
        public.get_my_role() = 'faculty'
        AND faculty_id = auth.uid()
        AND EXISTS (
            SELECT 1 FROM public.faculty_assignments fa
            WHERE fa.faculty_id = auth.uid()
              AND fa.subject_id = timetable_slots.subject_id
        )
    )
    WITH CHECK (
        public.get_my_role() = 'faculty'
        AND faculty_id = auth.uid()
        AND EXISTS (
            SELECT 1 FROM public.faculty_assignments fa
            WHERE fa.faculty_id = auth.uid()
              AND fa.subject_id = timetable_slots.subject_id
        )
    );

-- 5. ALL: Admin full management
CREATE POLICY "timetable_admin_all"
    ON public.timetable_slots FOR ALL
    TO authenticated
    USING (public.get_my_role() = 'admin')
    WITH CHECK (public.get_my_role() = 'admin');

-- Verify
SELECT tablename, rowsecurity FROM pg_tables
WHERE schemaname = 'public' AND tablename = 'timetable_slots';
