/**
 * College Buddy — Neo-Brutalist Unified Portal & Authentication Gateway Logic
 * Handles:
 *   • Welcome Portal Screen → 3 portal cards (Student, Faculty, Admin)
 *   • Direct routing & credential sign-in switching
 *   • Form validation with high-contrast tactile feedback
 *   • Password show/hide toggle
 *   • Role metadata & context updating
 *   • Strict Portal Routing:
 *       - Student selection routes to student.html
 *       - Faculty selection routes to faculty.html
 *       - Admin selection routes to admin.html
 */

(function () {
    'use strict';

    // State
    let currentRole = 'student'; // 'student' | 'faculty' | 'admin'

    // -------------------------------------------------------------------------
    // Helper: Map role to target portal URL
    // -------------------------------------------------------------------------
    function getRolePortalUrl(role) {
        if (role === 'admin') {
            return 'admin.html';
        } else if (role === 'faculty') {
            return 'faculty.html';
        } else {
            return 'student.html';
        }
    }

    // -------------------------------------------------------------------------
    // DOM: Welcome Portal Screen & Login Form
    const welcomePortalScreen  = document.getElementById('welcome-portal-screen');
    const loginFormScreen      = document.getElementById('login-form-screen');
    const openLoginButtons     = document.querySelectorAll('.js-open-login[data-open-login]');
    const btnBackToPortals     = document.getElementById('btn-back-to-portals');

    // DOM Elements (login form)
    const roleCards             = document.querySelectorAll('.role-card');
    const roleContextBanner     = document.getElementById('role-context-banner');
    const roleContextText       = document.getElementById('role-context-text');
    const loginIdentifierLabel  = document.getElementById('login-identifier-label');
    const loginIdentifierInput  = document.getElementById('login-identifier');
    const loginIdentifierHint   = document.getElementById('login-identifier-hint');
    const loginPasswordInput    = document.getElementById('login-password');
    const btnTogglePassword     = document.getElementById('btn-toggle-password');
    const btnLoginSubmit        = document.getElementById('btn-login-submit');
    const btnLoginText          = document.getElementById('btn-login-text');
    const loginForm             = document.getElementById('smart-login-form');
    const loginToast            = document.getElementById('login-toast-banner');
    const loginToastMsg         = document.getElementById('login-toast-message');

    // Modal
    const linkForgotPassword    = document.getElementById('link-forgot-password');
    const modalForgotPassword   = document.getElementById('modal-forgot-password');
    const modalCloseButtons     = document.querySelectorAll('.js-close-modal');

    // Role Metadata Configuration (Neo-Brutalist Palette)
    const ROLE_CONFIG = {
        student: {
            name: 'Student',
            targetUrl: 'student.html',
            label: 'Student Email',
            placeholder: 'Enter your registered student email',
            hint: 'Enter your registered BVIMR student email address',
            buttonText: 'Sign In as Student',
            bannerHtml: 'Signing in as <strong>Student</strong>. Access your attendance records, semester marks, timetable, and assignments.',
            bannerBg: '#eaf2ec', // Botanical Mint
            bannerColor: '#1e3a2b'
        },
        faculty: {
            name: 'Faculty',
            targetUrl: 'faculty.html',
            label: 'Faculty Email',
            placeholder: 'Enter your registered faculty email',
            hint: 'Enter your registered institutional faculty email address',
            buttonText: 'Sign In as Faculty',
            bannerHtml: 'Signing in as <strong>Faculty</strong>. Access assigned subjects, log class attendance, enter marks, and grade submissions.',
            bannerBg: '#f9efe1', // Soft Honey Wood
            bannerColor: '#6b4423'
        },
        admin: {
            name: 'Admin',
            targetUrl: 'admin.html',
            label: 'Administrator Email',
            placeholder: 'Enter your administrator email',
            hint: 'Supabase-authenticated administrator account',
            buttonText: 'Sign In as Administrator',
            bannerHtml: 'Signing in as <strong>Administrator</strong>. Manage student/faculty profiles, class assignments, and live feedback.',
            bannerBg: '#1e3a2b', // Deep Forest Evergreen
            bannerColor: '#ffffff'
        }
    };

    // -------------------------------------------------------------------------
    // 0. Welcome Portal Screen — Show / Hide Logic
    // -------------------------------------------------------------------------

    /**
     * Show the welcome portal screen (3 big portal cards).
     * Hides the login form screen.
     */
    function showPortalScreen() {
        if (welcomePortalScreen) {
            welcomePortalScreen.style.display = 'flex';
            welcomePortalScreen.removeAttribute('aria-hidden');
        }
        if (loginFormScreen) {
            loginFormScreen.style.display = 'none';
            loginFormScreen.setAttribute('aria-hidden', 'true');
        }
        // Reset login form fields and toast when going back
        if (loginForm) loginForm.reset();
        hideToast();
        // Reset password field visibility
        if (loginPasswordInput) loginPasswordInput.type = 'password';
        if (btnTogglePassword) {
            btnTogglePassword.innerHTML = eyeOpenSvg;
            btnTogglePassword.setAttribute('aria-label', 'Show password');
        }
        // Scroll to top
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    /**
     * Show the login form screen for the given role.
     * Hides the welcome portal screen.
     * @param {string} roleKey - 'student' | 'faculty' | 'admin'
     */
    function showLoginScreen(roleKey) {
        // Apply role BEFORE showing the form so labels are correct instantly
        setRole(roleKey);

        if (welcomePortalScreen) {
            welcomePortalScreen.style.display = 'none';
            welcomePortalScreen.setAttribute('aria-hidden', 'true');
        }
        if (loginFormScreen) {
            loginFormScreen.style.display = 'block';
            loginFormScreen.removeAttribute('aria-hidden');
        }
        // Focus the identifier field for keyboard/accessibility users
        setTimeout(() => {
            if (loginIdentifierInput) loginIdentifierInput.focus();
        }, 120);
        // Scroll to top
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    // Bind sign-in buttons on portal cards → show login form with matching role
    openLoginButtons.forEach((btn) => {
        btn.addEventListener('click', () => {
            const roleKey = btn.getAttribute('data-open-login');
            if (roleKey && ROLE_CONFIG[roleKey]) {
                showLoginScreen(roleKey);
            }
        });
    });

    // Bind Back button → return to portal selection
    if (btnBackToPortals) {
        btnBackToPortals.addEventListener('click', () => {
            showPortalScreen();
        });
    }

    // -------------------------------------------------------------------------
    // 1. Role Selection Switching (inside login card)
    // -------------------------------------------------------------------------
    function setRole(roleKey) {
        if (!ROLE_CONFIG[roleKey]) return;
        currentRole = roleKey;

        // Update active class on role cards
        roleCards.forEach((card) => {
            const isMatch = card.getAttribute('data-role') === roleKey;
            card.classList.toggle('active', isMatch);
            card.setAttribute('aria-selected', isMatch ? 'true' : 'false');
        });

        // Update form labels & placeholders
        const config = ROLE_CONFIG[roleKey];
        if (loginIdentifierLabel) loginIdentifierLabel.textContent = config.label;
        if (loginIdentifierInput) {
            loginIdentifierInput.placeholder = config.placeholder;
            loginIdentifierInput.setAttribute('aria-label', config.label);
        }
        if (loginIdentifierHint) loginIdentifierHint.textContent = config.hint;
        if (btnLoginText) btnLoginText.textContent = config.buttonText;

        // Update context banner
        if (roleContextBanner && roleContextText) {
            roleContextText.innerHTML = config.bannerHtml;
            roleContextBanner.style.backgroundColor = config.bannerBg;
            roleContextBanner.style.color = config.bannerColor;
            roleContextBanner.style.borderColor = 'rgba(30, 58, 43, 0.20)';
        }

        // Hide any previous toast message
        hideToast();
    }

    // Bind role card click events (the smaller role tabs inside the login form)
    roleCards.forEach((card) => {
        card.addEventListener('click', () => {
            const roleKey = card.getAttribute('data-role');
            setRole(roleKey);
        });

        // Keyboard accessibility
        card.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                const roleKey = card.getAttribute('data-role');
                setRole(roleKey);
            }
        });
    });

    // -------------------------------------------------------------------------
    // 2. Show / Hide Password Toggle
    // -------------------------------------------------------------------------
    const eyeOpenSvg = `
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
            <circle cx="12" cy="12" r="3"/>
        </svg>
    `;

    const eyeClosedSvg = `
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/>
            <line x1="1" y1="1" x2="23" y2="23"/>
        </svg>
    `;

    if (btnTogglePassword && loginPasswordInput) {
        btnTogglePassword.addEventListener('click', () => {
            const isPassword = loginPasswordInput.type === 'password';
            loginPasswordInput.type = isPassword ? 'text' : 'password';
            btnTogglePassword.innerHTML = isPassword ? eyeClosedSvg : eyeOpenSvg;
            btnTogglePassword.setAttribute('aria-label', isPassword ? 'Hide password' : 'Show password');
            btnTogglePassword.setAttribute('title', isPassword ? 'Hide password' : 'Show password');
        });
    }

    // -------------------------------------------------------------------------
    // 3. Modal: Forgot Password
    // -------------------------------------------------------------------------
    function openModal(modalEl) {
        if (!modalEl) return;
        modalEl.style.display = 'flex';
        document.body.style.overflow = 'hidden';
    }

    function closeModal(modalEl) {
        if (!modalEl) return;
        modalEl.style.display = 'none';
        document.body.style.overflow = '';
    }

    if (linkForgotPassword && modalForgotPassword) {
        linkForgotPassword.addEventListener('click', (e) => {
            e.preventDefault();
            const modalRoleTarget = document.getElementById('modal-forgot-role-name');
            if (modalRoleTarget) {
                modalRoleTarget.textContent = ROLE_CONFIG[currentRole].name;
            }
            openModal(modalForgotPassword);
        });
    }

    modalCloseButtons.forEach((btn) => {
        btn.addEventListener('click', () => {
            closeModal(modalForgotPassword);
        });
    });

    // Close modal on background overlay click
    if (modalForgotPassword) {
        modalForgotPassword.addEventListener('click', (e) => {
            if (e.target === modalForgotPassword) closeModal(modalForgotPassword);
        });
    }

    // Close on Escape key
    window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            closeModal(modalForgotPassword);
        }
    });

    // -------------------------------------------------------------------------
    // 4. Form Submission & Portal Routing
    //    Routes:
    //      - Student -> student.html
    //      - Faculty -> faculty.html
    //      - Admin -> admin.html
    // -------------------------------------------------------------------------
    function showToast(message, isSuccess = true) {
        if (!loginToast || !loginToastMsg) return;
        loginToastMsg.textContent = message;
        loginToast.className = 'nb-alert ' + (isSuccess ? 'nb-alert-primary' : 'nb-alert-danger');
        loginToast.style.display = 'flex';
        loginToast.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    function hideToast() {
        if (loginToast) loginToast.style.display = 'none';
    }

    if (loginForm) {
        loginForm.addEventListener('submit', async (e) => {
            e.preventDefault();

            const identifier = (loginIdentifierInput ? loginIdentifierInput.value : '').trim();
            const password   = (loginPasswordInput   ? loginPasswordInput.value   : '').trim();

            if (!identifier) {
                showToast(`Please enter your ${ROLE_CONFIG[currentRole].label}.`, false);
                if (loginIdentifierInput) loginIdentifierInput.focus();
                return;
            }

            if (!password) {
                showToast('Please enter your password to proceed.', false);
                if (loginPasswordInput) loginPasswordInput.focus();
                return;
            }

            const originalText = btnLoginText ? btnLoginText.textContent : 'Sign In';
            if (btnLoginSubmit) btnLoginSubmit.disabled = true;
            if (btnLoginText)   btnLoginText.textContent = 'Authenticating...';

            const supabaseClient = typeof getSupabaseClient === 'function' ? getSupabaseClient() : null;

            if (!supabaseClient || !supabaseClient.auth) {
                showToast('Authentication service unavailable. Please check Supabase configuration.', false);
                if (btnLoginSubmit) btnLoginSubmit.disabled = false;
                if (btnLoginText)   btnLoginText.textContent = originalText;
                return;
            }

            try {
                // Attempt strict Supabase email & password authentication
                const { data: authData, error: authErr } = await supabaseClient.auth.signInWithPassword({
                    email: identifier,
                    password: password
                });

                if (authErr) {
                    throw authErr;
                }

                const user = authData?.user;
                if (!user) {
                    throw new Error('No user profile returned from authentication.');
                }

                // Verify profile role in public.profiles table
                const { data: profile, error: profileErr } = await supabaseClient
                    .from('profiles')
                    .select('role, full_name')
                    .eq('id', user.id)
                    .maybeSingle();

                if (profileErr || !profile || !profile.role) {
                    await supabaseClient.auth.signOut().catch(() => {});
                    throw new Error('Your account profile is missing or unassigned. Contact administrator.');
                }

                // Strictly reject cross-role login mismatches
                if (profile.role !== currentRole) {
                    await supabaseClient.auth.signOut().catch(() => {});
                    const expectedName = ROLE_CONFIG[profile.role] ? ROLE_CONFIG[profile.role].name : profile.role;
                    throw new Error(`Role mismatch: This account is registered as ${expectedName}. Please sign in under the ${expectedName} portal.`);
                }

                const finalUrl = getRolePortalUrl(profile.role);
                showToast(`Welcome back, ${profile.full_name || user.email}! Redirecting...`, true);

                setTimeout(() => {
                    window.location.href = finalUrl;
                }, 500);

            } catch (err) {
                console.warn('Supabase auth notice:', err.message);
                showToast(err.message || 'Invalid email or password. Please try again.', false);
                if (btnLoginSubmit) btnLoginSubmit.disabled = false;
                if (btnLoginText)   btnLoginText.textContent = originalText;
            }
        });
    }

    // -------------------------------------------------------------------------
    // 5. Initialize on Page Load & Handle Active Session / Redirect Notices
    // -------------------------------------------------------------------------
    document.addEventListener('DOMContentLoaded', async () => {
        const urlParams = new URLSearchParams(window.location.search);
        const roleParam = urlParams.get('role');
        const reason = urlParams.get('reason');

        if (roleParam && ROLE_CONFIG[roleParam]) {
            showLoginScreen(roleParam);
        } else {
            showPortalScreen();
            setRole('student');
        }

        if (reason === 'auth_required') {
            showToast('Please sign in to access that portal.', false);
        } else if (reason === 'forbidden') {
            showToast('Access denied for your account role. Sign in with an authorized account.', false);
        } else if (reason === 'profile_missing') {
            showToast('Account profile not configured in database. Contact administrator.', false);
        }

        // Check for an existing verified Supabase session
        const supabaseClient = typeof getSupabaseClient === 'function' ? getSupabaseClient() : null;
        if (supabaseClient && supabaseClient.auth) {
            try {
                const { data: sessionData } = await supabaseClient.auth.getSession();
                const user = sessionData?.session?.user;
                if (user) {
                    const { data: profile } = await supabaseClient
                        .from('profiles')
                        .select('role, full_name')
                        .eq('id', user.id)
                        .maybeSingle();

                    if (profile && profile.role && ROLE_CONFIG[profile.role]) {
                        // Auto-proceed if user arrived cleanly for their own verified role
                        if (roleParam === profile.role && !reason) {
                            window.location.replace(getRolePortalUrl(profile.role));
                            return;
                        }

                        const banner = document.getElementById('active-session-banner');
                        const titleEl = document.getElementById('active-session-title');
                        const descEl = document.getElementById('active-session-desc');
                        const continueBtn = document.getElementById('btn-continue-session');
                        const logoutBtn = document.getElementById('btn-logout-session');

                        if (banner && continueBtn && logoutBtn) {
                            if (titleEl) titleEl.textContent = `Signed in as ${profile.full_name || user.email}`;
                            if (descEl) descEl.textContent = `Active role: ${ROLE_CONFIG[profile.role].name}`;
                            continueBtn.href = getRolePortalUrl(profile.role);
                            banner.style.display = 'flex';

                            logoutBtn.addEventListener('click', async () => {
                                await supabaseClient.auth.signOut().catch(() => {});
                                banner.style.display = 'none';
                                showToast('Signed out successfully.', true);
                            });
                        }
                    }
                }
            } catch (_) {
                // Ignore session check error on login load
            }
        }
    });
})();
