/**
 * BVIMR College Buddy — Administrative Control Center (admin.js)
 * Strictly authenticated via auth-guard.js (role: 'admin').
 * Backed live by Supabase RLS & the 'admin-users' Edge Function.
 */
(function () {
  'use strict';

  let authCtx = null;

  let state = {
    feedback: [],
    feedbackHasAdminReply: false,
    modalTargetStatus: 'Pending',
    profiles: [],
    classes: [],
    subjects: [],
    enrollments: [],
    facultyAssignments: [],
    logs: [],
    searchQuery: '',
    directorySearch: '',
    activeFilter: 'all',
    selectedFeedbackId: null
  };

  document.addEventListener('DOMContentLoaded', () => {
    initAdminPortal();
  });

  function escapeHtml(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function csvCell(val) {
    let str = String(val ?? '');
    if (/^[=+\-@\t\r]/.test(str)) {
      str = "'" + str;
    }
    return '"' + str.replace(/"/g, '""') + '"';
  }

  function formatDateTime(iso) {
    if (!iso) return '--';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  function formatStatusLabel(value) {
    const raw = String(value || 'Pending').trim();
    if (!raw) return 'Pending';
    return raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
  }

  function addSystemLog(tag, message) {
    const now = new Date().toLocaleTimeString('en-IN', { hour12: false });
    state.logs.unshift({ time: now, tag, message });
    if (state.logs.length > 60) state.logs.pop();
    renderLogs();
  }

  function renderLogs() {
    const feed = document.getElementById('admin-log-feed');
    if (!feed) return;

    if (state.logs.length === 0) {
      feed.innerHTML = '<div class="log-entry"><span>Session log cleared. Administrative actions will appear here.</span></div>';
      return;
    }

    feed.innerHTML = state.logs
      .map((entry) => `
        <div class="log-entry">
          <span class="log-time">[${escapeHtml(entry.time)}]</span>
          <span class="log-badge-tag">${escapeHtml(entry.tag)}</span>
          <span>${escapeHtml(entry.message)}</span>
        </div>
      `)
      .join('');
  }

  async function initAdminPortal() {
    if (!window.CollegeBuddyAuth || typeof window.CollegeBuddyAuth.requireRole !== 'function') {
      return;
    }

    authCtx = await window.CollegeBuddyAuth.requireRole('admin');
    if (!authCtx) return;

    if (window.CollegeBuddyNotifications) {
      window.CollegeBuddyNotifications.init(authCtx);
    }

    const pillText = document.getElementById('supabase-pill-text');
    const displayName = authCtx.profile.full_name || authCtx.user.email || 'Admin';
    if (pillText) {
      pillText.textContent = `Admin: ${displayName}`;
    }

    const avatarEl = document.getElementById('admin-avatar-initials');
    const topbarNameEl = document.getElementById('admin-topbar-name');
    const accNameEl = document.getElementById('admin-acc-name');
    const accEmailEl = document.getElementById('admin-acc-email');
    const accErpEl = document.getElementById('admin-acc-erp');
    const accHostEl = document.getElementById('admin-acc-db-host');

    if (topbarNameEl) topbarNameEl.textContent = displayName;
    if (accNameEl) accNameEl.textContent = displayName;
    if (accEmailEl) accEmailEl.textContent = authCtx.profile.email || authCtx.user.email || '—';
    if (accErpEl) accErpEl.textContent = authCtx.profile.erp_id || 'ADMIN';
    if (avatarEl) {
      const parts = String(displayName).trim().split(/\s+/);
      avatarEl.textContent = parts.length >= 2
        ? `${parts[0][0]}${parts[1][0]}`.toUpperCase()
        : String(displayName).slice(0, 2).toUpperCase();
    }

    const dbStatusEl = document.getElementById('stat-db-status');
    const dbHostEl = document.getElementById('stat-db-host');
    const resolvedCfg = getResolvedSupabaseConfig();
    if (dbStatusEl) dbStatusEl.textContent = 'Live / RLS Secured';
    if (resolvedCfg && resolvedCfg.url) {
      let hostLabel = resolvedCfg.url;
      try {
        hostLabel = new URL(resolvedCfg.url).hostname;
      } catch (_) {}
      if (dbHostEl) dbHostEl.textContent = hostLabel;
      if (accHostEl) accHostEl.textContent = hostLabel;
    }

    addSystemLog('AUTH', `Verified Admin session for ${authCtx.profile.full_name || authCtx.user.email} (${authCtx.user.id.slice(0, 8)}...)`);

    setupEventListeners();
    await loadAllAdminData();
  }

  function setupEventListeners() {
    // Account page quick triggers & console view sync
    document.getElementById('btn-account-add-student')?.addEventListener('click', () => openAddUserModal('student'));
    document.getElementById('btn-account-add-faculty')?.addEventListener('click', () => openAddUserModal('faculty'));
    document.getElementById('btn-admin-account-refresh')?.addEventListener('click', () => {
      loadAllAdminData();
      if (window.CollegeBuddyNotifications) {
        window.CollegeBuddyNotifications.refresh();
      }
    });

    // Directory search
    document.getElementById('directory-search-input')?.addEventListener('input', (e) => {
      state.directorySearch = e.target.value.trim().toLowerCase();
      renderDirectories();
    });

    // Search & filter pills
    document.getElementById('admin-search-input')?.addEventListener('input', (e) => {
      state.searchQuery = e.target.value.trim().toLowerCase();
      renderFeedbackTable();
    });

    document.querySelectorAll('.filter-pill-btn').forEach((btn) => {
      btn.addEventListener('click', function () {
        document.querySelectorAll('.filter-pill-btn').forEach((b) => b.classList.remove('active'));
        this.classList.add('active');
        state.activeFilter = this.getAttribute('data-filter') || 'all';
        renderFeedbackTable();
      });
    });

    document.getElementById('btn-reset-filters')?.addEventListener('click', () => {
      state.searchQuery = '';
      state.activeFilter = 'all';
      const searchEl = document.getElementById('admin-search-input');
      if (searchEl) searchEl.value = '';
      document.querySelectorAll('.filter-pill-btn').forEach((b) => {
        b.classList.toggle('active', b.getAttribute('data-filter') === 'all');
      });
      renderFeedbackTable();
    });

    document.getElementById('btn-refresh-feedback')?.addEventListener('click', () => loadAllAdminData());
    document.getElementById('btn-refresh-all')?.addEventListener('click', () => {
      loadAllAdminData();
      if (window.CollegeBuddyNotifications) {
        window.CollegeBuddyNotifications.refresh();
      }
    });
    document.getElementById('btn-export-feedback-csv')?.addEventListener('click', exportFeedbackCSV);

    // User directory tabs
    document.getElementById('tab-students-btn')?.addEventListener('click', () => switchDirectoryTab('students'));
    document.getElementById('tab-faculty-btn')?.addEventListener('click', () => switchDirectoryTab('faculty'));

    // Feedback details modal
    document.getElementById('modal-close-btn')?.addEventListener('click', closeFeedbackModal);
    document.getElementById('modal-footer-close')?.addEventListener('click', closeFeedbackModal);
    document.getElementById('modal-save-reply-btn')?.addEventListener('click', handleSaveFeedbackResolution);
    document.getElementById('modal-delete-btn')?.addEventListener('click', handleDeleteFeedback);

    document.querySelectorAll('.btn-modal-status').forEach((btn) => {
      btn.addEventListener('click', function () {
        const status = this.getAttribute('data-status');
        if (status) handleQuickFeedbackStatus(status);
      });
    });

    // Add user (Student or Faculty) modal
    document.getElementById('btn-open-add-user-modal')?.addEventListener('click', () => openAddUserModal('student'));
    document.getElementById('btn-add-user-modal-trigger')?.addEventListener('click', () => openAddUserModal('student'));
    document.getElementById('btn-add-faculty-modal-trigger')?.addEventListener('click', () => openAddUserModal('faculty'));
    document.getElementById('new-user-role')?.addEventListener('change', syncAddUserModalFields);
    document.getElementById('add-user-close-btn')?.addEventListener('click', closeAddUserModal);
    document.getElementById('add-user-cancel-btn')?.addEventListener('click', closeAddUserModal);
    document.getElementById('add-user-form')?.addEventListener('submit', handleProvisionUser);

    // Clear logs display
    document.getElementById('btn-clear-logs')?.addEventListener('click', () => {
      state.logs = [];
      renderLogs();
    });

    // Close modals on backdrop click or Escape
    document.getElementById('feedback-details-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'feedback-details-modal') closeFeedbackModal();
    });
    document.getElementById('add-user-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'add-user-modal') closeAddUserModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeFeedbackModal();
        closeAddUserModal();
      }
    });
  }

  function switchDirectoryTab(tab) {
    const sBtn = document.getElementById('tab-students-btn');
    const fBtn = document.getElementById('tab-faculty-btn');
    const sPanel = document.getElementById('tab-students-panel');
    const fPanel = document.getElementById('tab-faculty-panel');

    const isStudents = tab === 'students';
    if (sBtn) {
      sBtn.classList.toggle('active', isStudents);
      sBtn.setAttribute('aria-selected', String(isStudents));
    }
    if (fBtn) {
      fBtn.classList.toggle('active', !isStudents);
      fBtn.setAttribute('aria-selected', String(!isStudents));
    }
    if (sPanel) sPanel.style.display = isStudents ? 'block' : 'none';
    if (fPanel) fPanel.style.display = isStudents ? 'none' : 'block';
  }

  async function loadAllAdminData() {
    const client = authCtx.client;
    const loadingEl = document.getElementById('table-loading-state');
    const errorEl = document.getElementById('table-error-state');
    const errorMsgEl = document.getElementById('table-error-msg');

    if (loadingEl) loadingEl.style.display = 'flex';
    if (errorEl) errorEl.style.display = 'none';

    try {
      const [fbRes, profRes, clsRes, subjRes, enrRes, faRes] = await Promise.all([
        client.from('feedback').select('*').order('created_at', { ascending: false }),
        client.from('profiles').select('id, role, full_name, erp_id, email, phone, created_at').order('created_at', { ascending: false }),
        client.from('classes').select('id, name, course, year, section').order('name', { ascending: true }),
        client.from('subjects').select('id, class_id, name, code').order('name', { ascending: true }),
        client.from('student_enrollments').select('id, student_id, class_id, roll_number'),
        client.from('faculty_assignments').select('id, faculty_id, subject_id')
      ]);

      if (fbRes.error) {
        if (errorEl && errorMsgEl) {
          errorEl.style.display = 'flex';
          errorMsgEl.textContent = fbRes.error.message || 'Unable to fetch feedback rows.';
        }
        state.feedback = [];
        state.feedbackHasAdminReply = false;
      } else {
        const fbRows = fbRes.data || [];
        state.feedbackHasAdminReply = fbRows.some((r) => Object.prototype.hasOwnProperty.call(r, 'admin_reply'));
        state.feedback = fbRows.map(normalizeFeedbackRow);
      }

      if (profRes.error) throw profRes.error;
      if (clsRes.error) throw clsRes.error;
      if (subjRes.error) throw subjRes.error;
      if (enrRes.error) throw enrRes.error;
      if (faRes.error) throw faRes.error;

      state.profiles = profRes.data || [];
      state.classes = clsRes.data || [];
      state.subjects = subjRes.data || [];
      state.enrollments = enrRes.data || [];
      state.facultyAssignments = faRes.data || [];

      populateClassOptionsInModal();
      renderKPIStats();
      renderFeedbackTable();
      renderDirectories();

      addSystemLog(
        'SYNC',
        `Loaded ${state.feedback.length} feedback items, ${state.profiles.length} user profiles, ${state.classes.length} classes, ${state.subjects.length} subjects.`
      );
    } catch (err) {
      console.error('Admin sync error:', err);
      addSystemLog('ERROR', err.message || 'Supabase sync failure');
      showToast('Database sync error: ' + (err.message || 'Check RLS policies'), 'error');
    } finally {
      if (loadingEl) loadingEl.style.display = 'none';
    }
  }

  function normalizeFeedbackRow(row) {
    return {
      id: row.id,
      student_name: row.student_name || row.name || 'Anonymous Student',
      roll_no: row.roll_no || row.erp_id || '',
      rating: Math.max(0, Math.min(5, Number(row.rating) || 0)),
      category: row.category || row.feature || 'General',
      opinion: row.message || row.comment || row.opinion || '',
      status: formatStatusLabel(row.status),
      admin_reply: row.admin_reply || '',
      created_at: row.created_at
    };
  }

  function renderKPIStats() {
    const totalEl = document.getElementById('stat-total-feedback');
    const avgEl = document.getElementById('stat-avg-rating');
    const barEl = document.getElementById('stat-avg-progress-bar');
    const usersEl = document.getElementById('stat-active-users');
    const usersSubEl = document.getElementById('stat-active-users-sub');

    const totalFb = state.feedback.length;
    if (totalEl) totalEl.textContent = String(totalFb);

    const rated = state.feedback.filter((f) => f.rating > 0);
    const avg = rated.length > 0
      ? (rated.reduce((sum, f) => sum + f.rating, 0) / rated.length).toFixed(1)
      : '0.0';

    if (avgEl) avgEl.textContent = `${avg} ★`;
    if (barEl) barEl.style.width = `${Math.round((Number(avg) / 5) * 100)}%`;

    const studentCount = state.profiles.filter((p) => p.role === 'student').length;
    const facultyCount = state.profiles.filter((p) => p.role === 'faculty').length;
    const adminCount = state.profiles.filter((p) => p.role === 'admin').length;

    if (usersEl) usersEl.textContent = String(state.profiles.length);
    if (usersSubEl) {
      usersSubEl.textContent = `${studentCount} Students • ${facultyCount} Faculty • ${adminCount} Admin`;
    }
  }

  function getFilteredFeedback() {
    return state.feedback.filter((item) => {
      if (state.activeFilter === '5-star' && item.rating !== 5) return false;
      if (state.activeFilter === 'critical' && item.rating > 2) return false;
      if (state.activeFilter === 'pending' && item.status.toLowerCase() !== 'pending') return false;
      if (state.activeFilter === 'reviewed' && item.status.toLowerCase() !== 'reviewed') return false;
      if (state.activeFilter === 'resolved' && item.status.toLowerCase() !== 'resolved') return false;

      if (state.searchQuery) {
        const hay = `${item.student_name} ${item.roll_no} ${item.category} ${item.opinion} ${item.status}`.toLowerCase();
        if (!hay.includes(state.searchQuery)) return false;
      }
      return true;
    });
  }

  function renderFeedbackTable() {
    const tbody = document.getElementById('feedback-table-body');
    const emptyEl = document.getElementById('table-empty-state');
    const countEl = document.getElementById('results-count-text');
    if (!tbody) return;

    const list = getFilteredFeedback();
    if (countEl) {
      countEl.textContent = `Showing ${list.length} of ${state.feedback.length} submissions`;
    }

    if (list.length === 0) {
      tbody.innerHTML = '';
      if (emptyEl) emptyEl.style.display = 'flex';
      return;
    }

    if (emptyEl) emptyEl.style.display = 'none';

    tbody.innerHTML = list
      .map((item) => {
        const stars = '★'.repeat(item.rating) + '☆'.repeat(Math.max(0, 5 - item.rating));
        const stLower = item.status.toLowerCase();
        const badgeCls = stLower === 'resolved'
          ? 'nb-badge-sage'
          : stLower === 'reviewed'
            ? 'nb-badge-primary'
            : item.rating <= 2
              ? 'nb-badge-danger'
              : 'nb-badge-white';

        return `
          <tr>
            <td>
              <div style="font-weight: 800;">${escapeHtml(item.student_name)}</div>
              ${item.roll_no ? `<div style="font-size: 0.75rem; color: #52525b;">ID: ${escapeHtml(item.roll_no)}</div>` : ''}
            </td>
            <td><span class="star-rating">${escapeHtml(stars)}</span> <span style="font-size:0.75rem; font-weight:700;">(${item.rating}/5)</span></td>
            <td><span class="nb-badge nb-badge-white">${escapeHtml(item.category)}</span></td>
            <td>
              <div style="font-size: 0.9rem;">${escapeHtml(item.opinion || 'No message provided.')}</div>
              ${item.admin_reply ? `<div style="margin-top:0.35rem; font-size:0.78rem; color:#6b4423; background:#f9efe1; border:1px solid rgba(107, 68, 35, 0.20); padding:0.25rem 0.65rem; border-radius:10px;"><strong>Reply:</strong> ${escapeHtml(item.admin_reply)}</div>` : ''}
            </td>
            <td>
              <span class="nb-badge ${badgeCls}">${escapeHtml(item.status)}</span>
              <div style="font-size: 0.72rem; color: #52525b; margin-top: 0.25rem; white-space: nowrap;">${escapeHtml(formatDateTime(item.created_at))}</div>
            </td>
            <td style="text-align: right;">
              <button type="button" class="nb-btn nb-btn-sm nb-btn-primary" onclick="openFeedbackModal('${escapeHtml(String(item.id))}')">
                Inspect &amp; Reply
              </button>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  function openFeedbackModal(id) {
    const item = state.feedback.find((f) => String(f.id) === String(id));
    if (!item) return;

    state.selectedFeedbackId = item.id;
    state.modalTargetStatus = item.status || 'Pending';
    document.getElementById('modal-student-name').textContent = item.student_name;
    document.getElementById('modal-status-pill').textContent = state.modalTargetStatus;
    document.getElementById('modal-rating-stars').textContent = '★'.repeat(item.rating) + '☆'.repeat(Math.max(0, 5 - item.rating));
    document.getElementById('modal-category').textContent = item.category;
    document.getElementById('modal-timestamp').textContent = formatDateTime(item.created_at);
    document.getElementById('modal-opinion').textContent = item.opinion || 'No comment text provided.';

    const replyGroup = document.getElementById('modal-admin-reply-group');
    const replyInput = document.getElementById('modal-admin-reply');
    if (replyGroup) {
      replyGroup.style.display = state.feedbackHasAdminReply ? 'block' : 'none';
    }
    if (replyInput) {
      replyInput.value = item.admin_reply || '';
    }

    document.getElementById('feedback-details-modal')?.classList.add('active');
  }

  function closeFeedbackModal() {
    state.selectedFeedbackId = null;
    document.getElementById('feedback-details-modal')?.classList.remove('active');
  }

  async function handleQuickFeedbackStatus(newStatus) {
    if (!state.selectedFeedbackId) return;
    const statusLabel = formatStatusLabel(newStatus);
    try {
      const { error } = await authCtx.client
        .from('feedback')
        .update({ status: statusLabel })
        .eq('id', state.selectedFeedbackId);

      if (error) throw error;

      state.modalTargetStatus = statusLabel;
      const idx = state.feedback.findIndex((f) => String(f.id) === String(state.selectedFeedbackId));
      if (idx !== -1) state.feedback[idx].status = statusLabel;
      document.getElementById('modal-status-pill').textContent = statusLabel;
      renderFeedbackTable();
      addSystemLog('FEEDBACK', `Updated feedback #${state.selectedFeedbackId} status to ${statusLabel}.`);
      showToast(`Feedback status updated to ${statusLabel}.`, 'success');
    } catch (err) {
      console.error('Feedback status error:', err);
      showToast('Failed to update feedback status: ' + (err.message || 'RLS/Schema error'), 'error');
    }
  }

  async function handleSaveFeedbackResolution() {
    if (!state.selectedFeedbackId) return;
    const reply = document.getElementById('modal-admin-reply')?.value.trim() || '';

    try {
      const updates = {
        status: formatStatusLabel(state.modalTargetStatus || (reply ? 'Resolved' : 'Reviewed'))
      };
      if (state.feedbackHasAdminReply) {
        updates.admin_reply = reply;
        if (reply && updates.status === 'Pending') updates.status = 'Resolved';
      }

      const { error } = await authCtx.client
        .from('feedback')
        .update(updates)
        .eq('id', state.selectedFeedbackId);

      if (error) throw error;

      const idx = state.feedback.findIndex((f) => String(f.id) === String(state.selectedFeedbackId));
      if (idx !== -1) {
        if (state.feedbackHasAdminReply) {
          state.feedback[idx].admin_reply = updates.admin_reply || '';
        }
        state.feedback[idx].status = updates.status;
      }

      addSystemLog('FEEDBACK', `Saved status (${updates.status}) for feedback #${state.selectedFeedbackId}.`);
      closeFeedbackModal();
      renderFeedbackTable();
      showToast(`Feedback saved (${updates.status}).`, 'success');
    } catch (err) {
      console.error('Save resolution error:', err);
      showToast('Failed to save resolution: ' + (err.message || 'Database error'), 'error');
    }
  }

  async function handleDeleteFeedback() {
    if (!state.selectedFeedbackId) return;
    if (!confirm('Delete this feedback submission permanently from Supabase?')) return;

    try {
      const { data, error } = await authCtx.client
        .from('feedback')
        .delete()
        .eq('id', state.selectedFeedbackId)
        .select();

      if (error) throw error;
      if (!data || data.length === 0) {
        showToast('Delete not permitted by public.feedback RLS policy (audit preservation enabled).', 'error');
        addSystemLog('RLS', `Delete on feedback #${state.selectedFeedbackId} blocked by policy.`);
        return;
      }

      state.feedback = state.feedback.filter((f) => String(f.id) !== String(state.selectedFeedbackId));
      addSystemLog('FEEDBACK', `Deleted feedback #${state.selectedFeedbackId}.`);
      closeFeedbackModal();
      renderKPIStats();
      renderFeedbackTable();
      showToast('Feedback deleted.', 'success');
    } catch (err) {
      console.error('Delete feedback error:', err);
      showToast('Delete failed: ' + (err.message || 'RLS denies deletion on feedback.'), 'error');
    }
  }

  function exportFeedbackCSV() {
    if (state.feedback.length === 0) {
      showToast('No feedback records available to export.', 'info');
      return;
    }

    let csv = 'ID,Student Name,ERP / Roll No,Rating,Category,Status,Comment,Admin Reply,Created At\n';
    state.feedback.forEach((f) => {
      csv += [
        csvCell(f.id),
        csvCell(f.student_name),
        csvCell(f.roll_no),
        csvCell(f.rating),
        csvCell(f.category),
        csvCell(f.status),
        csvCell(f.opinion),
        csvCell(f.admin_reply),
        csvCell(f.created_at)
      ].join(',') + '\n';
    });

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `BVIMR_Feedback_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('Feedback CSV exported.', 'success');
  }

  function getClassDisplayLabel(cls) {
    if (!cls) return 'Class';
    return cls.name || `${cls.course || ''} Y${cls.year || ''}-${cls.section || ''}`.trim();
  }

  function getSubjectDisplayLabel(subj) {
    const cls = state.classes.find((c) => c.id === subj.class_id);
    const codePart = subj.code ? `${subj.code}: ` : '';
    const clsPart = cls ? ` (${getClassDisplayLabel(cls)})` : '';
    return `${codePart}${subj.name}${clsPart}`;
  }

  function renderDirectories() {
    renderStudentsDirectory();
    renderFacultyDirectory();
  }

  function renderStudentsDirectory() {
    const tbody = document.getElementById('students-table-body');
    if (!tbody) return;

    const classById = new Map(state.classes.map((c) => [c.id, c]));
    const q = state.directorySearch || '';
    const allStudents = state.profiles.filter((p) => p.role === 'student');
    const students = q
      ? allStudents.filter((student) => {
          const enrLabels = state.enrollments
            .filter((e) => e.student_id === student.id)
            .map((e) => getClassDisplayLabel(classById.get(e.class_id)))
            .join(' ');
          const hay = `${student.full_name || ''} ${student.erp_id || ''} ${student.email || ''} ${enrLabels}`.toLowerCase();
          return hay.includes(q);
        })
      : allStudents;

    if (students.length === 0) {
      tbody.innerHTML = `<tr><td colspan="4" style="text-align:center; padding:1.5rem;">${allStudents.length === 0 ? 'No student profiles found. Click "Add Student" to create one.' : 'No students match your search filter.'}</td></tr>`;
      return;
    }

    tbody.innerHTML = students
      .map((student) => {
        const studentEnrs = state.enrollments.filter((e) => e.student_id === student.id);
        const enrolledIds = new Set(studentEnrs.map((e) => e.class_id));
        const availableClasses = state.classes.filter((c) => !enrolledIds.has(c.id));

        const enrPills = studentEnrs.length > 0
          ? studentEnrs.map((enr) => {
              const cls = classById.get(enr.class_id);
              const label = getClassDisplayLabel(cls);
              return `
                <span class="nb-badge nb-badge-sage" style="display:inline-flex; align-items:center; gap:0.35rem; margin:0.15rem;">
                  ${escapeHtml(label)}
                  <button type="button" onclick="removeStudentEnrollment('${escapeHtml(enr.id)}')" title="Unenroll" style="background:transparent;border:none;font-weight:900;cursor:pointer;padding:0;line-height:1;">&times;</button>
                </span>
              `;
            }).join('')
          : '<span style="font-size:0.78rem; color:#71717a;">Not enrolled</span>';

        const enrollControl = availableClasses.length > 0
          ? `
            <div style="display:flex; gap:0.35rem; margin-top:0.35rem; align-items:center; flex-wrap:wrap;">
              <select id="enroll-select-${escapeHtml(student.id)}" class="nb-select" style="padding:0.25rem 0.5rem; font-size:0.78rem; min-width:130px; width:auto; flex:1 1 140px; margin:0; max-width:100%;">
                ${availableClasses.map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(getClassDisplayLabel(c))}</option>`).join('')}
              </select>
              <button type="button" class="nb-btn nb-btn-sm nb-btn-primary" style="padding:0.25rem 0.5rem; font-size:0.72rem;" onclick="enrollStudentInClass('${escapeHtml(student.id)}')">Enroll</button>
            </div>
          `
          : '';

        return `
          <tr>
            <td>
              <strong>${escapeHtml(student.full_name || 'Student')}</strong>
              <div style="font-size:0.75rem; color:#52525b;">ERP: ${escapeHtml(student.erp_id || '--')}</div>
            </td>
            <td>
              <div style="font-size:0.82rem;">${escapeHtml(student.email || '--')}</div>
              <select class="nb-select" style="padding:0.3rem 0.5rem; font-size:0.8rem; max-width:130px; margin:0.35rem 0 0;" onchange="changeUserRole('${escapeHtml(student.id)}', this.value, 'student')">
                <option value="student" selected>student</option>
                <option value="faculty">faculty</option>
                <option value="admin">admin</option>
              </select>
            </td>
            <td>${enrPills}</td>
            <td>
              ${enrollControl}
              <div style="margin-top:0.4rem;">
                <button type="button" class="nb-btn nb-btn-sm nb-btn-danger" onclick="deleteProfileRecord('${escapeHtml(student.id)}', '${escapeHtml(student.full_name || student.email || 'user')}')">
                  Delete
                </button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  function renderFacultyDirectory() {
    const tbody = document.getElementById('faculty-table-body');
    if (!tbody) return;

    const subjById = new Map(state.subjects.map((s) => [s.id, s]));
    const q = state.directorySearch || '';
    const allStaff = state.profiles.filter((p) => p.role === 'faculty' || p.role === 'admin');
    const staff = q
      ? allStaff.filter((member) => {
          const subjLabels = state.facultyAssignments
            .filter((fa) => fa.faculty_id === member.id)
            .map((fa) => {
              const s = subjById.get(fa.subject_id);
              return s ? getSubjectDisplayLabel(s) : '';
            })
            .join(' ');
          const hay = `${member.full_name || ''} ${member.erp_id || ''} ${member.email || ''} ${member.role || ''} ${subjLabels}`.toLowerCase();
          return hay.includes(q);
        })
      : allStaff;

    if (staff.length === 0) {
      tbody.innerHTML = `<tr><td colspan="4" style="text-align:center; padding:1.5rem;">${allStaff.length === 0 ? 'No faculty or admin profiles found.' : 'No faculty or admin profiles match your search filter.'}</td></tr>`;
      return;
    }

    tbody.innerHTML = staff
      .map((member) => {
        const isSelf = member.id === authCtx.user.id;
        const memberFas = state.facultyAssignments.filter((fa) => fa.faculty_id === member.id);
        const assignedSubjIds = new Set(memberFas.map((fa) => fa.subject_id));
        const availableSubjs = state.subjects.filter((s) => !assignedSubjIds.has(s.id));

        const subjPills = memberFas.length > 0
          ? memberFas.map((fa) => {
              const subj = subjById.get(fa.subject_id);
              const label = subj ? getSubjectDisplayLabel(subj) : 'Subject';
              return `
                <span class="nb-badge nb-badge-primary" style="display:inline-flex; align-items:center; gap:0.35rem; margin:0.15rem;">
                  ${escapeHtml(label)}
                  <button type="button" onclick="removeFacultyAssignment('${escapeHtml(fa.id)}')" title="Remove Subject" style="background:transparent;border:none;font-weight:900;cursor:pointer;padding:0;line-height:1;">&times;</button>
                </span>
              `;
            }).join('')
          : '<span style="font-size:0.78rem; color:#71717a;">None assigned</span>';

        const assignControl = member.role === 'faculty'
          ? (availableSubjs.length > 0
              ? `
                <div style="display:flex; gap:0.35rem; align-items:center; flex-wrap:wrap;">
                  <select id="assign-subj-select-${escapeHtml(member.id)}" class="nb-select" style="padding:0.25rem 0.5rem; font-size:0.78rem; min-width:150px; width:auto; flex:1 1 160px; margin:0; max-width:100%;">
                    ${availableSubjs.map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(getSubjectDisplayLabel(s))}</option>`).join('')}
                  </select>
                  <button type="button" class="nb-btn nb-btn-sm nb-btn-sage" style="padding:0.25rem 0.5rem; font-size:0.72rem;" onclick="assignSubjectToFaculty('${escapeHtml(member.id)}')">Assign</button>
                </div>
              `
              : '<span style="font-size:0.75rem; color:#52525b;">All subjects assigned</span>')
          : '<span class="nb-badge nb-badge-dark">Admin Console Role</span>';

        const roleSelect = isSelf
          ? `<span class="nb-badge nb-badge-dark">admin (You)</span>`
          : `
            <select class="nb-select" style="padding:0.3rem 0.5rem; font-size:0.8rem; max-width:130px; margin:0.35rem 0 0;" onchange="changeUserRole('${escapeHtml(member.id)}', this.value, '${escapeHtml(member.role)}')">
              <option value="student" ${member.role === 'student' ? 'selected' : ''}>student</option>
              <option value="faculty" ${member.role === 'faculty' ? 'selected' : ''}>faculty</option>
              <option value="admin" ${member.role === 'admin' ? 'selected' : ''}>admin</option>
            </select>
          `;

        const deleteBtn = isSelf
          ? '<span style="font-size:0.75rem; color:#71717a;">Active Session</span>'
          : `<button type="button" class="nb-btn nb-btn-sm nb-btn-danger" onclick="deleteProfileRecord('${escapeHtml(member.id)}', '${escapeHtml(member.full_name || member.email || 'user')}')">Delete</button>`;

        return `
          <tr>
            <td>
              <strong>${escapeHtml(member.full_name || 'Staff Member')}</strong>
              <div style="font-size:0.75rem; color:#52525b;">ERP: ${escapeHtml(member.erp_id || '--')}</div>
            </td>
            <td>
              <div style="font-size:0.82rem;">${escapeHtml(member.email || '--')}</div>
              ${roleSelect}
            </td>
            <td>${subjPills}</td>
            <td>
              ${assignControl}
              <div style="margin-top:0.4rem;">${deleteBtn}</div>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  async function enrollStudentInClass(studentId) {
    const sel = document.getElementById(`enroll-select-${studentId}`);
    const classId = sel?.value;
    if (!classId) return;

    const student = state.profiles.find((p) => p.id === studentId);
    const rollNumber = (student && student.erp_id) ? student.erp_id : studentId.slice(0, 8);

    try {
      const { error } = await authCtx.client
        .from('student_enrollments')
        .insert([{ student_id: studentId, class_id: classId, roll_number: rollNumber }]);

      if (error) throw error;
      addSystemLog('ENROLL', `Enrolled ${student?.full_name || studentId} into class ${classId}.`);
      showToast('Student enrolled in class.', 'success');
      await loadAllAdminData();
    } catch (err) {
      console.error('Enroll error:', err);
      showToast('Enrollment failed: ' + (err.message || 'RLS error'), 'error');
    }
  }

  async function removeStudentEnrollment(enrollmentId) {
    if (!confirm('Remove this class enrollment?')) return;
    try {
      const { error } = await authCtx.client
        .from('student_enrollments')
        .delete()
        .eq('id', enrollmentId);
      if (error) throw error;
      addSystemLog('ENROLL', `Removed enrollment ${enrollmentId}.`);
      showToast('Enrollment removed.', 'success');
      await loadAllAdminData();
    } catch (err) {
      console.error('Remove enrollment error:', err);
      showToast('Failed to remove enrollment: ' + (err.message || 'RLS error'), 'error');
    }
  }

  async function assignSubjectToFaculty(facultyId) {
    const sel = document.getElementById(`assign-subj-select-${facultyId}`);
    const subjectId = sel?.value;
    if (!subjectId) return;

    try {
      const { error } = await authCtx.client
        .from('faculty_assignments')
        .insert([{ faculty_id: facultyId, subject_id: subjectId }]);
      if (error) throw error;

      addSystemLog('ASSIGN', `Assigned subject ${subjectId} to faculty ${facultyId}.`);
      showToast('Subject assigned to faculty member.', 'success');
      await loadAllAdminData();
      switchDirectoryTab('faculty');
    } catch (err) {
      console.error('Assign subject error:', err);
      showToast('Assignment failed: ' + (err.message || 'RLS error'), 'error');
    }
  }

  async function removeFacultyAssignment(assignmentId) {
    if (!confirm('Unassign this subject from the faculty member?')) return;
    try {
      const { error } = await authCtx.client
        .from('faculty_assignments')
        .delete()
        .eq('id', assignmentId);
      if (error) throw error;

      addSystemLog('ASSIGN', `Removed faculty assignment ${assignmentId}.`);
      showToast('Subject unassigned.', 'success');
      await loadAllAdminData();
      switchDirectoryTab('faculty');
    } catch (err) {
      console.error('Unassign subject error:', err);
      showToast('Failed to unassign subject: ' + (err.message || 'RLS error'), 'error');
    }
  }

  async function changeUserRole(profileId, newRole, previousRole) {
    if (profileId === authCtx.user.id) {
      showToast('You cannot change your own active Admin role.', 'error');
      return;
    }
    if (!confirm(`Change user role from "${previousRole}" to "${newRole}"?`)) {
      renderDirectories();
      return;
    }

    try {
      const { error } = await authCtx.client
        .from('profiles')
        .update({ role: newRole })
        .eq('id', profileId);
      if (error) throw error;

      addSystemLog('ROLE', `Updated profile ${profileId} role: ${previousRole} -> ${newRole}.`);
      showToast(`Role updated to ${newRole}.`, 'success');
      await loadAllAdminData();
    } catch (err) {
      console.error('Role update error:', err);
      showToast('Failed to change role: ' + (err.message || 'RLS error'), 'error');
      renderDirectories();
    }
  }

  async function deleteProfileRecord(profileId, displayName) {
    if (profileId === authCtx.user.id) {
      showToast('You cannot delete your own active Admin profile.', 'error');
      return;
    }
    if (!confirm(`Delete profile "${displayName}" from public.profiles?`)) return;

    try {
      const { error } = await authCtx.client
        .from('profiles')
        .delete()
        .eq('id', profileId);
      if (error) throw error;

      addSystemLog('DELETE', `Deleted profile ${displayName} (${profileId}).`);
      showToast(`Deleted profile for ${displayName}.`, 'success');
      await loadAllAdminData();
    } catch (err) {
      console.error('Delete profile error:', err);
      showToast('Failed to delete profile: ' + (err.message || 'Check foreign key references or RLS.'), 'error');
    }
  }

  function populateClassOptionsInModal() {
    const classSel = document.getElementById('new-user-class');
    if (classSel) {
      const prev = classSel.value;
      classSel.innerHTML = '<option value="">Assign Class Later</option>' +
        state.classes.map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(getClassDisplayLabel(c))}</option>`).join('');
      if (prev) classSel.value = prev;
    }

    const subjSel = document.getElementById('new-user-subject');
    if (subjSel) {
      const prevSubj = subjSel.value;
      subjSel.innerHTML = '<option value="">Assign Subject Later</option>' +
        state.subjects.map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(getSubjectDisplayLabel(s))}</option>`).join('');
      if (prevSubj) subjSel.value = prevSubj;
    }
  }

  function syncAddUserModalFields() {
    const role = document.getElementById('new-user-role')?.value === 'faculty' ? 'faculty' : 'student';
    const isFaculty = role === 'faculty';

    const titleEl = document.getElementById('add-user-modal-title');
    const idLabelEl = document.getElementById('new-user-id-label');
    const idInputEl = document.getElementById('new-user-id');
    const nameInputEl = document.getElementById('new-user-name');
    const emailInputEl = document.getElementById('new-user-email');
    const pwdInputEl = document.getElementById('new-user-password');
    const classGroupEl = document.getElementById('new-user-class-group');
    const subjectGroupEl = document.getElementById('new-user-subject-group');
    const submitBtn = document.getElementById('add-user-submit-btn');

    if (titleEl) titleEl.textContent = isFaculty ? 'Provision New Faculty Account' : 'Provision New Student Account';
    if (idLabelEl) idLabelEl.textContent = isFaculty ? 'Faculty ERP ID' : 'Roll / ERP ID';
    if (idInputEl) idInputEl.placeholder = isFaculty ? 'Enter faculty ERP ID' : 'Enter student roll or ERP ID';
    if (nameInputEl) nameInputEl.placeholder = isFaculty ? 'Enter faculty full name' : 'Enter student full name';
    if (emailInputEl) emailInputEl.placeholder = isFaculty ? 'Enter faculty institutional email' : 'Enter student institutional email';
    if (pwdInputEl) pwdInputEl.placeholder = isFaculty ? 'Set temporary faculty password' : 'Set temporary student password';
    if (classGroupEl) classGroupEl.style.display = isFaculty ? 'none' : 'block';
    if (subjectGroupEl) subjectGroupEl.style.display = isFaculty ? 'block' : 'none';
    if (submitBtn && !submitBtn.disabled) {
      submitBtn.textContent = isFaculty ? 'Create Faculty Account' : 'Create Student Account';
    }
  }

  function openAddUserModal(defaultRole) {
    populateClassOptionsInModal();
    const roleSel = document.getElementById('new-user-role');
    if (roleSel) {
      roleSel.value = defaultRole === 'faculty' ? 'faculty' : 'student';
    }
    syncAddUserModalFields();
    document.getElementById('add-user-modal')?.classList.add('active');
  }

  function closeAddUserModal() {
    document.getElementById('add-user-modal')?.classList.remove('active');
    document.getElementById('add-user-form')?.reset();
    syncAddUserModalFields();
  }

  function getResolvedSupabaseConfig() {
    if (window.SUPABASE_CONFIG && window.SUPABASE_CONFIG.url && window.SUPABASE_CONFIG.anonKey) {
      return window.SUPABASE_CONFIG;
    }
    if (typeof SUPABASE_CONFIG !== 'undefined' && SUPABASE_CONFIG && SUPABASE_CONFIG.url && SUPABASE_CONFIG.anonKey) {
      return SUPABASE_CONFIG;
    }
    const envObj = window.__COLLEGE_BUDDY_ENV__ || window.ENV;
    if (envObj && (envObj.SUPABASE_URL || envObj.VITE_SUPABASE_URL) && (envObj.SUPABASE_ANON_KEY || envObj.VITE_SUPABASE_ANON_KEY)) {
      return {
        url: envObj.SUPABASE_URL || envObj.VITE_SUPABASE_URL,
        anonKey: envObj.SUPABASE_ANON_KEY || envObj.VITE_SUPABASE_ANON_KEY
      };
    }
    return null;
  }

  async function handleProvisionUser(e) {
    e.preventDefault();

    const role = document.getElementById('new-user-role')?.value === 'faculty' ? 'faculty' : 'student';
    const fullName = document.getElementById('new-user-name')?.value.trim();
    const email = document.getElementById('new-user-email')?.value.trim().toLowerCase();
    const erpId = document.getElementById('new-user-id')?.value.trim();
    const classId = document.getElementById('new-user-class')?.value || '';
    const subjectId = document.getElementById('new-user-subject')?.value || '';
    const password = document.getElementById('new-user-password')?.value || '';

    if (!fullName || !email || !erpId || password.length < 6) {
      showToast('Please enter Full Name, Email, ERP ID, and Password (min 6 characters).', 'error');
      return;
    }

    const cfg = getResolvedSupabaseConfig();
    if (!cfg || !cfg.url || !cfg.anonKey) {
      showToast('Supabase configuration missing in env.js.', 'error');
      return;
    }

    const submitBtn = document.getElementById('add-user-submit-btn');
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = role === 'faculty' ? 'Creating Faculty...' : 'Creating Student...';
    }

    try {
      const { data: sessData } = await authCtx.client.auth.getSession();
      const accessToken = sessData?.session?.access_token || authCtx.session?.access_token;
      if (!accessToken) {
        throw new Error('Admin session expired. Please sign out and sign back in.');
      }

      const endpoint = `${cfg.url.trim().replace(/\/$/, '')}/functions/v1/admin-users`;
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${accessToken}`,
          'apikey': cfg.anonKey.trim()
        },
        body: JSON.stringify({
          action: 'create_student',
          full_name: fullName,
          email,
          password,
          erp_id: erpId,
          class_id: role === 'student' && classId ? classId : undefined
        })
      });

      const resBody = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(resBody.error || resBody.message || `Edge Function returned HTTP ${response.status}`);
      }

      const newUserId = resBody?.student?.id;
      let finalMessage = resBody.message || `Created student account for ${fullName}.`;

      if (role === 'faculty') {
        if (!newUserId) {
          throw new Error('Account created, but user ID was missing to promote to Faculty.');
        }

        const { error: roleErr } = await authCtx.client
          .from('profiles')
          .update({ role: 'faculty' })
          .eq('id', newUserId);

        if (roleErr) {
          throw new Error('Account created, but failed to assign Faculty role: ' + roleErr.message);
        }

        if (subjectId) {
          const { error: faErr } = await authCtx.client
            .from('faculty_assignments')
            .insert([{ faculty_id: newUserId, subject_id: subjectId }]);

          if (faErr) {
            throw new Error('Faculty created, but subject assignment failed: ' + faErr.message);
          }
        }

        finalMessage = `Faculty account for ${fullName} (${email}) created successfully!`;
      }

      addSystemLog('PROVISION', `Created ${role} account for ${fullName} (${erpId}).`);
      showToast(finalMessage, 'success');
      closeAddUserModal();
      await loadAllAdminData();
      switchDirectoryTab(role === 'faculty' ? 'faculty' : 'students');
    } catch (err) {
      console.error('Provision user error:', err);
      addSystemLog('ERROR', `Provision failed for ${erpId}: ${err.message}`);
      showToast(`Failed to create ${role}: ` + (err.message || 'Edge Function error'), 'error');
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
      }
      syncAddUserModalFields();
    }
  }

  function showToast(message, type) {
    const container = document.getElementById('admin-toast-container');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = 'nb-toast';
    if (type === 'success') {
      toast.style.backgroundColor = '#ecfdf5';
      toast.style.color = '#065f46';
      toast.style.borderColor = '#a7f3d0';
    } else if (type === 'error') {
      toast.style.backgroundColor = '#fff1f2';
      toast.style.color = '#be123c';
      toast.style.borderColor = '#fecdd3';
    } else {
      toast.style.backgroundColor = '#eef4ff';
      toast.style.color = '#1d4ed8';
      toast.style.borderColor = '#bfdbfe';
    }

    const msgSpan = document.createElement('span');
    msgSpan.textContent = message;
    msgSpan.style.fontWeight = '700';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = '×';
    closeBtn.style.cssText = 'background:transparent;border:none;color:inherit;font-size:1.25rem;font-weight:800;cursor:pointer;padding:0;line-height:1;margin-left:0.75rem;';
    closeBtn.addEventListener('click', () => toast.remove());

    toast.appendChild(msgSpan);
    toast.appendChild(closeBtn);
    container.appendChild(toast);

    setTimeout(() => {
      if (toast.parentElement) toast.remove();
    }, 5000);
  }

  // Expose inline action handlers cleanly
  window.openFeedbackModal = openFeedbackModal;
  window.enrollStudentInClass = enrollStudentInClass;
  window.removeStudentEnrollment = removeStudentEnrollment;
  window.assignSubjectToFaculty = assignSubjectToFaculty;
  window.removeFacultyAssignment = removeFacultyAssignment;
  window.changeUserRole = changeUserRole;
  window.deleteProfileRecord = deleteProfileRecord;
})();
