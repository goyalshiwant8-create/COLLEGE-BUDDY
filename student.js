/**
 * BVIMR College Buddy — Live Supabase Student Academic Dashboard (student.js)
 * Enforces strict 'student' role authentication via auth-guard.js and loads
 * live read-only academic records from Supabase:
 *   - profiles & student_enrollments (+ classes)
 *   - attendance_records (+ subjects) -> subject breakdown + 75% bunk calculator
 *   - timetable_slots (+ subjects, faculty profile)
 *   - assignments & submissions (read-only per RLS)
 *   - marks (+ subjects) -> UGC grade & GPA calculation
 */
(function () {
  'use strict';

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  const STORAGE_BUCKET = 'course-materials';
  const STORAGE_PREFIX = `storage://${STORAGE_BUCKET}/`;
  let activeStudentClient = null;
  let activeAuthContext = null;
  let calculatorBound = false;
  let timetableBound = false;
  let assignmentsBound = false;
  let notesBound = false;
  let marksBound = false;
  let studentState = {
    summaries: [],
    totalHeldAll: 0,
    totalAttendedAll: 0,
    timetableRows: [],
    timetableByDay: {},
    assignmentsRows: [],
    submissionsRows: [],
    submissionsUnavailable: false,
    assignmentFilter: 'all',
    assignmentSearch: '',
    notesRows: [],
    notesSearch: '',
    notesSubjectFilter: 'all',
    marksRows: [],
    marksSubjectFilter: 'all'
  };

  function safeHttpUrl(url) {
    if (!url || typeof url !== 'string') return '';
    const trimmed = url.trim();
    return /^https?:\/\//i.test(trimmed) ? trimmed : '';
  }

  function isMaterialUrl(url) {
    if (!url || typeof url !== 'string') return '';
    const trimmed = url.trim();
    if (trimmed.startsWith(STORAGE_PREFIX) || safeHttpUrl(trimmed)) return trimmed;
    return '';
  }

  async function openStudentMaterial(fileUrl, noteId, driveFileId) {
    try {
      const client = activeStudentClient || window.getSupabaseClient?.();
      const trimmed = String(fileUrl || '').trim();

      if (trimmed.startsWith(STORAGE_PREFIX) && client) {
        const objectPath = trimmed.slice(STORAGE_PREFIX.length);
        const { data, error } = await client.storage
          .from(STORAGE_BUCKET)
          .createSignedUrl(objectPath, 300);
        if (error || !data?.signedUrl) {
          throw new Error(error?.message || 'Unable to unlock file.');
        }
        window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
        return;
      }

      if (driveFileId && noteId && window.SUPABASE_CONFIG?.url && client) {
        const { data: sessionData } = await client.auth.getSession();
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

      showToast('File Unavailable', 'No valid link or file attached.', 'danger');
    } catch (err) {
      showToast('Download Error', err.message || 'Unable to access study material.', 'danger');
    }
  }
  window.openStudentMaterial = openStudentMaterial;

  function showToast(title, message, variant = 'primary') {
    const container = document.getElementById('toast-container');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `nb-toast nb-alert-${variant}`;

    toast.innerHTML = `
      <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 0.5rem;">
        <div>
          <div class="nb-alert-title" style="margin-bottom: 0.2rem; font-size: 0.95rem;">${escapeHtml(title)}</div>
          <div style="font-size: 0.85rem; font-family: var(--nb-font-body); font-weight: 500;">${escapeHtml(message)}</div>
        </div>
        <button type="button" class="toast-close-btn" style="background: none; border: none; font-weight: 900; font-size: 1.1rem; cursor: pointer; line-height: 1; padding: 0;">&times;</button>
      </div>
    `;

    container.appendChild(toast);
    const closeBtn = toast.querySelector('.toast-close-btn');
    if (closeBtn) closeBtn.addEventListener('click', () => toast.remove());
    setTimeout(() => { if (toast.parentNode) toast.remove(); }, 4000);
  }

  function getUgcGrade(pct) {
    if (pct >= 90) return { grade: 'O', point: 10.0, label: 'Outstanding', pill: 'nb-pill-success' };
    if (pct >= 80) return { grade: 'A+', point: 9.0, label: 'Excellent', pill: 'nb-pill-sage' };
    if (pct >= 70) return { grade: 'A', point: 8.0, label: 'Very Good', pill: 'nb-pill-primary' };
    if (pct >= 60) return { grade: 'B+', point: 7.0, label: 'Good', pill: 'nb-pill-white' };
    if (pct >= 50) return { grade: 'B', point: 6.0, label: 'Above Avg', pill: 'nb-pill-white' };
    if (pct >= 45) return { grade: 'C', point: 5.0, label: 'Average', pill: 'nb-pill-warning' };
    if (pct >= 40) return { grade: 'P', point: 4.0, label: 'Pass', pill: 'nb-pill-warning' };
    return { grade: 'F', point: 0.0, label: 'Fail', pill: 'nb-pill-danger' };
  }

  function initNavigation() {
    // Sync view changes cleanly via BytePlus Console shell (console-ui.js)
    document.querySelectorAll('.load-calc-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (window.CollegeBuddyConsole) {
          window.CollegeBuddyConsole.switchView('attendance', true);
        }
      });
    });
  }

  // Interactive Bunk Calculator (synced with live subject data + custom mode)
  function initAttendanceCalculator(subjectSummaries, totalHeldAll, totalAttendedAll) {
    const subjectSelect = document.getElementById('calc-subject-select');
    const heldInput = document.getElementById('calc-held-input');
    const attendedInput = document.getElementById('calc-attended-input');
    const targetInput = document.getElementById('calc-target-input');

    const resultBanner = document.getElementById('calc-result-banner');
    const percentageTag = document.getElementById('calc-percentage-tag');
    const verdictTitle = document.getElementById('calc-verdict-title');
    const verdictDetail = document.getElementById('calc-verdict-detail');

    const btnAttendPlus = document.getElementById('sim-attend-plus-btn');
    const btnBunkPlus = document.getElementById('sim-bunk-plus-btn');
    const btnReset = document.getElementById('sim-reset-btn');

    if (subjectSelect) {
      subjectSelect.innerHTML = '<option value="custom">-- Custom Simulation --</option>';
      subjectSummaries.forEach((s) => {
        const opt = document.createElement('option');
        opt.value = s.name;
        opt.setAttribute('data-held', String(s.held));
        opt.setAttribute('data-attended', String(s.attended));
        opt.textContent = `${s.name} (${s.attended}/${s.held})`;
        subjectSelect.appendChild(opt);
      });

      if (totalHeldAll > 0) {
        const optAll = document.createElement('option');
        optAll.value = 'Overall';
        optAll.setAttribute('data-held', String(totalHeldAll));
        optAll.setAttribute('data-attended', String(totalAttendedAll));
        optAll.textContent = `Overall Aggregated (${totalAttendedAll}/${totalHeldAll})`;
        optAll.selected = true;
        subjectSelect.appendChild(optAll);
        if (heldInput) heldInput.value = String(totalHeldAll);
        if (attendedInput) attendedInput.value = String(totalAttendedAll);
      }
    }

    function calculate() {
      let held = parseInt(heldInput.value, 10);
      let attended = parseInt(attendedInput.value, 10);
      let target = parseFloat(targetInput.value);

      if (isNaN(held) || held <= 0) held = 1;
      if (isNaN(attended) || attended < 0) attended = 0;
      if (attended > held) {
        attended = held;
        if (attendedInput) attendedInput.value = String(held);
      }
      if (isNaN(target) || target <= 0 || target >= 100) target = 75;

      const currentPct = (attended / held) * 100;
      if (percentageTag) percentageTag.textContent = currentPct.toFixed(1) + '%';

      const targetFrac = target / 100;
      if (currentPct >= target) {
        const maxBunk = Math.floor((attended / targetFrac) - held);
        resultBanner.className = 'calc-result-banner nb-bg-primary';
        resultBanner.style.backgroundColor = '';
        percentageTag.className = 'nb-pill nb-pill-white';

        if (maxBunk > 0) {
          verdictTitle.innerHTML = `🎉 Safe! You can miss up to <strong>${maxBunk}</strong> more classes.`;
          verdictDetail.textContent = `Skipping the next ${maxBunk} lecture(s) keeps attendance at ${((attended / (held + maxBunk)) * 100).toFixed(1)}% (${attended}/${held + maxBunk}).`;
        } else {
          verdictTitle.innerHTML = `⚠️ Right on the ${target}% threshold — do not miss the next class.`;
          verdictDetail.textContent = `Missing 1 more class drops attendance to ${((attended / (held + 1)) * 100).toFixed(1)}% (${attended}/${held + 1}).`;
        }
      } else {
        const requiredAttend = Math.ceil(((targetFrac * held) - attended) / (1 - targetFrac));
        resultBanner.className = 'calc-result-banner';
        resultBanner.style.backgroundColor = '#fed7aa';
        percentageTag.className = 'nb-pill nb-pill-danger';

        verdictTitle.innerHTML = `⚠️ Attendance Shortage! Attend <strong>${requiredAttend}</strong> consecutive classes.`;
        verdictDetail.textContent = `Attending the next ${requiredAttend} classes brings your total to ${attended + requiredAttend}/${held + requiredAttend} (${(((attended + requiredAttend) / (held + requiredAttend)) * 100).toFixed(1)}%).`;
      }
    }

    if (!calculatorBound) {
      calculatorBound = true;
      if (heldInput) heldInput.addEventListener('input', calculate);
      if (attendedInput) attendedInput.addEventListener('input', calculate);
      if (targetInput) targetInput.addEventListener('input', calculate);

      if (subjectSelect) {
        subjectSelect.addEventListener('change', function () {
          const opt = this.options[this.selectedIndex];
          const held = opt.getAttribute('data-held');
          const attended = opt.getAttribute('data-attended');
          if (held && attended) {
            heldInput.value = held;
            attendedInput.value = attended;
            calculate();
          }
        });
      }

      if (btnAttendPlus) {
        btnAttendPlus.addEventListener('click', () => {
          heldInput.value = (parseInt(heldInput.value, 10) || 0) + 1;
          attendedInput.value = (parseInt(attendedInput.value, 10) || 0) + 1;
          calculate();
        });
      }

      if (btnBunkPlus) {
        btnBunkPlus.addEventListener('click', () => {
          heldInput.value = (parseInt(heldInput.value, 10) || 0) + 1;
          calculate();
        });
      }

      if (btnReset) {
        btnReset.addEventListener('click', () => {
          if (subjectSelect) {
            const opt = subjectSelect.options[subjectSelect.selectedIndex];
            heldInput.value = opt.getAttribute('data-held') || '30';
            attendedInput.value = opt.getAttribute('data-attended') || '24';
          }
          targetInput.value = '75';
          calculate();
          showToast('Calculator Reset', 'Restored attendance simulation values.', 'primary');
        });
      }
    }

    document.querySelectorAll('.load-calc-btn').forEach((btn) => {
      btn.addEventListener('click', function () {
        const subName = this.getAttribute('data-subject');
        const held = this.getAttribute('data-held');
        const attended = this.getAttribute('data-attended');
        if (subjectSelect) {
          for (let i = 0; i < subjectSelect.options.length; i++) {
            if (subjectSelect.options[i].value === subName) {
              subjectSelect.selectedIndex = i;
              break;
            }
          }
        }
        if (heldInput && held) heldInput.value = held;
        if (attendedInput && attended) attendedInput.value = attended;
        calculate();
        const calcBox = document.querySelector('.bunk-calculator-box');
        if (calcBox) calcBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    });

    calculate();
  }

  function renderAttendanceSection(subjectsList, attendanceRows) {
    const rosterContainer = document.getElementById('student-subjects-roster');
    const overallValEl = document.getElementById('overall-attendance-val');
    const overallPillEl = document.getElementById('overall-attendance-pill');
    const overallFillEl = document.getElementById('overall-progress-fill');
    const overallFooterEl = document.getElementById('overall-attendance-footer');

    const map = {};
    subjectsList.forEach((sub) => {
      map[sub.id] = { id: sub.id, code: sub.code || 'SUB', name: sub.name, held: 0, attended: 0, late: 0 };
    });

    attendanceRows.forEach((row) => {
      const sid = row.subject_id;
      if (!map[sid]) {
        map[sid] = {
          id: sid,
          code: row.subjects?.code || 'SUB',
          name: row.subjects?.name || 'Subject',
          held: 0,
          attended: 0,
          late: 0
        };
      }
      map[sid].held += 1;
      if (row.status === 'present' || row.status === 'late') {
        map[sid].attended += 1;
      }
      if (row.status === 'late') {
        map[sid].late += 1;
      }
    });

    const summaries = Object.values(map);
    let totalHeld = 0;
    let totalAttended = 0;
    summaries.forEach((s) => {
      totalHeld += s.held;
      totalAttended += s.attended;
    });

    if (totalHeld > 0) {
      const overallPct = (totalAttended / totalHeld) * 100;
      const isSafe = overallPct >= 75;
      if (overallValEl) overallValEl.textContent = overallPct.toFixed(1) + '%';
      if (overallPillEl) {
        overallPillEl.className = `nb-pill ${isSafe ? 'nb-pill-success' : 'nb-pill-danger'}`;
        overallPillEl.textContent = isSafe ? 'SAFE (≥ 75%)' : 'WARNING (< 75%)';
      }
      if (overallFillEl) {
        overallFillEl.style.width = `${Math.min(overallPct, 100)}%`;
        overallFillEl.style.backgroundColor = isSafe ? 'var(--nb-success)' : 'var(--nb-danger)';
      }
      if (overallFooterEl) {
        overallFooterEl.innerHTML = `<strong>${totalAttended}</strong> of <strong>${totalHeld}</strong> lectures attended across ${summaries.length} subject(s).`;
      }
    } else {
      if (overallValEl) overallValEl.textContent = '0.0%';
      if (overallPillEl) {
        overallPillEl.className = 'nb-pill nb-pill-white';
        overallPillEl.textContent = 'NO RECORDS';
      }
      if (overallFillEl) overallFillEl.style.width = '0%';
      if (overallFooterEl) overallFooterEl.textContent = 'No attendance records have been logged by faculty yet.';
    }

    if (rosterContainer) {
      if (summaries.length === 0) {
        rosterContainer.innerHTML = `
          <div class="nb-card" style="text-align: center; padding: 2rem;">
            <h3>No Enrolled Subjects Found</h3>
            <p style="margin: 0; color: #52525b;">Ask an administrator to enroll your profile into a class.</p>
          </div>
        `;
      } else {
        rosterContainer.innerHTML = summaries.map((s) => {
          const pct = s.held > 0 ? (s.attended / s.held) * 100 : 0;
          const isSafe = pct >= 75;
          let statusLine = 'No classes logged yet';
          if (s.held > 0) {
            if (isSafe) {
              const canMiss = Math.floor((s.attended / 0.75) - s.held);
              statusLine = canMiss > 0 ? `Safe to miss ${canMiss} class(es)` : 'Right on 75% limit';
            } else {
              const need = Math.ceil(((0.75 * s.held) - s.attended) / 0.25);
              statusLine = `Need next ${need} class(es)`;
            }
          }

          return `
            <div class="subject-attendance-item" style="${s.held > 0 && !isSafe ? 'border-left: 6px solid var(--nb-danger);' : ''}">
              <div class="subject-title-row">
                <div>
                  <span class="subject-code-tag">${escapeHtml(s.code)}</span>
                  <strong style="font-size: 1.05rem; margin-left: 0.35rem;">${escapeHtml(s.name)}</strong>
                </div>
                <span class="nb-pill ${s.held === 0 ? 'nb-pill-white' : isSafe ? 'nb-pill-success' : 'nb-pill-danger'}">
                  ${s.held === 0 ? 'PENDING' : pct.toFixed(1) + '% • ' + (isSafe ? 'SAFE' : 'WARNING')}
                </span>
              </div>
              <div class="progress-bar-flat">
                <div class="progress-fill" style="width: ${Math.min(pct, 100)}%; background-color: ${s.held === 0 ? 'var(--nb-light)' : isSafe ? 'var(--nb-success)' : 'var(--nb-danger)'};"></div>
              </div>
              <div style="display: flex; justify-content: space-between; align-items: center; font-size: 0.85rem; font-weight: 600; margin-top: 0.5rem; gap: 0.5rem; flex-wrap: wrap;">
                <span>Attended: <strong>${s.attended}</strong> / ${s.held} Classes</span>
                <span style="color: ${s.held > 0 && !isSafe ? 'var(--nb-danger)' : '#047857'}; font-weight: 800;">${escapeHtml(statusLine)}</span>
                <button type="button" class="nb-btn nb-btn-sm nb-btn-outline load-calc-btn" data-subject="${escapeHtml(s.name)}" data-held="${s.held || 1}" data-attended="${s.attended}">
                  Simulate
                </button>
              </div>
            </div>
          `;
        }).join('');
      }
    }

    initAttendanceCalculator(summaries.filter((s) => s.held > 0), totalHeld, totalAttended);
  }

  function formatTime(timeStr) {
    if (!timeStr) return '';
    const parts = String(timeStr).split(':');
    if (parts.length < 2) return timeStr;
    let h = parseInt(parts[0], 10);
    const m = parts[1];
    const ampm = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    return `${String(h).padStart(2, '0')}:${m} ${ampm}`;
  }

  function initTimetable(timetableRows) {
    const container = document.getElementById('timetable-slots-container');
    const dayTabs = document.querySelectorAll('.day-tab');
    const jumpTodayBtn = document.getElementById('highlight-today-btn');

    const byDay = {};
    timetableRows.forEach((slot) => {
      if (!byDay[slot.day_of_week]) byDay[slot.day_of_week] = [];
      byDay[slot.day_of_week].push(slot);
    });
    studentState.timetableByDay = byDay;

    // Update Card 4 (Today's Current or Next Lecture)
    const now = new Date();
    const daysFull = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const todayName = daysFull[now.getDay()];
    const todaySlots = byDay[todayName] || [];
    const nowHm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const nextBadge = document.getElementById('next-lecture-badge');
    const nextTitle = document.getElementById('next-lecture-title');
    const nextMeta = document.getElementById('next-lecture-meta');
    const nextFooter = document.getElementById('next-lecture-footer');

    if (todaySlots.length > 0) {
      const currentOrNext = todaySlots.find((s) => String(s.end_time || '').slice(0, 5) >= nowHm) || todaySlots[0];
      const isLiveNow = String(currentOrNext.start_time || '').slice(0, 5) <= nowHm && String(currentOrNext.end_time || '').slice(0, 5) >= nowHm;
      if (nextBadge) nextBadge.textContent = isLiveNow ? 'LIVE NOW' : formatTime(currentOrNext.start_time);
      if (nextTitle) nextTitle.textContent = currentOrNext.subjects?.name || 'Scheduled Lecture';
      if (nextMeta) nextMeta.textContent = `${currentOrNext.profiles?.full_name || 'Faculty'} • ${currentOrNext.room_number || 'Campus Room'}`;
      if (nextFooter) nextFooter.textContent = `${todayName} (${todaySlots.length} slot(s) scheduled today)`;
    } else {
      if (nextBadge) nextBadge.textContent = todayName.toUpperCase();
      if (nextTitle) nextTitle.textContent = 'No Lectures Today';
      if (nextMeta) nextMeta.textContent = 'Check Monday–Saturday tabs for class schedule.';
      if (nextFooter) nextFooter.textContent = 'Live timetable from Supabase';
    }

    function renderDaySchedule(dayKey) {
      if (!container) return;
      const slots = (studentState.timetableByDay && studentState.timetableByDay[dayKey]) || [];
      if (slots.length === 0) {
        container.innerHTML = `
          <div class="nb-card" style="grid-column: 1 / -1; text-align: center; padding: 2.5rem;">
            <h3>No Lectures Scheduled on ${escapeHtml(dayKey)}</h3>
            <p style="margin: 0; color: var(--cb-muted);">No timetable slots published for your class on this day.</p>
          </div>
        `;
        return;
      }

      container.innerHTML = slots.map((slot) => {
        const isCurrent = dayKey === todayName &&
          String(slot.start_time || '').slice(0, 5) <= nowHm &&
          String(slot.end_time || '').slice(0, 5) >= nowHm;
        return `
        <div class="timetable-slot-card ${isCurrent ? 'current-active' : ''}">
          <div>
            <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 0.5rem;">
              <span class="slot-time-badge">${escapeHtml(formatTime(slot.start_time))} – ${escapeHtml(formatTime(slot.end_time))}</span>
              <span class="nb-badge ${isCurrent ? 'nb-badge-success' : 'nb-badge-sage'}">${isCurrent ? 'Live Now' : 'Slot ' + escapeHtml(slot.slot_index)}</span>
            </div>
            <div style="font-size: 0.75rem; font-family: var(--nb-font-mono); font-weight: 700; color: var(--cb-muted); text-transform: uppercase;">
              ${escapeHtml(slot.subjects?.code || 'COURSE')}
            </div>
            <div style="font-family: var(--nb-font-heading); font-weight: 700; font-size: 1.2rem; line-height: 1.25; margin: 0.35rem 0 0.5rem 0; color: var(--cb-forest);">
              ${escapeHtml(slot.subjects?.name || 'Subject')}
            </div>
          </div>
          <div style="border-top: 1px solid rgba(30, 58, 43, 0.12); padding-top: 0.75rem; margin-top: 0.75rem; display: flex; justify-content: space-between; font-size: 0.85rem; font-weight: 600; flex-wrap: wrap; gap: 0.4rem;">
            <span>Room: ${escapeHtml(slot.room_number || 'TBA')}</span>
            <span style="font-weight: 700; color: var(--cb-forest);">${escapeHtml(slot.profiles?.full_name || 'Faculty')}</span>
          </div>
        </div>
      `;
      }).join('');
    }

    if (!timetableBound) {
      timetableBound = true;
      dayTabs.forEach((tab) => {
        tab.addEventListener('click', function () {
          dayTabs.forEach((t) => { t.className = 'nb-btn nb-btn-sm nb-btn-secondary day-tab'; });
          this.className = 'nb-btn nb-btn-sm day-tab active';
          renderDaySchedule(this.getAttribute('data-day'));
        });
      });

      if (jumpTodayBtn) {
        jumpTodayBtn.addEventListener('click', () => {
          const currentDay = daysFull[new Date().getDay()];
          const target = currentDay === 'Sunday' ? 'Monday' : currentDay;
          dayTabs.forEach((t) => {
            if (t.getAttribute('data-day') === target) t.click();
          });
          showToast('Schedule Loaded', `Showing timetable for ${target}.`, 'primary');
        });
      }
    }

    const initialDay = todayName === 'Sunday' ? 'Monday' : todayName;
    dayTabs.forEach((t) => {
      if (t.getAttribute('data-day') === initialDay) {
        t.className = 'nb-btn nb-btn-sm day-tab active';
      } else {
        t.className = 'nb-btn nb-btn-sm nb-btn-secondary day-tab';
      }
    });
    renderDaySchedule(initialDay);
  }

  function renderFilteredAssignments() {
    const grid = document.getElementById('assignments-grid');
    if (!grid) return;

    const currentFilter = studentState.assignmentFilter;
    const query = studentState.assignmentSearch;

    if (currentFilter === 'submissions') {
      const filteredSubs = studentState.submissionsRows.filter((sub) => {
        if (!query) return true;
        const hay = `${sub.title || ''} ${sub.subjects?.name || ''} ${sub.subjects?.code || ''} ${sub.feedback_note || ''}`.toLowerCase();
        return hay.includes(query);
      });

      if (filteredSubs.length === 0) {
        grid.innerHTML = `
          <div class="nb-card" style="grid-column: 1 / -1; text-align: center; padding: 2.25rem;">
            <h3>${studentState.submissionsUnavailable ? 'Submission Records Not Enabled' : 'No Matching Submission Records'}</h3>
            <p style="margin: 0; color: var(--cb-muted);">${studentState.submissionsUnavailable ? 'The submissions evaluation table is not enabled in Supabase yet.' : 'Submission evaluations recorded by faculty will appear here.'}</p>
          </div>
        `;
        return;
      }
      grid.innerHTML = filteredSubs.map((sub) => {
        const pill = sub.status === 'graded' ? 'nb-pill-success' : sub.status === 'returned' ? 'nb-pill-warning' : 'nb-pill-sage';
        return `
          <div class="assignment-card">
            <div>
              <div style="display: flex; justify-content: space-between; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 0.75rem;">
                <span class="subject-code-tag">${escapeHtml(sub.subjects?.code || 'SUB')} • ${escapeHtml(sub.subjects?.name || 'Course')}</span>
                <span class="nb-pill ${pill}">${escapeHtml((sub.status || 'submitted').toUpperCase())}${sub.grade ? ' • ' + escapeHtml(sub.grade) : ''}</span>
              </div>
              <div style="font-family: var(--nb-font-heading); font-weight: 700; font-size: 1.15rem; margin-bottom: 0.5rem;">
                ${escapeHtml(sub.title)}
              </div>
              <div style="font-size: 0.82rem; color: var(--cb-muted); font-weight: 600;">
                Recorded: ${new Date(sub.submitted_at).toLocaleDateString()}
              </div>
            </div>
            <div style="margin-top: 1rem;">
              ${sub.feedback_note ? `
                <div style="background-color: var(--cb-mint-soft); border: 1px solid rgba(47, 125, 78, 0.24); border-radius: 10px; padding: 0.65rem; font-size: 0.85rem;">
                  <strong>Faculty Note:</strong> ${escapeHtml(sub.feedback_note)}
                </div>` : ''}
            </div>
          </div>
        `;
      }).join('');
      return;
    }

    const list = studentState.assignmentsRows.filter((a) => {
      if (currentFilter !== 'all' && a.status !== currentFilter) return false;
      if (!query) return true;
      const hay = `${a.title || ''} ${a.description || ''} ${a.questions || ''} ${a.subjects?.name || ''} ${a.subjects?.code || ''}`.toLowerCase();
      return hay.includes(query);
    });

    if (list.length === 0) {
      grid.innerHTML = `
        <div class="nb-card" style="grid-column: 1 / -1; text-align: center; padding: 2.25rem;">
          <h3>No Matching Assignments</h3>
          <p style="margin: 0; color: var(--cb-muted);">Assignments published by your faculty will appear here.</p>
        </div>
      `;
      return;
    }

    grid.innerHTML = list.map((a) => {
      const dueStr = a.due_date ? new Date(a.due_date).toLocaleDateString() : 'No deadline set';
      const pillClass = a.status === 'published' ? 'nb-pill-primary' : 'nb-pill-white';
      const refLink = isMaterialUrl(a.reference_url);
      return `
        <div class="assignment-card">
          <div>
            <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 0.75rem;">
              <span class="subject-code-tag">${escapeHtml(a.subjects?.code || 'SUB')} • ${escapeHtml(a.subjects?.name || 'Course')}</span>
              <span class="nb-pill ${pillClass}">${escapeHtml((a.status || 'published').toUpperCase())}</span>
            </div>
            <div style="font-family: var(--nb-font-heading); font-weight: 700; font-size: 1.15rem; line-height: 1.25; margin-bottom: 0.5rem;">
              ${escapeHtml(a.title)}
            </div>
            ${a.description ? `<p style="font-size: 0.9rem; color: var(--cb-muted); margin-bottom: 0.75rem;">${escapeHtml(a.description)}</p>` : ''}
            ${a.questions ? `<div style="background: var(--cb-sand); border: 1px solid rgba(30, 58, 43, 0.14); border-radius: 10px; padding: 0.65rem; font-size: 0.85rem; margin-bottom: 0.75rem;"><strong>Questions / Prompts:</strong><br>${escapeHtml(a.questions)}</div>` : ''}
            ${refLink ? `<div style="margin-bottom: 0.75rem;"><button type="button" class="nb-btn nb-btn-sm nb-btn-outline" onclick="openStudentMaterial('${escapeHtml(refLink)}', '', '')">Open Question Sheet / Link ↗</button></div>` : ''}
          </div>
          <div style="border-top: 1px solid rgba(30, 58, 43, 0.12); padding-top: 0.75rem; margin-top: 0.5rem; display: flex; justify-content: space-between; align-items: center; font-size: 0.82rem; font-weight: 700; flex-wrap: wrap; gap: 0.5rem; color: var(--cb-forest);">
            <span>Due: ${escapeHtml(dueStr)}</span>
            <span>Max Marks: ${escapeHtml(a.total_marks)}</span>
          </div>
        </div>
      `;
    }).join('');
  }

  function initAssignments(assignmentsRows, submissionsRows, submissionsUnavailable = false) {
    const filterBtns = document.querySelectorAll('.assignment-filter-btn');
    const searchInput = document.getElementById('assignments-search-input');
    const countAllEl = document.getElementById('count-all');
    const countPubEl = document.getElementById('count-published');
    const countClosedEl = document.getElementById('count-closed');
    const countSubEl = document.getElementById('count-submissions');

    const metricPill = document.getElementById('assignments-count-pill');
    const metricVal = document.getElementById('assignments-count-val');
    const metricDue = document.getElementById('assignments-next-due');
    const metricFooter = document.getElementById('assignments-summary-footer');

    studentState.assignmentsRows = assignmentsRows;
    studentState.submissionsRows = submissionsRows;
    studentState.submissionsUnavailable = submissionsUnavailable;

    const published = assignmentsRows.filter((a) => a.status === 'published');
    const closed = assignmentsRows.filter((a) => a.status === 'closed');

    if (countAllEl) countAllEl.textContent = String(assignmentsRows.length);
    if (countPubEl) countPubEl.textContent = String(published.length);
    if (countClosedEl) countClosedEl.textContent = String(closed.length);
    if (countSubEl) countSubEl.textContent = String(submissionsRows.length);

    if (metricVal) metricVal.innerHTML = `${published.length} <span style="font-size: 1.05rem; color: var(--cb-muted); font-weight: 700;">ACTIVE</span>`;
    if (metricPill) {
      metricPill.className = published.length > 0 ? 'nb-pill nb-pill-warning' : 'nb-pill nb-pill-success';
      metricPill.textContent = `${published.length} PUBLISHED`;
    }
    if (metricDue) {
      const nextWithDate = published.find((a) => a.due_date);
      metricDue.textContent = nextWithDate
        ? `Next Due: ${nextWithDate.title} (${new Date(nextWithDate.due_date).toLocaleDateString()})`
        : 'No upcoming assignment deadlines';
    }
    if (metricFooter) {
      if (submissionsUnavailable) {
        metricFooter.textContent = `${assignmentsRows.length} assignment(s) published by faculty.`;
      } else {
        const gradedCount = submissionsRows.filter((s) => s.status === 'graded').length;
        metricFooter.textContent = `${submissionsRows.length} submission record(s) • ${gradedCount} graded by faculty.`;
      }
    }

    if (!assignmentsBound) {
      assignmentsBound = true;
      filterBtns.forEach((btn) => {
        btn.addEventListener('click', function () {
          filterBtns.forEach((b) => { b.className = 'nb-pill nb-pill-white assignment-filter-btn'; });
          this.className = 'nb-pill nb-pill-dark assignment-filter-btn active';
          studentState.assignmentFilter = this.getAttribute('data-filter') || 'all';
          renderFilteredAssignments();
        });
      });

      if (searchInput) {
        searchInput.addEventListener('input', function () {
          studentState.assignmentSearch = this.value.trim().toLowerCase();
          renderFilteredAssignments();
        });
      }
    }

    renderFilteredAssignments();
  }

  function renderFilteredNotes() {
    const grid = document.getElementById('student-notes-grid');
    const countBadge = document.getElementById('student-notes-count');
    if (!grid) return;

    const query = studentState.notesSearch;
    const subjFilter = studentState.notesSubjectFilter;
    const filtered = studentState.notesRows.filter((n) => {
      if (subjFilter !== 'all' && String(n.subject_id) !== subjFilter) return false;
      if (!query) return true;
      const hay = `${n.title || ''} ${n.description || ''} ${n.file_name || ''} ${n.subjects?.name || ''} ${n.subjects?.code || ''}`.toLowerCase();
      return hay.includes(query);
    });

    if (countBadge) {
      countBadge.textContent = `${filtered.length} Material${filtered.length === 1 ? '' : 's'}`;
    }

    if (filtered.length === 0) {
      grid.innerHTML = `
        <div class="nb-card" style="grid-column: 1 / -1; text-align: center; padding: 2.25rem;">
          <h3>${studentState.notesRows.length === 0 ? 'No Study Materials Published Yet' : 'No Matching Study Materials'}</h3>
          <p style="margin: 0; color: var(--cb-muted);">Lecture notes and PDFs uploaded by your faculty will appear here automatically.</p>
        </div>
      `;
      return;
    }

    grid.innerHTML = filtered.map((n) => {
      const matUrl = isMaterialUrl(n.file_url);
      const canDownload = Boolean(matUrl || n.drive_file_id);
      const dateStr = n.created_at ? new Date(n.created_at).toLocaleDateString() : 'Recent';
      return `
        <div class="assignment-card">
          <div>
            <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 0.75rem;">
              <span class="subject-code-tag">${escapeHtml(n.subjects?.code || 'SUB')} • ${escapeHtml(n.subjects?.name || 'Course')}</span>
              <span class="nb-pill nb-pill-sage">${escapeHtml(dateStr)}</span>
            </div>
            <div style="font-family: var(--nb-font-heading); font-weight: 700; font-size: 1.15rem; line-height: 1.25; margin-bottom: 0.5rem;">
              ${escapeHtml(n.title)}
            </div>
            ${n.description ? `<p style="font-size: 0.9rem; color: var(--cb-muted); margin-bottom: 0.85rem;">${escapeHtml(n.description)}</p>` : ''}
          </div>
          <div style="border-top: 1px solid rgba(30, 58, 43, 0.10); padding-top: 0.75rem; margin-top: 0.5rem; display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
            ${n.file_name ? `<span style="font-family: var(--nb-font-mono); font-size: 0.74rem; color: var(--cb-muted); overflow-wrap: anywhere;">${escapeHtml(n.file_name)}</span>` : '<span style="font-size: 0.78rem; color: var(--cb-muted);">Study Material</span>'}
            ${canDownload ? `<button type="button" class="nb-btn nb-btn-sm nb-btn-sage" onclick="openStudentMaterial('${escapeHtml(n.file_url || '')}', '${escapeHtml(n.id)}', '${escapeHtml(n.drive_file_id || '')}')">View / Download ↗</button>` : ''}
          </div>
        </div>
      `;
    }).join('');
  }

  function renderNotesSection(notesRows) {
    studentState.notesRows = notesRows;
    const subjSelect = document.getElementById('notes-subject-filter');
    const searchInput = document.getElementById('notes-search-input');

    if (subjSelect) {
      const prev = studentState.notesSubjectFilter;
      const seen = new Map();
      notesRows.forEach((n) => {
        if (n.subject_id && !seen.has(String(n.subject_id))) {
          const label = n.subjects ? `${n.subjects.code || ''} ${n.subjects.name || ''}`.trim() : 'Subject';
          seen.set(String(n.subject_id), label || 'Subject');
        }
      });
      subjSelect.innerHTML = '<option value="all">All Subjects</option>' +
        Array.from(seen.entries())
          .map(([id, label]) => `<option value="${escapeHtml(id)}">${escapeHtml(label)}</option>`)
          .join('');
      if (prev !== 'all' && seen.has(prev)) {
        subjSelect.value = prev;
      } else {
        studentState.notesSubjectFilter = 'all';
      }
    }

    if (!notesBound) {
      notesBound = true;
      if (searchInput) {
        searchInput.addEventListener('input', function () {
          studentState.notesSearch = this.value.trim().toLowerCase();
          renderFilteredNotes();
        });
      }
      if (subjSelect) {
        subjSelect.addEventListener('change', function () {
          studentState.notesSubjectFilter = this.value || 'all';
          renderFilteredNotes();
        });
      }
    }

    renderFilteredNotes();
  }

  function renderFilteredMarksTable() {
    const tbody = document.getElementById('marks-table-body');
    if (!tbody) return;
    const filterSubj = studentState.marksSubjectFilter;
    const rows = studentState.marksRows.filter((m) => filterSubj === 'all' || String(m.subject_id) === filterSubj);

    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" style="text-align: center; padding: 2rem;">${studentState.marksRows.length === 0 ? 'No marks have been entered by faculty yet.' : 'No marks found for the selected subject.'}</td></tr>`;
      return;
    }

    tbody.innerHTML = rows.map((m) => {
      const obt = Number(m.marks_obtained) || 0;
      const max = Number(m.max_marks) || 100;
      const pct = max > 0 ? (obt / max) * 100 : 0;
      const g = getUgcGrade(pct);
      return `
        <tr>
          <td>
            <span class="subject-code-tag">${escapeHtml(m.subjects?.code || 'SUB')}</span>
            <div style="font-weight: 700; margin-top: 0.15rem;">${escapeHtml(m.subjects?.name || 'Subject')}</div>
          </td>
          <td>${escapeHtml(m.exam_type)}</td>
          <td><strong>${obt}</strong> / ${max} <span style="font-size: 0.8rem; color: #52525b;">(${pct.toFixed(1)}%)</span></td>
          <td><span class="nb-pill ${g.pill}">${g.grade} (${g.label})</span></td>
          <td>${escapeHtml(m.remarks || '—')}</td>
        </tr>
      `;
    }).join('');
  }

  function renderMarksSection(marksRows) {
    const gpaValEl = document.getElementById('overall-gpa-val');
    const gpaPillEl = document.getElementById('overall-gpa-pill');
    const gpaSubEl = document.getElementById('overall-gpa-sub');
    const gpaFooterEl = document.getElementById('overall-gpa-footer');
    const subjSelect = document.getElementById('marks-subject-filter');

    studentState.marksRows = marksRows;

    if (subjSelect) {
      const prev = studentState.marksSubjectFilter;
      const seen = new Map();
      marksRows.forEach((m) => {
        if (m.subject_id && !seen.has(String(m.subject_id))) {
          const label = m.subjects ? `${m.subjects.code || ''} ${m.subjects.name || ''}`.trim() : 'Subject';
          seen.set(String(m.subject_id), label || 'Subject');
        }
      });
      subjSelect.innerHTML = '<option value="all">All Subjects</option>' +
        Array.from(seen.entries())
          .map(([id, label]) => `<option value="${escapeHtml(id)}">${escapeHtml(label)}</option>`)
          .join('');
      if (prev !== 'all' && seen.has(prev)) {
        subjSelect.value = prev;
      } else {
        studentState.marksSubjectFilter = 'all';
      }
    }

    if (!marksBound) {
      marksBound = true;
      if (subjSelect) {
        subjSelect.addEventListener('change', function () {
          studentState.marksSubjectFilter = this.value || 'all';
          renderFilteredMarksTable();
        });
      }
    }

    if (marksRows.length === 0) {
      renderFilteredMarksTable();
      if (gpaValEl) gpaValEl.textContent = '—';
      if (gpaPillEl) { gpaPillEl.className = 'nb-pill nb-pill-white'; gpaPillEl.textContent = 'NO MARKS'; }
      if (gpaSubEl) gpaSubEl.textContent = 'Awaiting faculty evaluation';
      if (gpaFooterEl) gpaFooterEl.textContent = 'Scores will appear once entered in Faculty Portal.';
      return;
    }

    let totalObtained = 0;
    let totalMax = 0;
    marksRows.forEach((m) => {
      totalObtained += Number(m.marks_obtained) || 0;
      totalMax += Number(m.max_marks) || 0;
    });

    const overallPct = totalMax > 0 ? (totalObtained / totalMax) * 100 : 0;
    const overallGrade = getUgcGrade(overallPct);

    if (gpaValEl) gpaValEl.innerHTML = `${overallGrade.point.toFixed(1)} <span style="font-size: 1.05rem; color: var(--cb-muted); font-weight: 700;">SGPA</span>`;
    if (gpaPillEl) {
      gpaPillEl.className = `nb-pill ${overallGrade.pill}`;
      gpaPillEl.textContent = `${overallGrade.grade} • ${overallGrade.label.toUpperCase()}`;
    }
    if (gpaSubEl) gpaSubEl.textContent = `Aggregate: ${totalObtained} / ${totalMax} (${overallPct.toFixed(1)}%)`;
    if (gpaFooterEl) gpaFooterEl.textContent = `Computed across ${marksRows.length} evaluated assessment(s).`;

    renderFilteredMarksTable();
  }

  async function loadStudentWorkspace(auth, showSyncToast = false) {
    const { client, user, profile } = auth;
    activeStudentClient = client;
    const displayName = profile.full_name || user.email || 'Student';
    const erpId = profile.erp_id || 'Unassigned';

    const headerName = document.getElementById('header-student-name');
    const heroName = document.getElementById('hero-student-name');
    const heroErp = document.getElementById('hero-student-erp');
    const heroRoll = document.getElementById('hero-student-roll');
    const footerMeta = document.getElementById('footer-student-meta');
    const avatarEl = document.getElementById('student-avatar-initials');
    const accName = document.getElementById('acc-student-name');
    const accEmail = document.getElementById('acc-student-email');
    const accErp = document.getElementById('acc-student-erp');

    if (headerName) headerName.textContent = displayName;
    if (heroName) heroName.textContent = displayName;
    if (heroErp) heroErp.textContent = erpId;
    if (heroRoll) heroRoll.textContent = profile.email || user.email || '—';
    if (footerMeta) footerMeta.textContent = `Student: ${displayName} (${erpId})`;
    if (accName) accName.textContent = displayName;
    if (accEmail) accEmail.textContent = profile.email || user.email || '—';
    if (accErp) accErp.textContent = erpId;
    if (avatarEl) {
      const parts = String(displayName).trim().split(/\s+/);
      avatarEl.textContent = parts.length >= 2
        ? `${parts[0][0]}${parts[1][0]}`.toUpperCase()
        : String(displayName).slice(0, 2).toUpperCase();
    }

    // Fetch enrollment & class info
    const { data: enrollments } = await client
      .from('student_enrollments')
      .select('id, roll_number, class_id, classes(id, name, course, year, section)')
      .eq('student_id', user.id);

    const enrollmentList = Array.isArray(enrollments) ? enrollments : [];
    const classIds = enrollmentList.map((e) => e.class_id).filter(Boolean);
    const firstClass = enrollmentList[0]?.classes;
    const classLabel = firstClass
      ? `${firstClass.name} (${firstClass.course} Year ${firstClass.year} • Sec ${firstClass.section})`
      : 'Not Assigned to Class';

    const headerProgram = document.getElementById('header-student-program');
    const heroProgram = document.getElementById('hero-student-program');
    const ttClassBadge = document.getElementById('timetable-class-badge');
    const accProgram = document.getElementById('acc-student-program');
    const accRoll = document.getElementById('acc-student-roll');

    if (headerProgram && firstClass) headerProgram.textContent = `• ${firstClass.name}`;
    if (heroProgram) heroProgram.textContent = classLabel;
    if (ttClassBadge) ttClassBadge.textContent = classLabel;
    if (accProgram) accProgram.textContent = classLabel;
    if (heroRoll && enrollmentList[0]?.roll_number) {
      heroRoll.textContent = enrollmentList[0].roll_number;
    }
    if (accRoll) {
      accRoll.textContent = enrollmentList[0]?.roll_number || 'Unassigned';
    }

    // Load subjects, attendance, timetable, assignments, submissions, marks in parallel
    const subjectsPromise = classIds.length > 0
      ? client.from('subjects').select('id, name, code, class_id').in('class_id', classIds)
      : Promise.resolve({ data: [] });

    const attendancePromise = client
      .from('attendance_records')
      .select('id, subject_id, date, status, subjects(id, name, code)')
      .eq('student_id', user.id)
      .order('date', { ascending: false });

    const timetablePromise = classIds.length > 0
      ? client.from('timetable_slots')
          .select('day_of_week, slot_index, start_time, end_time, room_number, subjects(name, code), profiles(full_name)')
          .in('class_id', classIds)
          .order('slot_index', { ascending: true })
      : Promise.resolve({ data: [] });

    const assignmentsPromise = classIds.length > 0
      ? client.from('assignments')
          .select('id, title, description, questions, reference_url, due_date, total_marks, status, subjects(name, code)')
          .in('class_id', classIds)
          .in('status', ['published', 'closed'])
          .order('created_at', { ascending: false })
      : Promise.resolve({ data: [] });

    const submissionsPromise = client
      .from('submissions')
      .select('id, title, status, grade, feedback_note, submitted_at, subjects(name, code)')
      .eq('student_id', user.id)
      .order('submitted_at', { ascending: false });

    const marksPromise = client
      .from('marks')
      .select('id, subject_id, exam_type, marks_obtained, max_marks, remarks, subjects(id, name, code)')
      .eq('student_id', user.id);

    const [subRes, attRes, ttRes, assignRes, submRes, marksRes] = await Promise.all([
      subjectsPromise,
      attendancePromise,
      timetablePromise,
      assignmentsPromise,
      submissionsPromise,
      marksPromise
    ]);

    const enrolledSubjectIds = (subRes.data || []).map((s) => s.id).filter(Boolean);
    let notesRows = [];
    if (enrolledSubjectIds.length > 0) {
      let notesRes = await client
        .from('notes')
        .select('id, subject_id, title, description, file_url, drive_file_id, file_name, created_at, subjects(name, code)')
        .in('subject_id', enrolledSubjectIds)
        .order('created_at', { ascending: false });

      if (notesRes.error && /column .* does not exist/i.test(String(notesRes.error.message || ''))) {
        notesRes = await client
          .from('notes')
          .select('id, subject_id, title, description, file_url, created_at, subjects(name, code)')
          .in('subject_id', enrolledSubjectIds)
          .order('created_at', { ascending: false });
      }
      if (!notesRes.error) {
        notesRows = notesRes.data || [];
      }
    }

    const warnings = [];
    if (subRes.error) warnings.push(subRes.error.message);
    if (attRes.error) warnings.push(attRes.error.message);
    if (ttRes.error) warnings.push(ttRes.error.message);
    if (assignRes.error) warnings.push(assignRes.error.message);
    if (marksRes.error) warnings.push(marksRes.error.message);

    let submissionsUnavailable = false;
    if (submRes.error) {
      const msg = String(submRes.error.message || '');
      if (submRes.error.code === 'PGRST205' || /schema cache|does not exist/i.test(msg)) {
        submissionsUnavailable = true;
      } else {
        warnings.push(msg);
      }
    }

    renderAttendanceSection(subRes.data || [], attRes.data || []);
    initTimetable(ttRes.data || []);
    initAssignments(assignRes.data || [], submRes.error ? [] : (submRes.data || []), submissionsUnavailable);
    renderNotesSection(notesRows);
    renderMarksSection(marksRes.data || []);

    if (warnings.length > 0) {
      showToast('Partial Sync Warning', warnings[0], 'danger');
    } else if (showSyncToast) {
      showToast('Synced Live Data', 'Attendance, notes, assignments & marks refreshed.', 'success');
    }
  }

  document.addEventListener('DOMContentLoaded', async () => {
    initNavigation();

    if (!window.CollegeBuddyAuth) return;
    const auth = await window.CollegeBuddyAuth.requireRole('student');
    if (!auth) return;
    activeAuthContext = auth;

    if (window.CollegeBuddyNotifications) {
      window.CollegeBuddyNotifications.init(auth);
    }

    const refreshBtns = [
      document.getElementById('btn-student-refresh'),
      document.getElementById('btn-student-mobile-refresh'),
      document.getElementById('btn-student-account-refresh')
    ].filter(Boolean);

    refreshBtns.forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!activeAuthContext) return;
        const orig = btn.textContent;
        btn.disabled = true;
        btn.textContent = 'Syncing...';
        try {
          await loadStudentWorkspace(activeAuthContext, true);
          if (window.CollegeBuddyNotifications) {
            window.CollegeBuddyNotifications.refresh();
          }
        } finally {
          btn.disabled = false;
          btn.textContent = orig;
        }
      });
    });

    await loadStudentWorkspace(auth, false);
  });
})();
