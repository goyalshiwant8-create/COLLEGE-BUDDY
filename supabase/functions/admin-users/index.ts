// ============================================================
// Supabase Edge Function: admin-users
// College Buddy Administrator Management - Student Account Creation
//
// Hardened Security & Consistency Features:
// 1. Strict Caller Authentication: Validates JWT Bearer token.
// 2. Strict Role Verification: Enforces public.profiles.role = 'admin'.
// 3. Simple Robust Email Validation: /^[^\s@]+@[^\s@]+\.[^\s@]+$/
// 4. Pre-creation ERP ID Check: Uses public.profiles.erp_id UNIQUE constraint check
//    before provisioning the Auth user to prevent orphaned Auth accounts.
// 5. Atomic Rollback: If public.profiles upsert or required enrollment fails,
//    safely deletes the newly created Supabase Auth user. If rollback itself encounters
//    an error (either profile deletion or Auth user deletion), both errors are explicitly
//    checked, recorded, and reported without silently ignoring any failure.
// 6. Validated student_enrollments schema: Confirmed presence of enrolled_at (TIMESTAMPTZ DEFAULT now())
//    and UNIQUE(student_id, class_id).
// 7. Non-silent Error Reporting: Detailed errors bubble up cleanly if enrollment fails.
// 8. Zero credential leaks: Never exposes service-role keys or password hashes.
// ============================================================

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.8";

const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS"
};

function jsonResponse(data: unknown, status = 200): Response {
    return new Response(JSON.stringify(data), {
        status,
        headers: {
            ...corsHeaders,
            "Content-Type": "application/json"
        }
    });
}

function errorResponse(message: string, status = 400): Response {
    return jsonResponse({ error: message, success: false }, status);
}

// Clean and reliable email validation regex
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

Deno.serve(async (req: Request) => {
    // 1. Handle CORS Preflight
    if (req.method === "OPTIONS") {
        return new Response("ok", { headers: corsHeaders });
    }

    if (req.method !== "POST") {
        return errorResponse("Method not allowed. Expected POST request.", 405);
    }

    try {
        const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
        const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";

        if (!supabaseUrl || !supabaseServiceKey) {
            return errorResponse("Supabase service configuration is missing.", 500);
        }

        // Initialize Supabase Admin Client using Service Role Key (Server-only)
        const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey, {
            auth: { persistSession: false }
        });

        // 2. Authenticate the Calling Admin via JWT Bearer Token
        const authHeader = req.headers.get("authorization") || "";
        const token = authHeader.replace(/^Bearer\s+/i, "").trim();

        if (!token) {
            return errorResponse("Missing Authorization Bearer token.", 401);
        }

        const { data: authData, error: authError } = await supabaseAdmin.auth.getUser(token);
        if (authError || !authData?.user) {
            return errorResponse("Invalid or expired authentication session.", 401);
        }

        const callerUser = authData.user;

        // 3. Strict Admin Role Verification in public.profiles
        const { data: callerProfile, error: profileErr } = await supabaseAdmin
            .from("profiles")
            .select("id, role, full_name")
            .eq("id", callerUser.id)
            .single();

        if (profileErr || !callerProfile || callerProfile.role !== "admin") {
            return errorResponse("Access denied: Only administrators can create student accounts.", 403);
        }

        // 4. Parse & Validate Payload
        let body: Record<string, unknown> = {};
        try {
            body = await req.json();
        } catch (_) {
            return errorResponse("Invalid JSON payload.", 400);
        }

        const action = typeof body.action === "string" ? body.action.trim().toLowerCase() : "";
        if (action !== "create_student") {
            return errorResponse("Unrecognized action. Supported action: 'create_student'.", 400);
        }

        const fullName = typeof body.full_name === "string" ? body.full_name.trim() : "";
        const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
        const password = typeof body.password === "string" ? body.password : "";
        const erpId = typeof body.erp_id === "string" ? body.erp_id.trim() : "";
        const classId = typeof body.class_id === "string" ? body.class_id.trim() : "";

        if (!fullName) {
            return errorResponse("Student full name ('full_name') is required.", 400);
        }

        if (!email || !EMAIL_REGEX.test(email)) {
            return errorResponse("A valid student email address ('email') is required.", 400);
        }

        if (!password || password.length < 6) {
            return errorResponse("Password ('password') must be at least 6 characters.", 400);
        }

        if (!erpId) {
            return errorResponse("Student ERP ID / Roll Number ('erp_id') is required.", 400);
        }

        // 5. Pre-check for duplicate ERP ID in public.profiles to fail fast before creating Auth user
        const { data: existingErpUser, error: erpQueryErr } = await supabaseAdmin
            .from("profiles")
            .select("id, full_name, email")
            .eq("erp_id", erpId)
            .maybeSingle();

        if (erpQueryErr) {
            console.error("Database error while checking duplicate ERP ID:", erpQueryErr);
            return errorResponse(`Database error while verifying ERP ID: ${erpQueryErr.message}`, 500);
        }

        if (existingErpUser) {
            return errorResponse(`ERP ID '${erpId}' is already registered to ${existingErpUser.full_name || existingErpUser.email}.`, 409);
        }

        // Optional pre-check: If class_id was supplied, verify that the class actually exists
        if (classId) {
            const { data: classRow, error: classQueryErr } = await supabaseAdmin
                .from("classes")
                .select("id, name")
                .eq("id", classId)
                .maybeSingle();

            if (classQueryErr || !classRow) {
                return errorResponse(`Selected class (ID: ${classId}) does not exist.`, 404);
            }
        }

        // Helper function: Safely roll back newly created user and accurately report both cleanup failures
        async function rollbackCreatedUser(userId: string, contextError: string): Promise<string> {
            const rollbackFailures: string[] = [];

            // 1. Delete from public.profiles and check returned error
            try {
                const { error: pDelErr } = await supabaseAdmin.from("profiles").delete().eq("id", userId);
                if (pDelErr) {
                    console.error(`Rollback error deleting profiles record for ${userId}:`, pDelErr);
                    rollbackFailures.push(`Profile cleanup failed: ${pDelErr.message}`);
                }
            } catch (pCatch) {
                const pCatchMsg = pCatch instanceof Error ? pCatch.message : String(pCatch);
                console.error(`Rollback exception deleting profiles record for ${userId}:`, pCatchMsg);
                rollbackFailures.push(`Profile cleanup exception: ${pCatchMsg}`);
            }

            // 2. Delete from Supabase Auth and check returned error
            try {
                const { error: delAuthErr } = await supabaseAdmin.auth.admin.deleteUser(userId);
                if (delAuthErr) {
                    console.error(`Rollback error deleting Auth user ${userId}:`, delAuthErr);
                    rollbackFailures.push(`Auth user deletion failed: ${delAuthErr.message}`);
                }
            } catch (delCatch) {
                const catchMsg = delCatch instanceof Error ? delCatch.message : String(delCatch);
                console.error(`Rollback exception deleting Auth user ${userId}:`, catchMsg);
                rollbackFailures.push(`Auth user deletion exception: ${catchMsg}`);
            }

            if (rollbackFailures.length > 0) {
                return `${contextError} (Rollback Warning: ${rollbackFailures.join("; ")})`;
            }

            return contextError;
        }

        // 6. Create Student in Supabase Auth via Admin API
        const { data: createdAuth, error: createAuthErr } = await supabaseAdmin.auth.admin.createUser({
            email,
            password,
            email_confirm: true,
            user_metadata: {
                full_name: fullName,
                erp_id: erpId,
                role: "student"
            }
        });

        if (createAuthErr || !createdAuth?.user) {
            console.error("Supabase Admin createUser failure:", createAuthErr);
            return errorResponse(createAuthErr?.message || "Failed to create student authentication account.", 400);
        }

        const newStudentId = createdAuth.user.id;

        // 7. Upsert Profile into public.profiles
        // Works in tandem with existing on_auth_user_created trigger on public.profiles
        const { data: studentProfile, error: profileUpsertErr } = await supabaseAdmin
            .from("profiles")
            .upsert({
                id: newStudentId,
                email: email,
                full_name: fullName,
                erp_id: erpId,
                role: "student",
                updated_at: new Date().toISOString()
            }, { onConflict: "id" })
            .select("id, email, full_name, erp_id, role, created_at")
            .single();

        if (profileUpsertErr) {
            console.error("Profile upsert failure, initiating atomic rollback:", profileUpsertErr);
            const detailedMsg = await rollbackCreatedUser(
                newStudentId,
                `Failed to configure student profile: ${profileUpsertErr.message}`
            );
            return errorResponse(detailedMsg, 500);
        }

        // 8. Enroll Student into Target Class (if class_id provided)
        let enrollmentDetails = null;
        if (classId) {
            const { data: enrollment, error: enrollErr } = await supabaseAdmin
                .from("student_enrollments")
                .upsert({
                    student_id: newStudentId,
                    class_id: classId,
                    roll_number: erpId
                }, { onConflict: "student_id,class_id" })
                .select("id, class_id, roll_number, enrolled_at")
                .single();

            if (enrollErr) {
                console.error("Enrollment failure, initiating rollback:", enrollErr);
                const detailedMsg = await rollbackCreatedUser(
                    newStudentId,
                    `Account created, but failed to enroll student into class: ${enrollErr.message}`
                );
                return errorResponse(detailedMsg, 500);
            }

            enrollmentDetails = enrollment;
        }

        // 9. Return Clean Response (No hashes, tokens, or service-role keys exposed)
        return jsonResponse({
            success: true,
            message: `Student account for ${fullName} (${email}) created successfully!`,
            student: {
                id: studentProfile.id,
                full_name: studentProfile.full_name,
                email: studentProfile.email,
                erp_id: studentProfile.erp_id,
                role: studentProfile.role,
                created_at: studentProfile.created_at,
                enrollment: enrollmentDetails
            }
        }, 201);

    } catch (err: unknown) {
        console.error("Unhandled error in admin-users Edge Function:", err);
        const errMsg = err instanceof Error ? err.message : String(err);
        return errorResponse(`Internal Server Error: ${errMsg}`, 500);
    }
});
