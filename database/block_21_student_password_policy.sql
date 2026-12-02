-- ============================================================
-- College Buddy SMS — Block 21: Server-Side Password Policy
-- Restricts students from resetting or updating their passwords
-- via self-service client APIs (supabase.auth.updateUser), while
-- preserving Admin and Service Role ability to update/reset passwords.
-- ============================================================

CREATE OR REPLACE FUNCTION public.prevent_student_password_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_role public.user_role;
BEGIN
    -- Check if encrypted_password is being modified
    IF (NEW.encrypted_password IS DISTINCT FROM OLD.encrypted_password) THEN
        SELECT role INTO v_role FROM public.profiles WHERE id = NEW.id;
        
        -- If user is a student and the session belongs to that student (self-service request)
        IF (v_role = 'student'::public.user_role AND auth.uid() = NEW.id) THEN
            RAISE EXCEPTION 'Access Denied: Student self-service password updates are disabled. Only administrators can reset student credentials.';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_prevent_student_password_change ON auth.users;

CREATE TRIGGER tr_prevent_student_password_change
    BEFORE UPDATE OF encrypted_password ON auth.users
    FOR EACH ROW
    EXECUTE FUNCTION public.prevent_student_password_change();
