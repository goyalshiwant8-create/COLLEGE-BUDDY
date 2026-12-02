-- ============================================================
-- College Buddy SMS — Block 16: Supabase Storage Bucket & RLS Policies
-- Secure private bucket for faculty-uploaded PDFs, course notes, and syllabi.
-- Bucket: 'course-materials' (private, authenticated access only).
-- Storage path structure: 'materials/{subject_id}/{filename}'
-- Students: READ/DOWNLOAD ONLY for enrolled class subjects. NEVER upload.
-- Faculty: UPLOAD & MANAGE ONLY for assigned subjects.
-- ============================================================

-- 1. Create the private 'course-materials' bucket if it doesn't already exist
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'course-materials',
    'course-materials',
    false, -- Private bucket
    26214400, -- 25 MB max file size limit
    ARRAY['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'image/png', 'image/jpeg']
)
ON CONFLICT (id) DO UPDATE
SET
    public = false,
    file_size_limit = 26214400;

-- 2. DROP existing storage policies on course-materials
DROP POLICY IF EXISTS "storage_materials_select_enrolled_or_staff"   ON storage.objects;
DROP POLICY IF EXISTS "storage_materials_insert_faculty_assigned"   ON storage.objects;
DROP POLICY IF EXISTS "storage_materials_update_faculty_assigned"   ON storage.objects;
DROP POLICY IF EXISTS "storage_materials_delete_faculty_or_admin"   ON storage.objects;

-- 3. SELECT: Enrolled students, assigned faculty, and admins can download materials
CREATE POLICY "storage_materials_select_enrolled_or_staff"
    ON storage.objects FOR SELECT
    TO authenticated
    USING (
        bucket_id = 'course-materials'
        AND (
            public.get_my_role() = 'admin'
            OR (
                public.get_my_role() = 'faculty'
                AND EXISTS (
                    SELECT 1 FROM public.faculty_assignments fa
                    WHERE fa.faculty_id = auth.uid()
                      AND fa.subject_id::text = (storage.foldername(name))[2]
                )
            )
            OR (
                public.get_my_role() = 'student'
                AND EXISTS (
                    SELECT 1
                    FROM public.student_enrollments se
                    JOIN public.subjects s ON s.class_id = se.class_id
                    WHERE se.student_id = auth.uid()
                      AND s.id::text = (storage.foldername(name))[2]
                )
            )
        )
    );

-- 4. INSERT: Faculty can upload materials ONLY for their assigned subjects
--    Students have NO storage upload permissions
CREATE POLICY "storage_materials_insert_faculty_assigned"
    ON storage.objects FOR INSERT
    TO authenticated
    WITH CHECK (
        bucket_id = 'course-materials'
        AND public.get_my_role() = 'faculty'
        AND EXISTS (
            SELECT 1 FROM public.faculty_assignments fa
            WHERE fa.faculty_id = auth.uid()
              AND fa.subject_id::text = (storage.foldername(name))[2]
        )
    );

-- 5. UPDATE: Faculty can update materials for their assigned subjects
CREATE POLICY "storage_materials_update_faculty_assigned"
    ON storage.objects FOR UPDATE
    TO authenticated
    USING (
        bucket_id = 'course-materials'
        AND public.get_my_role() = 'faculty'
        AND EXISTS (
            SELECT 1 FROM public.faculty_assignments fa
            WHERE fa.faculty_id = auth.uid()
              AND fa.subject_id::text = (storage.foldername(name))[2]
        )
    );

-- 6. DELETE: Faculty can delete their assigned materials; Admin can delete any
CREATE POLICY "storage_materials_delete_faculty_or_admin"
    ON storage.objects FOR DELETE
    TO authenticated
    USING (
        bucket_id = 'course-materials'
        AND (
            public.get_my_role() = 'admin'
            OR (
                public.get_my_role() = 'faculty'
                AND EXISTS (
                    SELECT 1 FROM public.faculty_assignments fa
                    WHERE fa.faculty_id = auth.uid()
                      AND fa.subject_id::text = (storage.foldername(name))[2]
                )
            )
        )
    );

-- Verify bucket
SELECT id, name, public, file_size_limit
FROM storage.buckets
WHERE id = 'course-materials';
