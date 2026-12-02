// ============================================================
// Supabase Edge Function: google-drive
// College Buddy Academic File Management & Google OAuth
//
// Features & Schema Compatibility:
// 1. Secure OAuth state management via google_drive_oauth_states (random state & one-time deletion).
// 2. Uses GOOGLE_REDIRECT_URI secret for Google OAuth authorization & token exchange.
// 3. Persists tokens in existing singleton table: google_drive_tokens (id INTEGER CHECK id = 1).
// 4. Returns callback redirects to the actual College Buddy admin page (ADMIN_URL / SITE_URL).
// 5. Enforces strict role access control: unknown roles are completely denied.
// 6. Faculty-only PDF upload to configured Google Drive folder with subject assignment check.
// 7. Enrolled-student private file download/stream.
// ============================================================

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.8";

// Standard CORS headers for Supabase Edge Runtime
const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS"
};

// Response Helpers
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

// Return proper HTML response with explicit Content-Type header
function htmlResponse(html: string, status = 200): Response {
    return new Response(html, {
        status,
        headers: {
            ...corsHeaders,
            "Content-Type": "text/html; charset=utf-8"
        }
    });
}

// Render a sleek, professional Google Drive OAuth Connection Success Page
function renderOAuthSuccessHtml(adminUrl: string): string {
    return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Google Drive Connected — BVIMR College Buddy</title>
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Outfit:wght@500;600;700;800&display=swap" rel="stylesheet">
    <style>
        :root {
            --bg-base: #060813;
            --card-bg: rgba(13, 17, 34, 0.82);
            --card-border: rgba(99, 102, 241, 0.22);
            --text-main: #f8fafc;
            --text-muted: #94a3b8;
            --accent-cyan: #06b6d4;
            --accent-indigo: #6366f1;
            --accent-emerald: #10b981;
            --glow-emerald: rgba(16, 185, 129, 0.35);
        }

        * {
            box-sizing: border-box;
            margin: 0;
            padding: 0;
        }

        body {
            font-family: 'Plus Jakarta Sans', system-ui, -apple-system, sans-serif;
            background-color: var(--bg-base);
            background-image: 
                radial-gradient(ellipse 80% 60% at 50% -20%, rgba(99, 102, 241, 0.28), transparent),
                radial-gradient(ellipse 60% 40% at 80% 80%, rgba(6, 182, 212, 0.18), transparent),
                radial-gradient(ellipse 50% 50% at 20% 90%, rgba(16, 185, 129, 0.15), transparent);
            color: var(--text-main);
            min-height: 100vh;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 24px;
            overflow-x: hidden;
        }

        .auth-card {
            width: 100%;
            max-width: 520px;
            background: var(--card-bg);
            border: 1px solid var(--card-border);
            border-radius: 24px;
            padding: 44px 36px;
            backdrop-filter: blur(24px);
            -webkit-backdrop-filter: blur(24px);
            box-shadow: 
                0 25px 60px -15px rgba(0, 0, 0, 0.7),
                0 0 50px -10px var(--glow-emerald);
            text-align: center;
            position: relative;
            animation: fadeInScale 0.6s cubic-bezier(0.16, 1, 0.3, 1) forwards;
        }

        @keyframes fadeInScale {
            0% {
                opacity: 0;
                transform: scale(0.94) translateY(12px);
            }
            100% {
                opacity: 1;
                transform: scale(1) translateY(0);
            }
        }

        .brand-badge {
            display: inline-flex;
            align-items: center;
            gap: 8px;
            padding: 6px 16px;
            background: rgba(99, 102, 241, 0.12);
            border: 1px solid rgba(99, 102, 241, 0.3);
            border-radius: 9999px;
            margin-bottom: 28px;
            font-size: 0.82rem;
            font-weight: 600;
            letter-spacing: 0.08em;
            text-transform: uppercase;
            color: #c7d2fe;
        }

        .brand-badge .dot {
            width: 7px;
            height: 7px;
            border-radius: 50%;
            background: var(--accent-emerald);
            box-shadow: 0 0 10px var(--accent-emerald);
        }

        .status-icon-wrap {
            position: relative;
            width: 92px;
            height: 92px;
            margin: 0 auto 28px;
            display: flex;
            align-items: center;
            justify-content: center;
        }

        .pulse-ring {
            position: absolute;
            inset: -6px;
            border-radius: 50%;
            border: 2px solid var(--accent-emerald);
            opacity: 0.4;
            animation: pulseWave 2.4s infinite cubic-bezier(0.4, 0, 0.6, 1);
        }

        @keyframes pulseWave {
            0% {
                transform: scale(0.92);
                opacity: 0.6;
            }
            50% {
                transform: scale(1.15);
                opacity: 0.15;
            }
            100% {
                transform: scale(0.92);
                opacity: 0.6;
            }
        }

        .icon-circle {
            width: 100%;
            height: 100%;
            border-radius: 50%;
            background: linear-gradient(135deg, rgba(16, 185, 129, 0.22) 0%, rgba(6, 182, 212, 0.18) 100%);
            border: 1.5px solid rgba(16, 185, 129, 0.45);
            display: flex;
            align-items: center;
            justify-content: center;
            box-shadow: 0 0 32px var(--glow-emerald);
        }

        .icon-circle svg {
            width: 44px;
            height: 44px;
            stroke: var(--accent-emerald);
            filter: drop-shadow(0 2px 8px var(--glow-emerald));
        }

        h1 {
            font-family: 'Outfit', sans-serif;
            font-size: 1.85rem;
            font-weight: 700;
            color: #ffffff;
            margin-bottom: 12px;
            line-height: 1.25;
            letter-spacing: -0.02em;
        }

        .subtitle {
            font-size: 0.98rem;
            color: var(--text-muted);
            line-height: 1.6;
            margin-bottom: 24px;
        }

        .notice-box {
            background: rgba(16, 185, 129, 0.08);
            border: 1px solid rgba(16, 185, 129, 0.24);
            border-radius: 14px;
            padding: 14px 18px;
            margin-bottom: 32px;
            font-size: 0.92rem;
            font-weight: 600;
            color: #34d399;
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 10px;
        }

        .notice-box svg {
            width: 20px;
            height: 20px;
            flex-shrink: 0;
            stroke: #34d399;
        }

        .button-group {
            display: flex;
            flex-direction: column;
            gap: 12px;
        }

        .btn-primary {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 10px;
            width: 100%;
            padding: 14px 24px;
            border-radius: 14px;
            font-size: 0.98rem;
            font-weight: 700;
            text-decoration: none;
            color: #ffffff;
            background: linear-gradient(135deg, #4f46e5 0%, #06b6d4 100%);
            border: 1px solid rgba(255, 255, 255, 0.15);
            box-shadow: 0 10px 25px -5px rgba(79, 70, 229, 0.45);
            transition: all 0.25s ease;
            cursor: pointer;
        }

        .btn-primary:hover {
            transform: translateY(-2px);
            box-shadow: 0 14px 30px -5px rgba(79, 70, 229, 0.65);
            filter: brightness(1.1);
        }

        .btn-secondary {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            width: 100%;
            padding: 12px 20px;
            border-radius: 12px;
            font-size: 0.9rem;
            font-weight: 600;
            color: #cbd5e1;
            background: rgba(255, 255, 255, 0.05);
            border: 1px solid rgba(255, 255, 255, 0.1);
            text-decoration: none;
            transition: all 0.2s ease;
            cursor: pointer;
        }

        .btn-secondary:hover {
            background: rgba(255, 255, 255, 0.1);
            color: #ffffff;
        }

        .footer-note {
            margin-top: 24px;
            font-size: 0.8rem;
            color: #64748b;
        }
    </style>
</head>
<body>
    <div class="auth-card">
        <div class="brand-badge">
            <span class="dot"></span>
            BVIMR &bull; COLLEGE BUDDY
        </div>

        <div class="status-icon-wrap">
            <div class="pulse-ring"></div>
            <div class="icon-circle">
                <svg viewBox="0 0 24 24" fill="none" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M20 6L9 17l-5-5"/>
                </svg>
            </div>
        </div>

        <h1>Google Drive Connected Successfully</h1>
        <p class="subtitle">
            Your Google Drive account has been securely linked for academic note uploads, syllabus materials, and student file access.
        </p>

        <div class="notice-box">
            <svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
            </svg>
            <span>You can safely close this tab and return to the Admin Portal.</span>
        </div>

        <div class="button-group">
            <a href="${adminUrl}" class="btn-primary" id="returnBtn">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>
                    <polyline points="9 22 9 12 15 12 15 22"/>
                </svg>
                Return to Admin Portal
            </a>
            <button class="btn-secondary" onclick="window.close()">Close Window</button>
        </div>

        <div class="footer-note" id="redirectCountdown">
            Redirecting to Admin Portal in <span id="countdown">4</span>s...
        </div>
    </div>

    <script>
        // Automatic gentle redirect fallback
        let secondsLeft = 4;
        const targetUrl = ${JSON.stringify(adminUrl)};
        const countdownEl = document.getElementById("countdown");
        const redirectInterval = setInterval(() => {
            secondsLeft -= 1;
            if (countdownEl) countdownEl.textContent = secondsLeft;
            if (secondsLeft <= 0) {
                clearInterval(redirectInterval);
                try {
                    // Try to notify or redirect opener if popup/tab was opened via window.open
                    if (window.opener && !window.opener.closed) {
                        try {
                            window.opener.location.href = targetUrl;
                            window.close();
                            return;
                        } catch (_) {
                            // Cross-origin opener restriction: fallback to current window redirect
                        }
                    }
                } catch (_) {
                    // Opener inaccessible
                }
                // When window.opener is unavailable or blocked, directly navigate the current tab
                window.location.href = targetUrl;
            }
        }, 1000);
    </script>
</body>
</html>`;
}

// Render clean HTML error page if OAuth encounters an issue
function renderOAuthErrorHtml(errorMessage: string, adminUrl: string): string {
    return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Google Drive Connection Error — BVIMR College Buddy</title>
    <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700&family=Outfit:wght@600;700&display=swap" rel="stylesheet">
    <style>
        :root {
            --bg-base: #060813;
            --card-bg: rgba(13, 17, 34, 0.85);
            --text-main: #f8fafc;
            --text-muted: #94a3b8;
            --accent-rose: #f43f5e;
            --glow-rose: rgba(244, 63, 94, 0.35);
        }
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body {
            font-family: 'Plus Jakarta Sans', system-ui, sans-serif;
            background-color: var(--bg-base);
            color: var(--text-main);
            min-height: 100vh;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 24px;
        }
        .error-card {
            width: 100%;
            max-width: 480px;
            background: var(--card-bg);
            border: 1px solid rgba(244, 63, 94, 0.3);
            border-radius: 24px;
            padding: 40px 32px;
            backdrop-filter: blur(20px);
            box-shadow: 0 20px 50px rgba(0, 0, 0, 0.7), 0 0 40px var(--glow-rose);
            text-align: center;
        }
        .icon-circle {
            width: 80px;
            height: 80px;
            border-radius: 50%;
            background: rgba(244, 63, 94, 0.15);
            border: 1.5px solid rgba(244, 63, 94, 0.45);
            display: flex;
            align-items: center;
            justify-content: center;
            margin: 0 auto 24px;
        }
        .icon-circle svg { width: 40px; height: 40px; stroke: var(--accent-rose); }
        h1 { font-family: 'Outfit', sans-serif; font-size: 1.6rem; color: #fff; margin-bottom: 12px; }
        p { color: var(--text-muted); font-size: 0.95rem; margin-bottom: 24px; line-height: 1.5; }
        .error-badge {
            background: rgba(244, 63, 94, 0.1);
            color: #fb7185;
            padding: 10px 14px;
            border-radius: 10px;
            font-family: monospace;
            font-size: 0.85rem;
            margin-bottom: 28px;
            word-break: break-word;
        }
        .btn {
            display: inline-block;
            width: 100%;
            padding: 12px 24px;
            background: #4f46e5;
            color: #fff;
            text-decoration: none;
            border-radius: 12px;
            font-weight: 600;
        }
    </style>
</head>
<body>
    <div class="error-card">
        <div class="icon-circle">
            <svg viewBox="0 0 24 24" fill="none" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="12" r="10"/>
                <line x1="15" y1="9" x2="9" y2="15"/>
                <line x1="9" y1="9" x2="15" y2="15"/>
            </svg>
        </div>
        <h1>Connection Failed</h1>
        <p>An error occurred while connecting your Google Drive account.</p>
        <div class="error-badge">\${errorMessage}</div>
        <a href="\${adminUrl}" class="btn">Return to Admin Portal</a>
    </div>
</body>
</html>`;
}

// PDF Validation: Check Magic Bytes '%PDF-' (0x25, 0x50, 0x44, 0x46, 0x2D)
function isValidPdf(buffer: ArrayBuffer): boolean {
    const bytes = new Uint8Array(buffer.slice(0, 5));
    if (bytes.length < 5) return false;
    return (
        bytes[0] === 0x25 && // %
        bytes[1] === 0x50 && // P
        bytes[2] === 0x44 && // D
        bytes[3] === 0x46 && // F
        bytes[4] === 0x2D    // -
    );
}

// Resolve the actual College Buddy Admin Page URL for OAuth callback redirects
function getAdminRedirectUrl(params?: Record<string, string>): string {
    const rawAdminBase = Deno.env.get("ADMIN_URL") ||
                         Deno.env.get("SITE_URL") ||
                         Deno.env.get("APP_URL") ||
                         Deno.env.get("FRONTEND_URL");

    let adminBase = (rawAdminBase || "").trim();

    // Guard: If adminBase is missing or not a valid absolute HTTP/HTTPS URL, fallback to local origin
    if (!adminBase || (!adminBase.startsWith("http://") && !adminBase.startsWith("https://"))) {
        adminBase = "http://127.0.0.1:5500/admin.html";
    }

    // Ensure it points to admin.html
    if (!adminBase.includes(".html")) {
        adminBase = `${adminBase.replace(/\/+$/, "")}/admin.html`;
    }

    try {
        const redirectUrl = new URL(adminBase);
        if (params) {
            for (const [key, val] of Object.entries(params)) {
                redirectUrl.searchParams.set(key, val);
            }
        }
        return redirectUrl.toString();
    } catch (_) {
        const queryStr = params ? "?" + new URLSearchParams(params).toString() : "";
        return `${adminBase}${queryStr}`;
    }
}

// Main Edge Function Entrypoint
Deno.serve(async (req: Request) => {
    // 1. Handle CORS Preflight
    if (req.method === "OPTIONS") {
        return new Response("ok", { headers: corsHeaders });
    }

    try {
        const url = new URL(req.url);

        // Environment Secrets (Never exposed to frontend)
        const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
        const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
        const googleClientId = Deno.env.get("GOOGLE_CLIENT_ID") || "";
        const googleClientSecret = Deno.env.get("GOOGLE_CLIENT_SECRET") || "";
        const googleRedirectUri = Deno.env.get("GOOGLE_REDIRECT_URI") || "";
        const configuredFolderId = Deno.env.get("GOOGLE_DRIVE_FOLDER_ID") || "";

        if (!supabaseUrl || !supabaseServiceKey) {
            return errorResponse("Supabase service configuration is missing.", 500);
        }

        // Initialize Supabase Admin Client (Service Role for secure DB operations)
        const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey, {
            auth: { persistSession: false }
        });

        // Determine Action: from query params, or body, or OAuth code callback
        let action = (url.searchParams.get("action") || "").trim().toLowerCase();
        let bodyData: Record<string, unknown> = {};

        // Parse JSON body if present and applicable
        const contentType = req.headers.get("content-type") || "";
        if (contentType.includes("application/json") && req.method === "POST") {
            try {
                bodyData = await req.json();
                if (!action && typeof bodyData.action === "string") {
                    action = bodyData.action.trim().toLowerCase();
                }
            } catch (_) {
                // Ignore empty or malformed JSON
            }
        }

        // Implicit OAuth code callback from Google
        if (!action && url.searchParams.has("code")) {
            action = "callback";
        }

        // Default: If no action was provided on GET, treat as status check
        if (!action && req.method === "GET") {
            action = "status";
        }

        // Active Google Redirect URI (uses GOOGLE_REDIRECT_URI secret)
        const redirectUri = googleRedirectUri || `${url.origin}${url.pathname}?action=callback`;

        // ============================================================
        // Route 1: action = "start" (Initiate Google OAuth Flow)
        // ============================================================
        if (action === "start") {
            if (!googleClientId) {
                return errorResponse("Google Client ID is not configured in Edge Function secrets.", 500);
            }

            // Authenticate caller
            const authHeader = req.headers.get("authorization") || "";
            const token = authHeader.replace(/^Bearer\s+/i, "").trim();

            if (!token) {
                return errorResponse("Authorization header with Bearer token is required.", 401);
            }

            const { data: userData, error: userError } = await supabaseAdmin.auth.getUser(token);
            if (userError || !userData?.user) {
                return errorResponse("Invalid or expired authentication session.", 401);
            }

            // Verify role: Only Admin can initiate Google Drive connection. Unknown roles are denied.
            const { data: profile, error: profileErr } = await supabaseAdmin
                .from("profiles")
                .select("role")
                .eq("id", userData.user.id)
                .single();

            if (profileErr || !profile || profile.role !== "admin") {
                return errorResponse("Access denied: Only administrators can configure Google Drive integration.", 403);
            }

            // Generate cryptographically secure random state
            const state = crypto.randomUUID();

            // Store state in google_drive_oauth_states table
            const { error: stateInsertErr } = await supabaseAdmin
                .from("google_drive_oauth_states")
                .insert({ state });

            if (stateInsertErr) {
                console.error("Failed to insert OAuth state into google_drive_oauth_states:", stateInsertErr);
                return errorResponse("Failed to generate secure OAuth state.", 500);
            }

            // Construct Google OAuth URL
            const scope = encodeURIComponent("https://www.googleapis.com/auth/drive.file");
            const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${googleClientId}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&scope=${scope}&access_type=offline&prompt=consent&state=${encodeURIComponent(state)}`;

            return jsonResponse({
                success: true,
                authorization_url: authUrl
            });
        }

        // ============================================================
        // Route 2: action = "callback" (Exchange OAuth code for tokens)
        // ============================================================
        if (action === "callback") {
            const adminErrorUrl = (msg: string) => getAdminRedirectUrl({ gdrive_error: msg });

            // Check for OAuth error returned by Google
            const googleError = url.searchParams.get("error");
            if (googleError) {
                console.warn("Google OAuth callback returned error:", googleError);
                return htmlResponse(renderOAuthErrorHtml(googleError, adminErrorUrl(googleError)), 400);
            }

            const code = url.searchParams.get("code") || (bodyData.code as string);
            const state = url.searchParams.get("state") || (bodyData.state as string);

            if (!state) {
                const msg = "Missing OAuth state parameter.";
                return htmlResponse(renderOAuthErrorHtml(msg, adminErrorUrl(msg)), 400);
            }

            if (!code) {
                const msg = "Authorization code missing from Google.";
                return htmlResponse(renderOAuthErrorHtml(msg, adminErrorUrl(msg)), 400);
            }

            if (!googleClientId || !googleClientSecret) {
                const msg = "Google credentials not configured on server.";
                return htmlResponse(renderOAuthErrorHtml(msg, adminErrorUrl(msg)), 500);
            }

            // 1. Validate state from google_drive_oauth_states table
            const { data: stateRecord, error: stateQueryErr } = await supabaseAdmin
                .from("google_drive_oauth_states")
                .select("state")
                .eq("state", state)
                .maybeSingle();

            if (stateQueryErr || !stateRecord) {
                console.error("OAuth state validation failed for state:", state);
                const msg = "Invalid, expired, or already-used OAuth state.";
                return htmlResponse(renderOAuthErrorHtml(msg, adminErrorUrl(msg)), 400);
            }

            // 2. One-time validation/deletion (consume state so it cannot be reused)
            const { error: stateDeleteErr } = await supabaseAdmin
                .from("google_drive_oauth_states")
                .delete()
                .eq("state", state);

            if (stateDeleteErr) {
                console.warn("Notice: Failed to delete consumed OAuth state:", stateDeleteErr);
            }

            // 3. Exchange code for tokens with Google OAuth
            const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
                method: "POST",
                headers: { "Content-Type": "application/x-www-form-urlencoded" },
                body: new URLSearchParams({
                    code,
                    client_id: googleClientId,
                    client_secret: googleClientSecret,
                    redirect_uri: redirectUri,
                    grant_type: "authorization_code"
                })
            });

            if (!tokenRes.ok) {
                const errText = await tokenRes.text();
                console.error("Google token exchange error:", errText);
                const msg = "Google token exchange failed.";
                return htmlResponse(renderOAuthErrorHtml(msg, adminErrorUrl(msg)), 400);
            }

            const tokens = await tokenRes.json();
            const refreshToken = tokens.refresh_token;

            // 4. Persist refresh token in existing singleton table: google_drive_tokens (id = 1)
            if (refreshToken) {
                const { error: upsertErr } = await supabaseAdmin
                    .from("google_drive_tokens")
                    .upsert({
                        id: 1,
                        refresh_token: refreshToken,
                        updated_at: new Date().toISOString()
                    }, { onConflict: "id" });

                if (upsertErr) {
                    console.error("Failed to store refresh token in google_drive_tokens:", upsertErr);
                    const msg = `Database token save failure: ${upsertErr.message}`;
                    return htmlResponse(renderOAuthErrorHtml(msg, adminErrorUrl(msg)), 500);
                }
            }

            // 5. Render clean, professional Google Drive OAuth success page with proper HTML headers
            const adminDestination = getAdminRedirectUrl({ gdrive: "connected" });
            return htmlResponse(renderOAuthSuccessHtml(adminDestination), 200);
        }

        // ============================================================
        // Route 3: action = "status" (Check if Google Drive is linked)
        // ============================================================
        if (action === "status") {
            // Authenticate caller and ensure known role
            const authHeader = req.headers.get("authorization") || "";
            const token = authHeader.replace(/^Bearer\s+/i, "").trim();

            if (!token) {
                return errorResponse("Missing Authorization Bearer token.", 401);
            }

            const { data: authData, error: authErr } = await supabaseAdmin.auth.getUser(token);
            if (authErr || !authData?.user) {
                return errorResponse("Invalid or expired session.", 401);
            }

            const { data: profile } = await supabaseAdmin
                .from("profiles")
                .select("role")
                .eq("id", authData.user.id)
                .single();

            // Deny unknown roles
            if (!profile || !profile.role || !["admin", "faculty", "student"].includes(profile.role)) {
                return errorResponse("Access denied: Unknown or unauthorized role.", 403);
            }

            // Query existing singleton table google_drive_tokens (id = 1)
            const { data: tokenRow } = await supabaseAdmin
                .from("google_drive_tokens")
                .select("id, refresh_token, updated_at")
                .eq("id", 1)
                .maybeSingle();

            const isConnected = Boolean(tokenRow?.refresh_token || Deno.env.get("GOOGLE_DRIVE_REFRESH_TOKEN"));

            return jsonResponse({
                connected: isConnected,
                last_updated: tokenRow?.updated_at || null
            });
        }

        // ============================================================
        // Route 4: action = "upload" (Faculty-Only PDF Upload)
        // ============================================================
        if (action === "upload") {
            // 1. Authenticate user from JWT Bearer token
            const authHeader = req.headers.get("authorization") || "";
            const token = authHeader.replace(/^Bearer\s+/i, "").trim();

            if (!token) {
                return errorResponse("Missing Authorization Bearer token.", 401);
            }

            const { data: authData, error: authError } = await supabaseAdmin.auth.getUser(token);
            if (authError || !authData?.user) {
                return errorResponse("Invalid or expired session.", 401);
            }

            const user = authData.user;

            // 2. Verify user role: Must be 'faculty' (or 'admin'). Deny unknown roles and students.
            const { data: profile, error: profileErr } = await supabaseAdmin
                .from("profiles")
                .select("id, role, full_name")
                .eq("id", user.id)
                .single();

            if (profileErr || !profile || !profile.role) {
                return errorResponse("Access denied: User profile not found.", 403);
            }

            if (profile.role !== "faculty" && profile.role !== "admin") {
                return errorResponse(`Access denied: Role '${profile.role}' is not authorized to upload academic materials.`, 403);
            }

            // 3. Parse Multipart Form Data
            let formData: FormData;
            try {
                formData = await req.formData();
            } catch (_) {
                return errorResponse("Invalid form data. Expected multipart/form-data with file upload.", 400);
            }

            const file = formData.get("file");
            const subjectId = (formData.get("subject_id") as string || "").trim();
            const title = (formData.get("title") as string || "").trim();
            const description = (formData.get("description") as string || "").trim();

            if (!file || !(file instanceof File)) {
                return errorResponse("A valid file is required under the 'file' form field.", 400);
            }

            if (!subjectId) {
                return errorResponse("Subject ID ('subject_id') is required.", 400);
            }

            // 4. Validate Subject Assignment for Faculty (Admin is exempt)
            if (profile.role === "faculty") {
                const { data: assignment, error: assignErr } = await supabaseAdmin
                    .from("faculty_assignments")
                    .select("id")
                    .eq("faculty_id", user.id)
                    .eq("subject_id", subjectId)
                    .maybeSingle();

                if (assignErr || !assignment) {
                    return errorResponse("Access denied: You are not assigned to teach this subject.", 403);
                }
            }

            // 5. Validate PDF File: Size & Type
            const MAX_FILE_SIZE = 25 * 1024 * 1024; // 25 MB Limit
            if (file.size <= 0) {
                return errorResponse("File is empty (0 bytes).", 400);
            }

            if (file.size > MAX_FILE_SIZE) {
                return errorResponse(`File exceeds maximum permitted size of 25 MB (File size: ${(file.size / (1024 * 1024)).toFixed(2)} MB).`, 400);
            }

            const fileBuffer = await file.arrayBuffer();

            // Verify PDF Magic Bytes
            if (!isValidPdf(fileBuffer)) {
                return errorResponse("Invalid file type. Only authentic PDF documents (%PDF-) are allowed.", 400);
            }

            // 6. Retrieve Stored Google Refresh Token from existing singleton table (id = 1)
            let refreshToken = Deno.env.get("GOOGLE_DRIVE_REFRESH_TOKEN");

            if (!refreshToken) {
                const { data: storedToken } = await supabaseAdmin
                    .from("google_drive_tokens")
                    .select("refresh_token")
                    .eq("id", 1)
                    .maybeSingle();

                if (storedToken?.refresh_token) {
                    refreshToken = storedToken.refresh_token;
                }
            }

            if (!refreshToken) {
                return errorResponse("Google Drive is not authorized. Please connect Google Drive in the Admin Panel first.", 503);
            }

            // 7. Obtain Fresh Google Access Token
            const tokenRefreshRes = await fetch("https://oauth2.googleapis.com/token", {
                method: "POST",
                headers: { "Content-Type": "application/x-www-form-urlencoded" },
                body: new URLSearchParams({
                    client_id: googleClientId,
                    client_secret: googleClientSecret,
                    refresh_token: refreshToken,
                    grant_type: "refresh_token"
                })
            });

            if (!tokenRefreshRes.ok) {
                const errText = await tokenRefreshRes.text();
                console.error("Failed to refresh Google access token:", errText);
                return errorResponse("Could not authenticate with Google Drive. The OAuth token may have been revoked.", 502);
            }

            const tokenData = await tokenRefreshRes.json();
            const googleAccessToken = tokenData.access_token;

            // 8. Upload File to Google Drive via Multipart Upload
            const sanitizedFileName = file.name.replace(/[^\w\s.-]/gi, "_");
            const metadata = {
                name: sanitizedFileName,
                mimeType: "application/pdf",
                description: description || `Note: ${title} (Subject: ${subjectId})`,
                ...(configuredFolderId ? { parents: [configuredFolderId] } : {})
            };

            const boundary = "-------314159265358979323846";
            const delimiter = `\r\n--${boundary}\r\n`;
            const closeDelimiter = `\r\n--${boundary}--`;

            const metadataPart = delimiter +
                "Content-Type: application/json; charset=UTF-8\r\n\r\n" +
                JSON.stringify(metadata) +
                delimiter +
                "Content-Type: application/pdf\r\n\r\n";

            const encoder = new TextEncoder();
            const metaBytes = encoder.encode(metadataPart);
            const closeBytes = encoder.encode(closeDelimiter);
            const mediaBytes = new Uint8Array(fileBuffer);

            // Combine metadata + binary PDF + close delimiter
            const totalLength = metaBytes.length + mediaBytes.length + closeBytes.length;
            const fullBody = new Uint8Array(totalLength);
            fullBody.set(metaBytes, 0);
            fullBody.set(mediaBytes, metaBytes.length);
            fullBody.set(closeBytes, metaBytes.length + mediaBytes.length);

            const driveUploadRes = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,size,mimeType,webViewLink", {
                method: "POST",
                headers: {
                    "Authorization": `Bearer ${googleAccessToken}`,
                    "Content-Type": `multipart/related; boundary=${boundary}`
                },
                body: fullBody
            });

            if (!driveUploadRes.ok) {
                const uploadErr = await driveUploadRes.text();
                console.error("Google Drive Upload API failure:", uploadErr);
                return errorResponse(`Google Drive upload failed: ${uploadErr}`, 502);
            }

            const driveFile = await driveUploadRes.json();
            const driveFileId = driveFile.id;

            // 9. Save Metadata & Drive File ID in public.notes table
            // Compatible with existing schema: subject_id, uploaded_by, title, description, file_url, drive_file_id
            const noteTitle = title || file.name.replace(/\.pdf$/i, "");
            const fileUrl = driveFile.webViewLink || `https://drive.google.com/file/d/${driveFileId}/view`;

            const noteInsertData: Record<string, unknown> = {
                subject_id: subjectId,
                uploaded_by: user.id,
                title: noteTitle,
                description: description || null,
                file_url: fileUrl,
                drive_file_id: driveFileId
            };

            let insertedNote: Record<string, unknown> | null = null;
            const { data: fullInsertData, error: insertError } = await supabaseAdmin
                .from("notes")
                .insert({
                    ...noteInsertData,
                    file_name: file.name,
                    file_size: file.size,
                    mime_type: "application/pdf"
                })
                .select("id, subject_id, uploaded_by, title, description, drive_file_id, file_url, created_at")
                .single();

            if (insertError) {
                // Fallback to confirmed core columns if file_name/size/mime columns are not migrated
                const { data: coreInsertData, error: coreInsertError } = await supabaseAdmin
                    .from("notes")
                    .insert(noteInsertData)
                    .select("id, subject_id, uploaded_by, title, description, drive_file_id, file_url, created_at")
                    .single();

                if (coreInsertError) {
                    console.error("Database notes insertion error:", coreInsertError);
                    return errorResponse(`File uploaded to Drive, but failed to save in notes: ${coreInsertError.message}`, 500);
                }
                insertedNote = coreInsertData;
            } else {
                insertedNote = fullInsertData;
            }

            // Return clean response (zero tokens or secret keys exposed)
            return jsonResponse({
                success: true,
                message: "PDF uploaded successfully to Google Drive and saved to notes.",
                note: {
                    id: insertedNote?.id,
                    title: insertedNote?.title,
                    subject_id: insertedNote?.subject_id,
                    drive_file_id: insertedNote?.drive_file_id,
                    file_name: file.name,
                    file_size: file.size,
                    created_at: insertedNote?.created_at
                }
            }, 201);
        }

        // ============================================================
        // Route 5: action = "download" (Secure View/Download for Enrolled Students & Faculty)
        // ============================================================
        if (action === "download" || action === "stream") {
            const authHeader = req.headers.get("authorization") || "";
            const token = authHeader.replace(/^Bearer\s+/i, "").trim();

            if (!token) {
                return errorResponse("Missing Authorization Bearer token.", 401);
            }

            const { data: authData, error: authError } = await supabaseAdmin.auth.getUser(token);
            if (authError || !authData?.user) {
                return errorResponse("Invalid or expired session.", 401);
            }

            const user = authData.user;
            const noteId = url.searchParams.get("note_id") || (bodyData.note_id as string);
            const driveFileIdParam = url.searchParams.get("drive_file_id") || (bodyData.drive_file_id as string);

            if (!noteId && !driveFileIdParam) {
                return errorResponse("Either 'note_id' or 'drive_file_id' parameter is required.", 400);
            }

            // Fetch note record from database (using confirmed existing columns)
            let query = supabaseAdmin.from("notes").select("id, subject_id, uploaded_by, title, drive_file_id, file_url");
            if (noteId) {
                query = query.eq("id", noteId);
            } else {
                query = query.eq("drive_file_id", driveFileIdParam);
            }

            const { data: note, error: noteErr } = await query.maybeSingle();
            if (noteErr || !note || !note.drive_file_id) {
                return errorResponse("Note or Google Drive file not found.", 404);
            }

            // Fetch user profile to enforce role permissions
            const { data: profile } = await supabaseAdmin
                .from("profiles")
                .select("id, role")
                .eq("id", user.id)
                .single();

            if (!profile || !profile.role) {
                return errorResponse("Access denied: User profile not found.", 403);
            }

            const role = profile.role;

            // Enforce Strict Role Authorization (unknown roles denied)
            if (role === "student") {
                // Step A: Find class_id for this note's subject
                const { data: subjectRow, error: subjErr } = await supabaseAdmin
                    .from("subjects")
                    .select("class_id")
                    .eq("id", note.subject_id)
                    .maybeSingle();

                if (subjErr || !subjectRow?.class_id) {
                    return errorResponse("Subject associated with note not found.", 404);
                }

                // Step B: Verify student is enrolled in this class
                const { data: enrollment, error: enrollErr } = await supabaseAdmin
                    .from("student_enrollments")
                    .select("id")
                    .eq("student_id", user.id)
                    .eq("class_id", subjectRow.class_id)
                    .maybeSingle();

                if (enrollErr || !enrollment) {
                    return errorResponse("Access denied: You are not enrolled in the class for this subject.", 403);
                }
            } else if (role === "faculty") {
                // Faculty must be assigned to the subject or be the original uploader
                if (note.uploaded_by !== user.id) {
                    const { data: assignment } = await supabaseAdmin
                        .from("faculty_assignments")
                        .select("id")
                        .eq("faculty_id", user.id)
                        .eq("subject_id", note.subject_id)
                        .maybeSingle();

                    if (!assignment) {
                        return errorResponse("Access denied: You are not assigned to this subject.", 403);
                    }
                }
            } else if (role === "admin") {
                // Full admin access
            } else {
                // Any unknown role is strictly denied
                return errorResponse(`Access denied: Unknown role '${role}' is not authorized.`, 403);
            }

            // Fetch fresh Google access token from google_drive_tokens (id = 1)
            let refreshToken = Deno.env.get("GOOGLE_DRIVE_REFRESH_TOKEN");
            if (!refreshToken) {
                const { data: storedToken } = await supabaseAdmin
                    .from("google_drive_tokens")
                    .select("refresh_token")
                    .eq("id", 1)
                    .maybeSingle();
                refreshToken = storedToken?.refresh_token;
            }

            if (!refreshToken) {
                return errorResponse("Google Drive service unavailable.", 503);
            }

            const tokenRefreshRes = await fetch("https://oauth2.googleapis.com/token", {
                method: "POST",
                headers: { "Content-Type": "application/x-www-form-urlencoded" },
                body: new URLSearchParams({
                    client_id: googleClientId,
                    client_secret: googleClientSecret,
                    refresh_token: refreshToken,
                    grant_type: "refresh_token"
                })
            });

            if (!tokenRefreshRes.ok) {
                return errorResponse("Failed to obtain Google Drive authorization.", 502);
            }

            const tokenData = await tokenRefreshRes.json();
            const googleAccessToken = tokenData.access_token;

            // Fetch and stream private file from Google Drive
            const driveFileRes = await fetch(`https://www.googleapis.com/drive/v3/files/${note.drive_file_id}?alt=media`, {
                headers: { Authorization: `Bearer ${googleAccessToken}` }
            });

            if (!driveFileRes.ok) {
                return errorResponse("Could not stream file from Google Drive.", 502);
            }

            const fallbackFilename = note.title.toLowerCase().endsWith(".pdf") ? note.title : `${note.title}.pdf`;
            const safeFilename = encodeURIComponent(fallbackFilename);

            return new Response(driveFileRes.body, {
                status: 200,
                headers: {
                    ...corsHeaders,
                    "Content-Type": "application/pdf",
                    "Content-Disposition": `inline; filename="${safeFilename}"`,
                    "Cache-Control": "private, max-age=3600"
                }
            });
        }

        // Fallback for unknown action
        return errorResponse(`Unrecognized action '${action}'. Supported actions: 'start', 'callback', 'status', 'upload', 'download'.`, 404);

    } catch (err: unknown) {
        console.error("Unhandled Edge Function error:", err);
        const errMsg = err instanceof Error ? err.message : String(err);
        return errorResponse(`Internal Server Error: ${errMsg}`, 500);
    }
});
