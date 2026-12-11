/**
 * College Buddy — Strict Session & Role Route Guard (auth-guard.js)
 * Protects student.html, faculty.html, and admin.html from unauthenticated
 * or cross-role access using Supabase Auth + public.profiles.role.
 */
(function () {
  'use strict';

  // Hide page immediately before paint so protected UI never flashes before auth check
  if (document.documentElement) {
    document.documentElement.style.visibility = 'hidden';
  }

  function revealDocument() {
    if (document.documentElement) {
      document.documentElement.style.visibility = '';
    }
  }

  function redirectToLogin(role, reason) {
    const params = new URLSearchParams();
    if (role) params.set('role', role);
    if (reason) params.set('reason', reason);
    window.location.replace('login.html?' + params.toString());
  }

  function escapeText(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  async function requireRole(expectedRole) {
    const client = typeof window.getSupabaseClient === 'function' ? window.getSupabaseClient() : null;
    if (!client || !client.auth) {
      redirectToLogin(expectedRole, 'config_error');
      return null;
    }

    try {
      const { data: sessionData, error: sessionErr } = await client.auth.getSession();
      if (sessionErr || !sessionData || !sessionData.session || !sessionData.session.user) {
        redirectToLogin(expectedRole, 'auth_required');
        return null;
      }

      const session = sessionData.session;
      const user = session.user;

      const { data: profile, error: profileErr } = await client
        .from('profiles')
        .select('id, role, full_name, erp_id, email, phone')
        .eq('id', user.id)
        .maybeSingle();

      if (profileErr || !profile || !profile.role) {
        await client.auth.signOut().catch(() => {});
        redirectToLogin(expectedRole, 'profile_missing');
        return null;
      }

      if (profile.role !== expectedRole) {
        redirectToLogin(expectedRole, 'forbidden');
        return null;
      }

      // Wire sign-out buttons cleanly. Both the legacy data attribute and the
      // .js-logout-btn class used across the console pages are supported.
      document.querySelectorAll('[data-auth-signout], .js-logout-btn').forEach((btn) => {
        if (btn.dataset.authSignoutBound === '1') return;
        btn.dataset.authSignoutBound = '1';

        btn.addEventListener('click', async (e) => {
          e.preventDefault();
          const originalHtml = btn.innerHTML;
          btn.disabled = true;
          try {
            await client.auth.signOut();
          } catch (_) {
            // Ignore signOut network errors on redirect
          }
          window.location.href = 'login.html?role=' + encodeURIComponent(expectedRole);
          // Restore if navigation is blocked (e.g. beforeunload cancellation)
          btn.disabled = false;
          btn.innerHTML = originalHtml;
        });
      });

      const authContext = {
        client,
        session,
        user,
        profile,
        escapeText
      };

      window.COLLEGE_BUDDY_AUTH = authContext;
      revealDocument();
      return authContext;
    } catch (err) {
      console.error('Auth guard failure:', err);
      redirectToLogin(expectedRole, 'auth_error');
      return null;
    }
  }

  window.CollegeBuddyAuth = {
    requireRole,
    redirectToLogin
  };
})();
