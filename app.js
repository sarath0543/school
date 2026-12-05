// ES2026 Faculty & HOD Exam Hub - Shared Core, Clean URL Auth Gate, Single-Session Guard, Schedule Guard & Live Sheet Sync

/* ----------------------------------------------------------------------------
 * 1. GLOBAL CONFIGURATION CONSTANTS & SHARED STATE
 * ---------------------------------------------------------------------------- */
const APPS_SCRIPT_URL = "https://script.google.com/macros/s/AKfycbxnyViDGD1pu2hi362tN6tZD64eBffxqXyrAnuUPhr-IY6bZ_tqptYew8qFdbZhoZYOjw/exec";

const SCHOOL_DAY_CACHE_MS = 10 * 60 * 60 * 1000; // 10 hours
const SCHOOL_DATA_CACHE_KEY = "__EXAMHUB_10H_DATA_CACHE__";
const SCHOOL_AUTH_CACHE_KEY = "__EXAMHUB_10H_AUTH_CACHE__";

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const SESSION_LEASE_MS = 25 * 1000;
const AUTH_WINDOW_PREFIX = "__EXAMHUB_AUTH_V1__:";

const SHORT_MONTH_NAMES = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"
];

let SUBJECTS = [];
let STUDENTS = [];
let MARKS_DB = [];
let LIVE_USER = null;

const AppState = {
  user: null,
  activeTab: "matrix",
  searchQuery: "",
  selectedSubject: "",
  selectedRollNo: "",
  selectedWeek: "",
  selectedDate: "",
  inlineOpen: false,
  inlineMode: "create",
  sessionToken: ""
};

/* ----------------------------------------------------------------------------
 * 2. 10-HOUR CACHE, SAME-TAB AUTH ENVELOPE & SIMULTANEOUS SHEET SYNC
 * ---------------------------------------------------------------------------- */
function readSchoolCache(key) {
  const now = Date.now();
  try {
    const raw = sessionStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Number(parsed.expiresAt || 0) > now) {
        return parsed.payload;
      }
      sessionStorage.removeItem(key);
    }
  } catch (_) {}

  try {
    const winRaw = String(window.name || "");
    const marker = `${key}=`;
    const idx = winRaw.indexOf(marker);
    if (idx !== -1) {
      const jsonPart = winRaw.slice(idx + marker.length).split("||")[0];
      const parsed = JSON.parse(jsonPart);
      if (parsed && Number(parsed.expiresAt || 0) > now) {
        return parsed.payload;
      }
    }
  } catch (_) {}

  return null;
}

function writeSchoolCache(key, payload) {
  const expiresAt = Date.now() + SCHOOL_DAY_CACHE_MS;
  const wrapped = JSON.stringify({ savedAt: Date.now(), expiresAt, payload });

  try {
    sessionStorage.setItem(key, wrapped);
  } catch (_) {}

  try {
    const marker = `${key}=`;
    const parts = String(window.name || "")
      .split("||")
      .filter(p => p && !p.startsWith(marker) && !p.startsWith(AUTH_WINDOW_PREFIX));
    parts.push(`${marker}${wrapped}`);
    window.name = parts.join("||");
  } catch (_) {}
}

function clearSchoolCache(key) {
  try {
    sessionStorage.removeItem(key);
  } catch (_) {}

  try {
    const marker = `${key}=`;
    const parts = String(window.name || "")
      .split("||")
      .filter(p => p && !p.startsWith(marker));
    window.name = parts.join("||");
  } catch (_) {}
}

function cacheSchoolSheetSnapshot() {
  if (Array.isArray(SUBJECTS) || Array.isArray(STUDENTS) || Array.isArray(MARKS_DB)) {
    writeSchoolCache(SCHOOL_DATA_CACHE_KEY, {
      subjects: Array.isArray(SUBJECTS) ? SUBJECTS : [],
      students: Array.isArray(STUDENTS) ? STUDENTS : [],
      marks: Array.isArray(MARKS_DB) ? MARKS_DB : []
    });
  }
}

function hydrateSchoolSheetFromCache() {
  const cached = readSchoolCache(SCHOOL_DATA_CACHE_KEY);
  if (!cached) return false;
  if (Array.isArray(cached.subjects) && cached.subjects.length) SUBJECTS = cached.subjects;
  if (Array.isArray(cached.students) && cached.students.length) STUDENTS = cached.students;
  if (Array.isArray(cached.marks)) MARKS_DB = cached.marks;
  return true;
}

function storeSameTabAuthEnvelope(userObj, token = "") {
  const safeToken = String(token || "");
  const envelope = {
    role: String(userObj?.role || "").trim().toUpperCase(),
    userId: String(userObj?.userId || "").trim(),
    name: String(userObj?.name || "").trim(),
    subjectKey: String(userObj?.subjectKey || "").trim(),
    subjectName: String(userObj?.subjectName || "").trim(),
    user: userObj || null,
    token: safeToken,
    issuedAt: Date.now()
  };

  writeSchoolCache(SCHOOL_AUTH_CACHE_KEY, envelope);

  try {
    sessionStorage.setItem("EXAMHUB_AUTH_ENVELOPE", JSON.stringify(envelope));
  } catch (_) {}

  try {
    const legacyPayload = {
      user: userObj,
      token: safeToken,
      issuedAt: Date.now()
    };
    window.name = AUTH_WINDOW_PREFIX + JSON.stringify(legacyPayload);
  } catch (_) {}
}

function consumeSameTabAuthEnvelope(expectedRole) {
  stripUrlParams();
  const targetRole = String(expectedRole || "").trim().toUpperCase();

  let env = readSchoolCache(SCHOOL_AUTH_CACHE_KEY);

  if (!env) {
    try {
      const rawSession = sessionStorage.getItem("EXAMHUB_AUTH_ENVELOPE") || "";
      if (rawSession) {
        const parsedSession = JSON.parse(rawSession);
        if (parsedSession && (parsedSession.userId || parsedSession.user?.userId)) {
          env = {
            role: String(parsedSession.role || parsedSession.user?.role || "").trim().toUpperCase(),
            userId: String(parsedSession.userId || parsedSession.user?.userId || "").trim(),
            name: String(parsedSession.name || parsedSession.user?.name || "").trim(),
            subjectKey: String(parsedSession.subjectKey || parsedSession.user?.subjectKey || "").trim(),
            subjectName: String(parsedSession.subjectName || parsedSession.user?.subjectName || "").trim(),
            user: parsedSession.user || {
              userId: parsedSession.userId,
              name: parsedSession.name,
              role: parsedSession.role,
              subjectKey: parsedSession.subjectKey,
              subjectName: parsedSession.subjectName
            },
            token: String(parsedSession.token || ""),
            issuedAt: Number(parsedSession.issuedAt || 0)
          };
        }
      }
    } catch (_) {}
  }

  if (!env) {
    const rawName = String(window.name || "");
    const prefixIdx = rawName.indexOf(AUTH_WINDOW_PREFIX);
    if (prefixIdx !== -1) {
      try {
        const jsonSlice = rawName.slice(prefixIdx + AUTH_WINDOW_PREFIX.length).split("||")[0];
        const parsedName = JSON.parse(jsonSlice);
        if (parsedName && parsedName.user && parsedName.user.userId) {
          env = {
            role: String(parsedName.user.role || "").trim().toUpperCase(),
            userId: String(parsedName.user.userId || "").trim(),
            name: String(parsedName.user.name || "").trim(),
            subjectKey: String(parsedName.user.subjectKey || "").trim(),
            subjectName: String(parsedName.user.subjectName || "").trim(),
            user: parsedName.user,
            token: String(parsedName.token || ""),
            issuedAt: Number(parsedName.issuedAt || Date.now())
          };
        }
      } catch (_) {}
    }
  }

  if (!env || !env.userId) return null;
  if (Date.now() - Number(env.issuedAt || 0) > SCHOOL_DAY_CACHE_MS) return null;
  if (targetRole && env.role && env.role !== targetRole) return null;
  return env;
}

async function syncFromGoogleSheet() {
  hydrateSchoolSheetFromCache();
  const resp = await fetch(`${APPS_SCRIPT_URL}?action=getAll&t=${Date.now()}`, { cache: "no-store" });
  const data = await resp.json();
  if (data.status === "success") {
    if (Array.isArray(data.subjects) && data.subjects.length) SUBJECTS = data.subjects;
    if (Array.isArray(data.students) && data.students.length) STUDENTS = data.students;
    if (Array.isArray(data.marks)) MARKS_DB = data.marks;
    cacheSchoolSheetSnapshot();
  }
  return data;
}

/* ----------------------------------------------------------------------------
 * 3. URL CLEANUP & SECURITY / PRIVACY GUARDS
 * ---------------------------------------------------------------------------- */
function stripUrlParams() {
  if (window.location.search || window.location.hash) {
    window.history.replaceState({}, document.title, window.location.pathname);
  }
}

function installSecurityGuards() {
  if (window.__examHubSecurityInstalled) return;
  window.__examHubSecurityInstalled = true;

  document.addEventListener("contextmenu", (e) => {
    e.preventDefault();
  });

  document.addEventListener("dragstart", (e) => {
    e.preventDefault();
  });

  document.addEventListener("copy", (e) => {
    const tag = String(e.target?.tagName || "").toUpperCase();
    if (tag !== "INPUT" && tag !== "TEXTAREA") {
      e.preventDefault();
    }
  });

  document.addEventListener("keydown", (e) => {
    const key = String(e.key || "").toLowerCase();
    const ctrlOrMeta = e.ctrlKey || e.metaKey;
    const isBlockedShortcut =
      key === "f12" ||
      key === "printscreen" ||
      (ctrlOrMeta && e.shiftKey && ["i", "j", "c", "s"].includes(key)) ||
      (ctrlOrMeta && ["u", "s", "p"].includes(key));

    if (isBlockedShortcut) {
      e.preventDefault();
      document.body.classList.add("privacy-shield");
      setTimeout(() => document.body.classList.remove("privacy-shield"), 1500);
    }
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      document.body.classList.add("privacy-shield");
    } else {
      setTimeout(() => document.body.classList.remove("privacy-shield"), 160);
    }
  });

  window.addEventListener("blur", () => {
    document.body.classList.add("privacy-shield");
  });

  window.addEventListener("focus", () => {
    document.body.classList.remove("privacy-shield");
  });
}

/* ----------------------------------------------------------------------------
 * 4. KEY NORMALIZATION, DATE & SUN-SAT / MON-SAT CALENDAR HELPERS
 * ---------------------------------------------------------------------------- */
function normalizeKey(str) {
  let s = String(str ?? "").trim().toLowerCase();
  s = s.replace(/^sub\d+[_\-\s]*/i, "");
  s = s.replace(/[^a-z0-9]/g, "");
  if (s === "socal" || s === "socialstudies") return "social";
  if (s === "maths" || s === "math" || s === "mathematics") return "maths";
  return s;
}

function parseYmdDate(dateStr) {
  const raw = String(dateStr ?? "").trim();
  const match = raw.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return dt;
}

function formatYmd(dateObj = new Date()) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, "0");
  const d = String(dateObj.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function getTodayDateOnly() {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function getTodayIsoDate() {
  return formatYmd(getTodayDateOnly());
}

function resolveSunSatWeekFromDate(dateInput, allowFuture = false) {
  const dt = dateInput instanceof Date
    ? (isNaN(dateInput.getTime()) ? null : new Date(dateInput.getFullYear(), dateInput.getMonth(), dateInput.getDate()))
    : parseYmdDate(dateInput);
  const today = getTodayDateOnly();

  if (!dt) {
    return { ok: false, blockedFuture: false, reason: "Select a valid calendar date." };
  }

  if (!allowFuture && dt > today) {
    return { ok: false, blockedFuture: true, reason: "Future dates are not allowed." };
  }

  const year = dt.getFullYear();
  const monthIndex = dt.getMonth();
  const monthShort = SHORT_MONTH_NAMES[monthIndex];

  const weekStart = new Date(year, monthIndex, dt.getDate() - dt.getDay());
  const weekEnd = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + 6);

  const sundaysInMonth = [];
  const lastDayOfMonth = new Date(year, monthIndex + 1, 0).getDate();
  for (let d = 1; d <= lastDayOfMonth; d++) {
    const candidate = new Date(year, monthIndex, d);
    if (candidate.getDay() === 0) {
      sundaysInMonth.push(candidate);
    }
  }

  let weekNumber = 1;
  if (weekStart.getFullYear() === year && weekStart.getMonth() === monthIndex) {
    const sundayIdx = sundaysInMonth.findIndex(
      s => s.getFullYear() === weekStart.getFullYear() &&
           s.getMonth() === weekStart.getMonth() &&
           s.getDate() === weekStart.getDate()
    );
    const monthStartsOnSunday = new Date(year, monthIndex, 1).getDay() === 0;
    weekNumber = monthStartsOnSunday ? (sundayIdx + 1) : (sundayIdx + 2);
  }

  const isoDate = formatYmd(dt);
  const weekKey = `W${weekNumber}`;
  const slotKey = `${year}-${String(monthIndex + 1).padStart(2, "0")}|${weekKey}`;
  const label = `${monthShort} Week ${weekNumber}`;
  const fmtShort = (dObj) => `${SHORT_MONTH_NAMES[dObj.getMonth()]} ${dObj.getDate()}`;
  const spanLabel = `${fmtShort(weekStart)} (Sun) – ${fmtShort(weekEnd)} (Sat)`;

  return {
    ok: true,
    blockedFuture: false,
    reason: "",
    isoDate,
    year,
    monthIndex,
    monthShort,
    weekNumber,
    weekKey,
    slotKey,
    label,
    spanLabel,
    weekStart,
    weekEnd
  };
}

function renderDynamicCalendarPicker({
  inputId,
  badgeId,
  labelText = "Calendar Date (Sun–Sat)",
  initialDate = ""
}) {
  const maxYmd = typeof getTodayIsoDate === "function" ? getTodayIsoDate() : formatYmd(new Date());
  const safeInitial = initialDate && initialDate <= maxYmd ? initialDate : maxYmd;
  const info = typeof resolveSunSatWeekFromDate === "function"
    ? resolveSunSatWeekFromDate(safeInitial, false)
    : { ok: true, isoDate: safeInitial, label: "", spanLabel: "", slotKey: "" };

  return `
    <div class="field">
      <label for="${inputId}">${labelText}</label>
      <input
        id="${inputId}"
        type="date"
        max="${maxYmd}"
        value="${safeInitial}"
      />
      <span
        id="${badgeId}"
        data-week-label="${info?.label || ""}"
        data-week-span="${info?.spanLabel || ""}"
        data-slot-key="${info?.slotKey || ""}"
        style="display:none;"
        aria-hidden="true"
      >${info?.label ? `${info.label} · ${info.spanLabel}` : ""}</span>
    </div>
  `;
}

function bindDynamicCalendarPicker({
  inputId,
  badgeId,
  fallbackDate = "",
  onDateChange = null
}) {
  const inputEl = document.getElementById(inputId);
  if (!inputEl) return;

  const badgeEl = badgeId ? document.getElementById(badgeId) : null;
  const maxYmd = typeof getTodayIsoDate === "function" ? getTodayIsoDate() : formatYmd(new Date());

  const applyDate = (rawVal, shouldNotify) => {
    let ymd = String(rawVal || fallbackDate || maxYmd).trim();
    if (!ymd) ymd = maxYmd;
    if (ymd > maxYmd) {
      ymd = maxYmd;
      inputEl.value = ymd;
    }

    const info = typeof resolveSunSatWeekFromDate === "function"
      ? resolveSunSatWeekFromDate(ymd, false)
      : { ok: true, isoDate: ymd, label: "", spanLabel: "", slotKey: "" };

    if (badgeEl && info && info.ok) {
      badgeEl.textContent = info.label ? `${info.label} · ${info.spanLabel}` : "";
      badgeEl.dataset.weekLabel = info.label || "";
      badgeEl.dataset.weekSpan = info.spanLabel || "";
      badgeEl.dataset.slotKey = info.slotKey || "";
    }

    if (shouldNotify && typeof onDateChange === "function") {
      onDateChange(info);
    }
  };

  inputEl.addEventListener("change", (e) => applyDate(e.target.value, true));
  inputEl.addEventListener("input", (e) => applyDate(e.target.value, false));

  applyDate(inputEl.value || fallbackDate || maxYmd, false);
}

const getSelectedWeekNumberLabel = (slotOrDate, fallbackDate = "") => {
  const info = typeof HodView !== "undefined" && typeof HodView.resolveDateSelection === "function"
    ? HodView.resolveDateSelection(fallbackDate || slotOrDate, slotOrDate)
    : null;
  const slotKey = info?.slotKey || String(slotOrDate || "");
  const wkPart = slotKey.split("|")[1] || "";
  const wkNum = Number(String(wkPart).replace(/\D/g, "")) || 0;
  return wkNum > 0 ? `Week ${wkNum}` : "";
};

function isSundayDate(dateInput = new Date()) {
  const dt = typeof dateInput === "string" ? parseYmdDate(dateInput) : dateInput;
  return dt ? dt.getDay() === 0 : false;
}

function getMondayOfWeek(dateInput = new Date()) {
  const dt = typeof dateInput === "string" ? (parseYmdDate(dateInput) ?? new Date()) : new Date(dateInput.getTime());
  const day = dt.getDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  return new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + diffToMonday, 0, 0, 0, 0);
}

function getSaturdayEndOfWeek(dateInput = new Date()) {
  const monday = getMondayOfWeek(dateInput);
  return new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 5, 23, 59, 59, 999);
}

function isDateInCurrentWeek(dateStr, referenceDate = new Date()) {
  const dt = parseYmdDate(dateStr);
  if (!dt || isSundayDate(dt)) return false;
  const startMon = getMondayOfWeek(referenceDate);
  const endSat = getSaturdayEndOfWeek(referenceDate);
  return dt >= startMon && dt <= endSat;
}

function validateMarkEntryDate(dateStr, referenceDate = new Date()) {
  const now = referenceDate instanceof Date ? referenceDate : new Date();
  if (isSundayDate(now)) {
    return { ok: false, reason: "Sunday is a non-working day. Operations are allowed Monday to Saturday." };
  }
  const dt = parseYmdDate(dateStr);
  if (!dt) {
    return { ok: false, reason: "Select a valid exam date within the current week (Monday to Saturday)." };
  }
  if (isSundayDate(dt)) {
    return { ok: false, reason: "Sunday is not allowed. Select a date from Monday to Saturday." };
  }
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const todayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
  if (dt > todayEnd) {
    return { ok: false, reason: "Tomorrow and upcoming future dates are not allowed." };
  }
  const weekStart = getMondayOfWeek(now);
  const weekEnd = getSaturdayEndOfWeek(now);
  if (dt < weekStart) {
    return { ok: false, reason: "Previous week dates are locked. Only current week dates up to today are allowed." };
  }
  if (dt > weekEnd || (dt > todayStart && dt > todayEnd)) {
    return { ok: false, reason: "Only current week dates up to today are allowed." };
  }
  return { ok: true, reason: "" };
}

function canEditWeekForAllUsers(weekNo, marksList = MARKS_DB, referenceDate = new Date()) {
  const now = referenceDate instanceof Date ? referenceDate : new Date();
  if (isSundayDate(now)) {
    return { allowed: false, reason: "Sunday is closed for editing and all operations (Monday to Saturday only)." };
  }
  const targetWeek = String(weekNo ?? "").trim();
  if (!targetWeek) {
    return { allowed: false, reason: "No valid exam week selected." };
  }
  const weekRows = (Array.isArray(marksList) ? marksList : []).filter(r => String(r.weekNo ?? "").trim() === targetWeek);
  const datedRow = weekRows.find(r => parseYmdDate(r.date));
  if (!datedRow) {
    return { allowed: true, reason: "" };
  }
  const examDate = parseYmdDate(datedRow.date);
  if (isSundayDate(examDate)) {
    return { allowed: false, reason: "Sunday exam dates are not permitted." };
  }
  const weekStart = getMondayOfWeek(now);
  const weekEnd = getSaturdayEndOfWeek(now);
  if (examDate < weekStart) {
    return { allowed: false, reason: "Previous week marks are locked. Only current week marks can be edited until Saturday day end." };
  }
  if (examDate > weekEnd || now > weekEnd) {
    return { allowed: false, reason: "Editing window for this week has closed after Saturday day end." };
  }
  return { allowed: true, reason: "" };
}

function isEditableBeforeSaturdayMidnight(examDateStr) {
  const check = canEditWeekForAllUsers("CURRENT", [{ weekNo: "CURRENT", date: examDateStr }]);
  return check.allowed;
}

/* ----------------------------------------------------------------------------
 * 5. SUBJECT MARKS & WEEK LOOKUP HELPERS
 * ---------------------------------------------------------------------------- */
function getSubjectMarkValue(record, subjectKey) {
  if (!record || !subjectKey) return undefined;
  if (record[subjectKey] !== undefined && record[subjectKey] !== "") {
    return record[subjectKey];
  }
  const targetNorm = normalizeKey(subjectKey);
  if (!targetNorm) return undefined;
  const matchedKey = Object.keys(record).find(k => normalizeKey(k) === targetNorm);
  return matchedKey ? record[matchedKey] : undefined;
}

function getRecordedWeeks(subjectKey = "") {
  const set = new Set();
  MARKS_DB.forEach(r => {
    if (!r.weekNo) return;
    if (!subjectKey) {
      set.add(r.weekNo);
      return;
    }
    const v = getSubjectMarkValue(r, subjectKey);
    if (v !== undefined && v !== null && String(v).trim() !== "") {
      set.add(r.weekNo);
    }
  });
  return [...set].sort((a, b) => Number(String(a).replace(/\D/g, "")) - Number(String(b).replace(/\D/g, "")));
}

function getNextNewWeekForSubject(subjectKey) {
  const recorded = new Set(getRecordedWeeks(subjectKey));
  let n = 1;
  while (recorded.has("W" + n)) {
    n++;
  }
  return "W" + n;
}

/* ----------------------------------------------------------------------------
 * 6. SINGLE-SESSION GUARD
 * ---------------------------------------------------------------------------- */
const SessionGuard = {
  channel: typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("examhub_single_session_v2026") : null,
  activeUserId: "",
  activeRole: "",
  sessionToken: "",
  heartbeatTimer: null,
  onConflictCallback: null,

  createToken(userId) {
    const rand = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
    return `${String(userId ?? "user").trim()}::${rand}`;
  },

  bindConflictHandler(fn) {
    this.onConflictCallback = typeof fn === "function" ? fn : null;
  },

  triggerConflict(message = "Another session is active for this account. Only one user can sign in at a time.") {
    if (this.onConflictCallback) {
      this.onConflictCallback(message);
    }
  },

  async acquireSession(userId, role = "FACULTY", existingToken = "", registerServer = true) {
    const cleanUid = String(userId ?? "").trim();
    const cleanRole = String(role ?? "FACULTY").trim().toUpperCase();
    const token = existingToken || this.createToken(cleanUid);
    this.activeUserId = cleanUid;
    this.activeRole = cleanRole;
    this.sessionToken = token;
    AppState.sessionToken = token;

    if (this.channel) {
      this.channel.onmessage = (event) => {
        const msg = event?.data;
        if (!msg || typeof msg !== "object") return;
        if (msg.type === "SESSION_CLAIM" && msg.token && msg.token !== this.sessionToken) {
          const sameUser = String(msg.userId ?? "").trim().toLowerCase() === this.activeUserId.toLowerCase();
          const bothHod = this.activeRole === "HOD" && String(msg.role ?? "").toUpperCase() === "HOD";
          if (sameUser || bothHod) {
            this.triggerConflict("Session transferred to another active tab/window. Multiple simultaneous logins are not allowed.");
          }
        }
      };

      this.channel.postMessage({
        type: "SESSION_CLAIM",
        userId: cleanUid,
        role: cleanRole,
        token,
        ts: Date.now()
      });
    }

    if (registerServer) {
      try {
        const url = `${APPS_SCRIPT_URL}?action=acquireSession&userId=${encodeURIComponent(cleanUid)}&role=${encodeURIComponent(cleanRole)}&sessionToken=${encodeURIComponent(token)}&leaseMs=${SESSION_LEASE_MS}&t=${Date.now()}`;
        const resp = await fetch(url, { cache: "no-store" });
        const data = await resp.json();
        if (data && data.status === "conflict") {
          return { allowed: false, ok: false, message: data.message || "This account is already logged in on another device or session." };
        }
      } catch (_) {}
    }

    this.startHeartbeat();
    return { allowed: true, ok: true, token };
  },

  startHeartbeat() {
    this.stopHeartbeat();
    if (!this.activeUserId || !this.sessionToken) return;
    this.heartbeatTimer = setInterval(async () => {
      if (!this.activeUserId || !this.sessionToken) return;
      try {
        const url = `${APPS_SCRIPT_URL}?action=heartbeatSession&userId=${encodeURIComponent(this.activeUserId)}&sessionToken=${encodeURIComponent(this.sessionToken)}&leaseMs=${SESSION_LEASE_MS}&t=${Date.now()}`;
        const resp = await fetch(url, { cache: "no-store" });
        const data = await resp.json();
        if (data && data.status === "conflict") {
          this.triggerConflict(data.message || "Another active session took over this account.");
        }
      } catch (_) {}
    }, 8000);
  },

  stopHeartbeat() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  },

  async releaseSession() {
    this.stopHeartbeat();
    const uid = this.activeUserId;
    const tok = this.sessionToken;
    if (this.channel && uid && tok) {
      this.channel.postMessage({ type: "SESSION_RELEASE", userId: uid, token: tok, ts: Date.now() });
    }
    this.activeUserId = "";
    this.sessionToken = "";
    AppState.sessionToken = "";
    if (!uid || !tok) return;
    try {
      const url = `${APPS_SCRIPT_URL}?action=releaseSession&userId=${encodeURIComponent(uid)}&sessionToken=${encodeURIComponent(tok)}&t=${Date.now()}`;
      await fetch(url, { cache: "no-store" });
    } catch (_) {}
  }
};

/* ----------------------------------------------------------------------------
 * 7. CLOCK & WATERMARK UTILITIES
 * ---------------------------------------------------------------------------- */
function formatWatermarkTimestamp(dateObj = new Date()) {
  const dd = String(dateObj.getDate()).padStart(2, "0");
  const hh = String(dateObj.getHours()).padStart(2, "0");
  const mm = String(dateObj.getMinutes()).padStart(2, "0");
  const ss = String(dateObj.getSeconds()).padStart(2, "0");
  return `${dd}:${hh}:${mm}:${ss}`;
}

function startClock(elementId = "liveClock") {
  const el = document.getElementById(elementId) || document.getElementById("liveClockWatermark");
  if (!el) return;
  const tick = () => {
    el.textContent = formatWatermarkTimestamp();
  };
  tick();
  setInterval(tick, 1000);
}

/* ----------------------------------------------------------------------------
 * 8. LOGIN PAGE CONTROLLER
 * ---------------------------------------------------------------------------- */
const ExamHub = {
  initLoginPage() {
    stripUrlParams();
    installSecurityGuards();
    startClock("liveClock");

    const form = document.getElementById("loginForm");
    if (!form) return;

    const showLoginNotice = (msg) => {
      let notice = document.getElementById("loginStatusNotice");
      if (!notice) {
        notice = document.createElement("div");
        notice.id = "loginStatusNotice";
        notice.className = "inline-error-text";
        form.appendChild(notice);
      }
      notice.textContent = msg;
    };

    if (isSundayDate(new Date())) {
      showLoginNotice("Sunday is a non-working day. Operations are open Monday to Saturday.");
    }

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const uidInput = document.getElementById("userIdInput");
      const pwdInput = document.getElementById("passwordInput");
      const uid = uidInput.value.trim();
      const pwd = pwdInput.value;
      const btn = document.getElementById("loginSubmitBtn");

      if (!uid || !pwd) return;

      btn.disabled = true;
      btn.textContent = "Checking Sheet...";
      showLoginNotice("");

      try {
        const url = `${APPS_SCRIPT_URL}?action=login&userId=${encodeURIComponent(uid)}&password=${encodeURIComponent(pwd)}&t=${Date.now()}`;
        const resp = await fetch(url, { cache: "no-store" });
        const data = await resp.json();

        if (data.status !== "success" || !data.user) {
          throw new Error(data.message || "Invalid UserID, password, or inactive account. Contact developer if issue continues.");
        }

        const role = String(data.user.role || "FACULTY").trim().toUpperCase();
        const resolvedUid = String(data.user.userId || uid).trim();
        const sessionCheck = await SessionGuard.acquireSession(resolvedUid, role, "", true);
        if (!sessionCheck.allowed) {
          throw new Error(sessionCheck.message || "Single-session rule active: user is already logged in elsewhere.");
        }

        pwdInput.value = "";
        LIVE_USER = data.user;
        SUBJECTS = Array.isArray(data.subjects) ? data.subjects : [];
        STUDENTS = Array.isArray(data.students) ? data.students : [];
        MARKS_DB = Array.isArray(data.marks) ? data.marks : [];
        cacheSchoolSheetSnapshot();

        const authUser = {
          userId: resolvedUid,
          role,
          subjectKey: data.user.subjectKey || "",
          subjectName: data.user.subjectName || "",
          name: data.user.name || ""
        };
        storeSameTabAuthEnvelope(authUser, sessionCheck.token || "");

        const targetPage = role === "HOD" ? "hod.html" : "faculty.html";
        window.location.assign(targetPage);
      } catch (err) {
        const msg = err.message || "Login failed. Contact developer if issue persists.";
        showLoginNotice(msg);
        btn.disabled = false;
        btn.textContent = "Sign In";
      }
    });
  }
};