// ES2026 Faculty & HOD Exam Hub - Shared Core, Single-Session Gate, Schedule Guard & Live Sheet Sync
const APPS_SCRIPT_URL = "https://script.google.com/macros/s/AKfycbxnyViDGD1pu2hi362tN6tZD64eBffxqXyrAnuUPhr-IY6bZ_tqptYew8qFdbZhoZYOjw/exec";

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const SESSION_LEASE_MS = 25 * 1000;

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

// Named function declarations for shared normalization and formatting utilities
function normalizeKey(str) {
  let s = String(str ?? "").trim().toLowerCase();
  s = s.replace(/^sub\d+[_\-\s]*/i, "");
  s = s.replace(/[^a-z0-9]/g, "");
  if (s === "socal" || s === "socialstudies") return "social";
  if (s === "maths" || s === "math" || s === "mathematics") return "maths";
  return s;
}

function formatWatermarkTimestamp(date = new Date()) {
  const d = date.getDate();
  const m = date.getMonth() + 1;
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${d}-${m} ${hh}:${mm}`;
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

function isSundayDate(dateInput = new Date()) {
  const dt = typeof dateInput === "string" ? parseYmdDate(dateInput) : dateInput;
  return dt ? dt.getDay() === 0 : false;
}

function getMondayOfWeek(dateInput = new Date()) {
  const dt = typeof dateInput === "string" ? (parseYmdDate(dateInput) ?? new Date()) : new Date(dateInput.getTime());
  const day = dt.getDay();
  // Sunday (0) belongs to the just-ended Mon-Sat week for historical comparison, while active working week is Mon-Sat
  const diffToMonday = day === 0 ? -6 : 1 - day;
  return new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + diffToMonday, 0, 0, 0, 0);
}

function getSaturdayEndOfWeek(dateInput = new Date()) {
  const monday = getMondayOfWeek(dateInput);
  return new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 5, 23, 59, 59, 999);
}

function isDateInCurrentWeek(dateStr, referenceDate = new Date()) {
  const dt = parseYmdDate(dateStr);
  if (!dt) return false;
  if (isSundayDate(dt)) return false;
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
  if (dt > weekEnd || dt > todayStart && dt > todayEnd) {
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

function isEditableBeforeSaturdayMidnight(examDateStr) {
  const check = canEditWeekForAllUsers("CURRENT", [{ weekNo: "CURRENT", date: examDateStr }]);
  return check.allowed;
}

// Single-user session lock coordinator via BroadcastChannel + server lease + in-memory guard (no localStorage for drafts)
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

  async acquireSession(userId, role = "FACULTY") {
    const cleanUid = String(userId ?? "").trim();
    const cleanRole = String(role ?? "FACULTY").trim().toUpperCase();
    const token = this.createToken(cleanUid);
    this.activeUserId = cleanUid;
    this.activeRole = cleanRole;
    this.sessionToken = token;
    AppState.sessionToken = token;

    if (this.channel) {
      this.channel.postMessage({
        type: "SESSION_CLAIM",
        userId: cleanUid,
        role: cleanRole,
        token,
        ts: Date.now()
      });

      this.channel.onmessage = (event) => {
        const msg = event?.data;
        if (!msg || typeof msg !== "object") return;
        if (msg.type === "SESSION_CLAIM" && msg.token !== this.sessionToken) {
          const sameUser = String(msg.userId ?? "").trim().toLowerCase() === this.activeUserId.toLowerCase();
          const bothHod = this.activeRole === "HOD" && String(msg.role ?? "").toUpperCase() === "HOD";
          if (sameUser || bothHod) {
            this.triggerConflict("Session transferred to another active tab/window. Multiple simultaneous logins are not allowed.");
          }
        }
      };
    }

    try {
      const url = `${APPS_SCRIPT_URL}?action=acquireSession&userId=${encodeURIComponent(cleanUid)}&role=${encodeURIComponent(cleanRole)}&sessionToken=${encodeURIComponent(token)}&leaseMs=${SESSION_LEASE_MS}&t=${Date.now()}`;
      const resp = await fetch(url, { cache: "no-store" });
      const data = await resp.json();
      if (data && data.status === "conflict") {
        return { allowed: false, message: data.message || "This account is already logged in on another device or session." };
      }
    } catch (_) {
      // Fallback to BroadcastChannel + heartbeat lease when offline or endpoint lacks session lock
    }

    this.startHeartbeat();
    return { allowed: true, token };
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

async function syncFromGoogleSheet() {
  const resp = await fetch(`${APPS_SCRIPT_URL}?action=getAll&t=${Date.now()}`, { cache: "no-store" });
  const data = await resp.json();
  if (data.status === "success") {
    if (Array.isArray(data.subjects) && data.subjects.length) SUBJECTS = data.subjects;
    if (Array.isArray(data.students) && data.students.length) STUDENTS = data.students;
    if (Array.isArray(data.marks)) MARKS_DB = data.marks;
  }
  return data;
}

function startClock() {
  const el = document.getElementById("liveClockWatermark");
  if (!el) return;
  const tick = () => { el.textContent = `WM: ${formatWatermarkTimestamp()}`; };
  tick();
  setInterval(tick, 30000);
}

const ExamHub = {
  initLoginPage() {
    startClock();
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
      const uid = document.getElementById("userIdInput").value.trim();
      const pwd = document.getElementById("passwordInput").value;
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
          throw new Error(data.message || "Invalid UserID, password, or inactive account.");
        }

        const role = String(data.user.role || "FACULTY").trim().toUpperCase();
        const sessionCheck = await SessionGuard.acquireSession(data.user.userId || uid, role);
        if (!sessionCheck.allowed) {
          throw new Error(sessionCheck.message || "Single-session rule active: user is already logged in elsewhere.");
        }

        LIVE_USER = data.user;
        SUBJECTS = Array.isArray(data.subjects) ? data.subjects : [];
        STUDENTS = Array.isArray(data.students) ? data.students : [];
        MARKS_DB = Array.isArray(data.marks) ? data.marks : [];

        const targetPage = role === "HOD" ? "hod.html" : "faculty.html";
        const qs = new URLSearchParams({
          uid: data.user.userId || uid,
          role,
          subKey: data.user.subjectKey || "",
          subName: data.user.subjectName || "",
          name: data.user.name || "",
          sid: sessionCheck.token || ""
        }).toString();

        window.location.href = `${targetPage}?${qs}`;
      } catch (err) {
        const msg = err.message || "Login failed.";
        showLoginNotice(msg);
        alert(msg);
        btn.disabled = false;
        btn.textContent = "Sign In";
      }
    });
  }
};
