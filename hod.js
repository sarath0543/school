// ES2026 HOD Module - Analytics Views, Current-Week Enforcement, PDF & CSV Export, Live Google Sheet Sync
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

    if (!set.size) {
      const now = new Date();
      const y = now.getFullYear();
      const m = String(now.getMonth() + 1).padStart(2, "0");
      for (let i = 1; i <= 5; i++) {
        set.add(`${y}-${m}|W${i}`);
      }
    }

    return [...set].sort((a, b) => this.slotOrderValue(a) - this.slotOrderValue(b));
  },

  getSlotsInRange(slots) {
    if (!slots.length) return [];
    const fVal = this.slotOrderValue(this.fromSlot || slots[0]);
    const tVal = this.slotOrderValue(this.toSlot || slots.at(-1));
    const low = Math.min(fVal, tVal);
    const high = Math.max(fVal, tVal);
    return slots.filter(sl => {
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

  async init() {
    const params = new URLSearchParams(window.location.search);
    const uid = params.get("uid") || LIVE_USER?.userId || "HOD";
    const name = params.get("name") || LIVE_USER?.name || "HOD";

    SessionGuard.bindConflictHandler((msg) => {
      alert(msg);
      window.location.href = "index.html";
    });

    const sessionRes = await SessionGuard.acquireSession(uid, "HOD");
    if (!sessionRes.allowed) {
      alert(sessionRes.message || "Only one active HOD session is permitted at a time.");
      window.location.href = "index.html";
      return;
    }

    if (typeof AppState !== "undefined") {
      AppState.user = { userId: uid, role: "HOD", name };
      AppState.activeTab = AppState.activeTab && this.tabs.some(t => t.id === AppState.activeTab)
        ? AppState.activeTab
        : "hod_subject";
      AppState.searchQuery = AppState.searchQuery || "";
    }

    const sessionEl = document.getElementById("sessionInfo");
    if (sessionEl) sessionEl.textContent = `${name} (${uid})`;

    const logoutBtn = document.getElementById("logoutBtn");
    if (logoutBtn) {
      logoutBtn.onclick = async () => {
        if (this.syncTimer) clearInterval(this.syncTimer);
        await SessionGuard.releaseSession();
        window.location.href = "index.html";
      };
    }

    window.addEventListener("beforeunload", () => {
      SessionGuard.stopHeartbeat();
    });

    if (typeof startClock === "function") startClock();

    this.renderTabs();
    this.render();
    await this.syncNow(true);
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

    if (!AppState.selectedSubject && subjects.length) AppState.selectedSubject = subjects[0].key;
    if (!AppState.selectedRollNo && students.length) AppState.selectedRollNo = extractRollId(students[0]);
    if ((!AppState.selectedWeek || !slots.includes(AppState.selectedWeek)) && slots.length) {
      AppState.selectedWeek = slots.at(-1);
    }
    if ((!this.fromSlot || !slots.includes(this.fromSlot)) && slots.length) this.fromSlot = slots[0];
    if ((!this.toSlot || !slots.includes(this.toSlot)) && slots.length) this.toSlot = slots.at(-1);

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
        <div class="field">
          <label for="hodFromWeek">From Week</label>
          <select id="hodFromWeek">
            ${slots.map(sl => `<option value="${sl}" ${sl === this.fromSlot ? "selected" : ""}>${this.formatSlotLabel(sl)}</option>`).join("")}
          </select>
        </div>
        <div class="field">
          <label for="hodToWeek">To Week</label>
          <select id="hodToWeek">
            ${slots.map(sl => `<option value="${sl}" ${sl === this.toSlot ? "selected" : ""}>${this.formatSlotLabel(sl)}</option>`).join("")}
          </select>
        </div>
      `;
    }

    if (AppState.activeTab === "hod_week") {
      return `
        <div class="field">
          <label for="hodWeekSelect">Month Week (W1 - W5)</label>
          <select id="hodWeekSelect">
            ${slots.map(sl => `<option value="${sl}" ${sl === this.selectedWeek ? "selected" : ""}>${this.formatSlotLabel(sl)}</option>`).join("")}
          </select>
        </div>
        <div class="field">
          <label for="hodWeekSearch">Roll No / Name</label>
          <input id="hodWeekSearch" type="search" placeholder="Search roll no or name..." value="${AppState.searchQuery || ""}" />
        </div>
      `;
    }

    if (AppState.activeTab === "hod_status") {
      return `
        <div class="field">
          <label for="hodStatusWeek">Month Week (W1 - W5)</label>
          <select id="hodStatusWeek">
            ${slots.map(sl => `<option value="${sl}" ${sl === this.selectedWeek ? "selected" : ""}>${this.formatSlotLabel(sl)}</option>`).join("")}
          </select>
        </div>
      `;
    }

    return `
      <div class="field">
        <label for="hodCumFrom">From Week</label>
        <select id="hodCumFrom">
          ${slots.map(sl => `<option value="${sl}" ${sl === this.fromSlot ? "selected" : ""}>${this.formatSlotLabel(sl)}</option>`).join("")}
        </select>
      </div>
      <div class="field">
        <label for="hodCumTo">To Week</label>
        <select id="hodCumTo">
          ${slots.map(sl => `<option value="${sl}" ${sl === this.toSlot ? "selected" : ""}>${this.formatSlotLabel(sl)}</option>`).join("")}
        </select>
      </div>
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

    const fromWk = document.getElementById("hodFromWeek") || document.getElementById("hodCumFrom");
    if (fromWk) {
      fromWk.onchange = (e) => {
        this.fromSlot = e.target.value;
        this.render();
      };
    }

    const toWk = document.getElementById("hodToWeek") || document.getElementById("hodCumTo");
    if (toWk) {
      toWk.onchange = (e) => {
        this.toSlot = e.target.value;
        this.render();
      };
    }

    const wkSel = document.getElementById("hodWeekSelect");
    if (wkSel) {
      wkSel.onchange = (e) => {
        AppState.selectedWeek = e.target.value;
        this.render();
      };
    }

    const wkSearch = document.getElementById("hodWeekSearch");
    if (wkSearch) {
      wkSearch.oninput = (e) => {
        AppState.searchQuery = e.target.value.toLowerCase();
        document.getElementById("hodTableArea").innerHTML = this.buildTableHtml(slots);
      };
    }

    const statusWk = document.getElementById("hodStatusWeek");
    if (statusWk) {
      statusWk.onchange = (e) => {
        AppState.selectedWeek = e.target.value;
        this.render();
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
          <tbody>${rowsHtml || `<tr><td colspan="${subjects.length + 6}">No records in selected weeks</td></tr>`}</tbody>
        </table>
      `;
    }

    if (AppState.activeTab === "hod_week") {
      const activeSlot = AppState.selectedWeek || slots[0];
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
          <tbody>${rowsHtml || `<tr><td colspan="${subjects.length + 6}">No records for ${this.formatSlotLabel(activeSlot)}</td></tr>`}</tbody>
        </table>
      `;
    }

    if (AppState.activeTab === "hod_status") {
      const activeSlot = AppState.selectedWeek || slots[0];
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
            <td>${this.formatSlotLabel(activeSlot)}</td>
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
              <th>Month Week</th>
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