/**
 * ============================================================================
 * ExamHub Faculty Module (faculty.js)
 * Ordered Sections:
 *   1. Constants & Pure Draft Key Helpers
 *   2. FacultyApp State, Inline Notice & Subject Resolution Helpers
 *   3. 1-Hour Temporary Draft Store (In-Memory + Server Sync, Auto-Clears on Submit/1h)
 *   4. Week Status, Schedule & Header Action Gate
 *   5. Lifecycle, 10-Hr Cache Hydration, Logout & Simultaneous Sheet Sync
 *   6. Navigation Tabs & Read-Only Views (Matrix & Past Weeks)
 *   7. Inline Marks Entry / Edit Panel & Sheet Submission
 * ============================================================================
 */

/* ----------------------------------------------------------------------------
 * 1. CONSTANTS & PURE DRAFT KEY HELPERS
 * ---------------------------------------------------------------------------- */
const FACULTY_SCRIPT_URL = "https://script.google.com/macros/s/AKfycbxnyViDGD1pu2hi362tN6tZD64eBffxqXyrAnuUPhr-IY6bZ_tqptYew8qFdbZhoZYOjw/exec";
const ONE_HOUR_MS = 60 * 60 * 1000;

const FIXED_SUBJECT_ORDER = [
  { key: "Sub1_Telugu", name: "Telugu" },
  { key: "Sub2_Hindi", name: "Hindi" },
  { key: "Sub3_English", name: "English" },
  { key: "Sub4_Maths", name: "Maths" },
  { key: "Sub5_Science", name: "Science" },
  { key: "Sub6_Social", name: "Social" }
];

function computeWeekNumber(weekStr) {
  return Number(String(weekStr ?? "").replace(/\D/g, "")) || 0;
}

function buildDraftKey(userId, subjectKey, mode, weekNo) {
  const normSub = typeof normalizeKey === "function"
    ? normalizeKey(subjectKey)
    : String(subjectKey ?? "").toLowerCase();
  return `${String(userId ?? "anon").trim()}::${normSub}::${mode}::${String(weekNo ?? "").trim()}`;
}

/* ----------------------------------------------------------------------------
 * 2. FACULTY APP STATE, INLINE NOTICE & SUBJECT RESOLUTION HELPERS
 * ---------------------------------------------------------------------------- */
const FacultyApp = {
  user: null,
  subjects: [],
  students: [],
  marks: [],
  schedule: [],
  activeTab: "matrix", // "matrix" | "past" | "reports"
  panelOpen: false,
  panelMode: "create", // "create" | "edit"
  panelWeek: "",
  panelDate: "",
  panelMaxMarks: "",
  draftRecordsMap: {},
  // 1-hour temporary draft store (no localStorage) + server sync for mid-entry device switch
  memoryDrafts: new Map(),
  activeDraftSavedAt: 0,
  draftSyncDebounce: null,
  syncTimer: null,
  isSyncing: false,
  lastMarksFingerprint: "",

  /** Shows non-blocking inline text messages instead of alert() popups. */
  showFacultyNotice(msg) {
    const container = document.getElementById("tableContainer");
    if (!container) return;
    let notice = document.getElementById("facultyInlineNotice");
    if (!notice) {
      notice = document.createElement("div");
      notice.id = "facultyInlineNotice";
      notice.className = "inline-error-text";
      notice.style.padding = "8px 12px";
      container.prepend(notice);
    }
    notice.textContent = msg || "";
  },

 
hideFacultyReportMenu() {
    const menu = document.getElementById("facultyHeaderReportBtnMenu");
    const csvBtn = document.getElementById("facultyHeaderReportBtnCsv");
    const pdfBtn = document.getElementById("facultyHeaderReportBtnPdf");
    if (typeof HodReports !== "undefined") {
      HodReports.setReportSelectedState(csvBtn, false);
      HodReports.setReportSelectedState(pdfBtn, false);
    }
    if (menu) menu.style.display = "none";
  },

  ensureFacultyReportHeadingAnchor() {
    const container = document.getElementById("tableContainer");
    if (!container) return null;

    let anchor = document.getElementById("facultyReportHeadingAnchor");
    if (anchor && container.contains(anchor)) return anchor;

    const heading = container.querySelector("h1, h2, h3, h4, .report-heading, strong");
    const wrap = document.createElement("div");
    wrap.id = "facultyReportHeadingAnchor";
    wrap.style.display = "flex";
    wrap.style.justifyContent = "space-between";
    wrap.style.alignItems = "center";
    wrap.style.flexWrap = "wrap";
    wrap.style.gap = "12px";
    wrap.style.width = "100%";
    wrap.style.marginBottom = "10px";
    wrap.style.paddingRight = "6px";

    if (heading && heading.parentElement) {
      heading.parentElement.insertBefore(wrap, heading);
      wrap.appendChild(heading);
    } else {
      container.prepend(wrap);
    }
    return wrap;
  },

  bindReportExportButtons(csvBtn, pdfBtn) {
    if (csvBtn) {
      csvBtn.onclick = (e) => {
        e.stopPropagation();
        if (typeof ReportModule !== "undefined") {
          const wRange = ReportModule.reportType === "student_wise"
            ? ReportModule.getAllWeeksSorted()
            : ReportModule.getWeeksForDateRange(ReportModule.reportFromDate, ReportModule.reportToDate);
          ReportModule.downloadCsv(wRange);
        }
        if (typeof HodReports !== "undefined") {
          setTimeout(() => {
            if (document.body.contains(csvBtn)) {
              HodReports.setReportSelectedState(csvBtn, true);
            }
          }, 1500);
        }
      };
    }

    if (pdfBtn) {
      pdfBtn.onclick = (e) => {
        e.stopPropagation();
        if (typeof ReportModule !== "undefined") {
          const wRange = ReportModule.reportType === "student_wise"
            ? ReportModule.getAllWeeksSorted()
            : ReportModule.getWeeksForDateRange(ReportModule.reportFromDate, ReportModule.reportToDate);
          if (ReportModule.reportType === "student_wise" || wRange.length <= MAX_PDF_CUMULATIVE_WEEKS) {
            ReportModule.downloadPdf(wRange);
          }
        }
        if (typeof HodReports !== "undefined") {
          setTimeout(() => {
            if (document.body.contains(pdfBtn)) {
              HodReports.setReportSelectedState(pdfBtn, true);
            }
          }, 1500);
        }
      };
    }
  },

  mountHeaderReportTrigger() {
    const slot = document.getElementById("facultyReportTriggerSlot");
    if (!slot) return;

    // On the reports view: place CSV & PDF on the right of the report heading with right margin space
    if (this.activeTab === "reports" && !this.panelOpen) {
      slot.innerHTML = "";
      const anchor = this.ensureFacultyReportHeadingAnchor();
      if (!anchor) return;

      let controlsBox = document.getElementById("facultyReportInlineControls");
      if (!controlsBox || !anchor.contains(controlsBox)) {
        controlsBox = document.createElement("div");
        controlsBox.id = "facultyReportInlineControls";
        controlsBox.style.display = "inline-flex";
        controlsBox.style.alignItems = "center";
        controlsBox.style.gap = "8px";
        controlsBox.style.flexWrap = "wrap";
        controlsBox.style.marginLeft = "auto";
        controlsBox.style.marginRight = "4px";
        anchor.appendChild(controlsBox);
      }

      if (!document.getElementById("facultyHeaderReportBtnMenu") || !controlsBox.contains(document.getElementById("facultyHeaderReportBtnMenu"))) {
        controlsBox.innerHTML = `
          <div id="facultyHeaderReportBtnMenu" class="hod-report-actions" style="display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn" id="facultyHeaderReportBtnCsv" aria-pressed="false">
              Download CSV (.csv)
            </button>
            <button type="button" class="btn" id="facultyHeaderReportBtnPdf" aria-pressed="false">
              Download PDF
            </button>
          </div>
        `;
      } else {
        const menu = document.getElementById("facultyHeaderReportBtnMenu");
        menu.style.display = "inline-flex";
      }

      const csvBtn = document.getElementById("facultyHeaderReportBtnCsv");
      const pdfBtn = document.getElementById("facultyHeaderReportBtnPdf");
      this.bindReportExportButtons(csvBtn, pdfBtn);
      return;
    }

    // Outside the reports view: keep Reports button pinned to the right of the top toolbar
    slot.innerHTML = `<button type="button" class="btn" id="facultyHeaderReportBtn">Reports</button>`;
    const triggerBtn = document.getElementById("facultyHeaderReportBtn");
    if (!triggerBtn) return;

    triggerBtn.onclick = (e) => {
      e.stopPropagation();
      if (this.panelOpen) this.saveTempDraft(this.panelMode, this.panelWeek, true);
      this.panelOpen = false;
      this.activeTab = "reports";
      this.renderTabs();
      if (typeof ReportModule !== "undefined") {
        ReportModule.render();
      }
      this.mountHeaderReportTrigger();
    };
  },

  normalizeSubjectToken(str) {
    return typeof normalizeKey === "function"
      ? normalizeKey(str)
      : String(str ?? "").trim().toLowerCase().replace(/^sub\d+[_\-\s]*/i, "").replace(/[^a-z0-9]/g, "");
  },

  resolveCleanSubjectName(subjectKey, rawName) {
    const clean = String(rawName ?? "").trim();
    if (clean) {
      const tok = this.normalizeSubjectToken(clean);
      const found = FIXED_SUBJECT_ORDER.find(item => this.normalizeSubjectToken(item.name) === tok);
      if (found) return found.name;
      return clean;
    }

    const token = this.normalizeSubjectToken(subjectKey);
    const found = FIXED_SUBJECT_ORDER.find(item => this.normalizeSubjectToken(item.key) === token);
    return found ? found.name : (String(subjectKey ?? "").replace(/^Sub\d+[_\-\s]*/i, "").trim() || "Subject");
  },

  getSubjectKey() {
    return this.user?.subjectKey ?? "";
  },

  getCleanSubjectName() {
    if (!this.user) return "Subject";
    return this.resolveCleanSubjectName(this.user.subjectKey, this.user.subjectName);
  },

  applyDensityClass() {
    const container = document.getElementById("tableContainer");
    if (!container) return;
    const isTall = (this.students?.length || 0) > 22 || this.getAllWeeksSorted().length > 7;
    container.classList.toggle("compact-dense", isTall);
  },

  /* --------------------------------------------------------------------------
   * 3. 1-HOUR TEMPORARY DRAFT STORE (AUTO-CLEARS AFTER 1 HR OR ON SUBMISSION)
   * -------------------------------------------------------------------------- */

  pruneExpiredMemoryDrafts() {
    const now = Date.now();
    for (const [k, entry] of this.memoryDrafts.entries()) {
      if (!entry || !entry.expiresAt || now >= Number(entry.expiresAt)) {
        this.memoryDrafts.delete(k);
      }
    }
  },

  scheduleServerDraftSync() {
    if (this.draftSyncDebounce) clearTimeout(this.draftSyncDebounce);
    this.draftSyncDebounce = setTimeout(() => {
      if (this.panelOpen && this.panelWeek) {
        this.saveTempDraft(this.panelMode, this.panelWeek, true);
      }
    }, 700);
  },

  saveTempDraft(mode = this.panelMode, weekNo = this.panelWeek, syncToServer = false) {
    if (!this.panelOpen || !weekNo) return;
    this.pruneExpiredMemoryDrafts();
    const now = Date.now();
    const key = buildDraftKey(this.user?.userId, this.getSubjectKey(), mode, weekNo);
    const payload = {
      userId: this.user?.userId ?? "",
      subjectKey: this.getSubjectKey(),
      mode,
      weekNo,
      date: this.panelDate,
      maxMarks: this.panelMaxMarks,
      recordsMap: typeof structuredClone === "function"
        ? structuredClone(this.draftRecordsMap ?? {})
        : { ...(this.draftRecordsMap ?? {}) },
      savedAt: now,
      expiresAt: now + ONE_HOUR_MS
    };
    this.memoryDrafts.set(key, payload);
    this.activeDraftSavedAt = now;

    if (syncToServer && this.user?.userId) {
      fetch(FACULTY_SCRIPT_URL, {
        method: "POST",
        keepalive: true,
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "saveTempDraft1h",
          userId: this.user.userId,
          subject: this.getSubjectKey(),
          mode,
          weekNo,
          date: this.panelDate,
          maxMarks: this.panelMaxMarks,
          recordsMap: payload.recordsMap,
          expiresAt: payload.expiresAt
        })
      }).catch(() => {});
    }
  },

  loadTempDraft(mode, weekNo) {
    this.pruneExpiredMemoryDrafts();
    const key = buildDraftKey(this.user?.userId, this.getSubjectKey(), mode, weekNo);
    const localDraft = this.memoryDrafts.get(key);
    if (localDraft && Date.now() < Number(localDraft.expiresAt)) {
      return localDraft;
    }
    if (localDraft) {
      this.memoryDrafts.delete(key);
    }
    return null;
  },

  async fetchServerTempDraftIfAny(mode, weekNo) {
    if (!this.user?.userId || !weekNo) return null;
    try {
      const url = `${FACULTY_SCRIPT_URL}?action=getTempDraft1h&userId=${encodeURIComponent(this.user.userId)}&subject=${encodeURIComponent(this.getSubjectKey())}&mode=${encodeURIComponent(mode)}&weekNo=${encodeURIComponent(weekNo)}&t=${Date.now()}`;
      const resp = await fetch(url, { cache: "no-store" });
      const data = await resp.json();
      if (data?.status === "success" && data.draft && Date.now() < Number(data.draft.expiresAt || 0)) {
        const key = buildDraftKey(this.user.userId, this.getSubjectKey(), mode, weekNo);
        this.memoryDrafts.set(key, data.draft);
        return data.draft;
      }
    } catch (_) {}
    return null;
  },

  clearTempDraft(mode = this.panelMode, weekNo = this.panelWeek) {
    if (this.draftSyncDebounce) clearTimeout(this.draftSyncDebounce);
    if (!weekNo) return;
    const key = buildDraftKey(this.user?.userId, this.getSubjectKey(), mode, weekNo);
    this.memoryDrafts.delete(key);
    if (this.user?.userId) {
      fetch(FACULTY_SCRIPT_URL, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "clearTempDraft1h",
          userId: this.user.userId,
          subject: this.getSubjectKey(),
          mode,
          weekNo
        })
      }).catch(() => {});
    }
  },

  /* --------------------------------------------------------------------------
   * 4. WEEK STATUS, SCHEDULE & HEADER ACTION GATE
   * -------------------------------------------------------------------------- */

  getMarkValue(record, subKey) {
    if (!record || !subKey) return undefined;
    if (record[subKey] !== undefined && record[subKey] !== "") {
      return record[subKey];
    }
    const targetToken = this.normalizeSubjectToken(subKey);
    const matched = Object.keys(record).find(k => this.normalizeSubjectToken(k) === targetToken);
    return matched ? record[matched] : undefined;
  },

  formatWeekLabel(weekStr) {
    const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const wNum = computeWeekNumber(weekStr) || 1;
    const subKey = typeof this.getSubjectKey === "function" ? this.getSubjectKey() : "";
    const weekRows = (this.marks ?? []).filter(r => String(r.weekNo) === String(weekStr) && r.date);
    const row = (subKey && weekRows.find(r => this.getMarkValue(r, subKey) !== undefined && this.getMarkValue(r, subKey) !== "")) || weekRows[0];
    const dt = row && typeof parseYmdDate === "function" ? parseYmdDate(row.date) : null;
    const targetDate = dt || new Date();
    const mName = monthNames[targetDate.getMonth()];
    const mWeek = dt ? Math.min(5, Math.max(1, Math.ceil(dt.getDate() / 7))) : wNum;
    return `${mName} Week ${mWeek}`;
  },

  getAllWeeksSorted() {
    const set = new Set();
    (this.marks ?? []).forEach(r => {
      if (r.weekNo && String(r.weekNo).trim()) {
        set.add(String(r.weekNo).trim());
      }
    });
    return [...set].sort((a, b) => computeWeekNumber(a) - computeWeekNumber(b));
  },

  hasSubjectMarksForWeek(weekNo, subKey = this.getSubjectKey()) {
    if (!weekNo || !subKey) return false;
    return (this.marks ?? []).some(r => {
      if (r.weekNo !== weekNo) return false;
      const v = this.getMarkValue(r, subKey);
      return v !== undefined && v !== null && String(v).trim() !== "";
    });
  },

  getSubjectWeekStatus() {
    const subKey = this.getSubjectKey();
    const allWeeks = this.getAllWeeksSorted();
    const latestWeek = allWeeks.length ? allWeeks.at(-1) : "W1";
    const latestRows = (this.marks ?? []).filter(r => r.weekNo === latestWeek);
    const latestDate = latestRows.find(r => r.date)?.date ?? "";

    const subjectHasLatestWeek = this.hasSubjectMarksForWeek(latestWeek, subKey);
    const anyRecordedWeekForSub = allWeeks.toReversed().find(w => this.hasSubjectMarksForWeek(w, subKey));

    const editCheckLatest = canEditWeekForAllUsers(latestWeek, this.marks);
    const canEditCurrentWeek = Boolean(subjectHasLatestWeek && editCheckLatest.allowed);

    if (allWeeks.length === 0) {
      const allowedToday = !isSundayDate(new Date());
      return {
        canCreateNew: allowedToday,
        canEditCurrent: false,
        targetWeek: "W1",
        editWeek: "",
        targetDate: "",
        lockReason: allowedToday ? "" : "Sunday is a non-working day."
      };
    }

    if (subjectHasLatestWeek) {
      return {
        canCreateNew: false,
        canEditCurrent: canEditCurrentWeek,
        targetWeek: latestWeek,
        editWeek: canEditCurrentWeek ? latestWeek : "",
        targetDate: latestDate,
        lockReason: editCheckLatest.allowed ? "" : editCheckLatest.reason
      };
    }

    const postedWeeksForSub = new Set(
      (this.marks ?? [])
        .filter(r => {
          const v = this.getMarkValue(r, subKey);
          return v !== undefined && v !== null && String(v).trim() !== "";
        })
        .map(r => r.weekNo)
    );
    let nextNum = 1;
    while (postedWeeksForSub.has("W" + nextNum)) {
      nextNum++;
    }
    const nextWeek = "W" + nextNum;
    const sharedDate = (this.marks ?? []).find(r => r.weekNo === nextWeek && r.date)?.date ?? "";
    const editableCandidate = anyRecordedWeekForSub ? canEditWeekForAllUsers(anyRecordedWeekForSub, this.marks) : { allowed: false, reason: "" };

    return {
      canCreateNew: !isSundayDate(new Date()),
      canEditCurrent: Boolean(anyRecordedWeekForSub && editableCandidate.allowed),
      targetWeek: nextWeek,
      editWeek: editableCandidate.allowed ? anyRecordedWeekForSub : "",
      targetDate: sharedDate,
      lockReason: isSundayDate(new Date()) ? "Sunday is a non-working day." : editableCandidate.reason
    };
  },

  getOrderedSubjects() {
    const sheetSubs = Array.isArray(this.subjects) ? this.subjects : [];
    return FIXED_SUBJECT_ORDER.map(fixedItem => {
      const fixedTok = this.normalizeSubjectToken(fixedItem.name);
      const matchedSheetSub = sheetSubs.find(s => this.normalizeSubjectToken(s.short ?? s.key) === fixedTok);
      return {
        key: matchedSheetSub?.key ?? fixedItem.key,
        name: fixedItem.name
      };
    });
  },

  updateHeaderActionButtons() {
    const status = this.getSubjectWeekStatus();
    const actionBtn = document.getElementById("openNewExamBtn");
    if (!actionBtn) return;

    const hasSubmittedWeekMarks = Boolean(status.editWeek && status.canEditCurrent);

    if (hasSubmittedWeekMarks) {
      actionBtn.hidden = false;
      actionBtn.style.display = "";
      actionBtn.textContent = "Edit Marks";
      actionBtn.onclick = () => {
        this.hideFacultyReportMenu();
        this.openInlinePanel("edit", status.editWeek);
      };
      return;
    }

    actionBtn.textContent = "+ New Exam";
    actionBtn.hidden = !status.canCreateNew;
    actionBtn.style.display = status.canCreateNew ? "" : "none";
    actionBtn.onclick = () => {
      if (!status.canCreateNew) return;
      this.hideFacultyReportMenu();
      this.openInlinePanel("create", status.targetWeek);
    };
  },

  /* --------------------------------------------------------------------------
   * 5. LIFECYCLE, 10-HR CACHE HYDRATION, LOGOUT & SIMULTANEOUS SHEET SYNC
   * -------------------------------------------------------------------------- */

  async init() {
    installSecurityGuards();
    this.pruneExpiredMemoryDrafts();

    const envelope = consumeSameTabAuthEnvelope("FACULTY");
    if (!envelope || !envelope.user || !envelope.user.userId) {
      window.location.replace("index.html");
      return;
    }

    const authUser = envelope.user;

    SessionGuard.bindConflictHandler((msg) => {
      this.showFacultyNotice(`${msg} Redirecting to login...`);
      SessionGuard.releaseSession().finally(() => {
        window.location.replace("index.html");
      });
    });

    this.user = {
      userId: authUser.userId,
      role: "FACULTY",
      subjectKey: authUser.subjectKey || "",
      subjectName: this.resolveCleanSubjectName(authUser.subjectKey, authUser.subjectName),
      name: authUser.name || authUser.userId
    };
    LIVE_USER = this.user;
    AppState.user = this.user;

    const cleanName = this.getCleanSubjectName();
    document.getElementById("roleBadge").textContent = cleanName.slice(0, 3).toUpperCase();
    document.getElementById("appTitle").textContent = `${cleanName} — Faculty Matrix`;
    document.getElementById("sessionInfo").textContent = `${this.user.name} (${this.user.userId})`;

    document.getElementById("logoutBtn").onclick = async () => {
      if (this.panelOpen) {
        this.saveTempDraft(this.panelMode, this.panelWeek, true);
      }
      if (this.syncTimer) clearInterval(this.syncTimer);
      if (typeof clearSchoolCache === "function") {
        clearSchoolCache(SCHOOL_AUTH_CACHE_KEY);
        clearSchoolCache(SCHOOL_DATA_CACHE_KEY);
      }
      try {
        sessionStorage.removeItem("EXAMHUB_AUTH_ENVELOPE");
      } catch (_) {}
      await SessionGuard.releaseSession();
      window.location.replace("index.html");
    };

    const flushDraftOnExit = () => {
      this.pruneExpiredMemoryDrafts();
      if (this.panelOpen) {
        this.saveTempDraft(this.panelMode, this.panelWeek, true);
      }
      SessionGuard.stopHeartbeat();
    };

    window.addEventListener("pagehide", flushDraftOnExit);
    window.addEventListener("beforeunload", flushDraftOnExit);

    document.getElementById("openNewExamBtn").onclick = () => {
      const status = this.getSubjectWeekStatus();
      if (!status.canCreateNew) return;
      this.hideFacultyReportMenu();
      this.openInlinePanel("create", status.targetWeek);
    };

    this.mountHeaderReportTrigger();

    if (typeof startClock === "function") startClock();

    // Hydrate 10-hour school-day cache immediately so workspace opens fast
    if (typeof hydrateSchoolSheetFromCache === "function" && hydrateSchoolSheetFromCache()) {
      this.subjects = Array.isArray(SUBJECTS) ? SUBJECTS : [];
      this.students = Array.isArray(STUDENTS) ? STUDENTS : [];
      this.marks = Array.isArray(MARKS_DB) ? MARKS_DB : [];
      this.applyDensityClass();
      this.updateHeaderActionButtons();
      this.renderTabs();
      this.renderCurrentView();
    }

    // Acquire session and sync Google Sheet simultaneously
    const [sessionRes] = await Promise.all([
      SessionGuard.acquireSession(authUser.userId, "FACULTY", envelope.token || "").catch(() => ({ allowed: true })),
      this.syncData(true)
    ]);

    if (sessionRes && sessionRes.allowed === false) {
      this.showFacultyNotice(sessionRes.message || "Only one active login session is permitted at a time.");
      window.location.replace("index.html");
      return;
    }

    this.startRealtimeSync();
  },

  startRealtimeSync() {
    if (this.syncTimer) clearInterval(this.syncTimer);

    this.syncTimer = setInterval(() => {
      this.pruneExpiredMemoryDrafts();
      if (document.hidden || this.isSyncing) return;
      if (this.panelOpen) {
        this.saveTempDraft(this.panelMode, this.panelWeek, true);
        return;
      }
      this.syncData(false);
    }, 3000);

    document.addEventListener("visibilitychange", () => {
      this.pruneExpiredMemoryDrafts();
      if (document.hidden && this.panelOpen) {
        this.saveTempDraft(this.panelMode, this.panelWeek, true);
      } else if (!document.hidden && !this.isSyncing) {
        this.syncData(false);
      }
    });
  },

  async syncData(forceRender = false) {
    if (this.isSyncing) return;
    this.isSyncing = true;
    try {
      const resp = await fetch(`${FACULTY_SCRIPT_URL}?action=getAll&t=${Date.now()}`, { cache: "no-store" });
      const data = await resp.json();
      if (data.status === "success") {
        if (Array.isArray(data.users) && this.user) {
          const freshUser = data.users.find(u => String(u.userId ?? "").trim() === String(this.user.userId).trim());
          if (freshUser?.subjectKey) {
            this.user.subjectKey = freshUser.subjectKey;
            this.user.subjectName = this.resolveCleanSubjectName(freshUser.subjectKey, freshUser.subjectName);
            this.user.name = freshUser.name || this.user.name;
            const cleanName = this.getCleanSubjectName();
            document.getElementById("roleBadge").textContent = cleanName.slice(0, 3).toUpperCase();
            document.getElementById("appTitle").textContent = `${cleanName} — Faculty Matrix`;
            document.getElementById("sessionInfo").textContent = `${this.user.name} (${this.user.userId})`;
          }
        }

        const nextFingerprint = JSON.stringify({
          m: data.marks ?? [],
          s: data.students ?? [],
          sub: data.subjects ?? [],
          sc: data.schedule ?? []
        });

        const hasChanged = nextFingerprint !== this.lastMarksFingerprint;
        this.lastMarksFingerprint = nextFingerprint;

        this.subjects = Array.isArray(data.subjects) ? data.subjects : this.subjects;
        this.students = Array.isArray(data.students) ? data.students : this.students;
        this.marks = Array.isArray(data.marks) ? data.marks : this.marks;
        this.schedule = Array.isArray(data.schedule) ? data.schedule : this.schedule;

        SUBJECTS = this.subjects;
        STUDENTS = this.students;
        MARKS_DB = this.marks;
        if (typeof cacheSchoolSheetSnapshot === "function") {
          cacheSchoolSheetSnapshot();
        }

        if (forceRender || hasChanged) {
          this.applyDensityClass();
          this.updateHeaderActionButtons();
          this.renderTabs();
          if (!this.panelOpen) {
            this.renderCurrentView();
          }
        }
      }
    } catch (err) {
      console.error("Sync failed:", err);
    } finally {
      this.isSyncing = false;
    }
  },

  /* --------------------------------------------------------------------------
   * 6. NAVIGATION TABS & READ-ONLY VIEWS (MATRIX & PAST WEEKS)
   * -------------------------------------------------------------------------- */

  renderTabs() {
    const tabsEl = document.getElementById("viewTabs");
    if (!tabsEl) return;
    const tabs = [
      { id: "matrix", label: "Subject Roll Matrix" },
      { id: "past", label: "Past Exam Weeks" }
    ];
    tabsEl.innerHTML = tabs.map(t => `
      <button type="button" class="view-tab" role="tab" aria-selected="${this.activeTab === t.id && !this.panelOpen}" data-tab="${t.id}">
        ${t.label}
      </button>
    `).join("");

    tabsEl.querySelectorAll(".view-tab").forEach(btn => {
      btn.onclick = () => {
        if (this.panelOpen) this.saveTempDraft(this.panelMode, this.panelWeek, true);
        this.panelOpen = false;
        this.activeTab = btn.dataset.tab;
        this.hideFacultyReportMenu();
        this.renderTabs();
        this.renderCurrentView();
      };
    });

    this.mountHeaderReportTrigger();
  },

  renderCurrentView() {
    this.applyDensityClass();
    this.updateHeaderActionButtons();
    if (this.panelOpen) {
      this.hideFacultyReportMenu();
      this.renderInlinePanel();
      return;
    }
    if (this.activeTab === "reports" && typeof ReportModule !== "undefined") {
      ReportModule.render();
      this.mountHeaderReportTrigger();
      return;
    }
    this.hideFacultyReportMenu();
    if (this.activeTab === "past") {
      this.renderPastWeeksView();
      return;
    }
    this.renderMatrixView();
  },

  renderMatrixView() {
    const container = document.getElementById("tableContainer");
    const subKey = this.getSubjectKey();
    const cleanName = this.getCleanSubjectName();
    const weeks = this.getAllWeeksSorted();

    if (!this.students.length) {
      container.innerHTML = `<div style="padding:20px;text-align:center;">No active students found in sheet.</div>`;
      return;
    }

    const weekHeaders = weeks.map(w => `<th>${this.formatWeekLabel(w)}</th>`).join("");
    const rowsHtml = this.students.map((st, idx) => {
      const cells = weeks.map(w => {
        const rec = this.marks.find(r => r.weekNo === w && String(r.rollNo) === String(st.rollNo));
        const val = this.getMarkValue(rec, subKey);
        if (val === undefined || val === null || val === "") return `<td>-</td>`;
        return `<td>${val}</td>`;
      }).join("");

      return `
        <tr>
          <td class="sticky-col">${idx + 1}. ${st.name} (${st.rollNo})</td>
          ${cells}
        </tr>
      `;
    }).join("");

    container.innerHTML = `
      <table>
        <thead>
          <tr>
            <th class="sticky-col">Student (${cleanName})</th>
            ${weekHeaders || "<th>No Exams Yet</th>"}
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    `;
  },

  renderPastWeeksView() {
    const container = document.getElementById("tableContainer");
    const orderedSubs = this.getOrderedSubjects();
    const weeks = this.getAllWeeksSorted();

    if (!weeks.length) {
      container.innerHTML = `<div style="padding:20px;text-align:center;">No exam weeks recorded yet.</div>`;
      return;
    }

    const blocks = weeks.toReversed().map(wk => {
      const wkRows = this.marks.filter(r => r.weekNo === wk);
      const dateStr = wkRows.find(r => r.date)?.date || "-";
      const subHeaders = orderedSubs.map(s => `<th>${s.name}</th>`).join("");

      const bodyRows = this.students.map((st, idx) => {
        const stuRow = wkRows.find(r => String(r.rollNo) === String(st.rollNo));
        const cells = orderedSubs.map(s => {
          const val = this.getMarkValue(stuRow, s.key);
          return `<td>${val !== undefined && val !== null && val !== "" ? val : "-"}</td>`;
        }).join("");

        return `
          <tr>
            <td class="sticky-col">${idx + 1}. ${st.name} (${st.rollNo})</td>
            ${cells}
          </tr>
        `;
      }).join("");

      return `
        <div style="padding:12px;border-bottom:1px solid var(--border);">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap;gap:8px;">
            <div>
              <strong>${this.formatWeekLabel(wk)}</strong>
              <span style="color:var(--text-muted);font-size:12.5px;margin-left:8px;">Date: ${dateStr}</span>
            </div>
          </div>
          <div class="table-wrap hidden-scrollbar-x">
            <table>
              <thead>
                <tr>
                  <th class="sticky-col">Student</th>
                  ${subHeaders}
                </tr>
              </thead>
              <tbody>${bodyRows}</tbody>
            </table>
          </div>
        </div>
      `;
    }).join("");

    container.innerHTML = blocks;
  },

  /* --------------------------------------------------------------------------
   * 7. INLINE MARKS ENTRY / EDIT PANEL & SHEET SUBMISSION
   * -------------------------------------------------------------------------- */

  async openInlinePanel(mode, weekNo) {
    const subKey = this.getSubjectKey();
    const status = this.getSubjectWeekStatus();
    const targetWk = weekNo || status.targetWeek || "W1";

    if (mode === "edit") {
      const editCheck = canEditWeekForAllUsers(targetWk, this.marks);
      if (!editCheck.allowed || !this.hasSubjectMarksForWeek(targetWk, subKey)) {
        this.showFacultyNotice(editCheck.reason || "Only current week marks can be edited until Saturday day end.");
        return;
      }
    } else if (isSundayDate(new Date())) {
      this.showFacultyNotice("Sunday is a non-working day. Marks can only be entered Monday to Saturday.");
      return;
    }

    this.panelMode = mode;
    this.panelWeek = targetWk;
    this.panelOpen = true;

    const existingWeekRows = this.marks.filter(r => r.weekNo === this.panelWeek);
    const existingSubRow = existingWeekRows.find(r => {
      const v = this.getMarkValue(r, subKey);
      return v !== undefined && v !== null && String(v).trim() !== "";
    });

    const todayStr = formatYmd(new Date());
    const existingDate = existingWeekRows.find(r => r.date)?.date || "";
    const candidateDate = existingDate || todayStr;
    const dateCheck = validateMarkEntryDate(candidateDate);
    const defaultDate = dateCheck.ok ? candidateDate : todayStr;

    let defaultMax = "";
    if (existingSubRow) {
      const tok = this.normalizeSubjectToken(subKey);
      const subMaxFromMap = existingSubRow.subjectMaxMarks && Number(existingSubRow.subjectMaxMarks[tok]);
      const fallbackMax = Number(existingSubRow.maxMarks || existingSubRow.totalMaxMarks || 0);
      defaultMax = subMaxFromMap > 0 ? subMaxFromMap : (fallbackMax > 0 ? fallbackMax : "");
    }

    const initialMap = {};
    this.students.forEach(st => {
      const rk = String(st.rollNo);
      const rec = existingWeekRows.find(r => String(r.rollNo) === rk);
      const existingVal = this.getMarkValue(rec, subKey);
      const isAb = String(existingVal ?? "").toUpperCase() === "AB";
      const numVal = !isAb && existingVal !== undefined && existingVal !== null && existingVal !== "" ? String(existingVal) : "";
      initialMap[rk] = {
        mark: isAb ? "" : numVal,
        absent: isAb
      };
    });

    const localDraft = this.loadTempDraft(mode, targetWk);
    const serverDraft = await this.fetchServerTempDraftIfAny(mode, targetWk);
    const draft = serverDraft && (!localDraft || Number(serverDraft.savedAt || 0) >= Number(localDraft.savedAt || 0))
      ? serverDraft
      : localDraft;

    if (draft) {
      this.panelDate = draft.date || defaultDate;
      this.panelMaxMarks = draft.maxMarks !== undefined ? String(draft.maxMarks) : String(defaultMax);
      this.draftRecordsMap = { ...initialMap, ...(draft.recordsMap ?? {}) };
      this.activeDraftSavedAt = Number(draft.savedAt || Date.now());
    } else {
      this.panelDate = defaultDate;
      this.panelMaxMarks = String(defaultMax);
      this.draftRecordsMap = initialMap;
      this.activeDraftSavedAt = Date.now();
    }

    this.renderTabs();
    this.renderInlinePanel();
  },

  evaluateCompletionState() {
    const container = document.getElementById("tableContainer");
    if (!container) return { complete: false, filledCount: 0, totalCount: this.students.length, reason: "" };

    const dateInp = document.getElementById("inlineExamDate");
    const maxInp = document.getElementById("inlineMaxMarks");
    const examDate = dateInp ? dateInp.value.trim() : this.panelDate;
    const rawMaxStr = maxInp ? maxInp.value.trim() : String(this.panelMaxMarks ?? "").trim();
    const maxMarks = Number(rawMaxStr);
    const validMax = rawMaxStr !== "" && !isNaN(maxMarks) && maxMarks >= 10 && maxMarks <= 100;

    const dateValidation = validateMarkEntryDate(examDate);
    const rows = [...container.querySelectorAll("#inlineStudentsList .student-entry-row")];
    const totalCount = rows.length || this.students.length;
    let filledCount = 0;
    let invalidCount = 0;

    rows.forEach(row => {
      const rk = row.dataset.roll;
      const inp = row.querySelector(".stu-mark-inp");
      const abBtn = row.querySelector(".stu-ab-btn");
      const isAbsent = abBtn?.dataset.absent === "true";
      const rawMark = inp ? inp.value.trim() : "";

      this.draftRecordsMap[rk] = {
        mark: isAbsent ? "" : rawMark,
        absent: isAbsent
      };

      if (isAbsent) {
        filledCount++;
        return;
      }

      if (rawMark === "") return;

      const num = Number(rawMark);
      if (isNaN(num) || num < 0 || (validMax && num > maxMarks)) {
        invalidCount++;
      } else {
        filledCount++;
      }
    });

    this.panelDate = examDate;
    this.panelMaxMarks = rawMaxStr;

    const complete =
      dateValidation.ok &&
      validMax &&
      totalCount > 0 &&
      filledCount === totalCount &&
      invalidCount === 0;

    let reason = "";
    if (!dateValidation.ok) {
      reason = dateValidation.reason;
    } else if (!validMax) {
      reason = "Enter Max Marks between 10 and 100.";
    } else if (invalidCount > 0) {
      reason = `Some marks are invalid (must be 0 to ${maxMarks}).`;
    } else if (filledCount < totalCount) {
      reason = `All ${totalCount} marks must be entered to submit (${filledCount}/${totalCount} entered). Temporary draft auto-clears after 1 hr or upon submission.`;
    }

    return { complete, filledCount, totalCount, reason };
  },

  refreshSubmitGate() {
    const state = this.evaluateCompletionState();
    const saveBtn = document.getElementById("saveInlineMarksBtn");
    const statusNote = document.getElementById("draftStatusNote");
    const errEl = document.getElementById("inlinePanelError");

    if (saveBtn) {
      saveBtn.disabled = !state.complete;
      saveBtn.style.opacity = state.complete ? "1" : "0.55";
      saveBtn.style.cursor = state.complete ? "pointer" : "not-allowed";
    }

    if (statusNote) {
      statusNote.textContent = state.complete
        ? `All ${state.totalCount}/${state.totalCount} ready (draft clears on submit)`
        : `1-Hr Temp Hold: ${state.filledCount}/${state.totalCount}`;
    }

    if (errEl) {
      errEl.textContent = state.complete ? "" : state.reason;
    }

    this.saveTempDraft(this.panelMode, this.panelWeek, false);
    this.scheduleServerDraftSync();
  },

  renderInlinePanel() {
    const container = document.getElementById("tableContainer");
    const cleanName = this.getCleanSubjectName();
    const isEdit = this.panelMode === "edit";

    const parsedMax = Number(this.panelMaxMarks);
    const hasValidMax = String(this.panelMaxMarks ?? "").trim() !== "" && !isNaN(parsedMax) && parsedMax >= 10 && parsedMax <= 100;
    const markPlaceholder = hasValidMax ? `0-${parsedMax}` : "Marks";

    const now = new Date();
    const todayStr = formatYmd(now);
    const weekStartStr = formatYmd(getMondayOfWeek(now));
    const maxAllowedDateStr = formatYmd(new Date(Math.min(now.getTime(), getSaturdayEndOfWeek(now).getTime())));

    const studentRowsHtml = this.students.map(st => {
      const rk = String(st.rollNo);
      const savedItem = this.draftRecordsMap[rk] ?? { mark: "", absent: false };
      const isAb = Boolean(savedItem.absent);
      const numVal = !isAb && savedItem.mark !== undefined && savedItem.mark !== null ? String(savedItem.mark) : "";

      let isBadInput = false;
      if (!isAb && numVal.trim() !== "") {
        const v = Number(numVal);
        isBadInput = isNaN(v) || v < 0 || (hasValidMax && v > parsedMax);
      }

      return `
        <div class="student-entry-row" data-roll="${rk}" style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 9px;border-bottom:1px solid var(--border);">
          <div style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
            <strong>${rk}</strong> · <span>${st.name}</span>
          </div>
          <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
            <input
              type="number"
              class="mark-input stu-mark-inp ${isBadInput ? "input-invalid" : ""}"
              min="0"
              ${hasValidMax ? `max="${parsedMax}"` : ""}
              step="any"
              placeholder="${markPlaceholder}"
              value="${numVal}"
              ${isAb ? "disabled" : ""}
              style="width:72px;"
            />
            <button
              type="button"
              class="btn btn-ghost-sm stu-ab-btn"
              data-absent="${isAb ? "true" : "false"}"
              style="${isAb ? "background:#fee2e2;color:#b91c1c;border-color:#dc2626;" : ""}"
            >
              ${isAb ? "Absent ✓" : "Absent"}
            </button>
          </div>
        </div>
      `;
    }).join("");

    container.innerHTML = `
      <div style="padding:12px;display:flex;flex-direction:column;gap:10px;">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
          <div>
            <strong style="font-size:15.5px;">${cleanName} — ${isEdit ? "Edit Marks" : "New Exam"} (${this.panelWeek})</strong>
          </div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span class="pill pill-ok" id="draftStatusNote">1-Hr Temp Hold</span>
            <button type="button" class="btn btn-ghost-sm" id="closeInlinePanelBtn">Close</button>
          </div>
        </div>

        <div class="panel-meta-row" style="grid-template-columns: 1fr 1fr;">
          <div class="field compact-field">
            <label for="inlineExamDate">Exam Date</label>
            <input id="inlineExamDate" type="date" min="${weekStartStr}" max="${maxAllowedDateStr}" value="${this.panelDate || todayStr}" />
          </div>
          <div class="field compact-field">
            <label for="inlineMaxMarks">Max Marks</label>
            <input id="inlineMaxMarks" type="number" min="10" max="100" placeholder="Enter Max Marks" value="${this.panelMaxMarks}" />
          </div>
        </div>

        <div class="inline-list-box" id="inlineStudentsList">
          ${studentRowsHtml}
        </div>

        <div id="inlinePanelError" class="inline-error-text"></div>

        <div style="display:flex;justify-content:flex-end;gap:8px;">
          <button type="button" class="btn" id="cancelInlineBtn">Cancel</button>
          <button type="button" class="btn btn-primary" id="saveInlineMarksBtn" disabled>${isEdit ? "Update Marks in Sheet" : "Save Marks to Sheet"}</button>
        </div>
      </div>
    `;

    const closePanel = () => {
      this.saveTempDraft(this.panelMode, this.panelWeek, true);
      this.panelOpen = false;
      this.renderTabs();
      this.renderCurrentView();
    };

    document.getElementById("closeInlinePanelBtn").onclick = closePanel;
    document.getElementById("cancelInlineBtn").onclick = closePanel;

    const dateInput = document.getElementById("inlineExamDate");
    dateInput.addEventListener("input", () => this.refreshSubmitGate());
    dateInput.addEventListener("change", () => {
      const check = validateMarkEntryDate(dateInput.value);
      dateInput.classList.toggle("input-invalid", !check.ok);
      this.refreshSubmitGate();
    });

    const maxInput = document.getElementById("inlineMaxMarks");
    maxInput.addEventListener("input", () => {
      const rawMax = maxInput.value.trim();
      this.panelMaxMarks = rawMax;
      if (rawMax === "") {
        maxInput.classList.remove("input-invalid");
        container.querySelectorAll(".stu-mark-inp").forEach(inp => {
          inp.removeAttribute("max");
          inp.placeholder = "Marks";
          inp.classList.remove("input-invalid");
        });
        this.refreshSubmitGate();
        return;
      }

      const mVal = Number(rawMax);
      const validMax = !isNaN(mVal) && mVal >= 10 && mVal <= 100;
      maxInput.classList.toggle("input-invalid", !validMax);
      if (validMax) {
        container.querySelectorAll(".stu-mark-inp").forEach(inp => {
          inp.max = mVal;
          inp.placeholder = `0-${mVal}`;
          if (!inp.disabled && inp.value.trim() !== "") {
            const v = Number(inp.value);
            inp.classList.toggle("input-invalid", isNaN(v) || v < 0 || v > mVal);
          }
        });
      }
      this.refreshSubmitGate();
    });

    container.querySelectorAll(".student-entry-row").forEach(row => {
      const inp = row.querySelector(".stu-mark-inp");
      const abBtn = row.querySelector(".stu-ab-btn");

      inp.addEventListener("input", () => {
        if (inp.disabled) return;
        const raw = inp.value.trim();
        if (raw === "") {
          inp.classList.remove("input-invalid");
          this.refreshSubmitGate();
          return;
        }
        const num = Number(raw);
        const curMax = Number(document.getElementById("inlineMaxMarks").value);
        const hasCurMax = document.getElementById("inlineMaxMarks").value.trim() !== "" && !isNaN(curMax) && curMax >= 10 && curMax <= 100;
        const bad = isNaN(num) || num < 0 || (hasCurMax && num > curMax);
        inp.classList.toggle("input-invalid", bad);
        this.refreshSubmitGate();
      });

      abBtn.onclick = () => {
        const currentlyAb = abBtn.dataset.absent === "true";
        const nextAb = !currentlyAb;
        abBtn.dataset.absent = nextAb ? "true" : "false";
        abBtn.textContent = nextAb ? "Absent ✓" : "Absent";
        abBtn.style.background = nextAb ? "#fee2e2" : "";
        abBtn.style.color = nextAb ? "#b91c1c" : "";
        abBtn.style.borderColor = nextAb ? "#dc2626" : "";
        inp.disabled = nextAb;
        if (nextAb) {
          inp.value = "";
          inp.classList.remove("input-invalid");
        }
        this.refreshSubmitGate();
      };
    });

    document.getElementById("saveInlineMarksBtn").onclick = () => this.submitInlinePanel();
    this.refreshSubmitGate();
  },

  async submitInlinePanel() {
    const check = this.evaluateCompletionState();
    const errEl = document.getElementById("inlinePanelError");
    if (!check.complete) {
      if (errEl) errEl.textContent = check.reason || "Complete all students before submitting.";
      return;
    }

    const editCheck = this.panelMode === "edit" ? canEditWeekForAllUsers(this.panelWeek, this.marks) : { allowed: true, reason: "" };
    if (!editCheck.allowed) {
      if (errEl) errEl.textContent = editCheck.reason || "Editing is only allowed for the current week up to Saturday day end.";
      return;
    }

    const examDate = document.getElementById("inlineExamDate").value.trim();
    const dateCheck = validateMarkEntryDate(examDate);
    if (!dateCheck.ok) {
      if (errEl) errEl.textContent = dateCheck.reason;
      return;
    }

    const maxMarks = Number(document.getElementById("inlineMaxMarks").value.trim());
    const records = [];

    document.querySelectorAll("#inlineStudentsList .student-entry-row").forEach(row => {
      const rollNo = row.dataset.roll;
      const inp = row.querySelector(".stu-mark-inp");
      const isAbsent = row.querySelector(".stu-ab-btn").dataset.absent === "true";
      if (isAbsent) {
        records.push({ rollNo, mark: "AB", absent: true });
      } else {
        records.push({ rollNo, mark: Number(inp.value.trim()), absent: false });
      }
    });

    if (records.length !== this.students.length || this.students.length === 0) {
      if (errEl) errEl.textContent = `All ${this.students.length} student marks are required before saving.`;
      return;
    }

    const saveBtn = document.getElementById("saveInlineMarksBtn");
    saveBtn.disabled = true;
    saveBtn.textContent = "Saving...";

    try {
      const resp = await fetch(FACULTY_SCRIPT_URL, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "saveSubjectMarks",
          mode: this.panelMode,
          weekNo: this.panelWeek,
          subject: this.getSubjectKey(),
          maxMarks,
          date: examDate,
          editedBy: this.user.userId,
          sessionToken: AppState.sessionToken || "",
          records
        })
      });
      const data = await resp.json();
      if (data.status !== "success") {
        throw new Error(data.message || "Failed to save marks.");
      }

      // Immediately erase the 1-hour temporary draft once committed to Google Sheets
      this.clearTempDraft(this.panelMode, this.panelWeek);
      this.draftRecordsMap = {};

      if (Array.isArray(data.marks)) this.marks = data.marks;
      if (Array.isArray(data.schedule)) this.schedule = data.schedule;

      MARKS_DB = this.marks;
      if (typeof cacheSchoolSheetSnapshot === "function") {
        cacheSchoolSheetSnapshot();
      }

      this.lastMarksFingerprint = JSON.stringify({
        m: this.marks,
        s: this.students,
        sub: this.subjects,
        sc: this.schedule
      });

      this.panelOpen = false;
      this.updateHeaderActionButtons();
      this.renderTabs();
      this.renderCurrentView();
    } catch (err) {
      if (errEl) errEl.textContent = err.message || "Submission failed. Temporary draft preserved for 1 hour.";
      saveBtn.disabled = false;
      saveBtn.textContent = this.panelMode === "edit" ? "Update Marks in Sheet" : "Save Marks to Sheet";
    }
  }
};
