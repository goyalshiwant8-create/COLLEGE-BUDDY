/**
 * College Buddy — Dynamic Landing Page Interactive Engine (landing.js)
 * Handles:
 *   • Live Supabase session detection to personalize header & hero CTAs
 *   • Interactive Student / Faculty / Admin showcase tabs in the hero card
 *   • Live 75% attendance rule mini-simulator directly on the homepage
 *   • Smooth active scroll highlighting for desktop & mobile navigation
 */
(function () {
  'use strict';

  var SHOWCASE_MODES = {
        student: {
            url: 'console://bvimr.edu/student',
            badge: 'Student Console',
            leftLabel: 'Current Attendance',
            leftValue: '82.4%',
            leftSub: 'Safe Margin (75% Rule)',
            leftColor: 'var(--bp-brand)',
            rightLabel: 'Next Schedule',
            rightValue: '10:30 AM',
            rightSub: 'DBMS • Room B-204',
            rightColor: 'var(--bp-ink)',
            chartTitle: 'Interactive 75% Attendance Check',
            chartSub: 'Tap +1 Attend or +1 Miss to test your margin',
            chartPill: 'Live Simulator',
            ctaTitle: 'Instant Student Console',
            ctaSub: 'Attendance, timetable, notes, marks & account views',
            ctaBtnText: 'Open Student',
            ctaHref: 'login.html?role=student',
            ctaClass: 'nb-btn nb-btn-primary nb-btn-sm'
        },
        faculty: {
            url: 'console://bvimr.edu/faculty',
            badge: 'Faculty Console',
            leftLabel: 'Assigned Classes',
            leftValue: '4 Subjects',
            leftSub: 'Rosters synced via Supabase',
            leftColor: 'var(--bp-brand)',
            rightLabel: 'Evaluated Marks',
            rightValue: '148 Rows',
            rightSub: 'Auto-graded & CSV ready',
            rightColor: 'var(--nb-success)',
            chartTitle: 'Class Attendance Health',
            chartSub: 'Weekly lecture averages across assigned sections',
            chartPill: 'Faculty Suite',
            ctaTitle: 'Faculty Desk Controls',
            ctaSub: 'Upload PDFs, assignments, attendance & marks',
            ctaBtnText: 'Open Faculty',
            ctaHref: 'login.html?role=faculty',
            ctaClass: 'nb-btn nb-btn-primary nb-btn-sm'
        },
        admin: {
            url: 'console://bvimr.edu/admin',
            badge: 'Admin Console',
            leftLabel: 'Campus Directory',
            leftValue: 'RLS Active',
            leftSub: 'Student, Faculty & Class sync',
            leftColor: 'var(--bp-brand)',
            rightLabel: 'Feedback Audit',
            rightValue: 'Real-Time',
            rightSub: 'Resolution & CSV export',
            rightColor: 'var(--nb-success)',
            chartTitle: 'Portal Governance & Audits',
            chartSub: 'Verified account provisioning & enrollment control',
            chartPill: 'Admin Console',
            ctaTitle: 'Executive Admin Access',
            ctaSub: 'Manage users, subjects, enrollments, logs & account',
            ctaBtnText: 'Open Admin',
            ctaHref: 'login.html?role=admin',
            ctaClass: 'nb-btn nb-btn-dark nb-btn-sm'
        }
  };

  function getRolePortal(role) {
    if (role === 'admin') return { href: 'admin.html', label: 'Admin Console' };
    if (role === 'faculty') return { href: 'faculty.html', label: 'Faculty Portal' };
    return { href: 'student.html', label: 'Student Portal' };
  }

  function initHeroShowcase() {
    var tabs = document.querySelectorAll('[data-showcase-tab]');
    var addressEl = document.getElementById('showcase-address');
    var badgeEl = document.getElementById('showcase-live-badge');
    var leftLabel = document.getElementById('showcase-left-label');
    var leftVal = document.getElementById('showcase-left-val');
    var leftSub = document.getElementById('showcase-left-sub');
    var rightLabel = document.getElementById('showcase-right-label');
    var rightVal = document.getElementById('showcase-right-val');
    var rightSub = document.getElementById('showcase-right-sub');
    var chartTitle = document.getElementById('showcase-chart-title');
    var chartSub = document.getElementById('showcase-chart-sub');
    var chartPill = document.getElementById('showcase-chart-pill');
    var simBox = document.getElementById('landing-mini-sim');
    var barsBox = document.getElementById('showcase-static-bars');
    var ctaTitle = document.getElementById('showcase-cta-title');
    var ctaSub = document.getElementById('showcase-cta-sub');
    var ctaLink = document.getElementById('showcase-cta-link');

    if (!tabs.length) return;

    function setTab(modeKey) {
      var cfg = SHOWCASE_MODES[modeKey] || SHOWCASE_MODES.student;
      tabs.forEach(function (t) {
        var active = t.getAttribute('data-showcase-tab') === modeKey;
        t.classList.toggle('active', active);
        t.setAttribute('aria-selected', active ? 'true' : 'false');
      });

      if (addressEl) addressEl.textContent = cfg.url;
      if (badgeEl) badgeEl.textContent = cfg.badge;
      if (leftLabel) leftLabel.textContent = cfg.leftLabel;
      if (leftVal) {
        leftVal.textContent = cfg.leftValue;
        leftVal.style.color = cfg.leftColor;
      }
      if (leftSub) leftSub.textContent = cfg.leftSub;
      if (rightLabel) rightLabel.textContent = cfg.rightLabel;
      if (rightVal) {
        rightVal.textContent = cfg.rightValue;
        rightVal.style.color = cfg.rightColor;
      }
      if (rightSub) rightSub.textContent = cfg.rightSub;
      if (chartTitle) chartTitle.textContent = cfg.chartTitle;
      if (chartSub) chartSub.textContent = cfg.chartSub;
      if (chartPill) chartPill.textContent = cfg.chartPill;
      if (ctaTitle) ctaTitle.textContent = cfg.ctaTitle;
      if (ctaSub) ctaSub.textContent = cfg.ctaSub;
      if (ctaLink) {
        ctaLink.textContent = cfg.ctaBtnText;
        ctaLink.href = cfg.ctaHref;
        ctaLink.className = cfg.ctaClass;
      }

      if (simBox && barsBox) {
        var showSim = modeKey === 'student';
        simBox.style.display = showSim ? 'block' : 'none';
        barsBox.style.display = showSim ? 'none' : 'block';
      }
    }

    tabs.forEach(function (tab) {
      tab.addEventListener('click', function () {
        setTab(tab.getAttribute('data-showcase-tab') || 'student');
      });
    });

    setTab('student');
  }

  function initMiniAttendanceSimulator() {
    var heldEl = document.getElementById('sim-mini-held');
    var attEl = document.getElementById('sim-mini-att');
    var pctEl = document.getElementById('sim-mini-pct');
    var barEl = document.getElementById('sim-mini-bar');
    var verdictEl = document.getElementById('sim-mini-verdict');
    var btnPlus = document.getElementById('sim-mini-plus');
    var btnMiss = document.getElementById('sim-mini-miss');
    var btnReset = document.getElementById('sim-mini-reset');

    if (!heldEl || !attEl || !verdictEl) return;

    var held = 34;
    var attended = 28;

    function update() {
      var pct = held > 0 ? (attended / held) * 100 : 0;
      var safe = pct >= 75;
      heldEl.textContent = String(held);
      attEl.textContent = String(attended);
      if (pctEl) pctEl.textContent = pct.toFixed(1) + '%';
      if (barEl) {
        barEl.style.width = Math.min(100, Math.max(0, pct)).toFixed(1) + '%';
        barEl.style.backgroundColor = safe ? 'var(--cb-leaf)' : 'var(--nb-danger)';
      }

      var leftVal = document.getElementById('showcase-left-val');
      var activeTab = document.querySelector('[data-showcase-tab].active');
      if (leftVal && activeTab && activeTab.getAttribute('data-showcase-tab') === 'student') {
        leftVal.textContent = pct.toFixed(1) + '%';
        leftVal.style.color = safe ? 'var(--cb-leaf)' : 'var(--nb-danger)';
      }

      if (safe) {
        var canMiss = Math.floor((attended / 0.75) - held);
        verdictEl.style.color = 'var(--cb-forest)';
        verdictEl.textContent = canMiss > 0
          ? 'Safe above 75%: can skip up to ' + canMiss + ' lecture' + (canMiss === 1 ? '' : 's') + '.'
          : 'Right on the 75% threshold — attend next lecture.';
      } else {
        var need = Math.ceil(((0.75 * held) - attended) / 0.25);
        verdictEl.style.color = 'var(--nb-danger)';
        verdictEl.textContent = 'Shortage (<75%): attend ' + need + ' consecutive lecture' + (need === 1 ? '' : 's') + '.';
      }
    }

    if (btnPlus) {
      btnPlus.addEventListener('click', function () {
        held += 1;
        attended += 1;
        update();
      });
    }
    if (btnMiss) {
      btnMiss.addEventListener('click', function () {
        held += 1;
        update();
      });
    }
    if (btnReset) {
      btnReset.addEventListener('click', function () {
        held = 34;
        attended = 28;
        update();
      });
    }

    update();
  }

  async function detectActiveSession() {
    if (typeof window.getSupabaseClient !== 'function') return;
    var client = window.getSupabaseClient();
    if (!client || !client.auth) return;

    try {
      var sessionRes = await client.auth.getSession();
      var session = sessionRes && sessionRes.data && sessionRes.data.session;
      if (!session || !session.user) return;

      var profRes = await client
        .from('profiles')
        .select('role, full_name')
        .eq('id', session.user.id)
        .maybeSingle();

      if (!profRes || profRes.error || !profRes.data || !profRes.data.role) return;

      var role = profRes.data.role;
      var target = getRolePortal(role);
      var displayName = profRes.data.full_name || session.user.email || 'Campus User';

      var headerCta = document.getElementById('landing-header-cta-label');
      var headerLink = document.getElementById('landing-header-cta');
      var heroPrimary = document.getElementById('hero-primary-cta');
      var heroPrimaryText = document.getElementById('hero-primary-cta-text');
      var sessionBar = document.getElementById('landing-session-bar');
      var sessionText = document.getElementById('landing-session-text');
      var sessionBtn = document.getElementById('landing-session-btn');

      if (headerLink) headerLink.href = target.href;
      if (headerCta) headerCta.textContent = target.label;
      if (heroPrimary) heroPrimary.href = target.href;
      if (heroPrimaryText) heroPrimaryText.textContent = 'Continue to ' + target.label + ' →';

      if (sessionBar && sessionText && sessionBtn) {
        sessionText.textContent = 'Signed in as ' + displayName + ' (' + role + ')';
        sessionBtn.href = target.href;
        sessionBtn.textContent = 'Open ' + target.label + ' →';
        sessionBar.style.display = 'inline-flex';
      }
    } catch (_) {
      // Ignore network/config errors cleanly on public landing page
    }
  }

  function initLandingFaq() {
    var headers = document.querySelectorAll('#faq-accordion .nb-accordion-header');
    if (!headers.length) return;

    headers.forEach(function (hdr) {
      hdr.addEventListener('click', function () {
        var item = hdr.closest('.nb-accordion-item');
        var body = item ? item.querySelector('.nb-accordion-body') : null;
        if (!item || !body) return;
        var willOpen = body.hidden;

        document.querySelectorAll('#faq-accordion .nb-accordion-item').forEach(function (other) {
          var otherBody = other.querySelector('.nb-accordion-body');
          var otherBtn = other.querySelector('.nb-accordion-header');
          if (otherBody) otherBody.hidden = true;
          if (otherBtn) otherBtn.setAttribute('aria-expanded', 'false');
          other.classList.remove('is-open');
        });

        if (willOpen) {
          body.hidden = false;
          hdr.setAttribute('aria-expanded', 'true');
          item.classList.add('is-open');
        }
      });
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    initHeroShowcase();
    initMiniAttendanceSimulator();
    initLandingFaq();
    detectActiveSession();
  });
})();
