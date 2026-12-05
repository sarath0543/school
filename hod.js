// ES2026 HOD Module - Analytics Views, Calendar Week Selection, PDF & CSV Export, Live Google Sheet Sync
const FIXED_HOD_SUBJECTS = [
  { key: "Sub1_Telugu", short: "Telugu" },
  { key: "Sub2_Hindi", short: "Hindi" },
  { key: "Sub3_English", short: "English" },
  { key: "Sub4_Maths", short: "Maths" },
  { key: "Sub5_Science", short: "Science" },
  { key: "Sub6_Social", short: "Social" }
];

const toNumericWeek = (w) => Number(String(w ?? "").replace(/\D/g, "")) || 0;
const extractWeekId = (rec) => String(rec?.weekNo ?? rec?.WeekNo ?? rec?.week ?? "").trim();
const extractRollId = (item) => String(item?.rollNo ?? item?.RollNo ?? item?.roll ?? "").trim();
const extractStudentName = (st) => String(st?.name ?? st?.Name ?? st?.studentName ?? "").trim();

const HodView = {
  tabs: [
    { id: "hod_subject", label: "Subject-Wise" },
    { id: "hod_student", label: "Student-Wise" },
    { id: "hod_week", label: "Week-Wise" },
    { id: "hod_status", label: "Faculty Status" },
    { id: "hod_cumulative", label: "Cumulative" }
  ],

  monthNames: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  selectedDate: "",
  fromDate: "",
  toDate: "",
  fromSlot: "",
  toSlot: "",
  rangeFromPct: "",
  rangeToPct: "",
  syncTimer: null,
  isSyncing: false,
  lastDataFp: "",

  getScoreTier(pctNum) {
    if (typeof pctNum !== "number" || isNaN(pctNum)) return null;
    if (pctNum > 75) {
      return {
        label: "Safe",
        badgeBg: "#dcfce7",
        badgeColor: "#166534",
        badgeBorder: "#16a34a",
        rowBg: "#f0fdf4"
      };
    }
    if (pctNum > 60) {
      return {
        label: "Good",
        badgeBg: "#dbeafe",
        badgeColor: "#1e40af",
        badgeBorder: "#2563eb",
        rowBg: "#eff6ff"
      };
    }
    if (pctNum < 35) {
      return {
        label: "Danger",
        badgeBg: "#fee2e2",
        badgeColor: "#991b1b",
        badgeBorder: "#dc2626",
        rowBg: "#fef2f2"
      };
    }
    if (pctNum < 60 && pctNum >= 40) {
      return {
        label: "Average",
        badgeBg: "#fef3c7",
        badgeColor: "#92400e",
        badgeBorder: "#d97706",
        rowBg: "#fffbeb"
      };
    }
    return null;
  },

  renderTierBadge(pctNum, hasValidPct = true) {
    if (!hasValidPct || typeof pctNum !== "number" || isNaN(pctNum)) return "-";
    const formatted = `${pctNum.toFixed(1)}%`;
    const tier = this.getScoreTier(pctNum);
    if (!tier) return formatted;
    return `<span style="display:inline-block;padding:2px 8px;border-radius:999px;font-weight:700;background:${tier.badgeBg};color:${tier.badgeColor};border:1px solid ${tier.badgeBorder};">${formatted}</span>`;
  },

  normalizeSubToken(str) {
    return typeof normalizeKey === "function"
      ? normalizeKey(str)
      : String(str ?? "").trim().toLowerCase().replace(/^sub\d+[_\-\s]*/i, "").replace(/[^a-z0-9]/g, "");
  },

  parseDateObj(dateStr) {
    if (!dateStr) return null;
    if (typeof parseYmdDate === "function") {
      const ymd = parseYmdDate(dateStr);
      if (ymd) return ymd;
    }
    const raw = String(dateStr).trim();
    const dmyMatch = raw.match(/\b(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})\b/);
    if (dmyMatch) {
      return new Date(Number(dmyMatch[3]), Number(dmyMatch[2]) - 1, Number(dmyMatch[1]));
    }
    const parsed = new Date(raw);
    return isNaN(parsed.getTime()) ? null : parsed;
  },

  toMonthWeekSlot(dateStr, fallbackWeekNo = "W1") {
    const dt = this.parseDateObj(dateStr);
    if (dt && typeof resolveSunSatWeekFromDate === "function") {
      const info = resolveSunSatWeekFromDate(dt, true);
      if (info && info.ok) return info.slotKey;
    }
    if (dt) {
      const y = dt.getFullYear();
      const m = String(dt.getMonth() + 1).padStart(2, "0");
      const wIdx = Math.min(5, Math.max(1, Math.ceil(dt.getDate() / 7)));
      return `${y}-${m}|W${wIdx}`;
    }
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const wIdx = Math.min(5, Math.max(1, toNumericWeek(fallbackWeekNo) || 1));
    return `${y}-${m}|W${wIdx}`;
  },

  formatSlotLabel(slot) {
    const parts = String(slot ?? "").split("|");
    if (parts.length !== 2) return String(slot ?? "");
    const [ym, wk] = parts;
    const [yStr, mStr] = ym.split("-");
    const mIdx = Math.max(0, Math.min(11, Number(mStr) - 1));
    const wNum = Math.min(5, Math.max(1, toNumericWeek(wk) || 1));
    return `${this.monthNames[mIdx]} ${yStr} - Week ${wNum}`;
  },

  resolveDateSelection(dateStr, fallbackSlot = "") {
    const maxYmd = typeof getTodayIsoDate === "function" ? getTodayIsoDate() : formatYmd(new Date());
    const raw = String(dateStr || maxYmd).trim();
    const safeYmd = raw > maxYmd ? maxYmd : raw;
    if (typeof resolveSunSatWeekFromDate === "function") {
      const info = resolveSunSatWeekFromDate(safeYmd, false);
      if (info && info.ok) {
        return info;
      }
    }
    const slotKey = fallbackSlot || this.toMonthWeekSlot(safeYmd, "W1");
    return {
      ok: true,
      isoDate: safeYmd,
      slotKey,
      label: this.formatSlotLabel(slotKey),
      spanLabel: safeYmd
    };
  },

  slotOrderValue(slot) {
    const parts = String(slot ?? "").split("|");
    if (parts.length !== 2) return 0;
    const [ym, wk] = parts;
    const [yStr, mStr] = ym.split("-");
    const wNum = toNumericWeek(wk) || 1;
    return (Number(yStr) || 0) * 1000 + (Number(mStr) || 0) * 10 + wNum;
  },

  recordSlot(rec) {
    const dt = rec?.date ?? rec?.Date ?? rec?.examDate;
    const wk = extractWeekId(rec);
    return this.toMonthWeekSlot(dt, wk);
  },

  getAvailableSlots() {
    const set = new Set();
    this.getMarks().forEach(r => {
      const sl = this.recordSlot(r);
      if (sl) set.add(sl);
    });

    const todayInfo = this.resolveDateSelection(getTodayIsoDate());
    if (todayInfo?.slotKey) {
      set.add(todayInfo.slotKey);
    }

    return [...set].sort((a, b) => this.slotOrderValue(a) - this.slotOrderValue(b));
  },

  getSlotsInRange(slots) {
    const fromInfo = this.resolveDateSelection(this.fromDate, this.fromSlot);
    const toInfo = this.resolveDateSelection(this.toDate, this.toSlot);
    const fVal = this.slotOrderValue(fromInfo?.slotKey || this.fromSlot || slots[0]);
    const tVal = this.slotOrderValue(toInfo?.slotKey || this.toSlot || slots.at(-1));
    const low = Math.min(fVal, tVal);
    const high = Math.max(fVal, tVal);
    return (slots || []).filter(sl => {
      const v = this.slotOrderValue(sl);
      return v >= low && v <= high;
    });
  },

  getWeeksInSlotRange(rangeSlots) {
    const slotSet = new Set(rangeSlots);
    const weekSet = new Set();
    this.getMarks().forEach(r => {
      const wk = extractWeekId(r);
      if (wk && slotSet.has(this.recordSlot(r))) {
        weekSet.add(wk);
      }
    });
    return [...weekSet].sort((a, b) => toNumericWeek(a) - toNumericWeek(b));
  },

 showHodNotice(msg) {
    const container = document.getElementById("tableContainer");
    if (!container) return;
    let notice = document.getElementById("hodInlineNotice");
    if (!notice) {
      notice = document.createElement("div");
      notice.id = "hodInlineNotice";
      notice.className = "inline-error-text";
      notice.style.padding = "8px 14px";
      container.prepend(notice);
    }
    notice.textContent = msg || "";
  },

  bindLogout() {
    const logoutBtn = document.getElementById("logoutBtn");
    if (!logoutBtn) return;
    logoutBtn.onclick = async () => {
      if (this.syncTimer) clearInterval(this.syncTimer);
      clearSchoolCache(SCHOOL_AUTH_CACHE_KEY);
      clearSchoolCache(SCHOOL_DATA_CACHE_KEY);
      try {
        sessionStorage.removeItem("EXAMHUB_AUTH_ENVELOPE");
      } catch (_) {}
      if (typeof SessionGuard !== "undefined" && typeof SessionGuard.releaseSession === "function") {
        await SessionGuard.releaseSession();
      }
      window.location.replace("index.html");
    };
  },

  async init() {
    if (typeof installSecurityGuards === "function") {
      installSecurityGuards();
    }
    startClock("liveClock");
    this.bindLogout();

    const envelope = typeof consumeSameTabAuthEnvelope === "function"
      ? consumeSameTabAuthEnvelope("HOD")
      : null;

    const uid = String(
      envelope?.userId ||
      envelope?.user?.userId ||
      LIVE_USER?.userId ||
      ""
    ).trim();

    const name = String(
      envelope?.name ||
      envelope?.user?.name ||
      LIVE_USER?.name ||
      "HOD"
    ).trim();

    const token = String(envelope?.token || AppState.sessionToken || "");

    if (!uid) {
      window.location.replace("index.html");
      return;
    }

    LIVE_USER = {
      ...(envelope?.user || {}),
      ...(LIVE_USER || {}),
      userId: uid,
      name,
      role: "HOD",
      token
    };
    AppState.user = LIVE_USER;

    const nameEl = document.getElementById("hodNameBadge");
    if (nameEl) nameEl.textContent = name;
    const sessionInfoEl = document.getElementById("sessionInfo");
    if (sessionInfoEl) sessionInfoEl.textContent = `${name} (${uid})`;

    // Hydrate cached 10-hour school-day data immediately so UI opens fast
    if (typeof hydrateSchoolSheetFromCache === "function" && hydrateSchoolSheetFromCache()) {
      this.renderTabs();
      this.render();
    }

    if (typeof SessionGuard !== "undefined") {
      if (typeof SessionGuard.bindConflictHandler === "function") {
        SessionGuard.bindConflictHandler((msg) => {
          this.showHodNotice(`${msg} Redirecting to login...`);
          SessionGuard.releaseSession().finally(() => {
            window.location.replace("index.html");
          });
        });
      }

      if (typeof SessionGuard.acquireSession === "function") {
        SessionGuard.acquireSession(uid, "HOD", token, false).then((sessionRes) => {
          if (sessionRes && sessionRes.allowed === false && sessionRes.ok !== true) {
            window.location.replace("index.html");
            return;
          }
          if (sessionRes && sessionRes.token) {
            LIVE_USER.token = sessionRes.token;
            AppState.sessionToken = sessionRes.token;
          }
        }).catch(() => {});
      }
    }

    // Sync live sheet data (updates as soon as DB responds)
    this.syncNow(true);
    this.startSyncLoop();
  },

  startSyncLoop() {
    if (this.syncTimer) clearInterval(this.syncTimer);
    this.syncTimer = setInterval(() => {
      if (document.hidden || this.isSyncing) return;
      this.syncNow(false);
    }, 3000);

    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && !this.isSyncing) this.syncNow(false);
    });
  },

  async syncNow(force = false) {
    if (this.isSyncing) return;
    this.isSyncing = true;
    try {
      if (typeof syncFromGoogleSheet === "function") {
        await syncFromGoogleSheet();
      }
      const after = JSON.stringify({
        subjects: Array.isArray(SUBJECTS) ? SUBJECTS : [],
        students: Array.isArray(STUDENTS) ? STUDENTS : [],
        marks: Array.isArray(MARKS_DB) ? MARKS_DB : []
      });
      if (force || after !== this.lastDataFp) {
        this.lastDataFp = after;
        this.renderTabs();
        this.render();
      }
    } catch (err) {
      console.error("HOD sync error:", err);
    } finally {
      this.isSyncing = false;
    }
  },

  getSubjects() {
    const rawSubs = Array.isArray(SUBJECTS) ? SUBJECTS : [];
    return FIXED_HOD_SUBJECTS.map(fixed => {
      const tok = this.normalizeSubToken(fixed.short);
      const matched = rawSubs.find(s => this.normalizeSubToken(s.short ?? s.key) === tok);
      return {
        key: matched?.key ?? fixed.key,
        short: fixed.short
      };
    });
  },

  getStudents() {
    return Array.isArray(STUDENTS) ? STUDENTS : [];
  },

  getMarks() {
    return Array.isArray(MARKS_DB) ? MARKS_DB : [];
  },

  getFilteredStudents() {
    const list = this.getStudents();
    const q = (AppState.searchQuery || "").trim().toLowerCase();
    if (!q) return list;
    return list.filter(st =>
      extractRollId(st).toLowerCase().includes(q) ||
      extractStudentName(st).toLowerCase().includes(q)
    );
  },

  getRawSubjectVal(rec, subKey) {
    if (!rec || !subKey) return undefined;
    if (rec[subKey] !== undefined && rec[subKey] !== null && String(rec[subKey]).trim() !== "") {
      return rec[subKey];
    }
    const targetTok = this.normalizeSubToken(subKey);
    if (!targetTok) return undefined;
    const foundKey = Object.keys(rec).find(k => {
      if (["subjectMaxMarks", "weekNo", "date", "rollNo", "lastEdited", "LastEdited"].includes(k)) return false;
      return this.normalizeSubToken(k) === targetTok;
    });
    return foundKey ? rec[foundKey] : undefined;
  },

  getMarkNum(rec, subKey) {
    const raw = this.getRawSubjectVal(rec, subKey);
    if (raw === undefined || raw === null || String(raw).trim() === "") return null;
    if (String(raw).trim().toUpperCase() === "AB") return 0;
    const n = Number(raw);
    return isNaN(n) ? null : n;
  },

  getSubMax(rec, subKey) {
    if (!rec) return 0;
    const tok = this.normalizeSubToken(subKey);
    if (rec.subjectMaxMarks) {
      if (rec.subjectMaxMarks[tok] !== undefined && Number(rec.subjectMaxMarks[tok]) > 0) {
        return Number(rec.subjectMaxMarks[tok]);
      }
      if (rec.subjectMaxMarks[subKey] !== undefined && Number(rec.subjectMaxMarks[subKey]) > 0) {
        return Number(rec.subjectMaxMarks[subKey]);
      }
      const matchedMaxKey = Object.keys(rec.subjectMaxMarks).find(k => this.normalizeSubToken(k) === tok);
      if (matchedMaxKey && Number(rec.subjectMaxMarks[matchedMaxKey]) > 0) {
        return Number(rec.subjectMaxMarks[matchedMaxKey]);
      }
    }

    const conductedTokens = FIXED_HOD_SUBJECTS
      .map(s => this.normalizeSubToken(s.key))
      .filter(t => this.getMarkNum(rec, t) !== null);
    const rowTotalMax = Number(rec.totalMaxMarks ?? rec.maxMarks ?? 0);
    if (conductedTokens.length === 1 && conductedTokens[0] === tok && rowTotalMax > 0) {
      return rowTotalMax;
    }
    return 0;
  },

  renderTabs() {
    const tabsEl = document.getElementById("viewTabs");
    if (!tabsEl) return;
    tabsEl.innerHTML = this.tabs.map(t => `
      <button type="button" class="view-tab" role="tab" aria-selected="${AppState.activeTab === t.id}" data-tab="${t.id}">
        ${t.label}
      </button>
    `).join("");

    tabsEl.querySelectorAll(".view-tab").forEach(btn => {
      btn.onclick = () => {
        AppState.activeTab = btn.dataset.tab;
        this.renderTabs();
        this.render();
      };
    });
  },

  render() {
    const container = document.getElementById("tableContainer");
    if (!container) return;

    const subjects = this.getSubjects();
    const students = this.getStudents();
    const slots = this.getAvailableSlots();
    const todayYmd = typeof getTodayIsoDate === "function" ? getTodayIsoDate() : formatYmd(new Date());

    if (!this.selectedDate) this.selectedDate = AppState.selectedDate || todayYmd;
    if (!this.fromDate) this.fromDate = todayYmd;
    if (!this.toDate) this.toDate = todayYmd;

    if (!AppState.selectedSubject && subjects.length) AppState.selectedSubject = subjects[0].key;
    if (!AppState.selectedRollNo && students.length) AppState.selectedRollNo = extractRollId(students[0]);

    const currentSelInfo = this.resolveDateSelection(this.selectedDate, AppState.selectedWeek);
    AppState.selectedDate = currentSelInfo.isoDate;
    AppState.selectedWeek = currentSelInfo.slotKey;

    const fromInfo = this.resolveDateSelection(this.fromDate, this.fromSlot);
    const toInfo = this.resolveDateSelection(this.toDate, this.toSlot);
    this.fromSlot = fromInfo.slotKey;
    this.toSlot = toInfo.slotKey;

    const activeTabObj = this.tabs.find(t => t.id === AppState.activeTab) ?? this.tabs[0];
    const hasReportBtn = AppState.activeTab !== "hod_status" && typeof HodReports !== "undefined";

    const showColorLegend =
      AppState.activeTab === "hod_subject" ||
      AppState.activeTab === "hod_week" ||
      AppState.activeTab === "hod_cumulative";

    const legendHtml = showColorLegend
      ? `
        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;font-size:12.5px;">
          <span style="padding:2px 8px;border-radius:999px;background:#dcfce7;color:#166534;border:1px solid #16a34a;font-weight:600;">&gt; 75% Safe</span>
          <span style="padding:2px 8px;border-radius:999px;background:#dbeafe;color:#1e40af;border:1px solid #2563eb;font-weight:600;">&gt; 60%–75% Good</span>
          <span style="padding:2px 8px;border-radius:999px;background:#fef3c7;color:#92400e;border:1px solid #d97706;font-weight:600;">40%–&lt;60% Average</span>
          <span style="padding:2px 8px;border-radius:999px;background:#fee2e2;color:#991b1b;border:1px solid #dc2626;font-weight:600;">&lt; 35% Danger</span>
        </div>
      `
      : "";

    container.innerHTML = `
      <div class="bw-report-wrap" style="padding:14px;display:flex;flex-direction:column;gap:12px;">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
          <h3 style="margin:0;">${activeTabObj.label}</h3>
          ${hasReportBtn ? HodReports.renderReportTrigger("hodReportBtn") : ""}
        </div>

        <div class="filter-grid" id="hodFilterControls">${this.buildControlsHtml(slots)}</div>
        ${legendHtml}

        <div id="hodTableArea" class="cum-colored-box">
          ${this.buildTableHtml(slots)}
        </div>
      </div>
    `;

    this.bindControls(slots);
    if (hasReportBtn) {
      HodReports.attachForHodView("hodReportBtn", this, slots, "#hodTableArea table");
    }
  },

  buildControlsHtml(slots) {
    const subjects = this.getSubjects();
    const students = this.getStudents();

    if (AppState.activeTab === "hod_subject") {
      return `
        <div class="field">
          <label for="hodRollFilter">Roll No / Name</label>
          <input id="hodRollFilter" type="search" placeholder="Search roll no or name..." value="${AppState.searchQuery || ""}" />
        </div>
        <div class="field">
          <label for="hodSubjectSelect">Subject</label>
          <select id="hodSubjectSelect">
            ${subjects.map(s => `<option value="${s.key}" ${s.key === AppState.selectedSubject ? "selected" : ""}>${s.short}</option>`).join("")}
          </select>
        </div>
      `;
    }

    if (AppState.activeTab === "hod_student") {
      return `
        <div class="field">
          <label for="hodStudentSelect">Student</label>
          <select id="hodStudentSelect">
            ${students.map(st => {
              const rk = extractRollId(st);
              return `<option value="${rk}" ${rk === String(AppState.selectedRollNo) ? "selected" : ""}>${rk} · ${extractStudentName(st)}</option>`;
            }).join("")}
          </select>
        </div>
        ${renderDynamicCalendarPicker({
          inputId: "hodFromDate",
          badgeId: "hodFromWeekBadge",
          labelText: "From Date (Sun–Sat)",
          initialDate: this.fromDate
        })}
        ${renderDynamicCalendarPicker({
          inputId: "hodToDate",
          badgeId: "hodToWeekBadge",
          labelText: "To Date (Sun–Sat)",
          initialDate: this.toDate
        })}
      `;
    }

    if (AppState.activeTab === "hod_week") {
      return `
        ${renderDynamicCalendarPicker({
          inputId: "hodWeekDate",
          badgeId: "hodWeekDynamicLabel",
          labelText: "Calendar Date (Sun–Sat)",
          initialDate: this.selectedDate
        })}
        <div class="field">
          <label for="hodWeekSearch">Roll No / Name</label>
          <input id="hodWeekSearch" type="search" placeholder="Search roll no or name..." value="${AppState.searchQuery || ""}" />
        </div>
      `;
    }

    if (AppState.activeTab === "hod_status") {
      return `
        ${renderDynamicCalendarPicker({
          inputId: "hodStatusDate",
          badgeId: "hodStatusWeekLabel",
          labelText: "Calendar Date (Sun–Sat)",
          initialDate: this.selectedDate
        })}
      `;
    }

    return `
      ${renderDynamicCalendarPicker({
        inputId: "hodCumFromDate",
        badgeId: "hodCumFromLabel",
        labelText: "From Date (Sun–Sat)",
        initialDate: this.fromDate
      })}
      ${renderDynamicCalendarPicker({
        inputId: "hodCumToDate",
        badgeId: "hodCumToLabel",
        labelText: "To Date (Sun–Sat)",
        initialDate: this.toDate
      })}
      <div class="field">
        <label for="hodRangeFrom">Min %</label>
        <input id="hodRangeFrom" type="number" min="0" max="100" step="any" placeholder="0" value="${this.rangeFromPct}" />
      </div>
      <div class="field">
        <label for="hodRangeTo">Max %</label>
        <input id="hodRangeTo" type="number" min="0" max="100" step="any" placeholder="100" value="${this.rangeToPct}" />
      </div>
    `;
  },

  bindControls(slots) {
    const rollFilter = document.getElementById("hodRollFilter");
    if (rollFilter) {
      rollFilter.oninput = (e) => {
        AppState.searchQuery = e.target.value.toLowerCase();
        document.getElementById("hodTableArea").innerHTML = this.buildTableHtml(slots);
      };
    }

    const subSel = document.getElementById("hodSubjectSelect");
    if (subSel) {
      subSel.onchange = (e) => {
        AppState.selectedSubject = e.target.value;
        this.render();
      };
    }

    const stuSel = document.getElementById("hodStudentSelect");
    if (stuSel) {
      stuSel.onchange = (e) => {
        AppState.selectedRollNo = e.target.value;
        this.render();
      };
    }

    bindDynamicCalendarPicker({
      inputId: "hodWeekDate",
      badgeId: "hodWeekDynamicLabel",
      fallbackDate: this.selectedDate,
      onDateChange: (info) => {
        if (!info || !info.ok) return;
        this.selectedDate = info.isoDate;
        AppState.selectedDate = info.isoDate;
        AppState.selectedWeek = info.slotKey;
        const area = document.getElementById("hodTableArea");
        if (area) area.innerHTML = this.buildTableHtml(slots);
      }
    });

    bindDynamicCalendarPicker({
      inputId: "hodStatusDate",
      badgeId: "hodStatusWeekLabel",
      fallbackDate: this.selectedDate,
      onDateChange: (info) => {
        if (!info || !info.ok) return;
        this.selectedDate = info.isoDate;
        AppState.selectedDate = info.isoDate;
        AppState.selectedWeek = info.slotKey;
        const area = document.getElementById("hodTableArea");
        if (area) area.innerHTML = this.buildTableHtml(slots);
      }
    });

    const fromInputId = document.getElementById("hodFromDate") ? "hodFromDate" : "hodCumFromDate";
    const fromBadgeId = document.getElementById("hodFromDate") ? "hodFromWeekBadge" : "hodCumFromLabel";
    bindDynamicCalendarPicker({
      inputId: fromInputId,
      badgeId: fromBadgeId,
      fallbackDate: this.fromDate,
      onDateChange: (info) => {
        if (!info || !info.ok) return;
        this.fromDate = info.isoDate;
        this.fromSlot = info.slotKey;
        const area = document.getElementById("hodTableArea");
        if (area) area.innerHTML = this.buildTableHtml(slots);
      }
    });

    const toInputId = document.getElementById("hodToDate") ? "hodToDate" : "hodCumToDate";
    const toBadgeId = document.getElementById("hodToDate") ? "hodToWeekBadge" : "hodCumToLabel";
    bindDynamicCalendarPicker({
      inputId: toInputId,
      badgeId: toBadgeId,
      fallbackDate: this.toDate,
      onDateChange: (info) => {
        if (!info || !info.ok) return;
        this.toDate = info.isoDate;
        this.toSlot = info.slotKey;
        const area = document.getElementById("hodTableArea");
        if (area) area.innerHTML = this.buildTableHtml(slots);
      }
    });

    const wkSearch = document.getElementById("hodWeekSearch");
    if (wkSearch) {
      wkSearch.oninput = (e) => {
        AppState.searchQuery = e.target.value.toLowerCase();
        document.getElementById("hodTableArea").innerHTML = this.buildTableHtml(slots);
      };
    }

    const rFrom = document.getElementById("hodRangeFrom");
    if (rFrom) {
      rFrom.oninput = (e) => {
        this.rangeFromPct = e.target.value;
        document.getElementById("hodTableArea").innerHTML = this.buildTableHtml(slots);
      };
    }

    const rTo = document.getElementById("hodRangeTo");
    if (rTo) {
      rTo.oninput = (e) => {
        this.rangeToPct = e.target.value;
        document.getElementById("hodTableArea").innerHTML = this.buildTableHtml(slots);
      };
    }
  },

  buildTableHtml(slots) {
    const subjects = this.getSubjects();
    const allStudents = this.getStudents();
    const marks = this.getMarks();

    if (AppState.activeTab === "hod_subject") {
      const subKey = AppState.selectedSubject || subjects[0]?.key;
      const students = this.getFilteredStudents();
      const allWeeks = [...new Set(marks.map(r => extractWeekId(r)).filter(Boolean))]
        .sort((a, b) => toNumericWeek(a) - toNumericWeek(b));

      const headers = ["Roll No", "Student", ...allWeeks.map(w => `Week ${toNumericWeek(w)}`), "Max Marks", "Obtained", "Percentage %"];

      const rowsHtml = students.map(st => {
        const rk = extractRollId(st);
        let obtained = 0;
        let maxTotal = 0;
        let hasAny = false;

        const weekCells = allWeeks.map(wk => {
          const rec = marks.find(r => extractWeekId(r) === wk && extractRollId(r) === rk);
          const rawVal = this.getRawSubjectVal(rec, subKey);
          const numVal = this.getMarkNum(rec, subKey);
          if (numVal !== null) {
            obtained += numVal;
            maxTotal += this.getSubMax(rec, subKey);
            hasAny = true;
          }
          const disp = rawVal !== undefined && rawVal !== null && String(rawVal).trim() !== "" ? rawVal : "-";
          return `<td style="white-space:nowrap;">${disp}</td>`;
        }).join("");

        const hasValidPct = hasAny && maxTotal > 0;
        const pctNum = hasValidPct ? Number(((obtained / maxTotal) * 100).toFixed(1)) : 0;
        const tier = hasValidPct ? this.getScoreTier(pctNum) : null;
        const rowStyle = tier ? `style="background:${tier.rowBg};"` : "";

        return `
          <tr ${rowStyle}>
            <td style="white-space:nowrap;"><strong>${rk}</strong></td>
            <td style="white-space:nowrap;text-align:left;">${extractStudentName(st)}</td>
            ${weekCells}
            <td style="white-space:nowrap;">${maxTotal}</td>
            <td style="white-space:nowrap;"><strong>${obtained}</strong></td>
            <td style="white-space:nowrap;">${this.renderTierBadge(pctNum, hasValidPct)}</td>
          </tr>
        `;
      }).join("");

      return `
        <table>
          <thead><tr>${headers.map(h => `<th style="white-space:nowrap;">${h}</th>`).join("")}</tr></thead>
          <tbody>${rowsHtml || `<tr><td colspan="${headers.length}">No records available</td></tr>`}</tbody>
        </table>
      `;
    }

    if (AppState.activeTab === "hod_student") {
      const st = allStudents.find(s => extractRollId(s) === String(AppState.selectedRollNo)) || allStudents[0];
      if (!st) return `<table><tbody><tr><td>No student data</td></tr></tbody></table>`;
      const rk = extractRollId(st);

      const rangeSlots = this.getSlotsInRange(slots);
      const rangeWeeks = this.getWeeksInSlotRange(rangeSlots);

      const rowsHtml = rangeWeeks.map((wk, idx) => {
        const rec = marks.find(r => extractWeekId(r) === wk && extractRollId(r) === rk) || {};
        let sum = 0;
        let max = 0;

        const subCells = subjects.map(s => {
          const raw = this.getRawSubjectVal(rec, s.key);
          const v = this.getMarkNum(rec, s.key);
          if (v !== null) {
            sum += v;
            max += this.getSubMax(rec, s.key);
            return `<td>${raw}</td>`;
          }
          return `<td>-</td>`;
        }).join("");

        const pct = max > 0 ? ((sum / max) * 100).toFixed(1) + "%" : "-";
        return `
          <tr>
            <td>${idx + 1}</td>
            <td style="white-space:nowrap;"><strong>Week ${toNumericWeek(wk)}</strong></td>
            <td style="white-space:nowrap;">${rec.date || "-"}</td>
            ${subCells}
            <td>${max || "-"}</td>
            <td><strong>${sum}</strong></td>
            <td>${pct}</td>
          </tr>
        `;
      }).join("");

      return `
        <table>
          <thead>
            <tr>
              <th>S.No</th>
              <th>Week</th>
              <th>Date</th>
              ${subjects.map(s => `<th>${s.short}</th>`).join("")}
              <th>Max Marks</th>
              <th>Obtained</th>
              <th>Percentage %</th>
            </tr>
          </thead>
          <tbody>${rowsHtml || `<tr><td colspan="${subjects.length + 6}">No records in selected dates</td></tr>`}</tbody>
        </table>
      `;
    }

    if (AppState.activeTab === "hod_week") {
      const dateInfo = this.resolveDateSelection(this.selectedDate, AppState.selectedWeek);
      const activeSlot = dateInfo.slotKey;
      const students = this.getFilteredStudents();
      const weekRows = marks.filter(r => this.recordSlot(r) === activeSlot);

      const rowsHtml = students.map((st, idx) => {
        const rk = extractRollId(st);
        const matchingRows = weekRows.filter(r => extractRollId(r) === rk);
        let tot = 0;
        let maxTot = 0;
        let hasAny = false;

        const subCells = subjects.map(s => {
          let subSum = 0;
          let found = false;
          let lastRaw = "-";
          matchingRows.forEach(rec => {
            const raw = this.getRawSubjectVal(rec, s.key);
            const v = this.getMarkNum(rec, s.key);
            if (v !== null) {
              subSum += v;
              maxTot += this.getSubMax(rec, s.key);
              found = true;
              hasAny = true;
              lastRaw = matchingRows.length === 1 ? raw : subSum;
            }
          });
          if (found) {
            tot += subSum;
            return `<td>${lastRaw}</td>`;
          }
          return `<td>-</td>`;
        }).join("");

        const hasValidPct = hasAny && maxTot > 0;
        const pctNum = hasValidPct ? Number(((tot / maxTot) * 100).toFixed(1)) : 0;
        const tier = hasValidPct ? this.getScoreTier(pctNum) : null;
        const rowStyle = tier ? `style="background:${tier.rowBg};"` : "";

        return `
          <tr ${rowStyle}>
            <td>${idx + 1}</td>
            <td><strong>${rk}</strong></td>
            <td style="white-space:nowrap;text-align:left;">${extractStudentName(st)}</td>
            ${subCells}
            <td>${maxTot || "-"}</td>
            <td><strong>${tot}</strong></td>
            <td>${this.renderTierBadge(pctNum, hasValidPct)}</td>
          </tr>
        `;
      }).join("");

      return `
        <table>
          <thead>
            <tr>
              <th>S.No</th>
              <th>Roll No</th>
              <th>Name</th>
              ${subjects.map(s => `<th>${s.short}</th>`).join("")}
              <th>Max Marks</th>
              <th>Obtained</th>
              <th>Percentage %</th>
            </tr>
          </thead>
          <tbody>${rowsHtml || `<tr><td colspan="${subjects.length + 6}">No records for ${dateInfo.label} (${dateInfo.spanLabel})</td></tr>`}</tbody>
        </table>
      `;
    }

    if (AppState.activeTab === "hod_status") {
      const dateInfo = this.resolveDateSelection(this.selectedDate, AppState.selectedWeek);
      const activeSlot = dateInfo.slotKey;
      const weekRows = marks.filter(r => this.recordSlot(r) === activeSlot);
      const totalStudents = allStudents.length;

      const rowsHtml = subjects.map((s, idx) => {
        const posted = weekRows.filter(r => this.getMarkNum(r, s.key) !== null).length;
        let statusLabel = "Not Started";
        let badgeColor = "#dc2626";
        let badgeBg = "#fef2f2";

        if (totalStudents > 0 && posted >= totalStudents) {
          statusLabel = "Completed";
          badgeColor = "#15803d";
          badgeBg = "#f0fdf4";
        } else if (posted > 0) {
          statusLabel = "Partial";
          badgeColor = "#d97706";
          badgeBg = "#fffbeb";
        }

        return `
          <tr>
            <td>${idx + 1}</td>
            <td><strong>${s.short}</strong></td>
            <td>${dateInfo.label}</td>
            <td>${posted} / ${totalStudents}</td>
            <td>
              <span style="display:inline-block;padding:2px 10px;border-radius:999px;font-weight:600;color:${badgeColor};background:${badgeBg};border:1px solid ${badgeColor};">
                ${statusLabel}
              </span>
            </td>
          </tr>
        `;
      }).join("");

      return `
        <table>
          <thead>
            <tr>
              <th>S.No</th>
              <th>Subject</th>
              <th>Calendar Week</th>
              <th>Posted</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>${rowsHtml || `<tr><td colspan="5">No subjects found</td></tr>`}</tbody>
        </table>
      `;
    }

    const rangeSlots = this.getSlotsInRange(slots);
    const rangeWeeks = this.getWeeksInSlotRange(rangeSlots);
    const minPct = String(this.rangeFromPct ?? "").trim() !== "" ? Number(this.rangeFromPct) : null;
    const maxPct = String(this.rangeToPct ?? "").trim() !== "" ? Number(this.rangeToPct) : null;

    const subMaxMap = {};
    subjects.forEach(s => {
      let sumMax = 0;
      rangeWeeks.forEach(wk => {
        const conductedRec = marks.find(r => extractWeekId(r) === wk && this.getMarkNum(r, s.key) !== null);
        if (conductedRec) {
          sumMax += this.getSubMax(conductedRec, s.key);
        }
      });
      subMaxMap[s.key] = sumMax;
    });

    const filteredRows = [];
    allStudents.forEach(st => {
      const rk = extractRollId(st);
      let overallObt = 0;
      let overallMax = 0;
      let hasAny = false;

      const subCells = subjects.map(s => {
        let subObt = 0;
        let subHas = false;

        rangeWeeks.forEach(wk => {
          const rec = marks.find(r => extractWeekId(r) === wk && extractRollId(r) === rk);
          const v = this.getMarkNum(rec, s.key);
          if (v !== null) {
            subObt += v;
            subHas = true;
            hasAny = true;
          }
        });

        if (subMaxMap[s.key] > 0) {
          overallMax += subMaxMap[s.key];
        }
        if (subHas) {
          overallObt += subObt;
        }
        return `<td>${subHas ? subObt : "-"}</td>`;
      }).join("");

      const hasValidPct = hasAny && overallMax > 0;
      const pctNum = hasValidPct ? Number(((overallObt / overallMax) * 100).toFixed(1)) : 0;

      if (minPct !== null && !isNaN(minPct) && pctNum < minPct) return;
      if (maxPct !== null && !isNaN(maxPct) && pctNum > maxPct) return;

      const tier = hasValidPct ? this.getScoreTier(pctNum) : null;
      const rowStyle = tier ? `style="background:${tier.rowBg};"` : "";

      filteredRows.push(`
        <tr ${rowStyle}>
          <td>${filteredRows.length + 1}</td>
          <td>${rk}</td>
          <td style="white-space:nowrap;text-align:left;">${extractStudentName(st)}</td>
          ${subCells}
          <td>${hasValidPct ? overallMax : "-"}</td>
          <td><strong>${hasAny ? overallObt : "-"}</strong></td>
          <td>${this.renderTierBadge(pctNum, hasValidPct)}</td>
        </tr>
      `);
    });

    const colSpan = 6 + subjects.length;
    return `
      <table>
        <thead>
          <tr>
            <th rowspan="2">S.No</th>
            <th rowspan="2">Roll No</th>
            <th rowspan="2">Name</th>
            ${subjects.map(s => `<th>${s.short}</th>`).join("")}
            <th rowspan="2">Max Marks</th>
            <th rowspan="2">Obtained Marks</th>
            <th rowspan="2">Percentage %</th>
          </tr>
          <tr>
            ${subjects.map(s => `<th>${subMaxMap[s.key] > 0 ? subMaxMap[s.key] : "-"}</th>`).join("")}
          </tr>
        </thead>
        <tbody>${filteredRows.join("") || `<tr><td colspan="${colSpan}">No students in selected percentage range</td></tr>`}</tbody>
      </table>
    `;
  }
};

HodView.init();