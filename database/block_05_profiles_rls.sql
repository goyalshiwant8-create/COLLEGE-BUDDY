-- ============================================================
-- College Buddy SMS — Block 5: profiles RLS Policies
-- Uses get_my_role() — zero recursion risk.
-- Strictly protects student privacy and enforces faculty assignment scope.
-- ============================================================

-- DROP old policies if they exist from previous configurations
DROP POLICY IF EXISTS "Admin full access on profiles"                      ON public.profiles;
DROP POLICY IF EXISTS "Users read own profile"                             ON public.profiles;
DROP POLICY IF EXISTS "profiles_select_own"                                ON public.profiles;
DROP POLICY IF EXISTS "profiles_select_own_or_admin"                       ON public.profiles;
DROP POLICY IF EXISTS "profiles_select_faculty_for_students"               ON public.profiles;
DROP POLICY IF EXISTS "profiles_select_students_for_assigned_faculty"      ON public.profiles;
DROP POLICY IF EXISTS "profiles_insert_blocked"                            ON public.profiles;
DROP POLICY IF EXISTS "profiles_update_own_non_role"                       ON public.profiles;
DROP POLICY IF EXISTS "profiles_update_admin"                              ON public.profiles;
DROP POLICY IF EXISTS "profiles_delete_admin"                              ON public.profiles;

-- 1. SELECT: Users see their own profile, OR Admin sees all
CREATE POLICY "profiles_select_own_or_admin"
    ON public.profiles FOR SELECT
    TO authenticated
    USING (
        id = auth.uid()
        OR public.get_my_role() = 'admin'
    );

-- 2. SELECT: Students can view the public profiles of faculty teaching their enrolled classes
CREATE POLICY "profiles_select_faculty_for_students"
    ON public.profiles FOR SELECT
    TO authenticated
    USING (
        public.get_my_role() = 'student'
        AND role = 'faculty'
        AND EXISTS (
            SELECT 1
            FROM public.student_enrollments se
            JOIN public.subjects s ON s.class_id = se.class_id
            JOIN public.faculty_assignments fa ON fa.subject_id = s.id
            WHERE se.student_id = auth.uid()
              AND fa.faculty_id = profiles.id
        )
    );

-- 3. SELECT: Faculty can view student profiles ONLY for students enrolled in classes they teach
--    Protects private student data from unauthorized faculty / staff outside their class
CREATE POLICY "profiles_select_students_for_assigned_faculty"
    ON public.profiles FOR SELECT
    TO authenticated
    USING (
        public.get_my_role() = 'faculty'
        AND role = 'student'
        AND EXISTS (
            SELECT 1
            FROM public.faculty_assignments fa
            JOIN public.subjects s ON s.id = fa.subject_id
            JOIN public.student_enrollments se ON se.class_id = s.class_id
            WHERE fa.faculty_id = auth.uid()
              AND se.student_id = profiles.id
        )
    );

-- 4. INSERT: Blocked for direct API calls — only the SECURITY DEFINER trigger on auth.users can insert
CREATE POLICY "profiles_insert_blocked"
    ON public.profiles FOR INSERT
    TO authenticated
    WITH CHECK (false);

-- 5. UPDATE: Non-admin users can update non-role fields of their own profile
CREATE POLICY "profiles_update_own_non_role"
    ON public.profiles FOR UPDATE
    TO authenticated
    USING (id = auth.uid() AND public.get_my_role() != 'admin')
    WITH CHECK (
        id = auth.uid()
        AND role = (SELECT p.role FROM public.profiles p WHERE p.id = auth.uid())
    );

-- 6. UPDATE: Admin can update any profile including role promotions
CREATE POLICY "profiles_update_admin"
    ON public.profiles FOR UPDATE
    TO authenticated
    USING  (public.get_my_role() = 'admin')
    WITH CHECK (public.get_my_role() = 'admin');

-- 7. DELETE: Admin only
CREATE POLICY "profiles_delete_admin"
    ON public.profiles FOR DELETE
    TO authenticated
    USING (public.get_my_role() = 'admin');

-- Verify policies
SELECT policyname, cmd, roles
FROM pg_policies
WHERE schemaname = 'public' AND tablename = 'profiles'
ORDER BY policyname;
