/**
 * College Buddy — Smart Notification System (notifications.js)
 * Shared by the Student, Faculty, and Admin consoles.
 *
 * Responsibilities:
 *   • Bell + unread badge + header dropdown
 *   • Full View All Notifications page
 *   • Mark one read / Mark all read / Delete / Clear all
 *   • Supabase Realtime subscription + focus/reconnect fallback
 *   • Announcement detail modal and admin announcement composer
 *
 * All database text is escaped before rendering. Internal links are limited
 * to views that actually exist in the current portal. No privileged keys are
 * used here: Supabase RLS remains the only access boundary.
 */
(function () {
  'use strict';

  var DETAIL_MODAL_ID = 'bp-notif-detail-modal';
  var CONFIRM_MODAL_ID = 'bp-notif-confirm-modal';

  var state = {
    initialized: false,
    client: null,
    user: null,
    profile: null,
    role: '',
    unavailable: false,
    loading: false,
    fetchSeq: 0,
    panelItems: [],
    pageItems: [],
    unread: 0,
    previousUnread: 0,
    filter: 'all',
    adminAll: false,
    limit: 40,
    hasMore: false,
    realtimeChannel: null,
    refreshTimer: null,
    highlightIds: {},
    announcements: [],
    announcementsLoading: false,
    announcementsUnavailable: false,
    busy: false,
    lastErrorToastAt: 0,
    confirmResolver: null,
    confirmHandlers: null
  };

  var TYPE_LABELS = {
    assignment: 'Assignment',
    notes: 'Notes',
    marks: 'Marks',
    attendance: 'Attendance',
    attendance_low: 'Low attendance',
    announcement: 'Announcement',
    exam: 'Exam',
    deadline: 'Deadline',
    feedback: 'Feedback',
    account: 'Account',
    system: 'System',
    platform: 'Platform'
  };

  var ICONS = {
    assignment:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="9" y1="13" x2="15" y2="13"/><line x1="9" y1="17" x2="13" y2="17"/></svg>',
    notes:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>',
    marks:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>',
    attendance:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>',
    attendance_low:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
    announcement:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/></svg>',
    exam:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><path d="M8 15h3"/><path d="M8 18h6"/></svg>',
    deadline:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/></svg>',
    feedback:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><line x1="8" y1="10" x2="16" y2="10"/><line x1="8" y1="14" x2="13" y2="14"/></svg>',
    account:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="19" y1="8" x2="19" y2="14"/><line x1="22" y1="11" x2="16" y2="11"/></svg>',
    system:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>',
    platform:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2 2 7l10 5 10-5-10-5z"/><path d="m2 17 10 5 10-5"/><path d="m2 12 10 5 10-5"/></svg>'
  };

  var BELL_ICON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>';

  var TRASH_ICON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>';

  var CHECK_ICON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>';

  var CLOSE_ICON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';

  var EYE_ICON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';

  /* ------------------------------------------------------------------ */
  /* Helpers                                                             */
  /* ------------------------------------------------------------------ */

  function byId(id) {
    return document.getElementById(id);
  }

  function escapeHtml(value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function iconFor(type) {
    return ICONS[type] || ICONS.system;
  }

  function typeLabel(type) {
    return TYPE_LABELS[type] || 'Notification';
  }

  function parseDate(value) {
    if (!value) return null;
    var date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  function absoluteTime(value) {
    var date = parseDate(value);
    if (!date) return '';
    try {
      return date.toLocaleString(undefined, {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch (_) {
      return date.toISOString();
    }
  }

  function relativeTime(value) {
    var date = parseDate(value);
    if (!date) return '';
    var diff = Date.now() - date.getTime();
    if (diff < 0) diff = 0;
    var minutes = Math.floor(diff / 60000);
    if (minutes < 1) return 'Just now';
    if (minutes < 60) return minutes + 'm ago';
    var hours = Math.floor(minutes / 60);
    if (hours < 24) return hours + 'h ago';
    var days = Math.floor(hours / 24);
    if (days === 1) return 'Yesterday';
    if (days < 7) return days + 'd ago';
    try {
      return date.toLocaleDateString(undefined, { day: '2-digit', month: 'short' });
    } catch (_) {
      return date.toISOString().slice(0, 10);
    }
  }

  function dayKey(value) {
    var date = parseDate(value) || new Date();
    var month = String(date.getMonth() + 1).padStart(2, '0');
    var day = String(date.getDate()).padStart(2, '0');
    return date.getFullYear() + '-' + month + '-' + day;
  }

  function dayLabel(value) {
    var date = parseDate(value);
    if (!date) return 'Earlier';
    var today = new Date();
    var todayKey = dayKey(today);
    var key = dayKey(date);
    if (key === todayKey) return 'Today';
    var yesterday = new Date(today.getTime() - 86400000);
    if (key === dayKey(yesterday)) return 'Yesterday';
    try {
      return date.toLocaleDateString(undefined, {
        weekday: 'long',
        day: '2-digit',
        month: 'short',
        year: 'numeric'
      });
    } catch (_) {
      return key;
    }
  }

  function validViewId(viewId) {
    if (!viewId || typeof viewId !== 'string') return '';
    var match = null;
    try {
      match = document.querySelector('.bp-view[data-bp-view="' + viewId.replace(/"/g, '') + '"]');
    } catch (_) {
      match = null;
    }
    return match ? viewId : '';
  }

  function navigateToView(viewId) {
    var id = validViewId(viewId);
    if (!id) return false;
    if (window.CollegeBuddyConsole && typeof window.CollegeBuddyConsole.switchView === 'function') {
      window.CollegeBuddyConsole.switchView(id, true);
      return true;
    }
    var view = document.querySelector('.bp-view[data-bp-view="' + id + '"]');
    if (view) {
      document.querySelectorAll('.bp-view[data-bp-view]').forEach(function (el) {
        el.classList.toggle('is-active', el === view);
        el.hidden = el !== view;
      });
      return true;
    }
    return false;
  }

  function closeMobileSidebar() {
    if (window.CollegeBuddyConsole && typeof window.CollegeBuddyConsole.closeMobileSidebar === 'function') {
      window.CollegeBuddyConsole.closeMobileSidebar();
      return;
    }
    var sidebar = byId('bp-sidebar');
    var backdrop = byId('bp-sidebar-backdrop');
    if (sidebar) sidebar.classList.remove('is-open');
    if (backdrop) backdrop.classList.remove('is-open');
  }

  function closeAccountMenu() {
    if (window.CollegeBuddyConsole && typeof window.CollegeBuddyConsole.closeAccountMenu === 'function') {
      window.CollegeBuddyConsole.closeAccountMenu();
      return;
    }
    var menu = byId('bp-account-menu');
    var trigger = byId('bp-account-trigger');
    if (menu) {
      menu.classList.remove('is-open');
      menu.setAttribute('aria-hidden', 'true');
    }
    if (trigger) trigger.setAttribute('aria-expanded', 'false');
  }

  /* ------------------------------------------------------------------ */
  /* Toast                                                               */
  /* ------------------------------------------------------------------ */

  function toast(title, message, variant) {
    var container = byId('toast-container') || byId('admin-toast-container');
    if (!container) return;

    var colors = {
      success: 'var(--nb-success, #059669)',
      danger: 'var(--nb-danger, #e11d48)',
      warning: 'var(--nb-warning, #d97706)',
      info: 'var(--bp-brand, #1664ff)'
    };

    var el = document.createElement('div');
    el.className = 'nb-toast';
    el.setAttribute('role', 'status');
    el.style.borderLeft = '4px solid ' + (colors[variant] || colors.info);
    el.innerHTML =
      '<div style="font-weight:800;font-size:0.82rem;margin-bottom:0.12rem;">' +
      escapeHtml(title) +
      '</div>' +
      (message
        ? '<div style="font-size:0.76rem;color:var(--bp-muted,#475569);line-height:1.45;">' +
          escapeHtml(message) +
          '</div>'
        : '');

    container.appendChild(el);
    window.setTimeout(function () {
      el.style.transition = 'opacity 0.2s ease, transform 0.2s ease';
      el.style.opacity = '0';
      el.style.transform = 'translateY(6px)';
      window.setTimeout(function () {
        if (el.parentNode) el.parentNode.removeChild(el);
      }, 220);
    }, 4200);
  }

  function showErrorOnce(message) {
    var now = Date.now();
    if (now - state.lastErrorToastAt < 15000) return;
    state.lastErrorToastAt = now;
    toast('Notifications', message, 'danger');
  }

  function isMissingTableError(error) {
    if (!error) return false;
    var code = String(error.code || '');
    var message = String(error.message || '').toLowerCase();
    return (
      code === '42P01' ||
      code === 'PGRST205' ||
      message.indexOf('does not exist') !== -1 ||
      message.indexOf('could not find the table') !== -1 ||
      message.indexOf('schema cache') !== -1
    );
  }

  /* ------------------------------------------------------------------ */
  /* Data access                                                         */
  /* ------------------------------------------------------------------ */

  function isAdminAll() {
    return state.role === 'admin' && state.adminAll;
  }

  async function fetchNotifications(options) {
    if (!state.client || !state.user) return;
    var opts = options || {};
    var seq = ++state.fetchSeq;
    state.loading = true;

    if (!opts.silent) renderLoading();

    try {
      var pageLimit = state.limit;
      var ownLimit = isAdminAll() ? 8 : pageLimit;

      var ownQuery = state.client
        .from('notifications')
        .select('*')
        .eq('user_id', state.user.id)
        .order('created_at', { ascending: false })
        .limit(ownLimit);

      var unreadQuery = state.client
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', state.user.id)
        .eq('is_read', false);

      var pageQuery = isAdminAll()
        ? state.client
            .from('notifications')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(pageLimit)
        : null;

      var results = await Promise.all([
        ownQuery,
        unreadQuery,
        pageQuery ? pageQuery : Promise.resolve({ data: null, error: null })
      ]);

      if (seq !== state.fetchSeq) return;

      var ownRes = results[0];
      var unreadRes = results[1];
      var pageRes = results[2];

      var firstError = ownRes.error || unreadRes.error || pageRes.error;
      if (firstError) {
        if (isMissingTableError(firstError)) {
          state.unavailable = true;
          state.panelItems = [];
          state.pageItems = [];
          state.unread = 0;
          renderAll();
          return;
        }
        throw firstError;
      }

      state.unavailable = false;
      var ownRows = ownRes.data || [];
      state.panelItems = ownRows.slice(0, 8);
      state.pageItems = isAdminAll() ? pageRes.data || [] : ownRows;
      state.hasMore = (isAdminAll() ? state.pageItems.length : ownRows.length) >= state.limit;
      state.unread = typeof unreadRes.count === 'number' ? unreadRes.count : countUnread(ownRows);

      renderAll();
    } catch (error) {
      if (seq !== state.fetchSeq) return;
      console.error('Notification fetch failed:', error);
      showErrorOnce('Could not load notifications. Please retry in a moment.');
      state.loading = false;
      renderAll();
    } finally {
      if (seq === state.fetchSeq) state.loading = false;
    }
  }

  function countUnread(items) {
    var total = 0;
    (items || []).forEach(function (item) {
      if (!item.is_read) total += 1;
    });
    return total;
  }

  function scheduleRefresh(delay) {
    if (state.refreshTimer) window.clearTimeout(state.refreshTimer);
    state.refreshTimer = window.setTimeout(function () {
      state.refreshTimer = null;
      fetchNotifications({ silent: true });
    }, typeof delay === 'number' ? delay : 350);
  }

  /* ------------------------------------------------------------------ */
  /* Rendering                                                           */
  /* ------------------------------------------------------------------ */

  function highlightClass(id) {
    return state.highlightIds[id] ? ' is-new' : '';
  }

  function renderBadge() {
    var badge = byId('bp-notification-badge');
    var trigger = byId('bp-notification-trigger');
    if (!badge) return;

    if (state.unavailable || state.unread <= 0) {
      badge.hidden = true;
      badge.textContent = '0';
    } else {
      badge.hidden = false;
      badge.textContent = state.unread > 99 ? '99+' : String(state.unread);
      if (state.unread > state.previousUnread) {
        badge.classList.remove('is-pulse');
        void badge.offsetWidth; /* restart animation */
        badge.classList.add('is-pulse');
      }
    }

    if (trigger) {
      trigger.classList.toggle('has-unread', !state.unavailable && state.unread > 0);
      trigger.setAttribute(
        'aria-label',
        state.unread > 0 ? 'Open notifications, ' + state.unread + ' unread' : 'Open notifications'
      );
    }

    state.previousUnread = state.unread;
  }

  function notificationMarkup(item, context) {
    var isOwn = item.user_id === state.user.id;
    var unread = !item.is_read;
    var type = item.type || 'system';
    var meta = item.metadata || {};
    var recipient =
      context === 'page' && isAdminAll() && !isOwn
        ? '<span class="bp-notif-type-pill">Admin view</span>'
        : '';

    var markButton =
      unread && isOwn
        ? '<button type="button" class="bp-notif-icon-btn" data-notif-action="mark-read" data-notif-id="' +
          escapeHtml(item.id) +
          '" title="Mark as read" aria-label="Mark notification as read">' +
          CHECK_ICON +
          '</button>'
        : '';

    var deleteButton =
      '<button type="button" class="bp-notif-icon-btn is-danger" data-notif-action="delete" data-notif-id="' +
      escapeHtml(item.id) +
      '" title="Delete notification" aria-label="Delete notification">' +
      TRASH_ICON +
      '</button>';

    var dot = unread ? '<span class="bp-notif-dot" aria-hidden="true"></span>' : '';

    if (context === 'panel') {
      return (
        '<div class="bp-notif-item' +
        (unread ? ' is-unread' : '') +
        highlightClass(item.id) +
        '" role="button" tabindex="0" data-notif-open="' +
        escapeHtml(item.id) +
        '" aria-label="' +
        escapeHtml(item.title || 'Notification') +
        '">' +
        '<span class="bp-notif-item-icon" data-type="' +
        escapeHtml(type) +
        '">' +
        iconFor(type) +
        '</span>' +
        '<div class="bp-notif-item-body">' +
        '<div class="bp-notif-item-title">' +
        dot +
        '<span>' +
        escapeHtml(item.title || 'Notification') +
        '</span>' +
        '</div>' +
        (item.message
          ? '<div class="bp-notif-item-msg">' + escapeHtml(item.message) + '</div>'
          : '') +
        '<div class="bp-notif-item-meta">' +
        '<span>' +
        escapeHtml(typeLabel(type)) +
        '</span>' +
        '<span aria-hidden="true">•</span>' +
        '<span title="' +
        escapeHtml(absoluteTime(item.created_at)) +
        '">' +
        escapeHtml(relativeTime(item.created_at)) +
        '</span>' +
        '</div>' +
        '</div>' +
        '<div class="bp-notif-item-actions">' +
        markButton +
        deleteButton +
        '</div>' +
        '</div>'
      );
    }

    return (
      '<div class="bp-notif-card' +
      (unread ? ' is-unread' : '') +
      highlightClass(item.id) +
      '" role="button" tabindex="0" data-notif-open="' +
      escapeHtml(item.id) +
      '" aria-label="' +
      escapeHtml(item.title || 'Notification') +
      '">' +
      '<span class="bp-notif-card-icon" data-type="' +
      escapeHtml(type) +
      '">' +
      iconFor(type) +
      '</span>' +
      '<div class="bp-notif-card-main">' +
      '<div class="bp-notif-card-title">' +
      '<span>' +
      escapeHtml(item.title || 'Notification') +
      '</span>' +
      (unread ? '<span class="bp-notif-dot" aria-hidden="true"></span>' : '') +
      '</div>' +
      (item.message
        ? '<div class="bp-notif-card-msg">' + escapeHtml(item.message) + '</div>'
        : '') +
      '<div class="bp-notif-card-meta">' +
      '<span class="bp-notif-type-pill">' +
      escapeHtml(typeLabel(type)) +
      '</span>' +
      recipient +
      '<span title="' +
      escapeHtml(absoluteTime(item.created_at)) +
      '">' +
      escapeHtml(relativeTime(item.created_at)) +
      '</span>' +
      (meta && meta.category ? '<span>' + escapeHtml(String(meta.category)) + '</span>' : '') +
      '</div>' +
      '</div>' +
      '<div class="bp-notif-card-actions">' +
      markButton +
      deleteButton +
      '</div>' +
      '</div>'
    );
  }

  function emptyMarkup(context) {
    if (state.unavailable) {
      return (
        '<div class="bp-notif-unavailable">' +
        '<strong>Notification service is not enabled</strong>' +
        'Apply <code>database/block_22_smart_notifications.sql</code> in Supabase to turn on live notifications.' +
        '</div>'
      );
    }

    var filtered = context === 'page' && state.filter === 'unread';
    return (
      '<div class="bp-notif-empty">' +
      '<span class="bp-notif-empty-icon">' +
      BELL_ICON +
      '</span>' +
      '<div class="bp-notif-empty-title">' +
      (filtered ? 'No unread notifications' : "You're all caught up") +
      '</div>' +
      '<div class="bp-notif-empty-text">' +
      (filtered
        ? 'New academic updates, announcements, and account activity will appear here.'
        : 'New assignments, marks, attendance alerts, and announcements will appear here in realtime.') +
      '</div>' +
      '</div>'
    );
  }

  function renderLoading() {
    var list = byId('bp-notification-list');
    if (list) {
      list.innerHTML =
        '<div class="bp-notif-skeleton"><span class="bp-notif-skeleton-icon"></span><span class="bp-notif-skeleton-lines"><span class="bp-notif-skeleton-line"></span><span class="bp-notif-skeleton-line is-short"></span></span></div>' +
        '<div class="bp-notif-skeleton"><span class="bp-notif-skeleton-icon"></span><span class="bp-notif-skeleton-lines"><span class="bp-notif-skeleton-line"></span><span class="bp-notif-skeleton-line is-short"></span></span></div>' +
        '<div class="bp-notif-skeleton"><span class="bp-notif-skeleton-icon"></span><span class="bp-notif-skeleton-lines"><span class="bp-notif-skeleton-line"></span><span class="bp-notif-skeleton-line is-short"></span></span></div>';
    }
  }

  function renderPanel() {
    var list = byId('bp-notification-list');
    var label = byId('bp-notification-unread-label');
    var markAll = byId('bp-notification-mark-all');

    if (label) {
      if (state.unavailable) {
        label.textContent = 'Service unavailable';
      } else if (state.loading && state.panelItems.length === 0) {
        label.textContent = 'Loading...';
      } else if (state.unread > 0) {
        label.textContent = state.unread + ' unread notification' + (state.unread === 1 ? '' : 's');
      } else {
        label.textContent = "You're all caught up";
      }
    }

    if (markAll) {
      markAll.disabled = state.unavailable || state.unread === 0 || state.busy;
    }

    if (!list) return;

    if (state.loading && state.panelItems.length === 0 && !state.unavailable) {
      renderLoading();
      return;
    }

    if (!state.panelItems.length) {
      list.innerHTML = emptyMarkup('panel');
      return;
    }

    list.innerHTML = state.panelItems
      .map(function (item) {
        return notificationMarkup(item, 'panel');
      })
      .join('');
  }

  function filteredPageItems() {
    if (state.filter === 'unread') {
      return state.pageItems.filter(function (item) {
        return !item.is_read;
      });
    }
    return state.pageItems;
  }

  function renderPage() {
    var list = byId('bp-notification-page-list');
    var count = byId('bp-notif-page-count');
    var tabUnread = byId('bp-notif-tab-unread');
    var loadMore = byId('bp-notif-load-more');
    var markAll = byId('bp-notif-page-mark-all');
    var clearAll = byId('bp-notif-page-clear');
    var adminScope = byId('bp-notif-admin-scope');
    var adminToggle = byId('bp-notif-admin-all');

    if (tabUnread) {
      var visibleUnread = state.unread;
      if (isAdminAll()) {
        visibleUnread = state.pageItems.filter(function (item) {
          return !item.is_read;
        }).length;
      }
      tabUnread.textContent = String(visibleUnread);
    }

    if (adminScope) adminScope.classList.toggle('is-visible', state.role === 'admin');
    if (adminToggle) adminToggle.checked = state.adminAll;

    if (markAll) {
      markAll.disabled = state.unavailable || state.unread === 0 || state.busy || isAdminAll();
      markAll.hidden = isAdminAll();
    }
    if (clearAll) {
      clearAll.disabled = state.unavailable || state.busy || isAdminAll();
      clearAll.hidden = isAdminAll();
    }

    if (loadMore) {
      loadMore.hidden = !state.hasMore || state.loading;
      loadMore.disabled = state.loading;
    }

    if (!list) return;

    if (state.loading && state.pageItems.length === 0 && !state.unavailable) {
      list.innerHTML =
        '<div class="bp-notif-skeleton"><span class="bp-notif-skeleton-icon"></span><span class="bp-notif-skeleton-lines"><span class="bp-notif-skeleton-line"></span><span class="bp-notif-skeleton-line is-short"></span></span></div>';
      if (count) count.textContent = 'Loading notifications...';
      return;
    }

    var items = filteredPageItems();
    if (count) {
      count.textContent = state.unavailable
        ? 'Notification service unavailable'
        : items.length + (items.length === 1 ? ' notification' : ' notifications') +
          (state.filter === 'unread' ? ' unread' : '') +
          (isAdminAll() ? ' across all users' : '');
    }

    if (!items.length) {
      list.innerHTML = '<div class="bp-notif-page-empty">' + emptyMarkup('page') + '</div>';
      return;
    }

    var groups = [];
    var groupIndex = {};
    items.forEach(function (item) {
      var key = dayKey(item.created_at);
      if (!Object.prototype.hasOwnProperty.call(groupIndex, key)) {
        groupIndex[key] = groups.length;
        groups.push({ key: key, label: dayLabel(item.created_at), items: [] });
      }
      groups[groupIndex[key]].items.push(item);
    });

    list.innerHTML = groups
      .map(function (group) {
        return (
          '<div class="bp-notif-day">' +
          '<div class="bp-notif-day-label">' +
          escapeHtml(group.label) +
          '</div>' +
          group.items
            .map(function (item) {
              return notificationMarkup(item, 'page');
            })
            .join('') +
          '</div>'
        );
      })
      .join('');
  }

  function renderAll() {
    renderBadge();
    renderPanel();
    renderPage();
  }

  function findItem(id) {
    var found = null;
    state.panelItems.some(function (item) {
      if (item.id === id) {
        found = item;
        return true;
      }
      return false;
    });
    if (!found) {
      state.pageItems.some(function (item) {
        if (item.id === id) {
          found = item;
          return true;
        }
        return false;
      });
    }
    return found;
  }

  function updateItemEverywhere(id, changes) {
    [state.panelItems, state.pageItems].forEach(function (list) {
      list.forEach(function (item) {
        if (item.id === id) Object.assign(item, changes);
      });
    });
  }

  function removeItemEverywhere(id) {
    state.panelItems = state.panelItems.filter(function (item) {
      return item.id !== id;
    });
    state.pageItems = state.pageItems.filter(function (item) {
      return item.id !== id;
    });
  }

  /* ------------------------------------------------------------------ */
  /* Actions                                                             */
  /* ------------------------------------------------------------------ */

  async function markRead(id, options) {
    var item = findItem(id);
    if (!item || item.is_read) return true;
    if (item.user_id !== state.user.id) return true;

    var wasUnread = !item.is_read;
    updateItemEverywhere(id, { is_read: true, read_at: new Date().toISOString() });
    if (wasUnread) state.unread = Math.max(0, state.unread - 1);
    renderBadge();
    if (!options || options.silent !== true) {
      renderPanel();
      renderPage();
    }

    var res = await state.client
      .from('notifications')
      .update({ is_read: true, read_at: new Date().toISOString() })
      .eq('id', id)
      .eq('user_id', state.user.id);

    if (res.error) {
      console.error('Mark read failed:', res.error);
      updateItemEverywhere(id, { is_read: false, read_at: null });
      state.unread += 1;
      renderAll();
      showErrorOnce('Could not update that notification.');
      return false;
    }
    return true;
  }

  async function markAllRead() {
    if (state.unread === 0 || state.busy) return;
    state.busy = true;
    renderAll();

    var previousItems = JSON.parse(JSON.stringify(state.panelItems));
    var previousPage = JSON.parse(JSON.stringify(state.pageItems));
    var previousUnread = state.unread;

    state.panelItems.forEach(function (item) {
      if (item.user_id === state.user.id) item.is_read = true;
    });
    state.pageItems.forEach(function (item) {
      if (item.user_id === state.user.id) item.is_read = true;
    });
    state.unread = 0;
    renderAll();

    var res = await state.client
      .from('notifications')
      .update({ is_read: true, read_at: new Date().toISOString() })
      .eq('user_id', state.user.id)
      .eq('is_read', false);

    state.busy = false;

    if (res.error) {
      console.error('Mark all read failed:', res.error);
      state.panelItems = previousItems;
      state.pageItems = previousPage;
      state.unread = previousUnread;
      renderAll();
      showErrorOnce('Could not mark all notifications as read.');
      return;
    }

    renderAll();
    toast('All caught up', 'Every notification in your inbox is marked as read.', 'success');
  }

  async function deleteNotification(id) {
    if (state.busy) return;
    var item = findItem(id);
    if (!item) return;
    state.busy = true;
    renderAll();

    var res = await state.client.from('notifications').delete().eq('id', id);
    state.busy = false;

    if (res.error) {
      console.error('Delete notification failed:', res.error);
      renderAll();
      showErrorOnce('Could not delete that notification.');
      return;
    }

    if (item.user_id === state.user.id && !item.is_read) {
      state.unread = Math.max(0, state.unread - 1);
    }
    removeItemEverywhere(id);
    renderAll();
  }

  async function clearAll() {
    if (state.busy || state.unread === 0 && state.pageItems.length === 0) return;

    var confirmed = await askConfirm({
      title: 'Clear all notifications?',
      body:
        'This permanently deletes <strong>all notifications in your inbox</strong>. ' +
        'It does not remove assignments, notes, marks, or announcements.',
      confirmText: 'Clear all',
      danger: true
    });
    if (!confirmed) return;

    state.busy = true;
    renderAll();

    var res = await state.client
      .from('notifications')
      .delete()
      .eq('user_id', state.user.id);

    state.busy = false;

    if (res.error) {
      console.error('Clear all notifications failed:', res.error);
      renderAll();
      showErrorOnce('Could not clear notifications.');
      return;
    }

    state.panelItems = [];
    state.pageItems = [];
    state.unread = 0;
    state.hasMore = false;
    renderAll();
    toast('Notifications cleared', 'Your inbox is empty.', 'success');
  }

  function openNotification(id) {
    var item = findItem(id);
    if (!item) return;

    if (item.user_id === state.user.id && !item.is_read) {
      markRead(id, { silent: true });
    }

    if (item.entity_type === 'announcement' && item.metadata && item.metadata.announcement_id) {
      closePanel();
      openAnnouncementDetail(item);
      return;
    }

    var link = validViewId(item.link_view);
    if (link) {
      closePanel();
      navigateToView(link);
      return;
    }

    closePanel();
    openGenericDetail(item);
  }

  /* ------------------------------------------------------------------ */
  /* Panel open / close                                                  */
  /* ------------------------------------------------------------------ */

  function isPanelOpen() {
    var panel = byId('bp-notification-panel');
    return !!(panel && panel.classList.contains('is-open'));
  }

  function openPanel() {
    var panel = byId('bp-notification-panel');
    var trigger = byId('bp-notification-trigger');
    if (!panel || !trigger) return;

    closeAccountMenu();
    closeMobileSidebar();

    panel.classList.add('is-open');
    panel.setAttribute('aria-hidden', 'false');
    trigger.classList.add('is-active');
    trigger.setAttribute('aria-expanded', 'true');

    if (!state.unavailable) fetchNotifications({ silent: state.panelItems.length > 0 });
  }

  function closePanel() {
    var panel = byId('bp-notification-panel');
    var trigger = byId('bp-notification-trigger');
    if (panel) {
      panel.classList.remove('is-open');
      panel.setAttribute('aria-hidden', 'true');
    }
    if (trigger) {
      trigger.classList.remove('is-active');
      trigger.setAttribute('aria-expanded', 'false');
    }
  }

  function togglePanel() {
    if (isPanelOpen()) closePanel();
    else openPanel();
  }

  /* ------------------------------------------------------------------ */
  /* Modals                                                              */
  /* ------------------------------------------------------------------ */

  function ensureDetailModal() {
    var existing = byId(DETAIL_MODAL_ID);
    if (existing) return existing;

    var wrapper = document.createElement('div');
    wrapper.id = DETAIL_MODAL_ID;
    wrapper.className = 'nb-modal-backdrop';
    wrapper.style.display = 'none';
    wrapper.setAttribute('role', 'dialog');
    wrapper.setAttribute('aria-modal', 'true');
    wrapper.setAttribute('aria-labelledby', 'bp-notif-detail-title');
    wrapper.innerHTML =
      '<div class="nb-modal" style="max-width: 560px;">' +
      '<div class="nb-modal-header">' +
      '<div class="bp-notif-detail-head">' +
      '<span id="bp-notif-detail-icon" class="bp-notif-detail-icon" data-type="system">' +
      BELL_ICON +
      '</span>' +
      '<div>' +
      '<h3 id="bp-notif-detail-title" class="bp-notif-detail-title">Notification</h3>' +
      '<div id="bp-notif-detail-meta" class="bp-notif-detail-meta"></div>' +
      '</div>' +
      '</div>' +
      '<button type="button" id="bp-notif-detail-close" class="nb-modal-close" aria-label="Close notification">' +
      CLOSE_ICON +
      '</button>' +
      '</div>' +
      '<div class="nb-modal-body">' +
      '<div id="bp-notif-detail-event" class="bp-notif-detail-event" hidden></div>' +
      '<div id="bp-notif-detail-body" class="bp-notif-detail-body"></div>' +
      '</div>' +
      '<div class="nb-modal-footer">' +
      '<button type="button" id="bp-notif-detail-footer-close" class="nb-btn nb-btn-outline nb-btn-sm">Close</button>' +
      '</div>' +
      '</div>';
    document.body.appendChild(wrapper);

    function close() {
      wrapper.style.display = 'none';
    }
    byId('bp-notif-detail-close').addEventListener('click', close);
    byId('bp-notif-detail-footer-close').addEventListener('click', close);
    wrapper.addEventListener('click', function (event) {
      if (event.target === wrapper) close();
    });

    return wrapper;
  }

  function fillDetail(options) {
    var modal = ensureDetailModal();
    var opts = options || {};
    var type = opts.type || 'system';

    var icon = byId('bp-notif-detail-icon');
    if (icon) {
      icon.dataset.type = type;
      icon.innerHTML = iconFor(type);
    }

    var titleEl = byId('bp-notif-detail-title');
    if (titleEl) titleEl.textContent = opts.title || 'Notification';

    var metaEl = byId('bp-notif-detail-meta');
    if (metaEl) metaEl.textContent = opts.meta || '';

    var eventEl = byId('bp-notif-detail-event');
    if (eventEl) {
      if (opts.eventText) {
        eventEl.hidden = false;
        eventEl.textContent = opts.eventText;
      } else {
        eventEl.hidden = true;
        eventEl.textContent = '';
      }
    }

    var bodyEl = byId('bp-notif-detail-body');
    if (bodyEl) bodyEl.textContent = opts.body || '';

    modal.style.display = 'flex';
  }

  function openGenericDetail(item) {
    fillDetail({
      type: item.type,
      title: item.title,
      meta: typeLabel(item.type) + ' • ' + absoluteTime(item.created_at),
      body: item.message || 'No further details were included with this notification.'
    });
  }

  async function openAnnouncementDetail(notification, announcementRow) {
    var row = announcementRow || null;
    var announcementId =
      row && row.id
        ? row.id
        : notification && notification.metadata && notification.metadata.announcement_id;

    if (!row && announcementId && state.client) {
      var res = await state.client
        .from('announcements')
        .select('id, title, body, category, audience, event_at, created_at, is_published')
        .eq('id', announcementId)
        .maybeSingle();
      if (!res.error && res.data) row = res.data;
    }

    var base = notification || {};
    var category = (row && row.category) || (base.metadata && base.metadata.category) || 'announcement';
    var type =
      category === 'exam' ? 'exam' : category === 'deadline' ? 'deadline' : category === 'platform' ? 'platform' : 'announcement';

    var eventAt =
      (row && row.event_at) || (base.metadata && base.metadata.event_at) || null;

    fillDetail({
      type: type,
      title: (row && row.title) || base.title || 'Announcement',
      meta:
        typeLabel(type) +
        ' • ' +
        absoluteTime((row && row.created_at) || base.created_at) +
        (row && row.audience ? ' • Audience: ' + row.audience : ''),
      eventText: eventAt ? 'Event / deadline: ' + absoluteTime(eventAt) : '',
      body:
        (row && row.body) ||
        base.message ||
        'This announcement has no additional details.'
    });
  }

  function ensureConfirmModal() {
    var existing = byId(CONFIRM_MODAL_ID);
    var wrapper;
    if (existing) return existing;

    wrapper = document.createElement('div');
    wrapper.id = CONFIRM_MODAL_ID;
    wrapper.className = 'nb-modal-backdrop';
    wrapper.style.display = 'none';
    wrapper.setAttribute('role', 'dialog');
    wrapper.setAttribute('aria-modal', 'true');
    wrapper.setAttribute('aria-labelledby', 'bp-notif-confirm-title');
    wrapper.innerHTML =
      '<div class="nb-modal" style="max-width: 430px;">' +
      '<div class="nb-modal-header">' +
      '<h3 id="bp-notif-confirm-title" class="nb-modal-title">Are you sure?</h3>' +
      '<button type="button" id="bp-notif-confirm-close" class="nb-modal-close" aria-label="Close confirmation">' +
      CLOSE_ICON +
      '</button>' +
      '</div>' +
      '<div class="nb-modal-body">' +
      '<p id="bp-notif-confirm-body" class="bp-notif-confirm-text"></p>' +
      '</div>' +
      '<div class="nb-modal-footer">' +
      '<button type="button" id="bp-notif-confirm-cancel" class="nb-btn nb-btn-outline nb-btn-sm">Cancel</button>' +
      '<button type="button" id="bp-notif-confirm-ok" class="nb-btn nb-btn-danger nb-btn-sm">Confirm</button>' +
      '</div>' +
      '</div>';
    document.body.appendChild(wrapper);

    wrapper.addEventListener('click', function (event) {
      if (event.target === wrapper && state.confirmResolver) resolveConfirm(false);
    });

    return wrapper;
  }

  function resolveConfirm(value) {
    var resolver = state.confirmResolver;
    var handlers = state.confirmHandlers;
    var modal = byId(CONFIRM_MODAL_ID);
    state.confirmResolver = null;
    state.confirmHandlers = null;
    if (modal) modal.style.display = 'none';
    if (handlers) {
      if (handlers.ok && handlers.okBtn) handlers.okBtn.removeEventListener('click', handlers.ok);
      if (handlers.cancel && handlers.cancelBtn) handlers.cancelBtn.removeEventListener('click', handlers.cancel);
      if (handlers.close && handlers.closeBtn) handlers.closeBtn.removeEventListener('click', handlers.close);
    }
    if (resolver) resolver(value);
  }

  function askConfirm(options) {
    var modal = ensureConfirmModal();
    var opts = options || {};

    var titleEl = byId('bp-notif-confirm-title');
    var bodyEl = byId('bp-notif-confirm-body');
    var okBtn = byId('bp-notif-confirm-ok');
    var cancelBtn = byId('bp-notif-confirm-cancel');
    var closeBtn = byId('bp-notif-confirm-close');

    if (titleEl) titleEl.textContent = opts.title || 'Are you sure?';
    if (bodyEl) bodyEl.innerHTML = opts.body || '';
    if (okBtn) {
      okBtn.textContent = opts.confirmText || 'Confirm';
      okBtn.className = 'nb-btn nb-btn-sm ' + (opts.danger ? 'nb-btn-danger' : 'nb-btn-primary');
    }

    if (state.confirmResolver) resolveConfirm(false);

    modal.style.display = 'flex';
    if (okBtn) okBtn.focus();

    return new Promise(function (resolve) {
      state.confirmResolver = resolve;

      function onOk() {
        resolveConfirm(true);
      }
      function onCancel() {
        resolveConfirm(false);
      }

      state.confirmHandlers = {
        ok: onOk,
        cancel: onCancel,
        close: onCancel,
        okBtn: okBtn,
        cancelBtn: cancelBtn,
        closeBtn: closeBtn
      };

      if (okBtn) okBtn.addEventListener('click', onOk);
      if (cancelBtn) cancelBtn.addEventListener('click', onCancel);
      if (closeBtn) closeBtn.addEventListener('click', onCancel);
    });
  }

  /* ------------------------------------------------------------------ */
  /* Admin announcements                                                 */
  /* ------------------------------------------------------------------ */

  function announcementCategoryType(category) {
    if (category === 'exam') return 'exam';
    if (category === 'deadline') return 'deadline';
    if (category === 'platform') return 'platform';
    return 'announcement';
  }

  function announcementMarkup(row) {
    var type = announcementCategoryType(row.category);
    var eventAt = row.event_at ? absoluteTime(row.event_at) : '';
    var published = !!row.is_published;

    return (
      '<div class="bp-notif-announce-item' +
      (published ? '' : ' is-unpublished') +
      '" data-announcement-id="' +
      escapeHtml(row.id) +
      '">' +
      '<div class="bp-notif-announce-head">' +
      '<div>' +
      '<div class="bp-notif-announce-title">' +
      escapeHtml(row.title) +
      '</div>' +
      '<div class="bp-notif-announce-body">' +
      escapeHtml(row.body || '') +
      '</div>' +
      '</div>' +
      '<div class="bp-notif-announce-actions">' +
      '<button type="button" class="bp-notif-icon-btn" data-announcement-action="view" data-announcement-id="' +
      escapeHtml(row.id) +
      '" title="Preview announcement" aria-label="Preview announcement">' +
      EYE_ICON +
      '</button>' +
      '<button type="button" class="bp-notif-icon-btn" data-announcement-action="toggle" data-announcement-id="' +
      escapeHtml(row.id) +
      '" title="' +
      (published ? 'Unpublish' : 'Publish') +
      '" aria-label="' +
      (published ? 'Unpublish announcement' : 'Publish announcement') +
      '">' +
      (published ? CLOSE_ICON : CHECK_ICON) +
      '</button>' +
      '<button type="button" class="bp-notif-icon-btn is-danger" data-announcement-action="delete" data-announcement-id="' +
      escapeHtml(row.id) +
      '" title="Delete announcement" aria-label="Delete announcement">' +
      TRASH_ICON +
      '</button>' +
      '</div>' +
      '</div>' +
      '<div class="bp-notif-announce-meta">' +
      '<span class="bp-notif-chip">' +
      escapeHtml(type) +
      '</span>' +
      '<span class="bp-notif-chip">' +
      escapeHtml(row.audience || 'all') +
      '</span>' +
      '<span class="bp-notif-chip ' +
      (published ? 'is-live' : 'is-draft') +
      '">' +
      (published ? 'Published' : 'Unpublished') +
      '</span>' +
      (eventAt ? '<span>Event: ' + escapeHtml(eventAt) + '</span>' : '') +
      '<span>' +
      escapeHtml(relativeTime(row.created_at)) +
      '</span>' +
      '</div>' +
      '</div>'
    );
  }

  function renderAnnouncements() {
    var list = byId('admin-announcement-list');
    if (!list) return;

    if (state.announcementsLoading) {
      list.innerHTML =
        '<div class="bp-notif-unavailable">Loading announcements...</div>';
      return;
    }

    if (state.announcementsUnavailable) {
      list.innerHTML =
        '<div class="bp-notif-unavailable"><strong>Announcements table not found</strong>Apply <code>database/block_22_smart_notifications.sql</code> in Supabase to enable announcements.</div>';
      return;
    }

    if (!state.announcements.length) {
      list.innerHTML =
        '<div class="bp-notif-empty"><span class="bp-notif-empty-icon">' +
        ICONS.announcement +
        '</span><div class="bp-notif-empty-title">No announcements yet</div><div class="bp-notif-empty-text">Compose the first college announcement. Published notices fan out to the selected audience instantly.</div></div>';
      return;
    }

    list.innerHTML = state.announcements
      .map(function (row) {
        return announcementMarkup(row);
      })
      .join('');
  }

  async function loadAnnouncements() {
    if (!state.client || state.role !== 'admin') return;
    state.announcementsLoading = true;
    state.announcementsUnavailable = false;
    renderAnnouncements();

    var res = await state.client
      .from('announcements')
      .select('id, title, body, category, audience, event_at, is_published, created_at')
      .order('created_at', { ascending: false })
      .limit(30);

    state.announcementsLoading = false;

    if (res.error) {
      if (isMissingTableError(res.error)) {
        state.announcementsUnavailable = true;
        state.announcements = [];
        renderAnnouncements();
        return;
      }
      console.error('Announcement load failed:', res.error);
      toast('Announcements', 'Could not load announcements.', 'danger');
      renderAnnouncements();
      return;
    }

    state.announcements = res.data || [];
    renderAnnouncements();
  }

  async function publishAnnouncement(event) {
    event.preventDefault();
    if (state.busy) return;

    var form = byId('admin-announcement-form');
    var titleEl = byId('announcement-title');
    var bodyEl = byId('announcement-body');
    var categoryEl = byId('announcement-category');
    var audienceEl = byId('announcement-audience');
    var eventAtEl = byId('announcement-event-at');
    var submitBtn = byId('announcement-publish-btn');

    if (!form || !titleEl || !bodyEl) return;

    var title = titleEl.value.trim();
    var body = bodyEl.value.trim();
    if (!title || !body) {
      toast('Announcement incomplete', 'Add a title and a message before publishing.', 'warning');
      return;
    }

    var eventAt = null;
    if (eventAtEl && eventAtEl.value) {
      var parsed = new Date(eventAtEl.value);
      if (!Number.isNaN(parsed.getTime())) eventAt = parsed.toISOString();
    }

    state.busy = true;
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Publishing...';
    }

    var payload = {
      title: title,
      body: body,
      category: categoryEl ? categoryEl.value : 'general',
      audience: audienceEl ? audienceEl.value : 'all',
      event_at: eventAt,
      is_published: true,
      published_by: state.user.id
    };

    var res = await state.client.from('announcements').insert(payload).select('id').single();

    state.busy = false;
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Publish Announcement';
    }

    if (res.error) {
      console.error('Publish announcement failed:', res.error);
      toast(
        'Could not publish announcement',
        isMissingTableError(res.error)
          ? 'Apply database/block_22_smart_notifications.sql in Supabase first.'
          : res.error.message || 'Please retry.',
        'danger'
      );
      return;
    }

    form.reset();
    if (categoryEl) categoryEl.value = 'general';
    if (audienceEl) audienceEl.value = 'all';

    toast('Announcement published', 'Realtime notifications were sent to the selected audience.', 'success');
    loadAnnouncements();
    scheduleRefresh(600);
  }

  async function toggleAnnouncement(id) {
    var row = null;
    state.announcements.some(function (item) {
      if (item.id === id) {
        row = item;
        return true;
      }
      return false;
    });
    if (!row || state.busy) return;

    state.busy = true;
    var next = !row.is_published;
    var res = await state.client.from('announcements').update({ is_published: next }).eq('id', id);
    state.busy = false;

    if (res.error) {
      console.error('Toggle announcement failed:', res.error);
      toast('Announcements', 'Could not update the announcement.', 'danger');
      return;
    }

    row.is_published = next;
    renderAnnouncements();
    toast(
      next ? 'Announcement published' : 'Announcement unpublished',
      next ? 'Audience notifications are being delivered.' : 'It is now hidden from the audience.',
      'success'
    );
    if (next) scheduleRefresh(600);
  }

  async function deleteAnnouncement(id) {
    var row = null;
    state.announcements.some(function (item) {
      if (item.id === id) {
        row = item;
        return true;
      }
      return false;
    });
    if (!row || state.busy) return;

    var confirmed = await askConfirm({
      title: 'Delete announcement?',
      body:
        'This permanently removes <strong>' +
        escapeHtml(row.title) +
        '</strong> and its notification entries. This cannot be undone.',
      confirmText: 'Delete',
      danger: true
    });
    if (!confirmed) return;

    state.busy = true;
    var res = await state.client.from('announcements').delete().eq('id', id);
    state.busy = false;

    if (res.error) {
      console.error('Delete announcement failed:', res.error);
      toast('Announcements', 'Could not delete the announcement.', 'danger');
      return;
    }

    // Remove the fan-out notifications so no dead links remain.
    state.client
      .from('notifications')
      .delete()
      .eq('entity_type', 'announcement')
      .eq('entity_id', id)
      .then(function (cleanup) {
        if (cleanup.error) console.warn('Announcement notification cleanup skipped:', cleanup.error);
      });

    state.announcements = state.announcements.filter(function (item) {
      return item.id !== id;
    });
    renderAnnouncements();
    toast('Announcement deleted', 'The notice and its notifications were removed.', 'success');
    scheduleRefresh(350);
  }

  function findAnnouncement(id) {
    var row = null;
    state.announcements.some(function (item) {
      if (item.id === id) {
        row = item;
        return true;
      }
      return false;
    });
    return row;
  }

  /* ------------------------------------------------------------------ */
  /* Realtime + lifecycle                                                */
  /* ------------------------------------------------------------------ */

  function subscribeRealtime() {
    if (!state.client || !state.client.channel) return;

    try {
      if (state.realtimeChannel) {
        state.client.removeChannel(state.realtimeChannel);
        state.realtimeChannel = null;
      }

      var channel = state.client.channel('cb-notifications-' + state.user.id);
      var config = {
        event: '*',
        schema: 'public',
        table: 'notifications'
      };

      if (state.role !== 'admin') {
        config.filter = 'user_id=eq.' + state.user.id;
      }

      channel.on('postgres_changes', config, function (payload) {
        if (payload && payload.eventType === 'INSERT' && payload.new && payload.new.id) {
          var item = payload.new;
          if (item.user_id === state.user.id && !item.is_read) {
            state.highlightIds[item.id] = true;
            window.setTimeout(function () {
              delete state.highlightIds[item.id];
              renderAll();
            }, 5000);
          }
        }
        scheduleRefresh(payload && payload.eventType === 'INSERT' ? 220 : 600);
      });

      channel.subscribe(function (status) {
        if (status === 'SUBSCRIBED') {
          fetchNotifications({ silent: true });
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          scheduleRefresh(4000);
        }
      });

      state.realtimeChannel = channel;
    } catch (error) {
      console.warn('Realtime notifications unavailable, using focus refresh:', error);
    }
  }

  function bindLifecycle() {
    window.addEventListener('focus', function () {
      if (document.visibilityState === 'visible') scheduleRefresh(500);
    });

    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') scheduleRefresh(500);
    });

    window.addEventListener('online', function () {
      scheduleRefresh(600);
    });

    window.setInterval(function () {
      if (document.visibilityState === 'visible' && !state.unavailable) {
        fetchNotifications({ silent: true });
      }
    }, 60000);
  }

  /* ------------------------------------------------------------------ */
  /* Event binding                                                       */
  /* ------------------------------------------------------------------ */

  function handleListClick(event) {
    var actionBtn = event.target.closest('[data-notif-action]');
    if (actionBtn) {
      event.preventDefault();
      event.stopPropagation();
      var action = actionBtn.getAttribute('data-notif-action');
      var actionId = actionBtn.getAttribute('data-notif-id');
      if (!actionId) return;
      if (action === 'mark-read') markRead(actionId);
      else if (action === 'delete') deleteNotification(actionId);
      return;
    }

    var openEl = event.target.closest('[data-notif-open]');
    if (openEl) {
      event.preventDefault();
      openNotification(openEl.getAttribute('data-notif-open'));
    }
  }

  function handleListKeydown(event) {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    var target = event.target;
    if (!target || target.tagName === 'BUTTON') return;
    var openEl = target.closest('[data-notif-open]');
    if (!openEl) return;
    event.preventDefault();
    openNotification(openEl.getAttribute('data-notif-open'));
  }

  function bindUI() {
    var trigger = byId('bp-notification-trigger');
    var panel = byId('bp-notification-panel');
    var panelList = byId('bp-notification-list');
    var pageList = byId('bp-notification-page-list');
    var markAll = byId('bp-notification-mark-all');
    var pageMarkAll = byId('bp-notif-page-mark-all');
    var pageClear = byId('bp-notif-page-clear');
    var viewAll = byId('bp-notification-view-all');
    var loadMore = byId('bp-notif-load-more');
    var adminToggle = byId('bp-notif-admin-all');

    if (trigger) {
      trigger.addEventListener('click', function (event) {
        event.preventDefault();
        event.stopPropagation();
        togglePanel();
      });
    }

    if (panel) {
      panel.addEventListener('click', function (event) {
        event.stopPropagation();
      });
    }

    document.addEventListener('click', function (event) {
      if (!isPanelOpen()) return;
      if (panel && panel.contains(event.target)) return;
      if (trigger && trigger.contains(event.target)) return;
      closePanel();
    });

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') {
        closePanel();
        var detail = byId(DETAIL_MODAL_ID);
        if (detail) detail.style.display = 'none';
        if (state.confirmResolver) resolveConfirm(false);
      }
    });

    if (panelList) {
      panelList.addEventListener('click', handleListClick);
      panelList.addEventListener('keydown', handleListKeydown);
    }
    if (pageList) {
      pageList.addEventListener('click', handleListClick);
      pageList.addEventListener('keydown', handleListKeydown);
    }

    if (markAll) markAll.addEventListener('click', markAllRead);
    if (pageMarkAll) pageMarkAll.addEventListener('click', markAllRead);
    if (pageClear) pageClear.addEventListener('click', clearAll);

    if (viewAll) {
      viewAll.addEventListener('click', function () {
        closePanel();
        var opened = navigateToView('notifications');
        if (opened) {
          state.limit = 40;
          fetchNotifications({ silent: false });
        }
      });
    }

    if (loadMore) {
      loadMore.addEventListener('click', function () {
        state.limit += 40;
        fetchNotifications({ silent: true });
      });
    }

    if (adminToggle) {
      adminToggle.addEventListener('change', function () {
        state.adminAll = !!adminToggle.checked;
        state.limit = 40;
        fetchNotifications({ silent: false });
      });
    }

    document.querySelectorAll('[data-notif-filter]').forEach(function (tab) {
      tab.addEventListener('click', function () {
        var next = tab.getAttribute('data-notif-filter');
        if (!next || next === state.filter) return;
        state.filter = next === 'unread' ? 'unread' : 'all';
        document.querySelectorAll('[data-notif-filter]').forEach(function (el) {
          el.classList.toggle('is-active', el === tab);
          el.setAttribute('aria-selected', el === tab ? 'true' : 'false');
        });
        renderPage();
      });
    });

    document.querySelectorAll('[data-bp-nav="notifications"]').forEach(function (navBtn) {
      navBtn.addEventListener('click', function () {
        scheduleRefresh(120);
      });
    });

    // Admin announcements
    var announcementForm = byId('admin-announcement-form');
    var announcementList = byId('admin-announcement-list');
    var announcementRefresh = byId('announcement-refresh-btn');

    if (announcementForm) announcementForm.addEventListener('submit', publishAnnouncement);
    if (announcementRefresh) announcementRefresh.addEventListener('click', loadAnnouncements);

    if (announcementList) {
      announcementList.addEventListener('click', function (event) {
        var btn = event.target.closest('[data-announcement-action]');
        if (!btn) return;
        var action = btn.getAttribute('data-announcement-action');
        var id = btn.getAttribute('data-announcement-id');
        var row = findAnnouncement(id);
        if (!row) return;
        if (action === 'view') {
          openAnnouncementDetail(
            {
              type: announcementCategoryType(row.category),
              title: row.title,
              message: row.body,
              created_at: row.created_at,
              metadata: { announcement_id: row.id, category: row.category, event_at: row.event_at }
            },
            row
          );
        } else if (action === 'toggle') {
          toggleAnnouncement(id);
        } else if (action === 'delete') {
          deleteAnnouncement(id);
        }
      });
    }

    document.querySelectorAll('[data-bp-nav="announcements"]').forEach(function (navBtn) {
      navBtn.addEventListener('click', function () {
        loadAnnouncements();
      });
    });
  }

  /* ------------------------------------------------------------------ */
  /* Init                                                                */
  /* ------------------------------------------------------------------ */

  async function init(authContext) {
    if (state.initialized) return;
    if (!authContext || !authContext.client || !authContext.user) return;

    var trigger = byId('bp-notification-trigger');
    if (!trigger) return;

    state.client = authContext.client;
    state.user = authContext.user;
    state.profile = authContext.profile || {};
    state.role = String(state.profile.role || '').toLowerCase();
    state.initialized = true;

    bindUI();
    bindLifecycle();

    await fetchNotifications({ silent: false });
    subscribeRealtime();

    if (state.role === 'admin' && byId('admin-announcement-form')) {
      loadAnnouncements();
    }
  }

  window.CollegeBuddyNotifications = {
    init: init,
    refresh: function () {
      return fetchNotifications({ silent: true });
    },
    openPanel: openPanel,
    closePanel: closePanel,
    isPanelOpen: isPanelOpen
  };
})();
