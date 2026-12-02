// ==========================================================
// College Buddy - Supabase Client Configuration
// ==========================================================
// Enter your Supabase Project credentials below.
// You can find these in your Supabase Dashboard under:
// Project Settings -> API -> Project URL & Project API Keys (anon / public).
//
// IMPORTANT SECURITY NOTES:
// 1. Use ONLY your "anon" / "public" Publishable API key here.
// 2. NEVER put your "service_role" secret key in frontend JavaScript!
// 3. Make sure Row Level Security (RLS) is enabled on public.feedback.

// Check for dynamically injected environment variables from .env
const runtimeEnv = (typeof window !== "undefined" && (window.__COLLEGE_BUDDY_ENV__ || window.ENV)) || {};

const SUPABASE_CONFIG = {
    // -------------------------------------------------------------------------
    // 1. SUPABASE PROJECT URL:
    // Loaded dynamically from .env via env.js or local server (never hardcoded)
    // -------------------------------------------------------------------------
    url: runtimeEnv.SUPABASE_URL || runtimeEnv.VITE_SUPABASE_URL || "",

    // -------------------------------------------------------------------------
    // 2. PUBLISHABLE / ANON API KEY:
    // Loaded dynamically from .env via env.js or local server (never hardcoded)
    // -------------------------------------------------------------------------
    anonKey: runtimeEnv.SUPABASE_ANON_KEY || runtimeEnv.VITE_SUPABASE_ANON_KEY || ""
};

/**
 * Checks whether Supabase credentials have been configured locally.
 * @returns {boolean}
 */
function isSupabaseConfigured() {
    return Boolean(
        SUPABASE_CONFIG.url &&
        typeof SUPABASE_CONFIG.url === "string" &&
        SUPABASE_CONFIG.url.trim().startsWith("https://") &&
        SUPABASE_CONFIG.anonKey &&
        typeof SUPABASE_CONFIG.anonKey === "string" &&
        SUPABASE_CONFIG.anonKey.trim().length > 20
    );
}

/**
 * Returns an initialized Supabase client instance or null if unconfigured or SDK missing.
 * @returns {object|null}
 */
function getSupabaseClient() {
    if (!isSupabaseConfigured()) {
        return null;
    }
    if (!window.supabase || typeof window.supabase.createClient !== "function") {
        console.warn("Supabase JavaScript client library is not loaded from CDN.");
        return null;
    }
    try {
        if (!window._collegeBuddySupabaseInstance) {
            window._collegeBuddySupabaseInstance = window.supabase.createClient(
                SUPABASE_CONFIG.url.trim(),
                SUPABASE_CONFIG.anonKey.trim()
            );
        }
        return window._collegeBuddySupabaseInstance;
    } catch (err) {
        console.error("Failed to initialize Supabase client:", err);
        return null;
    }
}

if (typeof window !== "undefined") {
    window.SUPABASE_CONFIG = SUPABASE_CONFIG;
    window.isSupabaseConfigured = isSupabaseConfigured;
    window.getSupabaseClient = getSupabaseClient;
}
