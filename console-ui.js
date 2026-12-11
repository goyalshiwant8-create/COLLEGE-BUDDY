/**
 * College Buddy — BytePlus-Inspired Multi-View Console Shell (console-ui.js)
 * Handles:
 *   • Sidebar view switching (each module opens as a clean dedicated page view)
 *   • Internal Back navigation (previous console view → dashboard fallback)
 *   • URL hash routing & browser Back/Forward synchronization
 *   • Mobile collapsible sidebar drawer + backdrop
 *   • Account dropdown menu in Topbar + dedicated My Account view shortcuts
 *   • Landing / Login mobile drawers & FAQ accordion helpers
 */
(function () {
  'use strict';

  var activeViewId = '';
  var viewHistory = [];
  var MAX_VIEW_HISTORY = 25;

  function getConsoleViews() {
    return Array.prototype.slice.call(document.querySelectorAll('.bp-view[data-bp-view]'));
  }

  function getHomeViewId() {
    var views = getConsoleViews();
    var home = views.find(function (v) { return v.hasAttribute('data-bp-home'); }) || views[0];
    return home ? home.getAttribute('data-bp-view') || '' : '';
  }

  function switchView(viewId, updateHash, options) {
    var views = getConsoleViews();
    if (!views.length) return false;

    var target = views.find(function (v) {
      return v.getAttribute('data-bp-view') === viewId;
    });

    if (!target) {
      target = views[0];
    }
    viewId = target.getAttribute('data-bp-view') || viewId;

    // Track the view we are leaving so the header Back button can return to it.
    if (!options || options.record !== false) {
      if (activeViewId && viewId && activeViewId !== viewId) {
        if (viewHistory[viewHistory.length - 1] !== activeViewId) {
          viewHistory.push(activeViewId);
          if (viewHistory.length > MAX_VIEW_HISTORY) viewHistory.shift();
        }
      }
    }

    activeViewId = viewId;

    views.forEach(function (v) {
      var match = v === target;
      v.classList.toggle('is-active', match);
      v.hidden = !match;
    });

    // Update all sidebar links & jump buttons active states
    document.querySelectorAll('[data-bp-nav]').forEach(function (el) {
      var isMatch = el.getAttribute('data-bp-nav') === viewId;
      el.classList.toggle('is-active', isMatch);
      if (el.tagName === 'A' || el.tagName === 'BUTTON') {
        el.setAttribute('aria-current', isMatch ? 'page' : 'false');
      }
    });

    // Update Topbar breadcrumb label if present
    var crumbEl = document.getElementById('bp-topbar-breadcrumb');
    if (crumbEl && target.getAttribute('data-bp-title')) {
      crumbEl.textContent = target.getAttribute('data-bp-title');
    }

    // Close mobile sidebar & account dropdown after switching view
    closeMobileSidebar();
    closeAccountMenu();

    // Sync hash cleanly without jarring scroll jumps
    if (updateHash !== false && viewId && window.location.hash !== '#' + viewId) {
      try {
        history.replaceState(null, '', '#' + viewId);
      } catch (_) {
        window.location.hash = '#' + viewId;
      }
    }

    // Ensure clean scroll to top of workspace page (never stuck scrolled halfway)
    window.scrollTo({ top: 0, behavior: 'auto' });
    return true;
  }

  function goBack() {
    var views = getConsoleViews();
    if (!views.length) return false;

    var currentId = activeViewId;
    var targetId = '';

    // Walk our own view history; never touch browser history, so external or
    // authentication pages can never be reached through the Back control.
    while (viewHistory.length) {
      var candidate = viewHistory.pop();
      if (!candidate || candidate === currentId) continue;
      if (views.some(function (v) { return v.getAttribute('data-bp-view') === candidate; })) {
        targetId = candidate;
        break;
      }
    }

    // No previous console view (direct deep link, fresh load): go to dashboard.
    if (!targetId) targetId = getHomeViewId();
    if (!targetId) return false;

    if (targetId === currentId) return true;
    return switchView(targetId, true, { record: false });
  }

  function openMobileSidebar() {
    var sidebar = document.getElementById('bp-sidebar');
    var backdrop = document.getElementById('bp-sidebar-backdrop');
    var btn = document.getElementById('bp-mobile-menu-btn');
    if (sidebar) sidebar.classList.add('is-open');
    if (backdrop) backdrop.classList.add('is-open');
    if (btn) btn.setAttribute('aria-expanded', 'true');
  }

  function closeMobileSidebar() {
    var sidebar = document.getElementById('bp-sidebar');
    var backdrop = document.getElementById('bp-sidebar-backdrop');
    var btn = document.getElementById('bp-mobile-menu-btn');
    if (sidebar) sidebar.classList.remove('is-open');
    if (backdrop) backdrop.classList.remove('is-open');
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }

  function toggleMobileSidebar() {
    var sidebar = document.getElementById('bp-sidebar');
    if (!sidebar) return;
    if (sidebar.classList.contains('is-open')) {
      closeMobileSidebar();
    } else {
      openMobileSidebar();
    }
  }

  function closeAccountMenu() {
    var menu = document.getElementById('bp-account-menu');
    var trigger = document.getElementById('bp-account-trigger');
    if (menu) {
      menu.classList.remove('is-open');
      menu.setAttribute('aria-hidden', 'true');
    }
    if (trigger) trigger.setAttribute('aria-expanded', 'false');
  }

  function initConsoleNavigation() {
    var views = getConsoleViews();
    if (!views.length) return;

    // Navigation clicks in sidebar, topbar, quick cards, or footer
    document.addEventListener('click', function (e) {
      var navEl = e.target.closest('[data-bp-nav], [data-bp-jump]');
      if (!navEl) return;
      var viewId = navEl.getAttribute('data-bp-nav') || navEl.getAttribute('data-bp-jump');
      if (!viewId) return;
      if (navEl.tagName === 'A') e.preventDefault();
      switchView(viewId, true);
    });

    // Header Back control: previous console view, never browser history.
    var backBtn = document.querySelector('[data-bp-back]');
    if (backBtn) {
      backBtn.addEventListener('click', function (e) {
        e.preventDefault();
        goBack();
      });
    }

    // Mobile sidebar drawer controls
    var mobileBtn = document.getElementById('bp-mobile-menu-btn');
    var backdrop = document.getElementById('bp-sidebar-backdrop');
    var closeBtn = document.getElementById('bp-sidebar-close');
    if (mobileBtn) {
      mobileBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        toggleMobileSidebar();
      });
    }
    if (backdrop) backdrop.addEventListener('click', closeMobileSidebar);
    if (closeBtn) closeBtn.addEventListener('click', closeMobileSidebar);

    // Account switcher dropdown in Topbar
    var accTrigger = document.getElementById('bp-account-trigger');
    var accMenu = document.getElementById('bp-account-menu');
    if (accTrigger && accMenu) {
      accTrigger.addEventListener('click', function (e) {
        e.stopPropagation();
        var open = !accMenu.classList.contains('is-open');
        if (open && window.CollegeBuddyNotifications &&
            typeof window.CollegeBuddyNotifications.closePanel === 'function') {
          window.CollegeBuddyNotifications.closePanel();
        }
        accMenu.classList.toggle('is-open', open);
        accMenu.setAttribute('aria-hidden', open ? 'false' : 'true');
        accTrigger.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
    }

    document.addEventListener('click', function (e) {
      if (accMenu && accMenu.classList.contains('is-open')) {
        if (!accMenu.contains(e.target) && accTrigger && !accTrigger.contains(e.target)) {
          closeAccountMenu();
        }
      }
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        closeMobileSidebar();
        closeAccountMenu();
      }
    });

    window.addEventListener('hashchange', function () {
      var hashView = (window.location.hash || '').replace(/^#/, '');
      if (hashView) switchView(hashView, false, { record: false });
    });

    // Initial active view from URL hash or first marked active view
    var initialHash = (window.location.hash || '').replace(/^#/, '');
    var defaultView = views.find(function (v) { return v.classList.contains('is-active'); }) || views[0];
    var initialId = initialHash && views.some(function (v) { return v.getAttribute('data-bp-view') === initialHash; })
      ? initialHash
      : (defaultView ? defaultView.getAttribute('data-bp-view') : '');

    if (initialId) {
      switchView(initialId, false);
    }
  }

  function initResponsiveDrawers() {
    var toggles = document.querySelectorAll('[data-cb-drawer-toggle]');
    toggles.forEach(function (btn) {
      var drawerId = btn.getAttribute('data-cb-drawer-toggle');
      var drawer = drawerId ? document.getElementById(drawerId) : null;
      if (!drawer || btn.dataset.cbDrawerBound) return;
      btn.dataset.cbDrawerBound = '1';

      function setOpen(open) {
        drawer.classList.toggle('is-open', open);
        drawer.setAttribute('aria-hidden', open ? 'false' : 'true');
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      }

      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        setOpen(!drawer.classList.contains('is-open'));
      });

      drawer.querySelectorAll('a, button').forEach(function (item) {
        item.addEventListener('click', function () { setOpen(false); });
      });

      document.addEventListener('click', function (e) {
        if (drawer.classList.contains('is-open') && !drawer.contains(e.target) && !btn.contains(e.target)) {
          setOpen(false);
        }
      });
    });
  }

  window.CollegeBuddyConsole = {
    switchView: switchView,
    goBack: goBack,
    getActiveView: function () { return activeViewId; },
    closeMobileSidebar: closeMobileSidebar,
    closeAccountMenu: closeAccountMenu
  };

  function bootstrap() {
    initConsoleNavigation();
    initResponsiveDrawers();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
  } else {
    bootstrap();
  }
})();
