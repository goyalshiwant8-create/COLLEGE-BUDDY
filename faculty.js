/**
 * BVIMR College Buddy — Faculty Management Suite (faculty.js)
 * Authenticated via auth-guard.js (strict faculty role) & backed by Supabase RLS.
 */
(function () {
  'use strict';

  const DEFAULT_EXAM_MAX = {
    'Internal 1': 25,
    'Internal 2': 25,
    'Mid Term': 25,
    'Practical': 25,
    'Assignment': 25,
    'End Term': 100
  };

  const STORAGE_BUCKET = 'course-materials';
  const STORAGE_PREFIX = `storage://${STORAGE_BUCKET}/`;
  const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
  const ALLOWED_FILE_EXT_RE = /\.(pdf|doc|docx|png|jpe?g)$/i;

  let authCtx = null;
  let state = {
    assignedSubjects: [],   // { assignmentId, subject: { id, name, code, class_id }, cls: { id, name, course, year, section } }
    subjectById: new Map(),
    enrollmentsByClassId: new Map(), // class_id -> Array<{ student_id, roll_number, full_name, erp_id, email }>
    profileById: new Map(),
    attendanceRecords: [],
    marksRecords: [],
    assignments: [],
    notes: [],
    submissions: [],
    submissionsUnavailable: false,
    notesUnavailable: false,
    attendanceDraft: new Map(), // `${subjectId}|${date}|${studentId}` -> 'present'|'absent'|'late'
    marksDraft: new Map(),      // `${subjectId}|${examType}|${studentId}` -> { marks_obtained, remarks }
    attendanceSearch: '',
    marksSearch: '',
    assignmentsSearch: '',
    notesSearch: ''
  };

  document.addEventListener('DOMContentLoaded', () => {
    initFacultyPortal();
  });

  function escapeHtml(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeHttpUrl(url) {
    if (!url || typeof url !== 'string') return '';
    const trimmed = url.trim();
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    return '';
  }

  function isMaterialUrl(url) {
    if (!url || typeof url !== 'string') return '';
    const trimmed = url.trim();
    if (trimmed.startsWith(STORAGE_PREFIX) || safeHttpUrl(trimmed)) return trimmed;
    return '';
  }

  function formatFileSize(bytes) {
    const n = Number(bytes) || 0;
    if (n <= 0) return '';
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  }

  async function uploadFileToCourseMaterials(file, subjectId) {
    if (!file) return '';
    if (!subjectId) throw new Error('Please select a subject before uploading.');
    if (file.size <= 0) throw new Error('Selected file is empty (0 bytes).');
    if (file.size > MAX_UPLOAD_BYTES) {
      throw new Error(`File exceeds 25 MB limit (${formatFileSize(file.size)}).`);
    }
    if (!ALLOWED_FILE_EXT_RE.test(file.name || '')) {
      throw new Error('Allowed file formats: PDF, DOC, DOCX, PNG, JPG.');
    }

    const safeName = (file.name || 'material.pdf').replace(/[^a-zA-Z0-9._-]/g, '_');
    // Second path segment MUST be subjectId to satisfy course-materials storage RLS
    const objectPath = `materials/${subjectId}/${Date.now()}_${safeName}`;
    const { error } = await authCtx.client.storage
      .from(STORAGE_BUCKET)
      .upload(objectPath, file, {
        contentType: file.type || undefined,
        upsert: false
      });

    if (error) {
      throw new Error(error.message || 'Storage upload failed. Ensure course-materials bucket is enabled.');
    }
    return `${STORAGE_PREFIX}${objectPath}`;
  }

  async function openMaterialResource(fileUrl, noteId, driveFileId) {
    try {
      const trimmed = String(fileUrl || '').trim();

      if (trimmed.startsWith(STORAGE_PREFIX)) {
        const objectPath = trimmed.slice(STORAGE_PREFIX.length);
        const { data, error } = await authCtx.client.storage
          .from(STORAGE_BUCKET)
          .createSignedUrl(objectPath, 300);
        if (error || !data?.signedUrl) {
          throw new Error(error?.message || 'Unable to generate temporary download link.');
        }
        window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
        return;
      }

      if (driveFileId && noteId && window.SUPABASE_CONFIG?.url) {
        const { data: sessionData } = await authCtx.client.auth.getSession();
        const token = sessionData?.session?.access_token;
        if (token) {
          const endpoint = `${window.SUPABASE_CONFIG.url.replace(/\/+$/, '')}/functions/v1/google-drive?action=download&note_id=${encodeURIComponent(noteId)}`;
          const res = await fetch(endpoint, {
            headers: {
              Authorization: `Bearer ${token}`,
              apikey: window.SUPABASE_CONFIG.anonKey || ''
            }
          });
          if (res.ok) {
            const blob = await res.blob();
            const blobUrl = URL.createObjectURL(blob);
            window.open(blobUrl, '_blank', 'noopener,noreferrer');
            setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
            return;
          }
        }
      }

      const httpUrl = safeHttpUrl(trimmed);
      if (httpUrl) {
        window.open(httpUrl, '_blank', 'noopener,noreferrer');
        return;
      }

      showToast('No downloadable file or valid link attached.', 'error');
    } catch (err) {
      console.error('Open material error:', err);
      showToast('Could not open file: ' + (err.message || 'Access denied'), 'error');
    }
  }

  function csvCell(val) {
    let str = String(val ?? '');
    if (/^[=+\-@\t\r]/.test(str)) {
      str = "'" + str;
    }
    return '"' + str.replace(/"/g, '""') + '"';
  }

  function formatDateShort(iso) {
    if (!iso) return '--';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  function getTodayDateInputValue() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function getInitials(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'FA';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  async function initFacultyPortal() {
    if (!window.CollegeBuddyAuth || typeof window.CollegeBuddyAuth.requireRole !== 'function') {
      return;
    }

    authCtx = await window.CollegeBuddyAuth.requireRole('faculty');
    if (!authCtx) return;

    if (window.CollegeBuddyNotifications) {
      window.CollegeBuddyNotifications.init(authCtx);
    }

    renderFacultyIdentity();

    const dateInput = document.getElementById('attendance-date-input');
    if (dateInput && !dateInput.value) {
      dateInput.value = getTodayDateInputValue();
    }
    const dueInput = document.getElementById('assign-due');
    if (dueInput && !dueInput.value) {
      const nextWeek = new Date(Date.now() + 7 * 86400000);
      dueInput.value = nextWeek.toISOString().split('T')[0];
    }

    setupEventListeners();
    await loadAllFacultyData();
  }

  function renderFacultyIdentity() {
    const profile = authCtx.profile || {};
    const name = profile.full_name || authCtx.user.email || 'Faculty Member';
    const erp = profile.erp_id || 'Unassigned';

    const setElText = (id, text) => {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    };

    setElText('faculty-avatar-initials', getInitials(name));
    setElText('faculty-name', name);
    setElText('faculty-erp', `ERP: ${erp}`);
    setElText('faculty-header-subtitle', `${name} • Faculty Suite`);
    setElText('hero-faculty-name', name);
    setElText('hero-faculty-meta', `ERP ID: ${erp} • Role: Faculty (${profile.email || authCtx.user.email || ''})`);
    setElText('footer-faculty-name', name);
    setElText('footer-faculty-erp', erp);
    setElText('acc-faculty-name', name);
    setElText('acc-faculty-email', profile.email || authCtx.user.email || '—');
    setElText('acc-faculty-erp', erp);
  }

  function setupEventListeners() {
    // Live sync refresh buttons (Topbar, Sidebar, and My Account page)
    [
      document.getElementById('btn-faculty-refresh'),
      document.getElementById('btn-faculty-mobile-refresh'),
      document.getElementById('btn-faculty-account-refresh')
    ].filter(Boolean).forEach((btn) => {
      btn.addEventListener('click', async () => {
        const orig = btn.textContent;
        btn.disabled = true;
        btn.textContent = 'Syncing...';
        try {
          await loadAllFacultyData();
          if (window.CollegeBuddyNotifications) {
            window.CollegeBuddyNotifications.refresh();
          }
          showToast('Faculty workspace synced with Supabase.', 'success');
        } finally {
          btn.disabled = false;
          btn.textContent = orig;
        }
      });
    });

    // Attendance listeners
    document.getElementById('attendance-subject-select')?.addEventListener('change', () => {
      renderAttendanceTable();
    });
    document.getElementById('attendance-date-input')?.addEventListener('change', () => {
      renderAttendanceTable();
    });
    document.getElementById('attendance-search-input')?.addEventListener('input', (e) => {
      state.attendanceSearch = e.target.value.trim().toLowerCase();
      renderAttendanceTable();
    });
    document.getElementById('btn-mark-all-present')?.addEventListener('click', () => bulkSetAttendance('present'));
    document.getElementById('btn-mark-all-absent')?.addEventListener('click', () => bulkSetAttendance('absent'));
    document.getElementById('btn-reset-attendance')?.addEventListener('click', resetAttendanceDraftForDate);
    document.getElementById('btn-save-attendance')?.addEventListener('click', saveAttendanceToSupabase);
    document.getElementById('btn-export-attendance')?.addEventListener('click', exportAttendanceCSV);

    // Marks listeners
    document.getElementById('marks-subject-select')?.addEventListener('change', () => {
      syncMarksMaxFromSelection();
      renderMarksTable();
    });
    document.getElementById('marks-exam-type-select')?.addEventListener('change', () => {
      syncMarksMaxFromSelection();
      renderMarksTable();
    });
    document.getElementById('marks-max-input')?.addEventListener('input', () => {
      recalculateAllMarksUI();
    });
    document.getElementById('marks-search-input')?.addEventListener('input', (e) => {
      state.marksSearch = e.target.value.trim().toLowerCase();
      renderMarksTable();
    });
    document.getElementById('btn-save-marks')?.addEventListener('click', saveMarksToSupabase);
    document.getElementById('btn-export-marks')?.addEventListener('click', exportMarksCSV);

    // Assignments & Notes search listeners
    document.getElementById('assignments-search-input')?.addEventListener('input', (e) => {
      state.assignmentsSearch = e.target.value.trim().toLowerCase();
      renderPublishedAssignments();
    });
    document.getElementById('notes-search-input')?.addEventListener('input', (e) => {
      state.notesSearch = e.target.value.trim().toLowerCase();
      renderPublishedNotes();
    });

    // Live file attachment previews for Assignments & Notes
    document.getElementById('assign-file-input')?.addEventListener('change', (e) => {
      const meta = document.getElementById('assign-file-meta');
      const file = e.target?.files?.[0];
      if (!meta) return;
      meta.textContent = file
        ? `Ready to upload: ${file.name} (${formatFileSize(file.size)})`
        : 'Optional: Upload a file directly to Supabase Storage or paste a reference URL below.';
    });

    document.getElementById('notes-file-input')?.addEventListener('change', (e) => {
      const meta = document.getElementById('notes-file-meta');
      const titleInput = document.getElementById('notes-title-input');
      const file = e.target?.files?.[0];
      if (meta) {
        meta.textContent = file
          ? `Ready to upload: ${file.name} (${formatFileSize(file.size)})`
          : 'Select a study material file to upload, or enter an external link below.';
      }
      if (file && titleInput && !titleInput.value.trim()) {
        titleInput.value = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
      }
    });

    // Close modal on backdrop click or Escape
    const backdrop = document.getElementById('score-feedback-modal');
    if (backdrop) {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) closeFeedbackModal();
      });
    }
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeFeedbackModal();
    });
  }

  async function loadAllFacultyData() {
    const client = authCtx.client;
    const facultyId = authCtx.user.id;

    state.assignedSubjects = [];
    state.subjectById.clear();
    state.enrollmentsByClassId.clear();
    state.profileById.clear();
    state.attendanceRecords = [];
    state.marksRecords = [];
    state.assignments = [];
    state.notes = [];
    state.submissions = [];
    state.submissionsUnavailable = false;
    state.notesUnavailable = false;
    state.attendanceDraft.clear();
    state.marksDraft.clear();

    try {
      const { data: faRows, error: faErr } = await client
        .from('faculty_assignments')
        .select('id, subject_id, assigned_at')
        .eq('faculty_id', facultyId);

      if (faErr) throw faErr;

      const subjectIds = [...new Set((faRows || []).map((r) => r.subject_id).filter(Boolean))];
      if (subjectIds.length === 0) {
        renderEmptyAssignedState();
        showToast('No subjects assigned to your faculty account yet. Ask an Admin to assign subjects.', 'info');
        return;
      }

      const { data: subjectsData, error: subjErr } = await client
        .from('subjects')
        .select('id, class_id, name, code')
        .in('id', subjectIds);

      if (subjErr) throw subjErr;

      const classIds = [...new Set((subjectsData || []).map((s) => s.class_id).filter(Boolean))];
      let classesData = [];
      if (classIds.length > 0) {
        const { data: clsRes, error: clsErr } = await client
          .from('classes')
          .select('id, name, course, year, section')
          .in('id', classIds);
        if (clsErr) throw clsErr;
        classesData = clsRes || [];
      }

      const classMap = new Map(classesData.map((c) => [c.id, c]));
      const faBySubj = new Map((faRows || []).map((fa) => [fa.subject_id, fa]));

      state.assignedSubjects = (subjectsData || [])
        .map((subj) => {
          const cls = classMap.get(subj.class_id) || { id: subj.class_id, name: 'Assigned Class', course: '', year: '', section: '' };
          const fa = faBySubj.get(subj.id);
          return {
            assignmentId: fa ? fa.id : subj.id,
            subject: subj,
            cls
          };
        })
        .sort((a, b) => (a.subject.code || a.subject.name).localeCompare(b.subject.code || b.subject.name));

      state.assignedSubjects.forEach((entry) => {
        state.subjectById.set(entry.subject.id, entry);
      });

      // Populate subject selectors immediately so dropdowns never freeze on "Loading..."
      populateSubjectSelectors();

      // Fetch enrollments, attendance, marks, assignments, submissions, notes in parallel (graceful per-table handling)
      const [enrollRes, attRes, marksRes, assignRes, subRes, notesRes] = await Promise.all([
        classIds.length > 0
          ? client.from('student_enrollments').select('id, student_id, class_id, roll_number').in('class_id', classIds).order('roll_number', { ascending: true })
          : Promise.resolve({ data: [], error: null }),
        client.from('attendance_records').select('id, student_id, subject_id, marked_by, date, status').in('subject_id', subjectIds),
        client.from('marks').select('id, student_id, subject_id, exam_type, marks_obtained, max_marks, remarks, entered_by').in('subject_id', subjectIds),
        client.from('assignments').select('id, subject_id, class_id, created_by, title, description, questions, reference_url, due_date, total_marks, status, created_at').in('subject_id', subjectIds).order('due_date', { ascending: true }),
        client.from('submissions').select('id, student_id, subject_id, title, file_url, status, grade, feedback_note, submitted_at').in('subject_id', subjectIds).order('submitted_at', { ascending: false }),
        fetchNotesForSubjects(subjectIds)
      ]);

      const nonFatalErrors = [];
      if (enrollRes.error) nonFatalErrors.push('Enrollments: ' + enrollRes.error.message);
      if (attRes.error) nonFatalErrors.push('Attendance: ' + attRes.error.message);
      if (marksRes.error) nonFatalErrors.push('Marks: ' + marksRes.error.message);
      if (assignRes.error) nonFatalErrors.push('Assignments: ' + assignRes.error.message);

      if (subRes.error) {
        const msg = String(subRes.error.message || '');
        if (subRes.error.code === 'PGRST205' || /schema cache|does not exist/i.test(msg)) {
          state.submissionsUnavailable = true;
        } else {
          nonFatalErrors.push('Submissions: ' + msg);
        }
      }

      if (notesRes.error) {
        const msg = String(notesRes.error.message || '');
        if (notesRes.error.code === 'PGRST205' || /schema cache|does not exist/i.test(msg)) {
          state.notesUnavailable = true;
        } else {
          nonFatalErrors.push('Notes: ' + msg);
        }
      }

      const enrollRows = enrollRes.error ? [] : (enrollRes.data || []);
      state.attendanceRecords = attRes.error ? [] : (attRes.data || []);
      state.marksRecords = marksRes.error ? [] : (marksRes.data || []);
      state.assignments = assignRes.error ? [] : (assignRes.data || []);
      state.submissions = subRes.error ? [] : (subRes.data || []);
      state.notes = notesRes.error ? [] : (notesRes.data || []);

      const studentIds = [...new Set([
        ...enrollRows.map((e) => e.student_id),
        ...(state.submissions || []).map((s) => s.student_id)
      ].filter(Boolean))];

      if (studentIds.length > 0) {
        const { data: profilesData, error: profErr } = await client
          .from('profiles')
          .select('id, full_name, erp_id, email')
          .in('id', studentIds);
        if (profErr) {
          nonFatalErrors.push('Profiles: ' + profErr.message);
        } else {
          (profilesData || []).forEach((p) => state.profileById.set(p.id, p));
        }
      }

      enrollRows.forEach((enr) => {
        const prof = state.profileById.get(enr.student_id) || {};
        const row = {
          enrollment_id: enr.id,
          student_id: enr.student_id,
          class_id: enr.class_id,
          roll_number: enr.roll_number || prof.erp_id || '--',
          full_name: prof.full_name || ('Student (' + (enr.roll_number || enr.student_id.slice(0, 6)) + ')'),
          erp_id: prof.erp_id || enr.roll_number || '--',
          email: prof.email || ''
        };
        if (!state.enrollmentsByClassId.has(enr.class_id)) {
          state.enrollmentsByClassId.set(enr.class_id, []);
        }
        state.enrollmentsByClassId.get(enr.class_id).push(row);
      });

      renderHeroAndStats();
      renderAssignedClassesGrid();
      renderAttendanceTable();
      syncMarksMaxFromSelection();
      renderMarksTable();
      renderSubmissionsList();
      renderPublishedAssignments();
      renderPublishedNotes();

      if (nonFatalErrors.length > 0) {
        console.warn('Partial faculty load warnings:', nonFatalErrors);
        showToast('Loaded classes with partial warning: ' + nonFatalErrors[0], 'error');
      }
    } catch (err) {
      console.error('Faculty data load error:', err);
      renderEmptyAssignedState();
      showToast('Failed to load faculty workspace: ' + (err.message || 'Database error'), 'error');
    }
  }

  function renderEmptyAssignedState() {
    populateSubjectSelectors();
    renderHeroAndStats();
    const grid = document.getElementById('assigned-classes-grid');
    if (grid) {
      grid.innerHTML = `
        <div class="nb-card" style="padding: 1.5rem;">
          <h3 class="nb-h3" style="margin-bottom: 0.5rem;">No Assigned Subjects Found</h3>
          <p style="margin: 0; color: #52525b;">An Administrator must assign subjects to your account in <code>faculty_assignments</code> before rosters, attendance, marks, and coursework appear here.</p>
        </div>
      `;
    }
    renderAttendanceTable();
    renderMarksTable();
    renderSubmissionsList();
    renderPublishedAssignments();
    renderPublishedNotes();
  }

  function getSubjectLabel(entry) {
    const code = entry.subject.code ? `[${entry.subject.code}] ` : '';
    const clsName = entry.cls.name || `${entry.cls.course || ''} ${entry.cls.section || ''}`.trim();
    return `${code}${entry.subject.name}${clsName ? ' (' + clsName + ')' : ''}`;
  }

  function populateSubjectSelectors() {
    const ids = ['attendance-subject-select', 'marks-subject-select', 'assign-subject', 'notes-subject-select'];
    ids.forEach((selectId) => {
      const sel = document.getElementById(selectId);
      if (!sel) return;
      const prev = sel.value;
      if (state.assignedSubjects.length === 0) {
        sel.innerHTML = '<option value="">No subjects assigned</option>';
        return;
      }
      sel.innerHTML = state.assignedSubjects
        .map((entry) => `<option value="${escapeHtml(entry.subject.id)}">${escapeHtml(getSubjectLabel(entry))}</option>`)
        .join('');
      if (prev && state.subjectById.has(prev)) {
        sel.value = prev;
      }
    });
  }

  function renderHeroAndStats() {
    const badgesEl = document.getElementById('hero-assigned-badges');
    if (badgesEl) {
      if (state.assignedSubjects.length === 0) {
        badgesEl.innerHTML = '<span class="nb-pill nb-pill-white" style="font-size: 0.8rem;">No subjects assigned yet</span>';
      } else {
        badgesEl.innerHTML = state.assignedSubjects
          .map((entry, idx) => {
            const cls = idx % 2 === 0 ? 'nb-pill-primary' : 'nb-pill-sage';
            return `<span class="nb-pill ${cls}" style="font-size: 0.8rem;">${escapeHtml(getSubjectLabel(entry))}</span>`;
          })
          .join('');
      }
    }

    const uniqueStudentIds = new Set();
    const uniqueClassIds = new Set();
    state.assignedSubjects.forEach((entry) => {
      uniqueClassIds.add(entry.cls.id);
      const roster = state.enrollmentsByClassId.get(entry.cls.id) || [];
      roster.forEach((r) => uniqueStudentIds.add(r.student_id));
    });

    const distinctSessions = new Set(state.attendanceRecords.map((r) => `${r.subject_id}|${r.date}`));
    const presentOrLate = state.attendanceRecords.filter((r) => r.status === 'present' || r.status === 'late').length;
    const avgAttendance = state.attendanceRecords.length > 0
      ? Math.round((presentOrLate / state.attendanceRecords.length) * 100)
      : 0;

    const setTxt = (id, text) => {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    };

    setTxt('stat-total-students', String(uniqueStudentIds.size));
    setTxt('stat-sections-badge', `${uniqueClassIds.size} CLASS${uniqueClassIds.size === 1 ? '' : 'ES'}`);
    setTxt(
      'stat-total-students-sub',
      `${uniqueStudentIds.size} enrolled student${uniqueStudentIds.size === 1 ? '' : 's'} across ${state.assignedSubjects.length} subject${state.assignedSubjects.length === 1 ? '' : 's'}.`
    );

    setTxt('stat-classes-conducted', String(distinctSessions.size));
    setTxt(
      'stat-classes-conducted-sub',
      `${distinctSessions.size} lecture session${distinctSessions.size === 1 ? '' : 's'} logged (${state.attendanceRecords.length} student records).`
    );

    setTxt('stat-pending-marks', String(state.marksRecords.length));
    setTxt(
      'stat-pending-marks-sub',
      `${state.marksRecords.length} saved mark row${state.marksRecords.length === 1 ? '' : 's'} & ${state.assignments.length} assignment${state.assignments.length === 1 ? '' : 's'}.`
    );

    setTxt('stat-avg-attendance', `${avgAttendance}%`);
    setTxt(
      'stat-avg-attendance-sub',
      state.attendanceRecords.length > 0
        ? `Present/Late ratio across ${state.attendanceRecords.length} logged entries.`
        : 'No attendance records saved yet.'
    );

    setTxt('classes-count-pill', `${state.assignedSubjects.length} ASSIGNED SUBJECT${state.assignedSubjects.length === 1 ? '' : 'S'}`);
  }

  function renderAssignedClassesGrid() {
    const grid = document.getElementById('assigned-classes-grid');
    if (!grid) return;

    if (state.assignedSubjects.length === 0) return;

    grid.innerHTML = state.assignedSubjects
      .map((entry, idx) => {
        const roster = state.enrollmentsByClassId.get(entry.cls.id) || [];
        const subjAtt = state.attendanceRecords.filter((a) => a.subject_id === entry.subject.id);
        const subjSessions = new Set(subjAtt.map((a) => a.date)).size;
        const subjPresent = subjAtt.filter((a) => a.status === 'present' || a.status === 'late').length;
        const subjPct = subjAtt.length > 0 ? Math.round((subjPresent / subjAtt.length) * 100) : 0;
        const subjAssigns = state.assignments.filter((a) => a.subject_id === entry.subject.id).length;

        const isEven = idx % 2 === 0;
        const pillCls = isEven ? 'nb-pill-primary' : 'nb-pill-sage';
        const secBadgeCls = isEven ? 'nb-badge-sage' : 'nb-badge-primary';
        const barColor = isEven ? '#dfa24b' : '#447555';
        const btnCls = isEven ? 'nb-btn-primary' : 'nb-btn-sage';
        const classLabel = entry.cls.name || `${entry.cls.course || 'Class'} ${entry.cls.section || ''}`.trim();

        return `
          <div class="nb-card-lg" style="display: flex; flex-direction: column; justify-content: space-between;">
            <div>
              <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 1rem;">
                <span class="nb-pill ${pillCls}">CODE: ${escapeHtml(entry.subject.code || 'SUBJ')}</span>
                <span class="nb-badge ${secBadgeCls}">${escapeHtml(classLabel)}</span>
              </div>
              <h3 class="nb-h3" style="margin-bottom: 0.35rem;">${escapeHtml(entry.subject.name)}</h3>
              <p style="font-size: 0.95rem; color: #52525b; margin-bottom: 1.25rem;">
                Course ${escapeHtml(entry.cls.course || '--')} • Year ${escapeHtml(entry.cls.year || '--')} • Section ${escapeHtml(entry.cls.section || '--')}
              </p>

              <div style="display: flex; flex-wrap: wrap; gap: 0.5rem; margin-bottom: 1.25rem;">
                <span class="nb-badge nb-badge-white">${roster.length} Enrolled</span>
                <span class="nb-badge nb-badge-white">${subjSessions} Lectures Logged</span>
                <span class="nb-badge nb-badge-white">${subjAssigns} Coursework</span>
                <span class="nb-badge ${secBadgeCls}">Avg Attendance: ${subjPct}%</span>
              </div>

              <div style="margin-bottom: 1.25rem;">
                <div style="display: flex; justify-content: space-between; font-size: 0.8rem; font-weight: 800; margin-bottom: 0.25rem;">
                  <span>CLASS ATTENDANCE HEALTH</span>
                  <span>${subjPct}% (${subjPresent}/${subjAtt.length || 0} present)</span>
                </div>
                <div class="nb-progress">
                  <div class="nb-progress-bar" style="width: ${subjPct}%; background-color: ${barColor};"></div>
                </div>
              </div>
            </div>

            <div style="display: flex; gap: 0.75rem; border-top: 1px solid rgba(30, 58, 43, 0.12); padding-top: 1rem; margin-top: 0.5rem; flex-wrap: wrap;">
              <button type="button" class="nb-btn ${btnCls} nb-btn-sm" onclick="selectClassForAttendance('${escapeHtml(entry.subject.id)}')">
                Take Attendance
              </button>
              <button type="button" class="nb-btn nb-btn-secondary nb-btn-sm" onclick="selectClassForMarks('${escapeHtml(entry.subject.id)}')">
                Enter Marks
              </button>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function getRosterForSubject(subjectId) {
    const entry = state.subjectById.get(subjectId);
    if (!entry) return [];
    return state.enrollmentsByClassId.get(entry.cls.id) || [];
  }

  function getStudentSubjectTermPct(studentId, subjectId) {
    const rows = state.attendanceRecords.filter(
      (r) => r.student_id === studentId && r.subject_id === subjectId
    );
    if (rows.length === 0) return { pct: 100, count: 0, present: 0 };
    const present = rows.filter((r) => r.status === 'present' || r.status === 'late').length;
    return {
      pct: Math.round((present / rows.length) * 100),
      count: rows.length,
      present
    };
  }

  function getAttendanceStatusForDate(subjectId, dateStr, studentId) {
    const key = `${subjectId}|${dateStr}|${studentId}`;
    if (state.attendanceDraft.has(key)) {
      return state.attendanceDraft.get(key);
    }
    const existing = state.attendanceRecords.find(
      (r) => r.subject_id === subjectId && r.date === dateStr && r.student_id === studentId
    );
    const initial = existing ? existing.status : 'present';
    state.attendanceDraft.set(key, initial);
    return initial;
  }

  function renderAttendanceTable() {
    const subjectId = document.getElementById('attendance-subject-select')?.value || '';
    const dateStr = document.getElementById('attendance-date-input')?.value || getTodayDateInputValue();
    const tbody = document.getElementById('attendance-table-body');
    if (!tbody) return;

    if (!subjectId || !state.subjectById.has(subjectId)) {
      tbody.innerHTML = '<tr><td colspan="4" style="text-align:center; padding: 2rem;">No assigned subject selected.</td></tr>';
      updateAttendanceSummaryTally([], subjectId, dateStr);
      return;
    }

    const roster = getRosterForSubject(subjectId);
    if (roster.length === 0) {
      tbody.innerHTML = '<tr><td colspan="4" style="text-align:center; padding: 2rem;">No students enrolled in this class section yet.</td></tr>';
      updateAttendanceSummaryTally([], subjectId, dateStr);
      return;
    }

    const q = state.attendanceSearch || '';
    const filteredRoster = q
      ? roster.filter((student) =>
          `${student.full_name || ''} ${student.roll_number || ''} ${student.erp_id || ''}`.toLowerCase().includes(q)
        )
      : roster;

    if (filteredRoster.length === 0) {
      tbody.innerHTML = '<tr><td colspan="4" style="text-align:center; padding: 2rem;">No students match your search filter.</td></tr>';
      updateAttendanceSummaryTally(roster, subjectId, dateStr);
      return;
    }

    tbody.innerHTML = filteredRoster
      .map((student) => {
        const status = getAttendanceStatusForDate(subjectId, dateStr, student.student_id);
        const term = getStudentSubjectTermPct(student.student_id, subjectId);
        const pctBadgeClass = term.pct >= 75 ? 'nb-badge-sage' : 'nb-badge-danger';
        const isSavedInDb = state.attendanceRecords.some(
          (r) => r.subject_id === subjectId && r.date === dateStr && r.student_id === student.student_id
        );

        return `
          <tr>
            <td>
              <div style="font-weight: 700;">${escapeHtml(student.full_name)}</div>
              <div style="font-size: 0.72rem; color: #52525b;">ERP: ${escapeHtml(student.erp_id)} ${isSavedInDb ? '• Saved' : '• Unsaved'}</div>
            </td>
            <td><strong>${escapeHtml(student.roll_number)}</strong></td>
            <td>
              <span class="nb-badge ${pctBadgeClass}">${term.pct}% (${term.present}/${term.count})</span>
            </td>
            <td>
              <div class="status-btn-group">
                <button type="button" class="status-toggle-btn btn-present ${status === 'present' ? 'active' : ''}"
                  onclick="setAttendanceRowStatus('${escapeHtml(student.student_id)}', 'present')">Present</button>
                <button type="button" class="status-toggle-btn btn-absent ${status === 'absent' ? 'active' : ''}"
                  onclick="setAttendanceRowStatus('${escapeHtml(student.student_id)}', 'absent')">Absent</button>
                <button type="button" class="status-toggle-btn btn-late ${status === 'late' ? 'active' : ''}"
                  onclick="setAttendanceRowStatus('${escapeHtml(student.student_id)}', 'late')">Late</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');

    updateAttendanceSummaryTally(roster, subjectId, dateStr);
  }

  function updateAttendanceSummaryTally(roster, subjectId, dateStr) {
    let p = 0;
    let a = 0;
    let l = 0;
    roster.forEach((student) => {
      const st = getAttendanceStatusForDate(subjectId, dateStr, student.student_id);
      if (st === 'present') p += 1;
      else if (st === 'absent') a += 1;
      else if (st === 'late') l += 1;
    });
    const el = document.getElementById('attendance-summary-text');
    if (el) {
      el.textContent = `Present: ${p} • Absent: ${a} • Late: ${l}`;
    }
  }

  function setAttendanceRowStatus(studentId, status) {
    const subjectId = document.getElementById('attendance-subject-select')?.value;
    const dateStr = document.getElementById('attendance-date-input')?.value || getTodayDateInputValue();
    if (!subjectId) return;
    state.attendanceDraft.set(`${subjectId}|${dateStr}|${studentId}`, status);
    renderAttendanceTable();
  }

  function bulkSetAttendance(status) {
    const subjectId = document.getElementById('attendance-subject-select')?.value;
    const dateStr = document.getElementById('attendance-date-input')?.value || getTodayDateInputValue();
    const roster = getRosterForSubject(subjectId);
    if (!subjectId || roster.length === 0) return;

    roster.forEach((s) => {
      state.attendanceDraft.set(`${subjectId}|${dateStr}|${s.student_id}`, status);
    });
    renderAttendanceTable();
    showToast(`Marked all ${roster.length} students as ${status.toUpperCase()} (click Save to commit).`, 'info');
  }

  function resetAttendanceDraftForDate() {
    const subjectId = document.getElementById('attendance-subject-select')?.value;
    const dateStr = document.getElementById('attendance-date-input')?.value || getTodayDateInputValue();
    const roster = getRosterForSubject(subjectId);
    roster.forEach((s) => {
      state.attendanceDraft.delete(`${subjectId}|${dateStr}|${s.student_id}`);
    });
    renderAttendanceTable();
    showToast('Reset unsaved attendance changes to Supabase records.', 'info');
  }

  async function saveAttendanceToSupabase() {
    const subjectId = document.getElementById('attendance-subject-select')?.value;
    const dateStr = document.getElementById('attendance-date-input')?.value;
    const roster = getRosterForSubject(subjectId);

    if (!subjectId || !dateStr) {
      showToast('Please select a subject and lecture date first.', 'error');
      return;
    }
    if (roster.length === 0) {
      showToast('No enrolled students to save attendance for.', 'error');
      return;
    }

    const payload = roster.map((student) => ({
      student_id: student.student_id,
      subject_id: subjectId,
      marked_by: authCtx.user.id,
      date: dateStr,
      status: getAttendanceStatusForDate(subjectId, dateStr, student.student_id)
    }));

    const btn = document.getElementById('btn-save-attendance');
    if (btn) btn.disabled = true;

    try {
      const { error } = await authCtx.client
        .from('attendance_records')
        .upsert(payload, { onConflict: 'student_id,subject_id,date' });

      if (error) throw error;

      const entry = state.subjectById.get(subjectId);
      const subjectIds = state.assignedSubjects.map((e) => e.subject.id);
      const { data: refreshed, error: refErr } = await authCtx.client
        .from('attendance_records')
        .select('id, student_id, subject_id, marked_by, date, status')
        .in('subject_id', subjectIds);
      if (refErr) throw refErr;

      state.attendanceRecords = refreshed || [];
      renderHeroAndStats();
      renderAssignedClassesGrid();
      renderAttendanceTable();
      showToast(`Saved attendance for ${entry ? entry.subject.name : 'subject'} (${dateStr}).`, 'success');
    } catch (err) {
      console.error('Attendance save error:', err);
      showToast('Failed to save attendance: ' + (err.message || 'RLS or network error'), 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function exportAttendanceCSV() {
    const subjectId = document.getElementById('attendance-subject-select')?.value;
    const dateStr = document.getElementById('attendance-date-input')?.value || getTodayDateInputValue();
    const roster = getRosterForSubject(subjectId);
    const entry = state.subjectById.get(subjectId);

    if (!entry || roster.length === 0) {
      showToast('No student roster available to export.', 'error');
      return;
    }

    let csv = 'Roll No,ERP ID,Student Name,Subject,Lecture Date,Status,Term Attendance %\n';
    roster.forEach((student) => {
      const status = getAttendanceStatusForDate(subjectId, dateStr, student.student_id);
      const term = getStudentSubjectTermPct(student.student_id, subjectId);
      csv += [
        csvCell(student.roll_number),
        csvCell(student.erp_id),
        csvCell(student.full_name),
        csvCell(getSubjectLabel(entry)),
        csvCell(dateStr),
        csvCell(status),
        csvCell(term.pct + '%')
      ].join(',') + '\n';
    });

    downloadCSV(`Attendance_${entry.subject.code || entry.subject.name}_${dateStr}.csv`, csv);
    showToast('Attendance CSV exported.', 'success');
  }

  function syncMarksMaxFromSelection() {
    const subjectId = document.getElementById('marks-subject-select')?.value;
    const examType = document.getElementById('marks-exam-type-select')?.value || 'Mid Term';
    const maxInput = document.getElementById('marks-max-input');
    if (!maxInput) return;

    const existing = state.marksRecords.find(
      (m) => m.subject_id === subjectId && m.exam_type === examType && m.max_marks != null
    );
    if (existing) {
      maxInput.value = String(Number(existing.max_marks));
    } else {
      maxInput.value = String(DEFAULT_EXAM_MAX[examType] || 25);
    }
  }

  function getMarksDraftRow(subjectId, examType, studentId) {
    const key = `${subjectId}|${examType}|${studentId}`;
    if (state.marksDraft.has(key)) {
      return state.marksDraft.get(key);
    }
    const existing = state.marksRecords.find(
      (m) => m.subject_id === subjectId && m.exam_type === examType && m.student_id === studentId
    );
    const row = {
      marks_obtained: existing && existing.marks_obtained != null ? String(Number(existing.marks_obtained)) : '',
      remarks: existing && existing.remarks ? existing.remarks : ''
    };
    state.marksDraft.set(key, row);
    return row;
  }

  function computeGradeInfo(obtainedStr, maxMarks) {
    if (obtainedStr === '' || obtainedStr === null || obtainedStr === undefined) {
      return { pct: null, label: '--', badgeClass: 'nb-badge-white' };
    }
    const obtained = Number(obtainedStr);
    const max = Number(maxMarks) || 100;
    if (Number.isNaN(obtained) || max <= 0) {
      return { pct: null, label: '--', badgeClass: 'nb-badge-white' };
    }
    const pct = Math.round((obtained / max) * 100);
    if (pct >= 90) return { pct, label: 'A+ (Outst.)', badgeClass: 'nb-badge-sage' };
    if (pct >= 80) return { pct, label: 'A (Dist.)', badgeClass: 'nb-badge-primary' };
    if (pct >= 70) return { pct, label: 'B+ (First)', badgeClass: 'nb-badge-white' };
    if (pct >= 60) return { pct, label: 'B (High)', badgeClass: 'nb-badge-white' };
    if (pct >= 50) return { pct, label: 'C (Pass)', badgeClass: 'nb-badge-white' };
    return { pct, label: 'F (Reappear)', badgeClass: 'nb-badge-dark' };
  }

  function renderMarksTable() {
    const subjectId = document.getElementById('marks-subject-select')?.value || '';
    const examType = document.getElementById('marks-exam-type-select')?.value || 'Mid Term';
    const maxMarks = Math.max(1, Number(document.getElementById('marks-max-input')?.value || 25));
    const tbody = document.getElementById('marks-table-body');
    if (!tbody) return;

    if (!subjectId || !state.subjectById.has(subjectId)) {
      tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; padding: 2rem;">No assigned subject selected.</td></tr>';
      updateMarksKPIs([], maxMarks);
      return;
    }

    const roster = getRosterForSubject(subjectId);
    if (roster.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; padding: 2rem;">No students enrolled in this class section yet.</td></tr>';
      updateMarksKPIs([], maxMarks);
      return;
    }

    const q = state.marksSearch || '';
    const filteredRoster = q
      ? roster.filter((student) =>
          `${student.full_name || ''} ${student.roll_number || ''} ${student.erp_id || ''}`.toLowerCase().includes(q)
        )
      : roster;

    if (filteredRoster.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; padding: 2rem;">No students match your search filter.</td></tr>';
      updateMarksKPIs(roster, maxMarks);
      return;
    }

    tbody.innerHTML = filteredRoster
      .map((student) => {
        const draft = getMarksDraftRow(subjectId, examType, student.student_id);
        const grade = computeGradeInfo(draft.marks_obtained, maxMarks);
        return `
          <tr>
            <td><strong>${escapeHtml(student.full_name)}</strong></td>
            <td><strong>${escapeHtml(student.roll_number)}</strong></td>
            <td style="text-align: center;">
              <input
                type="number"
                class="nb-input marks-input"
                min="0"
                max="${escapeHtml(maxMarks)}"
                step="0.5"
                placeholder="--"
                value="${escapeHtml(draft.marks_obtained)}"
                oninput="updateMarksDraftCell('${escapeHtml(student.student_id)}', 'marks_obtained', this.value)"
              >
            </td>
            <td style="text-align: center; font-weight: 700;" class="marks-max-col">${escapeHtml(maxMarks)}</td>
            <td style="text-align: center;">
              <strong id="marks-pct-${escapeHtml(student.student_id)}">${grade.pct !== null ? grade.pct + '%' : '--'}</strong>
              <div id="marks-grade-${escapeHtml(student.student_id)}" style="margin-top: 0.25rem;">
                <span class="nb-badge ${grade.badgeClass}">${escapeHtml(grade.label)}</span>
              </div>
            </td>
            <td>
              <input
                type="text"
                class="nb-input"
                style="padding: 0.35rem 0.65rem; font-size: 0.85rem; margin: 0;"
                placeholder="Optional remarks..."
                value="${escapeHtml(draft.remarks)}"
                oninput="updateMarksDraftCell('${escapeHtml(student.student_id)}', 'remarks', this.value)"
              >
            </td>
          </tr>
        `;
      })
      .join('');

    recalculateAllMarksUI();
  }

  function updateMarksDraftCell(studentId, field, value) {
    const subjectId = document.getElementById('marks-subject-select')?.value;
    const examType = document.getElementById('marks-exam-type-select')?.value || 'Mid Term';
    if (!subjectId) return;
    const draft = getMarksDraftRow(subjectId, examType, studentId);
    draft[field] = value;

    if (field === 'marks_obtained') {
      const maxMarks = Math.max(1, Number(document.getElementById('marks-max-input')?.value || 25));
      const grade = computeGradeInfo(value, maxMarks);
      const pctEl = document.getElementById(`marks-pct-${studentId}`);
      const gradeEl = document.getElementById(`marks-grade-${studentId}`);
      if (pctEl) pctEl.textContent = grade.pct !== null ? `${grade.pct}%` : '--';
      if (gradeEl) gradeEl.innerHTML = `<span class="nb-badge ${grade.badgeClass}">${escapeHtml(grade.label)}</span>`;
      const roster = getRosterForSubject(subjectId);
      updateMarksKPIs(roster, maxMarks);
    }
  }

  function recalculateAllMarksUI() {
    const subjectId = document.getElementById('marks-subject-select')?.value || '';
    const examType = document.getElementById('marks-exam-type-select')?.value || 'Mid Term';
    const maxMarks = Math.max(1, Number(document.getElementById('marks-max-input')?.value || 25));
    const roster = getRosterForSubject(subjectId);

    document.querySelectorAll('.marks-max-col').forEach((cell) => {
      cell.textContent = String(maxMarks);
    });

    roster.forEach((student) => {
      const draft = getMarksDraftRow(subjectId, examType, student.student_id);
      const grade = computeGradeInfo(draft.marks_obtained, maxMarks);
      const pctEl = document.getElementById(`marks-pct-${student.student_id}`);
      const gradeEl = document.getElementById(`marks-grade-${student.student_id}`);
      if (pctEl) pctEl.textContent = grade.pct !== null ? `${grade.pct}%` : '--';
      if (gradeEl) gradeEl.innerHTML = `<span class="nb-badge ${grade.badgeClass}">${escapeHtml(grade.label)}</span>`;
    });

    updateMarksKPIs(roster, maxMarks);
  }

  function updateMarksKPIs(roster, maxMarks) {
    const subjectId = document.getElementById('marks-subject-select')?.value || '';
    const examType = document.getElementById('marks-exam-type-select')?.value || 'Mid Term';

    const scores = [];
    roster.forEach((student) => {
      const draft = getMarksDraftRow(subjectId, examType, student.student_id);
      if (draft.marks_obtained !== '') {
        const num = Number(draft.marks_obtained);
        if (!Number.isNaN(num)) scores.push(num);
      }
    });

    const avgEl = document.getElementById('marks-class-avg');
    const highEl = document.getElementById('marks-highest-score');
    const passEl = document.getElementById('marks-pass-rate');

    if (scores.length === 0) {
      if (avgEl) avgEl.textContent = `0 / ${maxMarks}`;
      if (highEl) highEl.textContent = `0 / ${maxMarks}`;
      if (passEl) passEl.textContent = '0%';
      return;
    }

    const sum = scores.reduce((acc, v) => acc + v, 0);
    const avg = (sum / scores.length).toFixed(1);
    const highest = Math.max(...scores);
    const passed = scores.filter((s) => (s / maxMarks) * 100 >= 50).length;
    const passRate = Math.round((passed / scores.length) * 100);

    if (avgEl) avgEl.textContent = `${avg} / ${maxMarks}`;
    if (highEl) highEl.textContent = `${highest} / ${maxMarks}`;
    if (passEl) passEl.textContent = `${passRate}%`;
  }

  async function saveMarksToSupabase() {
    const subjectId = document.getElementById('marks-subject-select')?.value;
    const examType = document.getElementById('marks-exam-type-select')?.value || 'Mid Term';
    const maxMarks = Number(document.getElementById('marks-max-input')?.value || 25);
    const roster = getRosterForSubject(subjectId);

    if (!subjectId || roster.length === 0) {
      showToast('No enrolled students to save marks for.', 'error');
      return;
    }
    if (Number.isNaN(maxMarks) || maxMarks <= 0) {
      showToast('Max marks must be greater than 0.', 'error');
      return;
    }

    const payload = [];
    for (const student of roster) {
      const draft = getMarksDraftRow(subjectId, examType, student.student_id);
      if (draft.marks_obtained === '' || draft.marks_obtained === null) continue;
      const val = Number(draft.marks_obtained);
      if (Number.isNaN(val) || val < 0 || val > maxMarks) {
        showToast(`Invalid marks for ${student.full_name}: must be between 0 and ${maxMarks}.`, 'error');
        return;
      }
      payload.push({
        student_id: student.student_id,
        subject_id: subjectId,
        exam_type: examType,
        marks_obtained: val,
        max_marks: maxMarks,
        remarks: draft.remarks ? draft.remarks.trim() : null,
        entered_by: authCtx.user.id
      });
    }

    if (payload.length === 0) {
      showToast('Enter marks for at least one student before saving.', 'info');
      return;
    }

    const btn = document.getElementById('btn-save-marks');
    if (btn) btn.disabled = true;

    try {
      const { error } = await authCtx.client
        .from('marks')
        .upsert(payload, { onConflict: 'student_id,subject_id,exam_type' });

      if (error) throw error;

      const subjectIds = state.assignedSubjects.map((e) => e.subject.id);
      const { data: refreshed, error: refErr } = await authCtx.client
        .from('marks')
        .select('id, student_id, subject_id, exam_type, marks_obtained, max_marks, remarks, entered_by')
        .in('subject_id', subjectIds);
      if (refErr) throw refErr;

      state.marksRecords = refreshed || [];
      renderHeroAndStats();
      showToast(`Saved ${payload.length} ${examType} mark record(s) to Supabase.`, 'success');
    } catch (err) {
      console.error('Marks save error:', err);
      showToast('Failed to save marks: ' + (err.message || 'RLS or validation error'), 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function exportMarksCSV() {
    const subjectId = document.getElementById('marks-subject-select')?.value;
    const examType = document.getElementById('marks-exam-type-select')?.value || 'Mid Term';
    const maxMarks = Math.max(1, Number(document.getElementById('marks-max-input')?.value || 25));
    const entry = state.subjectById.get(subjectId);
    const roster = getRosterForSubject(subjectId);

    if (!entry || roster.length === 0) {
      showToast('No student marks to export.', 'error');
      return;
    }

    let csv = 'Roll No,ERP ID,Student Name,Subject,Exam Type,Marks Obtained,Max Marks,Percent,Grade,Remarks\n';
    roster.forEach((student) => {
      const draft = getMarksDraftRow(subjectId, examType, student.student_id);
      const grade = computeGradeInfo(draft.marks_obtained, maxMarks);
      csv += [
        csvCell(student.roll_number),
        csvCell(student.erp_id),
        csvCell(student.full_name),
        csvCell(getSubjectLabel(entry)),
        csvCell(examType),
        csvCell(draft.marks_obtained || ''),
        csvCell(maxMarks),
        csvCell(grade.pct !== null ? grade.pct + '%' : ''),
        csvCell(grade.label),
        csvCell(draft.remarks || '')
      ].join(',') + '\n';
    });

    downloadCSV(`Marks_${entry.subject.code || entry.subject.name}_${examType.replace(/\s+/g, '_')}.csv`, csv);
    showToast('Marks spreadsheet CSV exported.', 'success');
  }

  async function fetchNotesForSubjects(subjectIds) {
    if (!subjectIds || subjectIds.length === 0) return { data: [], error: null };
    const fullRes = await authCtx.client
      .from('notes')
      .select('id, subject_id, uploaded_by, title, description, file_url, drive_file_id, file_name, file_size, mime_type, created_at')
      .in('subject_id', subjectIds)
      .order('created_at', { ascending: false });

    if (!fullRes.error) return fullRes;

    // Fallback to core Block 11 columns if optional metadata columns are absent
    if (/column .* does not exist/i.test(String(fullRes.error.message || ''))) {
      return authCtx.client
        .from('notes')
        .select('id, subject_id, uploaded_by, title, description, file_url, created_at')
        .in('subject_id', subjectIds)
        .order('created_at', { ascending: false });
    }
    return fullRes;
  }

  async function handleCreateAssignment() {
    const subjectId = document.getElementById('assign-subject')?.value;
    const title = document.getElementById('assign-title')?.value.trim();
    const dueDate = document.getElementById('assign-due')?.value;
    const maxMarks = Number(document.getElementById('assign-marks')?.value || 25);
    const refUrl = document.getElementById('assign-ref-url')?.value.trim();
    const questions = document.getElementById('assign-questions')?.value.trim();
    const description = document.getElementById('assign-desc')?.value.trim();
    const file = document.getElementById('assign-file-input')?.files?.[0] || null;
    const btn = document.getElementById('btn-publish-assignment');

    const entry = state.subjectById.get(subjectId);
    if (!entry || !title || !dueDate || !description) {
      showToast('Please fill all required coursework fields.', 'error');
      return;
    }

    if (refUrl && !safeHttpUrl(refUrl)) {
      showToast('Reference URL must start with http:// or https://', 'error');
      return;
    }

    const origBtnHtml = btn ? btn.innerHTML : '';
    if (btn) {
      btn.disabled = true;
      btn.textContent = file ? 'Uploading File & Publishing...' : 'Publishing...';
    }

    try {
      let resolvedRefUrl = refUrl || null;
      if (file) {
        resolvedRefUrl = await uploadFileToCourseMaterials(file, subjectId);
      }

      const payload = {
        subject_id: subjectId,
        class_id: entry.cls.id,
        created_by: authCtx.user.id,
        title,
        description,
        questions: questions || null,
        reference_url: resolvedRefUrl,
        due_date: new Date(`${dueDate}T23:59:00`).toISOString(),
        total_marks: maxMarks,
        status: 'published'
      };

      const { error } = await authCtx.client.from('assignments').insert([payload]);
      if (error) throw error;

      const subjectIds = state.assignedSubjects.map((e) => e.subject.id);
      const { data: refreshed, error: refErr } = await authCtx.client
        .from('assignments')
        .select('id, subject_id, class_id, created_by, title, description, questions, reference_url, due_date, total_marks, status, created_at')
        .in('subject_id', subjectIds)
        .order('due_date', { ascending: true });
      if (refErr) throw refErr;

      state.assignments = refreshed || [];
      document.getElementById('create-assignment-form')?.reset();
      const fileMeta = document.getElementById('assign-file-meta');
      if (fileMeta) fileMeta.textContent = 'Optional: Upload a file directly to Supabase Storage or paste a reference URL below.';
      populateSubjectSelectors();
      const dueEl = document.getElementById('assign-due');
      if (dueEl) dueEl.value = new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0];

      renderHeroAndStats();
      renderAssignedClassesGrid();
      renderPublishedAssignments();
      showToast(`Published assignment "${title}" to students.`, 'success');
    } catch (err) {
      console.error('Create assignment error:', err);
      showToast('Failed to publish assignment: ' + (err.message || 'Database error'), 'error');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = origBtnHtml;
      }
    }
  }

  async function handleUploadNotes() {
    const subjectId = document.getElementById('notes-subject-select')?.value;
    const title = document.getElementById('notes-title-input')?.value.trim();
    const mode = document.getElementById('notes-storage-mode')?.value || 'supabase';
    const externalUrl = document.getElementById('notes-external-url')?.value.trim();
    const description = document.getElementById('notes-desc-input')?.value.trim();
    const file = document.getElementById('notes-file-input')?.files?.[0] || null;
    const btn = document.getElementById('btn-upload-notes');

    if (!subjectId || !state.subjectById.has(subjectId)) {
      showToast('Please select an assigned subject first.', 'error');
      return;
    }
    if (!title) {
      showToast('Please enter a title for the lecture notes.', 'error');
      return;
    }
    if (externalUrl && !safeHttpUrl(externalUrl)) {
      showToast('External URL must start with http:// or https://', 'error');
      return;
    }
    if (!file && !externalUrl) {
      showToast('Please select a file to upload or enter an external link.', 'error');
      return;
    }

    const origBtnHtml = btn ? btn.innerHTML : '';
    if (btn) {
      btn.disabled = true;
      btn.textContent = file ? 'Uploading Notes...' : 'Saving Notes...';
    }

    try {
      if (mode === 'gdrive') {
        if (!file) throw new Error('Select a PDF file for Google Drive upload.');
        if (!/\.pdf$/i.test(file.name || '') && file.type !== 'application/pdf') {
          throw new Error('Google Drive integration supports PDF documents only.');
        }
        const { data: sessionData } = await authCtx.client.auth.getSession();
        const token = sessionData?.session?.access_token;
        const baseUrl = window.SUPABASE_CONFIG?.url?.replace(/\/+$/, '');
        if (!token || !baseUrl) throw new Error('Supabase session or URL unavailable.');

        const fd = new FormData();
        fd.append('file', file);
        fd.append('subject_id', subjectId);
        fd.append('title', title);
        fd.append('description', description || '');

        const res = await fetch(`${baseUrl}/functions/v1/google-drive?action=upload`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            apikey: window.SUPABASE_CONFIG.anonKey || ''
          },
          body: fd
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(body.error || `Google Drive upload failed (${res.status})`);
        }
      } else {
        let finalFileUrl = externalUrl || '';
        if (file) {
          finalFileUrl = await uploadFileToCourseMaterials(file, subjectId);
        }

        const coreRow = {
          subject_id: subjectId,
          uploaded_by: authCtx.user.id,
          title,
          description: description || null,
          file_url: finalFileUrl
        };

        const extendedRow = file
          ? { ...coreRow, file_name: file.name, file_size: file.size, mime_type: file.type || 'application/octet-stream' }
          : coreRow;

        let insertRes = await authCtx.client.from('notes').insert([extendedRow]);
        if (insertRes.error && /column .* does not exist/i.test(String(insertRes.error.message || ''))) {
          insertRes = await authCtx.client.from('notes').insert([coreRow]);
        }
        if (insertRes.error) throw insertRes.error;
      }

      const subjectIds = state.assignedSubjects.map((e) => e.subject.id);
      const refreshedRes = await fetchNotesForSubjects(subjectIds);
      if (!refreshedRes.error) {
        state.notes = refreshedRes.data || [];
      }

      document.getElementById('upload-notes-form')?.reset();
      const meta = document.getElementById('notes-file-meta');
      if (meta) meta.textContent = 'Select a study material file to upload, or enter an external link below.';
      populateSubjectSelectors();
      renderPublishedNotes();
      showToast(`Uploaded notes "${title}" successfully.`, 'success');
    } catch (err) {
      console.error('Notes upload error:', err);
      showToast('Failed to upload notes: ' + (err.message || 'Storage or permission error'), 'error');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = origBtnHtml;
      }
    }
  }

  async function deleteNote(noteId) {
    if (!confirm('Delete this study note?')) return;
    try {
      const target = state.notes.find((n) => n.id === noteId);
      const { error } = await authCtx.client.from('notes').delete().eq('id', noteId);
      if (error) throw error;

      if (target?.file_url && target.file_url.startsWith(STORAGE_PREFIX)) {
        const objPath = target.file_url.slice(STORAGE_PREFIX.length);
        await authCtx.client.storage.from(STORAGE_BUCKET).remove([objPath]).catch(() => {});
      }

      state.notes = state.notes.filter((n) => n.id !== noteId);
      renderPublishedNotes();
      showToast('Study note removed from Supabase.', 'success');
    } catch (err) {
      console.error('Delete note error:', err);
      showToast('Failed to delete note: ' + (err.message || 'Permission error'), 'error');
    }
  }

  function renderPublishedNotes() {
    const container = document.getElementById('published-notes-container');
    const countEl = document.getElementById('published-notes-count');
    if (countEl) {
      countEl.textContent = `${state.notes.length} Note${state.notes.length === 1 ? '' : 's'}`;
    }
    if (!container) return;

    const q = state.notesSearch || '';
    const filteredNotes = q
      ? state.notes.filter((n) => {
          const entry = state.subjectById.get(n.subject_id);
          const hay = `${n.title || ''} ${n.description || ''} ${n.file_name || ''} ${entry ? getSubjectLabel(entry) : ''}`.toLowerCase();
          return hay.includes(q);
        })
      : state.notes;

    if (filteredNotes.length === 0) {
      container.innerHTML = state.notesUnavailable
        ? '<div style="text-align:center; padding: 1.5rem; color: var(--cb-muted);">Notes table is not active in Supabase yet.</div>'
        : `<div style="text-align:center; padding: 1.5rem; color: var(--cb-muted);">${state.notes.length === 0 ? 'No lecture notes uploaded for your subjects yet. Use the form on the left to upload!' : 'No lecture notes match your search.'}</div>`;
      return;
    }

    container.innerHTML = filteredNotes
      .map((n) => {
        const entry = state.subjectById.get(n.subject_id);
        const subjName = entry ? getSubjectLabel(entry) : 'Assigned Subject';
        const hasDownload = Boolean(isMaterialUrl(n.file_url) || n.drive_file_id);
        const canDelete = n.uploaded_by === authCtx.user.id;
        const sizeLabel = n.file_size ? ` (${formatFileSize(n.file_size)})` : '';

        return `
          <div class="submission-item" style="align-items: flex-start;">
            <div style="flex: 1;">
              <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 0.45rem; margin-bottom: 0.35rem;">
                <strong>${escapeHtml(n.title)}</strong>
                <span class="nb-badge nb-badge-sage">${escapeHtml(subjName)}</span>
                <span class="nb-badge nb-badge-white">${escapeHtml(formatDateShort(n.created_at))}${escapeHtml(sizeLabel)}</span>
              </div>
              ${n.description ? `<p style="margin: 0 0 0.45rem 0; font-size: 0.85rem; color: var(--cb-muted);">${escapeHtml(n.description)}</p>` : ''}
              <div style="display: flex; gap: 0.5rem; flex-wrap: wrap; align-items: center;">
                ${hasDownload
                  ? `<button type="button" class="nb-btn nb-btn-sm nb-btn-sage" onclick="openMaterialResource('${escapeHtml(n.file_url || '')}', '${escapeHtml(n.id)}', '${escapeHtml(n.drive_file_id || '')}')">📥 View / Download Material</button>`
                  : ''}
                ${n.file_name ? `<span style="font-size: 0.76rem; color: var(--cb-muted); font-family: var(--nb-font-mono);">${escapeHtml(n.file_name)}</span>` : ''}
              </div>
            </div>
            ${canDelete ? `<button type="button" class="nb-btn nb-btn-danger nb-btn-sm" onclick="deleteNote('${escapeHtml(n.id)}')">Delete</button>` : ''}
          </div>
        `;
      })
      .join('');
  }

  async function deleteAssignment(assignmentId) {
    if (!confirm('Delete this published assignment?')) return;
    try {
      const { error } = await authCtx.client
        .from('assignments')
        .delete()
        .eq('id', assignmentId);
      if (error) throw error;

      state.assignments = state.assignments.filter((a) => a.id !== assignmentId);
      renderHeroAndStats();
      renderAssignedClassesGrid();
      renderPublishedAssignments();
      showToast('Assignment removed from Supabase.', 'success');
    } catch (err) {
      console.error('Delete assignment error:', err);
      showToast('Failed to delete assignment: ' + (err.message || 'Only creator or Admin can delete.'), 'error');
    }
  }

  function renderPublishedAssignments() {
    const container = document.getElementById('published-assignments-container');
    const countEl = document.getElementById('published-assignments-count');
    if (countEl) {
      countEl.textContent = `${state.assignments.length} Active`;
    }
    if (!container) return;

    const q = state.assignmentsSearch || '';
    const filteredAssignments = q
      ? state.assignments.filter((a) => {
          const entry = state.subjectById.get(a.subject_id);
          const hay = `${a.title || ''} ${a.description || ''} ${a.questions || ''} ${entry ? getSubjectLabel(entry) : ''}`.toLowerCase();
          return hay.includes(q);
        })
      : state.assignments;

    if (filteredAssignments.length === 0) {
      container.innerHTML = `<div style="text-align:center; padding: 1.5rem; color: var(--cb-muted);">${state.assignments.length === 0 ? 'No assignments published for your subjects yet.' : 'No assignments match your search.'}</div>`;
      return;
    }

    container.innerHTML = filteredAssignments
      .map((a) => {
        const entry = state.subjectById.get(a.subject_id);
        const subjName = entry ? getSubjectLabel(entry) : 'Assigned Subject';
        const refLink = isMaterialUrl(a.reference_url);
        const canDelete = a.created_by === authCtx.user.id;

        return `
          <div class="submission-item" style="align-items: flex-start;">
            <div style="flex: 1;">
              <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; margin-bottom: 0.35rem;">
                <strong>${escapeHtml(a.title)}</strong>
                <span class="nb-badge nb-badge-sage">${escapeHtml(subjName)}</span>
                <span class="nb-badge nb-badge-primary">Max: ${escapeHtml(a.total_marks || 25)}</span>
                <span class="nb-badge nb-badge-white">Due: ${escapeHtml(formatDateShort(a.due_date))}</span>
              </div>
              <p style="margin: 0 0 0.35rem 0; font-size: 0.85rem; color: #52525b;">${escapeHtml(a.description || '')}</p>
              ${a.questions ? `<div style="font-size: 0.8rem; color: var(--cb-forest); background: var(--cb-sand); padding: 0.45rem 0.65rem; border-radius: 8px; margin-bottom: 0.45rem;"><strong>Questions:</strong> ${escapeHtml(a.questions)}</div>` : ''}
              ${refLink ? `<button type="button" class="nb-btn nb-btn-sm nb-btn-outline" onclick="openMaterialResource('${escapeHtml(refLink)}', '', '')">📎 View Attached Sheet / Link ↗</button>` : ''}
            </div>
            ${canDelete ? `<button type="button" class="nb-btn nb-btn-dark nb-btn-sm" onclick="deleteAssignment('${escapeHtml(a.id)}')">Delete</button>` : ''}
          </div>
        `;
      })
      .join('');
  }

  function renderSubmissionsList() {
    const container = document.getElementById('submissions-list-container');
    const pendingEl = document.getElementById('pending-reviews-count');
    if (!container) return;

    const pendingCount = state.submissions.filter((s) => s.status === 'submitted').length;
    if (pendingEl) {
      pendingEl.textContent = `${pendingCount} Pending`;
      pendingEl.className = pendingCount > 0 ? 'nb-badge nb-badge-warning' : 'nb-badge nb-badge-sage';
    }

    if (state.submissions.length === 0) {
      container.innerHTML = state.submissionsUnavailable
        ? '<div style="text-align:center; padding: 2rem; color: #52525b;">Student submissions table is not enabled in this Supabase database yet. Coursework publishing, attendance, and marks entry remain active.</div>'
        : '<div style="text-align:center; padding: 2rem; color: #52525b;">No student submissions found for your assigned subjects.</div>';
      return;
    }

    container.innerHTML = state.submissions
      .map((sub) => {
        const student = state.profileById.get(sub.student_id) || {};
        const entry = state.subjectById.get(sub.subject_id);
        const subjName = entry ? entry.subject.name : 'Subject';
        const roll = student.erp_id || '--';
        const isGraded = sub.status === 'graded';
        const statusBadge = isGraded
          ? `<span class="nb-badge nb-badge-sage">Graded: ${escapeHtml(sub.grade || '--')}</span>`
          : sub.status === 'returned'
            ? `<span class="nb-badge nb-badge-primary">Returned: ${escapeHtml(sub.grade || '--')}</span>`
            : `<span class="nb-badge nb-badge-warning">Pending Review</span>`;
        const safeFileUrl = safeHttpUrl(sub.file_url);

        return `
          <div class="submission-item">
            <div style="flex: 1;">
              <div style="display: flex; align-items: center; gap: 0.5rem; margin-bottom: 0.25rem; flex-wrap: wrap;">
                <strong style="font-size: 1rem;">${escapeHtml(student.full_name || 'Student')}</strong>
                <span class="nb-pill nb-pill-white" style="font-size: 0.7rem;">${escapeHtml(roll)}</span>
                ${statusBadge}
              </div>
              <div style="font-size: 0.85rem; font-weight: 700; margin-bottom: 0.2rem;">${escapeHtml(sub.title || 'Submission')}</div>
              <div style="font-size: 0.78rem; color: #52525b;">
                Subject: <strong>${escapeHtml(subjName)}</strong> • Submitted: ${escapeHtml(formatDateShort(sub.submitted_at))}
              </div>
              ${safeFileUrl ? `<div style="margin-top: 0.25rem;"><a href="${escapeHtml(safeFileUrl)}" target="_blank" rel="noopener noreferrer" style="font-size: 0.78rem; font-weight: 700;">View Attached File ↗</a></div>` : ''}
            </div>
            <div>
              <button type="button" class="nb-btn ${isGraded ? 'nb-btn-outline' : 'nb-btn-primary'} nb-btn-sm" onclick="openFeedbackModal('${escapeHtml(sub.id)}')">
                ${isGraded ? 'Edit Grade' : 'Review & Grade'}
              </button>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function openFeedbackModal(submissionId) {
    const sub = state.submissions.find((s) => s.id === submissionId);
    if (!sub) return;

    const student = state.profileById.get(sub.student_id) || {};
    const entry = state.subjectById.get(sub.subject_id);

    document.getElementById('modal-submission-id').value = sub.id;
    document.getElementById('modal-student-name').textContent = student.full_name || 'Student';
    document.getElementById('modal-roll-no').textContent = student.erp_id || '--';
    document.getElementById('modal-assignment-info').textContent =
      `Coursework: ${sub.title || 'Submission'} • ${entry ? entry.subject.name : ''}`;

    const fileEl = document.getElementById('modal-filename');
    const safeUrl = safeHttpUrl(sub.file_url);
    if (fileEl) {
      if (safeUrl) {
        fileEl.innerHTML = `<a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">Open Submitted File ↗</a>`;
      } else {
        fileEl.textContent = sub.file_url ? `Ref: ${sub.file_url}` : 'No file link attached';
      }
    }

    document.getElementById('modal-score-input').value = sub.grade || '';
    document.getElementById('modal-status-select').value = sub.status === 'returned' ? 'returned' : 'graded';
    document.getElementById('modal-feedback-input').value = sub.feedback_note || '';
    document.getElementById('score-feedback-modal').style.display = 'flex';
  }

  function closeFeedbackModal() {
    const modal = document.getElementById('score-feedback-modal');
    if (modal) modal.style.display = 'none';
  }

  async function submitGradeAndFeedback() {
    const id = document.getElementById('modal-submission-id').value;
    const grade = document.getElementById('modal-score-input').value.trim();
    const status = document.getElementById('modal-status-select').value || 'graded';
    const feedbackNote = document.getElementById('modal-feedback-input').value.trim();

    if (!id || !grade || !feedbackNote) {
      showToast('Please enter a grade/score and feedback note.', 'error');
      return;
    }

    try {
      const { error } = await authCtx.client
        .from('submissions')
        .update({ grade, status, feedback_note: feedbackNote })
        .eq('id', id);

      if (error) throw error;

      const idx = state.submissions.findIndex((s) => s.id === id);
      if (idx !== -1) {
        state.submissions[idx].grade = grade;
        state.submissions[idx].status = status;
        state.submissions[idx].feedback_note = feedbackNote;
      }

      closeFeedbackModal();
      renderSubmissionsList();
      showToast('Submission grade and feedback saved to Supabase.', 'success');
    } catch (err) {
      console.error('Submission grade error:', err);
      showToast('Failed to save grade: ' + (err.message || 'RLS error'), 'error');
    }
  }

  function selectClassForAttendance(subjectId) {
    const sel = document.getElementById('attendance-subject-select');
    if (sel && state.subjectById.has(subjectId)) {
      sel.value = subjectId;
      renderAttendanceTable();
      if (window.CollegeBuddyConsole) {
        window.CollegeBuddyConsole.switchView('section-attendance', true);
      } else {
        document.getElementById('section-attendance')?.scrollIntoView({ behavior: 'smooth' });
      }
    }
  }

  function selectClassForMarks(subjectId) {
    const sel = document.getElementById('marks-subject-select');
    if (sel && state.subjectById.has(subjectId)) {
      sel.value = subjectId;
      syncMarksMaxFromSelection();
      renderMarksTable();
      if (window.CollegeBuddyConsole) {
        window.CollegeBuddyConsole.switchView('section-marks', true);
      } else {
        document.getElementById('section-marks')?.scrollIntoView({ behavior: 'smooth' });
      }
    }
  }

  function downloadCSV(filename, csvContent) {
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function showToast(message, type) {
    const container = document.getElementById('toast-container');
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
    }, 4500);
  }

  // Expose inline HTML handlers cleanly
  window.selectClassForAttendance = selectClassForAttendance;
  window.selectClassForMarks = selectClassForMarks;
  window.setAttendanceRowStatus = setAttendanceRowStatus;
  window.updateMarksDraftCell = updateMarksDraftCell;
  window.handleCreateAssignment = handleCreateAssignment;
  window.deleteAssignment = deleteAssignment;
  window.handleUploadNotes = handleUploadNotes;
  window.deleteNote = deleteNote;
  window.openMaterialResource = openMaterialResource;
  window.openFeedbackModal = openFeedbackModal;
  window.closeFeedbackModal = closeFeedbackModal;
  window.submitGradeAndFeedback = submitGradeAndFeedback;
})();
