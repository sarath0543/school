const MAX_PDF_CUMULATIVE_WEEKS = 9;

const ReportLayoutHelper = {
  measureTableLayout(tableEl, fontSize = 12, padLR = 1.4) {
    if (!tableEl || !window.jspdf || !window.jspdf.jsPDF) {
      return {
        orientation: "portrait",
        pageW: 210,
        pageH: 297,
        marginX: 8,
        marginY: 8,
        colWidths: [],
        colStyles: {},
        nameColIndices: [],
        totalTableWidth: 0
      };
    }

    const { jsPDF } = window.jspdf;
    const probe = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
    const measure = (txt, bold = false) => {
      probe.setFont("times", bold ? "bold" : "normal");
      probe.setFontSize(fontSize);
      const clean = String(txt || "").trim();
      return clean ? probe.getTextWidth(clean) + padLR * 2 + 1.4 : 10;
    };

    const headRows = [...tableEl.querySelectorAll("thead tr")];
    const bodyRows = [...tableEl.querySelectorAll("tbody tr")];
    const firstHeadCells = headRows[0] ? [...headRows[0].querySelectorAll("th,td")] : [];

    let totalCols = 0;
    firstHeadCells.forEach(cell => {
      totalCols += Number(cell.getAttribute("colspan") || 1);
    });
    if (!totalCols && bodyRows[0]) {
      totalCols = bodyRows[0].querySelectorAll("td,th").length;
    }

    const colWidths = new Array(totalCols).fill(12);
    const nameColIndices = new Set();

    let leafCursor = 0;
    firstHeadCells.forEach(cell => {
      const colspan = Number(cell.getAttribute("colspan") || 1);
      const rawTxt = String(cell.innerText || "").trim();
      const dispTxt = rawTxt === "%" ? "Percentage %" : rawTxt;
      const lower = dispTxt.toLowerCase();

      if (colspan === 1) {
        if (lower === "name" || lower === "student" || lower === "student name") {
          nameColIndices.add(leafCursor);
        }
        colWidths[leafCursor] = Math.max(colWidths[leafCursor], measure(dispTxt, true));
      } else {
        const perCol = measure(dispTxt, true) / colspan;
        for (let k = 0; k < colspan; k++) {
          if (leafCursor + k < totalCols) {
            colWidths[leafCursor + k] = Math.max(colWidths[leafCursor + k], perCol);
          }
        }
      }
      leafCursor += colspan;
    });

    if (headRows[1]) {
      const subCells = [...headRows[1].querySelectorAll("th,td")];
      let subIdx = 0;
      firstHeadCells.forEach(cell => {
        const rowspan = Number(cell.getAttribute("rowspan") || 1);
        const colspan = Number(cell.getAttribute("colspan") || 1);
        if (rowspan === 1) {
          for (let k = 0; k < colspan; k++) {
            const targetCol = subIdx + k;
            const th = subCells.shift();
            if (th && targetCol < totalCols) {
              const txt = String(th.innerText || "").trim();
              colWidths[targetCol] = Math.max(colWidths[targetCol], measure(txt, true));
            }
          }
        }
        subIdx += colspan;
      });
    }

    bodyRows.forEach(tr => {
      const cells = [...tr.querySelectorAll("td,th")];
      if (cells.length === 1 && Number(cells[0].getAttribute("colspan") || 1) > 1) return;
      cells.forEach((td, idx) => {
        if (idx >= totalCols) return;
        const txt = String(td.innerText || "").trim();
        colWidths[idx] = Math.max(colWidths[idx], measure(txt, false));
      });
    });

    const totalTableWidth = Number(colWidths.reduce((a, b) => a + b, 0).toFixed(2));
    const portraitUsable = 210 - 16;
    const landscapeUsable = 297 - 16;

    const orientation = totalTableWidth <= portraitUsable ? "portrait" : "landscape";
    const pageW = orientation === "portrait" ? 210 : 297;
    const pageH = orientation === "portrait" ? 297 : 210;
    const maxUsable = orientation === "portrait" ? portraitUsable : landscapeUsable;

    let finalWidths = [...colWidths];
    if (totalTableWidth > maxUsable && totalTableWidth > 0) {
      const ratio = maxUsable / totalTableWidth;
      finalWidths = finalWidths.map(w => Number((w * ratio).toFixed(2)));
    } else {
      finalWidths = finalWidths.map(w => Number(w.toFixed(2)));
    }

    const colStyles = {};
    finalWidths.forEach((w, idx) => {
      colStyles[idx] = {
        cellWidth: w,
        halign: nameColIndices.has(idx) ? "left" : "center"
      };
    });

    const scaledTotalWidth = Number(finalWidths.reduce((a, b) => a + b, 0).toFixed(2));

    return {
      orientation,
      pageW,
      pageH,
      marginX: 8,
      marginY: 8,
      colWidths: finalWidths,
      colStyles,
      nameColIndices: [...nameColIndices],
      totalTableWidth: scaledTotalWidth
    };
  },

  normalizeTableHeadersForExport(tableEl) {
    const clone = tableEl.cloneNode(true);
    clone.querySelectorAll("th").forEach(th => {
      const txt = String(th.innerText || "").trim();
      if (txt === "%") {
        th.innerText = "Percentage %";
      }
    });
    return clone;
  }
};

const HodReports = {
  formatDDHHMM(dateObj = new Date()) {
    const dd = String(dateObj.getDate()).padStart(2, "0");
    const hh = String(dateObj.getHours()).padStart(2, "0");
    const mm = String(dateObj.getMinutes()).padStart(2, "0");
    return `${dd}:${hh}:${mm}`;
  },

  renderReportTrigger(id = "hodReportBtn") {
    return `
      <div style="position:relative;display:inline-flex;align-items:center;gap:6px;">
        <button type="button" class="btn btn-primary" id="${id}" style="display:inline-flex;align-items:center;gap:6px;">
          Reports
        </button>
        <div id="${id}Menu" style="display:none;position:absolute;right:0;top:110%;z-index:30;background:#fff;border:1px solid var(--border,#cbd5e1);border-radius:8px;padding:6px;box-shadow:0 6px 18px rgba(0,0,0,0.12);flex-direction:column;gap:4px;min-width:120px;">
          <button type="button" class="btn btn-ghost-sm" id="${id}Csv" style="display:inline-flex;align-items:center;justify-content:flex-start;width:100%;">
            CSV (.csv)
          </button>
          <button type="button" class="btn btn-ghost-sm" id="${id}Pdf" style="display:inline-flex;align-items:center;justify-content:flex-start;width:100%;">
            PDF
          </button>
        </div>
      </div>
    `;
  },

  computeTableRangeLabel(view, tableSelector = "#hodTableArea table") {
    const rFrom = view && String(view.rangeFromPct || "").trim();
    const rTo = view && String(view.rangeToPct || "").trim();
    if (rFrom !== "" || rTo !== "") {
      return `${rFrom !== "" ? rFrom : "0"}% - ${rTo !== "" ? rTo : "100"}%`;
    }

    const tableEl = document.querySelector(tableSelector);
    if (!tableEl) return "0% - 100%";

    const pcts = [];
    tableEl.querySelectorAll("tbody tr").forEach(tr => {
      const cells = tr.querySelectorAll("td");
      if (!cells.length) return;
      const lastTxt = String(cells[cells.length - 1].innerText || "").replace("%", "").trim();
      const num = Number(lastTxt);
      if (lastTxt !== "" && lastTxt !== "-" && !isNaN(num)) {
        pcts.push(num);
      }
    });

    if (!pcts.length) return "0% - 100%";
    return `${Math.min(...pcts)}% - ${Math.max(...pcts)}%`;
  },

  buildHodMeta(view, slots, tableSelector = "#hodTableArea table") {
    const activeTab = typeof AppState !== "undefined" ? AppState.activeTab : "hod_subject";
    const subs = typeof SUBJECTS !== "undefined" && Array.isArray(SUBJECTS) ? SUBJECTS : [];
    const studs = typeof STUDENTS !== "undefined" && Array.isArray(STUDENTS) ? STUDENTS : [];
    const slotList = Array.isArray(slots) && slots.length
      ? slots
      : (view && typeof view.getAvailableSlots === "function" ? view.getAvailableSlots() : []);

    const fmt = (sl) => {
      if (!sl) return "-";
      if (view && typeof view.formatSlotLabel === "function") return view.formatSlotLabel(sl);
      return String(sl);
    };

    const ddhhmm = this.formatDDHHMM(new Date());
    const rangeLabel = this.computeTableRangeLabel(view, tableSelector);
    const defaultFrom = (view && view.fromSlot) || slotList[0] || "-";
    const defaultTo = (view && view.toSlot) || slotList[slotList.length - 1] || defaultFrom;

    if (activeTab === "hod_subject") {
      const sub = subs.find(s => s.key === AppState.selectedSubject) || { short: "Subject" };
      return {
        title: `${sub.short} - Subject-Wise (${ddhhmm})`,
        fromWeek: fmt(slotList[0] || defaultFrom),
        toWeek: fmt(slotList[slotList.length - 1] || defaultTo),
        rangeLabel,
        fileBase: `${sub.short}_Subject_Wise`
      };
    }

    if (activeTab === "hod_student") {
      const st = studs.find(s => String(s.rollNo || s.RollNo || "") === String(AppState.selectedRollNo)) || studs[0] || { rollNo: "", name: "Student" };
      const stName = st.name || st.Name || "Student";
      const stRoll = st.rollNo || st.RollNo || "";
      return {
        title: `Student Wise - ${stName} (${stRoll}) (${ddhhmm})`,
        fromWeek: fmt(defaultFrom),
        toWeek: fmt(defaultTo),
        rangeLabel,
        fileBase: `Student_Wise_${stName}`
      };
    }

    if (activeTab === "hod_week") {
      const wk = AppState.selectedWeek || slotList[slotList.length - 1] || "-";
      const wkLbl = fmt(wk);
      return {
        title: `Week Wise - ${wkLbl} (${ddhhmm})`,
        fromWeek: wkLbl,
        toWeek: wkLbl,
        rangeLabel,
        fileBase: `Week_Wise_${wk}`
      };
    }

    return {
      title: `Cumulative (${ddhhmm})`,
      fromWeek: fmt(defaultFrom),
      toWeek: fmt(defaultTo),
      rangeLabel,
      fileBase: "HOD_Cumulative"
    };
  },

  attachForHodView(id = "hodReportBtn", view, slots, tableSelector = "#hodTableArea table") {
    const btn = document.getElementById(id);
    const menu = document.getElementById(`${id}Menu`);
    const csvBtn = document.getElementById(`${id}Csv`);
    const pdfBtn = document.getElementById(`${id}Pdf`);
    if (!btn || !menu) return;

    btn.onclick = (e) => {
      e.stopPropagation();
      const open = menu.style.display === "flex";
      menu.style.display = open ? "none" : "flex";
    };

    document.addEventListener("click", function closeMenu(ev) {
      if (!menu.contains(ev.target) && ev.target !== btn) {
        menu.style.display = "none";
      }
    }, { once: true });

if (csvBtn) {
      csvBtn.onclick = () => {
        menu.style.display = "none";
        const meta = this.buildHodMeta(view, slots, tableSelector);
        this.downloadCsv(tableSelector, meta);
      };
    }

    if (pdfBtn) {
      pdfBtn.onclick = () => {
        menu.style.display = "none";
        const meta = this.buildHodMeta(view, slots, tableSelector);
        this.downloadPdf(tableSelector, meta);
      };
    }
  },

  triggerBlobDownload(blob, fileName) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },

// Generates a standard RFC-4180 UTF-8 .csv file compatible with Excel and spreadsheet tools
  downloadCsv(tableSelector = "#hodTableArea table", meta = {}) {
    const rawTable = document.querySelector(tableSelector);
    if (!rawTable) return;

    const tableEl = ReportLayoutHelper.normalizeTableHeadersForExport(rawTable);
    const esc = (val) => {
      const s = String(val ?? "").replace(/\r?\n/g, " ").trim();
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };

    const lines = [
      esc(meta.title || "Report"),
      `From Week,${esc(meta.fromWeek || "-")}`,
      `To Week,${esc(meta.toWeek || "-")}`,
      `Range,${esc(meta.rangeLabel || "0% - 100%")}`,
      ""
    ];

    const headRows = [...tableEl.querySelectorAll("thead tr")];
    const bodyRows = [...tableEl.querySelectorAll("tbody tr")];

    if (headRows.length === 2) {
      const topCells = [...headRows[0].querySelectorAll("th,td")];
      const subCells = [...headRows[1].querySelectorAll("th,td")];
      const r1 = [];
      const r2 = [];
      let subIdx = 0;

      topCells.forEach(cell => {
        const colspan = Math.max(1, Number(cell.getAttribute("colspan") || 1));
        const rowspan = Math.max(1, Number(cell.getAttribute("rowspan") || 1));
        const txt = String(cell.innerText || "").trim();
        for (let k = 0; k < colspan; k++) {
          r1.push(k === 0 ? txt : "");
          if (rowspan > 1) {
            r2.push("");
          } else {
            const sub = subCells[subIdx++];
            r2.push(sub ? String(sub.innerText || "").trim() : "");
          }
        }
      });

      lines.push(r1.map(esc).join(","));
      if (r2.some(v => v !== "")) {
        lines.push(r2.map(esc).join(","));
      }
    } else {
      headRows.forEach(tr => {
        const vals = [...tr.querySelectorAll("th,td")].map(c => esc(c.innerText));
        if (vals.length) lines.push(vals.join(","));
      });
    }

    bodyRows.forEach(tr => {
      const vals = [...tr.querySelectorAll("td,th")].map(c => esc(c.innerText));
      if (vals.length) lines.push(vals.join(","));
    });

    const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
    const safeBase = (meta.fileBase || "HOD_Report").replace(/[^a-zA-Z0-9_-]+/g, "_");
    this.triggerBlobDownload(blob, `${safeBase}.csv`);
  },

  downloadPdf(tableSelector = "#hodTableArea table", meta = {}) {
    const rawTable = document.querySelector(tableSelector);
    if (!rawTable || !window.jspdf || !window.jspdf.jsPDF) return;

    const tableEl = ReportLayoutHelper.normalizeTableHeadersForExport(rawTable);
    const layout = ReportLayoutHelper.measureTableLayout(tableEl, 12, 1.4);

    const { jsPDF } = window.jspdf;
    const pageW = layout.pageW;
    const pageH = layout.pageH;
    const baseMarginY = layout.marginY;
    const maxExtraTop = pageH * 0.05; // Flexible top margin up to 5% of page height

    const renderDoc = (topMargin) => {
      const doc = new jsPDF({ orientation: layout.orientation, unit: "mm", format: "a4" });
      const centeredLeftMargin = Math.max(
        layout.marginX,
        Number(((pageW - layout.totalTableWidth) / 2).toFixed(2))
      );

      // Keep description block and table left-aligned in the same column structure
      doc.setFont("times", "bold");
      doc.setTextColor(0, 0, 0);
      doc.setFontSize(12);
      doc.text(meta.title || "Report", centeredLeftMargin, topMargin + 3, { align: "left" });

      doc.setFont("times", "normal");
      doc.setFontSize(12);
      doc.text(`From Week: ${meta.fromWeek || "-"}`, centeredLeftMargin, topMargin + 8.5, { align: "left" });
      doc.text(`To Week: ${meta.toWeek || "-"}`, centeredLeftMargin, topMargin + 14, { align: "left" });
      doc.text(`Range: ${meta.rangeLabel || "0% - 100%"}`, centeredLeftMargin, topMargin + 19.5, { align: "left" });

      doc.autoTable({
        html: tableEl,
        startY: topMargin + 24,
        showHead: "everyPage",
        tableWidth: "wrap",
        margin: {
          top: topMargin,
          right: centeredLeftMargin,
          bottom: baseMarginY,
          left: centeredLeftMargin
        },
        columnStyles: layout.colStyles,
        didParseCell: (data) => {
          const isNameCol = layout.nameColIndices.includes(data.column.index);
          if (data.section === "head") {
            const colSpan = Number(data.cell.colSpan || 1);
            data.cell.styles.halign = isNameCol && colSpan === 1 ? "left" : "center";
          } else {
            data.cell.styles.halign = isNameCol ? "left" : "center";
          }
          data.cell.styles.textColor = [0, 0, 0];
          data.cell.styles.fillColor = data.section === "head" ? [255, 255, 255] : [255, 255, 255];
        },
        styles: {
          font: "times",
          fontSize: 12,
          fontStyle: "normal",
          cellPadding: { top: 1.5, right: 1.4, bottom: 1.5, left: 1.4 },
          halign: "center",
          valign: "middle",
          overflow: "visible",
          textColor: [0, 0, 0],
          fillColor: [255, 255, 255],
          lineColor: [0, 0, 0],
          lineWidth: 0.25
        },
        headStyles: {
          font: "times",
          fontSize: 12,
          fontStyle: "bold",
          halign: "center",
          fillColor: [255, 255, 255],
          textColor: [0, 0, 0],
          lineColor: [0, 0, 0],
          lineWidth: 0.35
        },
        bodyStyles: {
          font: "times",
          fontSize: 12,
          fontStyle: "normal",
          fillColor: [255, 255, 255],
          textColor: [0, 0, 0]
        },
        alternateRowStyles: {
          font: "times",
          fontSize: 12,
          fontStyle: "normal",
          fillColor: [255, 255, 255],
          textColor: [0, 0, 0]
        }
      });

      const finalY = (doc.lastAutoTable && typeof doc.lastAutoTable.finalY === "number")
        ? doc.lastAutoTable.finalY
        : pageH;

      return { doc, finalY };
    };

    const firstPass = renderDoc(baseMarginY);
    const spaceBelowTable = Math.max(0, pageH - baseMarginY - firstPass.finalY);
    const dynamicTopMargin = Number(
      (baseMarginY + Math.min(maxExtraTop, spaceBelowTable)).toFixed(2)
    );

    const finalDoc = dynamicTopMargin > baseMarginY
      ? renderDoc(dynamicTopMargin).doc
      : firstPass.doc;

    finalDoc.save(`${(meta.fileBase || "HOD_Report").replace(/[^a-zA-Z0-9_-]+/g, "_")}.pdf`);
  }
};

const ReportModule = {
  reportType: "cumulative", // "cumulative" | "student_wise"
  reportFromDate: "",
  reportToDate: "",
  reportRangeFrom: "",
  reportRangeTo: "",
  selectedStudentRoll: "",
  dateValidationMsg: "",
  liveTodayStr: "",
  liveDateReady: false,

  monthNamesShort: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],

  getCumulativeTier(pctNum) {
    if (typeof pctNum !== "number" || isNaN(pctNum)) return null;
    if (pctNum > 75) {
      return {
        badgeBg: "#dcfce7",
        badgeColor: "#166534",
        badgeBorder: "#16a34a",
        rowBg: "#f0fdf4"
      };
    }
    if (pctNum > 60) {
      return {
        badgeBg: "#dbeafe",
        badgeColor: "#1e40af",
        badgeBorder: "#2563eb",
        rowBg: "#eff6ff"
      };
    }
    if (pctNum < 35) {
      return {
        badgeBg: "#fee2e2",
        badgeColor: "#991b1b",
        badgeBorder: "#dc2626",
        rowBg: "#fef2f2"
      };
    }
    if (pctNum < 60 && pctNum >= 40) {
      return {
        badgeBg: "#fef3c7",
        badgeColor: "#92400e",
        badgeBorder: "#d97706",
        rowBg: "#fffbeb"
      };
    }
    return null;
  },

  weekNum(weekStr) {
    return Number(String(weekStr || "").replace(/\D/g, "")) || 0;
  },

  formatWeekLabel(weekStr) {
    const num = this.weekNum(weekStr);
    return num ? `Week ${num}` : String(weekStr || "");
  },

  formatLocalYMD(dateObj = new Date()) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, "0");
    const d = String(dateObj.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  },

  formatDDHHMM(dateObj = new Date()) {
    const dd = String(dateObj.getDate()).padStart(2, "0");
    const hh = String(dateObj.getHours()).padStart(2, "0");
    const mm = String(dateObj.getMinutes()).padStart(2, "0");
    return `${dd}:${hh}:${mm}`;
  },

  extractYMDFromText(raw) {
    if (!raw || typeof raw !== "string") return "";
    const match = raw.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
    return match ? `${match[1]}-${match[2]}-${match[3]}` : "";
  },

  async fetchLiveTodayDate() {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
    const endpoints = [
      `https://timeapi.io/api/time/current/zone?timeZone=${encodeURIComponent(tz)}`,
      `https://time.now/api/timezone/${encodeURIComponent(tz)}`,
      `https://gateway.timeapi.world/timezone/${encodeURIComponent(tz)}`
    ];

    for (const url of endpoints) {
      try {
        const resp = await fetch(url, { cache: "no-store" });
        if (!resp.ok) continue;
        const data = await resp.json();
        const ymd =
          (data && data.year && data.month && data.day
            ? `${data.year}-${String(data.month).padStart(2, "0")}-${String(data.day).padStart(2, "0")}`
            : "") ||
          this.extractYMDFromText(data && (data.dateTime || data.datetime || data.currentLocalTime || ""));

        if (ymd && this.parseDateParts(ymd)) {
          this.liveTodayStr = ymd;
          this.liveDateReady = true;
          return ymd;
        }
      } catch (_) {}
    }

    const fallbackYmd = this.formatLocalYMD(new Date());
    this.liveTodayStr = fallbackYmd;
    this.liveDateReady = true;
    return fallbackYmd;
  },

  getTodayStr() {
    if (!this.liveTodayStr) {
      this.liveTodayStr = this.formatLocalYMD(new Date());
    }
    return this.liveTodayStr;
  },

  parseDateParts(dateStr) {
    if (!dateStr) return null;
    const parts = String(dateStr).trim().split("-").map(Number);
    if (parts.length !== 3 || parts.some(isNaN)) return null;
    return { year: parts[0], month: parts[1], day: parts[2] };
  },

  toDateComparable(dateStr) {
    const p = this.parseDateParts(dateStr);
    if (!p) return null;
    return new Date(p.year, p.month - 1, p.day).getTime();
  },

  isSundayDate(dateStr) {
    const p = this.parseDateParts(dateStr);
    if (!p) return false;
    return new Date(p.year, p.month - 1, p.day).getDay() === 0;
  },

  isFutureDate(dateStr) {
    const tVal = this.toDateComparable(dateStr);
    const tMax = this.toDateComparable(this.getTodayStr());
    if (tVal === null || tMax === null) return false;
    return tVal > tMax;
  },

  validateCalendarDate(dateStr) {
    if (!dateStr || String(dateStr).trim() === "") {
      return { valid: false, reason: "" };
    }
    if (this.isFutureDate(dateStr)) {
      return { valid: false, reason: "Upcoming future dates are not allowed." };
    }
    if (this.isSundayDate(dateStr)) {
      return { valid: false, reason: "Sundays are not allowed. Select a day from Monday to Saturday." };
    }
    return { valid: true, reason: "" };
  },

  clampToAllowedDate(dateStr) {
    const today = this.getTodayStr();
    const check = this.validateCalendarDate(dateStr);
    if (check.valid) return dateStr;
    if (!this.isFutureDate(dateStr) && !this.isSundayDate(dateStr)) {
      return dateStr;
    }
    return today;
  },

  getMonthWeekInfo(dateStr) {
    const p = this.parseDateParts(dateStr);
    if (!p) {
      return {
        monthName: "Month",
        weekOfMonth: 1,
        shortLabel: "Week 1",
        fullLabel: "Week 1 (-)"
      };
    }
    const weekOfMonth = Math.min(5, Math.max(1, Math.ceil(p.day / 7)));
    const monthName = this.monthNamesShort[p.month - 1] || String(p.month);
    const yy = String(p.year).slice(-2);
    const mm = String(p.month).padStart(2, "0");
    const dd = String(p.day).padStart(2, "0");
    const shortDate = `${mm}:${dd}:${yy}`;
    return {
      monthName,
      weekOfMonth,
      shortLabel: `${monthName} Week ${weekOfMonth}`,
      fullLabel: `${monthName} Week ${weekOfMonth} (${shortDate})`
    };
  },

  getAllWeeksSorted() {
    const set = new Set();
    (FacultyApp.marks || []).forEach(r => {
      if (r.weekNo && String(r.weekNo).trim()) {
        set.add(String(r.weekNo).trim());
      }
    });
    return [...set].sort((a, b) => this.weekNum(a) - this.weekNum(b));
  },

  getWeekDate(weekNo) {
    const row = (FacultyApp.marks || []).find(r => r.weekNo === weekNo && r.date);
    return row && row.date ? String(row.date).trim() : "-";
  },

  getWeeksForDateRange(fromDateStr, toDateStr) {
    const allWeeks = this.getAllWeeksSorted();
    if (!allWeeks.length) return [];

    const tFrom = this.toDateComparable(fromDateStr);
    const tTo = this.toDateComparable(toDateStr);

    if (tFrom === null && tTo === null) return allWeeks;

    const low = tFrom !== null && tTo !== null ? Math.min(tFrom, tTo) : (tFrom ?? tTo);
    const high = tFrom !== null && tTo !== null ? Math.max(tFrom, tTo) : (tFrom ?? tTo);

    return allWeeks.filter(wk => {
      const dtStr = this.getWeekDate(wk);
      const tWk = this.toDateComparable(dtStr);
      if (tWk === null) return true;
      return tWk >= low && tWk <= high;
    });
  },

  getSelectedStudentObj() {
    const students = FacultyApp.students || [];
    if (!students.length) return { rollNo: "-", name: "-" };
    const found = students.find(s => String(s.rollNo) === String(this.selectedStudentRoll));
    return found || students[0];
  },

  getIndividualSubjectExamMax(record, subKey) {
    if (!record) return 0;
    const tok = FacultyApp.normalizeSubjectToken(subKey);
    if (record.subjectMaxMarks && record.subjectMaxMarks[tok] !== undefined) {
      const m = Number(record.subjectMaxMarks[tok]);
      if (!isNaN(m) && m >= 10 && m <= 100) return m;
    }
    const rowMax = Number(record.maxMarks);
    return !isNaN(rowMax) && rowMax >= 10 && rowMax <= 100 ? rowMax : 0;
  },

  getSubjectRangeMaxMap(rangeWeeks) {
    const orderedSubs = FacultyApp.getOrderedSubjects();
    const maxMap = {};

    orderedSubs.forEach(sub => {
      let subTotalMax = 0;

      rangeWeeks.forEach(wk => {
        const wkRows = (FacultyApp.marks || []).filter(r => r.weekNo === wk);
        const conductedRow = wkRows.find(r => {
          const v = FacultyApp.getMarkValue(r, sub.key);
          return v !== undefined && v !== null && String(v).trim() !== "";
        });

        if (conductedRow) {
          const subExamMax = this.getIndividualSubjectExamMax(conductedRow, sub.key);
          if (subExamMax > 0) {
            subTotalMax += subExamMax;
          }
        }
      });

      maxMap[sub.key] = subTotalMax;
    });

    return maxMap;
  },

  // Absent ("AB") = 0 marks
  computeStudentRangeStats(student, rangeWeeks, subjectMaxMap = null) {
    const orderedSubs = FacultyApp.getOrderedSubjects();
    const maxMap = subjectMaxMap || this.getSubjectRangeMaxMap(rangeWeeks);

    let overallMax = 0;
    let overallObtained = 0;
    let hasAny = false;

    const subjectStats = orderedSubs.map(sub => {
      const subMax = Number(maxMap[sub.key] || 0);
      let subObt = 0;
      let subHasAny = false;

      rangeWeeks.forEach(wk => {
        const wkRows = (FacultyApp.marks || []).filter(r => r.weekNo === wk);
        const rec = wkRows.find(r => String(r.rollNo) === String(student.rollNo));
        const val = FacultyApp.getMarkValue(rec, sub.key);
        const upper = String(val || "").trim().toUpperCase();

        if (upper === "AB") {
          subObt += 0;
          subHasAny = true;
          hasAny = true;
        } else if (typeof val === "number" && !isNaN(val)) {
          subObt += val;
          subHasAny = true;
          hasAny = true;
        } else if (val !== undefined && val !== null && String(val).trim() !== "" && !isNaN(Number(val))) {
          subObt += Number(val);
          subHasAny = true;
          hasAny = true;
        }
      });

      if (subMax > 0) {
        overallMax += subMax;
      }
      if (subHasAny) {
        overallObtained += subObt;
      }

      return {
        key: sub.key,
        name: sub.name,
        max: subMax > 0 ? subMax : "-",
        obt: subHasAny ? subObt : "-"
      };
    });

    const pctNum = hasAny && overallMax > 0 ? Number(((overallObtained / overallMax) * 100).toFixed(1)) : 0;

    return {
      rollNo: student.rollNo,
      name: student.name,
      subjectStats,
      hasAny,
      totalMax: hasAny && overallMax > 0 ? overallMax : "-",
      totalObtained: hasAny ? overallObtained : "-",
      pctNum,
      pctText: hasAny && overallMax > 0 ? `${pctNum.toFixed(1)}%` : "-"
    };
  },

  getDynamicMinMaxPercent(rangeWeeks) {
    const students = FacultyApp.students || [];
    const subjectMaxMap = this.getSubjectRangeMaxMap(rangeWeeks);
    const pcts = [];

    students.forEach(st => {
      const stats = this.computeStudentRangeStats(st, rangeWeeks, subjectMaxMap);
      if (stats.hasAny && typeof stats.totalMax === "number") {
        pcts.push(stats.pctNum);
      }
    });

    if (!pcts.length) return { min: 0, max: 100 };
    return {
      min: Math.min(...pcts),
      max: Math.max(...pcts)
    };
  },

  getSimpleReportDescription(rangeWeeks) {
    const isStudentWise = this.reportType === "student_wise";
    const allWeeks = this.getAllWeeksSorted();
    const today = this.getTodayStr();
    const ddhhmm = this.formatDDHHMM(new Date());

    const firstDate = this.getWeekDate(allWeeks[0]) !== "-"
      ? this.clampToAllowedDate(this.getWeekDate(allWeeks[0]))
      : today;
    const lastDate = this.getWeekDate(allWeeks[allWeeks.length - 1]) !== "-"
      ? this.clampToAllowedDate(this.getWeekDate(allWeeks[allWeeks.length - 1]))
      : firstDate;

    const fromDate = isStudentWise ? firstDate : (this.reportFromDate || firstDate);
    const toDate = isStudentWise ? lastDate : (this.reportToDate || lastDate);

    const fromInfo = this.getMonthWeekInfo(fromDate);
    const toInfo = this.getMonthWeekInfo(toDate);

    const bounds = this.getDynamicMinMaxPercent(rangeWeeks);
    const hasRangeFilter = !isStudentWise &&
      (String(this.reportRangeFrom || "").trim() !== "" || String(this.reportRangeTo || "").trim() !== "");

    const minVal = (!isStudentWise && String(this.reportRangeFrom || "").trim() !== "")
      ? this.reportRangeFrom
      : bounds.min;
    const maxVal = (!isStudentWise && String(this.reportRangeTo || "").trim() !== "")
      ? this.reportRangeTo
      : bounds.max;

    const rangeText = hasRangeFilter
      ? `${minVal}% - ${maxVal}%`
      : `${bounds.min}% - ${bounds.max}%`;

    const selectedStudent = this.getSelectedStudentObj();
    const title = isStudentWise
      ? `Student Wise (${selectedStudent.name || "Student"}) (${ddhhmm})`
      : `Cumulative (${ddhhmm})`;

    return {
      title,
      reportLabel: isStudentWise ? "Student Wise" : "Cumulative",
      ddhhmm,
      fromWeakLabel: fromInfo.fullLabel,
      toWeakLabel: toInfo.fullLabel,
      fromShortWeek: fromInfo.shortLabel,
      toShortWeek: toInfo.shortLabel,
      rangeText,
      dynMin: bounds.min,
      dynMax: bounds.max
    };
  },

  updateDescriptionBox(rangeWeeks) {
    const box = document.getElementById("reportDescriptionBox");
    if (!box) return;
    const desc = this.getSimpleReportDescription(rangeWeeks);
    box.innerHTML = `
      <div style="text-align:left;"><strong>${desc.title}</strong></div>
      <div style="text-align:left;">From Weak: ${desc.fromWeakLabel}</div>
      <div style="text-align:left;">To Weak: ${desc.toWeakLabel}</div>
      <div style="text-align:left;">Range: ${desc.rangeText}</div>
    `;
  },

  render() {
    if (!this.liveDateReady) {
      this.getTodayStr();
      this.fetchLiveTodayDate().then(() => {
        if (FacultyApp.activeTab === "reports" && !FacultyApp.panelOpen) {
          this.render();
        }
      });
    }

    const container = document.getElementById("tableContainer");
    if (!container) return;

    const isStudentWise = this.reportType === "student_wise";
    const allWeeks = this.getAllWeeksSorted();
    const students = FacultyApp.students || [];
    const today = this.getTodayStr();

    const firstDate = this.getWeekDate(allWeeks[0]) !== "-"
      ? this.clampToAllowedDate(this.getWeekDate(allWeeks[0]))
      : today;
    const lastDate = this.getWeekDate(allWeeks[allWeeks.length - 1]) !== "-"
      ? this.clampToAllowedDate(this.getWeekDate(allWeeks[allWeeks.length - 1]))
      : firstDate;

    if (!this.reportFromDate) this.reportFromDate = firstDate;
    if (!this.reportToDate) this.reportToDate = lastDate;
    if (!this.selectedStudentRoll && students.length) {
      this.selectedStudentRoll = String(students[0].rollNo);
    }

    const rangeWeeks = isStudentWise
      ? allWeeks
      : this.getWeeksForDateRange(this.reportFromDate, this.reportToDate);

    const pdfExceeded = !isStudentWise && rangeWeeks.length > MAX_PDF_CUMULATIVE_WEEKS;
    const desc = this.getSimpleReportDescription(rangeWeeks);

    const controlsHtml = isStudentWise
      ? `
        <div class="field">
          <label for="reportTypeSel">Report Mode</label>
          <select id="reportTypeSel">
            <option value="cumulative">Cumulative</option>
            <option value="student_wise" selected>Student Wise</option>
          </select>
        </div>
        <div class="field" style="grid-column: span 2;">
          <label for="studentSelectReport">Student</label>
          <select id="studentSelectReport">
            ${students.map(st => `
              <option value="${st.rollNo}" ${String(st.rollNo) === String(this.selectedStudentRoll) ? "selected" : ""}>
                ${st.name} (${st.rollNo})
              </option>
            `).join("")}
          </select>
        </div>
      `
      : `
        <div class="field">
          <label for="reportTypeSel">Report Mode</label>
          <select id="reportTypeSel">
            <option value="cumulative" selected>Cumulative</option>
            <option value="student_wise">Student Wise</option>
          </select>
        </div>
        <div class="field">
          <label for="weekFromCal">From Weak (${desc.fromShortWeek})</label>
          <input id="weekFromCal" type="date" max="${today}" value="${this.reportFromDate}" />
        </div>
        <div class="field">
          <label for="weekToCal">To Weak (${desc.toShortWeek})</label>
          <input id="weekToCal" type="date" max="${today}" value="${this.reportToDate}" />
        </div>
        <div class="field">
          <label for="rangeFromPct">Range From (%)</label>
          <input id="rangeFromPct" type="number" min="0" max="100" step="any" placeholder="${desc.dynMin}" value="${this.reportRangeFrom}" />
        </div>
        <div class="field">
          <label for="rangeToPct">Range To (%)</label>
          <input id="rangeToPct" type="number" min="0" max="100" step="any" placeholder="${desc.dynMax}" value="${this.reportRangeTo}" />
        </div>
      `;

    container.innerHTML = `
      <div class="bw-report-wrap" style="padding:14px;display:flex;flex-direction:column;gap:12px;">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
          <h3 style="margin:0;">${desc.title}</h3>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn btn-primary" id="exportReportCsvBtn">Download CSV (.csv)</button>
            <button type="button" class="btn" id="exportReportPdfBtn" ${pdfExceeded ? "disabled" : ""}>Download PDF</button>
          </div>
        </div>

        <div class="filter-grid" id="reportControlsGrid">${controlsHtml}</div>

        ${this.dateValidationMsg ? `
          <div id="calendarBlockNotice" class="inline-error-text">${this.dateValidationMsg}</div>
        ` : ""}

        <div id="reportDescriptionBox" class="bw-desc-box" style="text-align:left;">
          <div style="text-align:left;"><strong>${desc.title}</strong></div>
          <div style="text-align:left;">From Weak: ${desc.fromWeakLabel}</div>
          <div style="text-align:left;">To Weak: ${desc.toWeakLabel}</div>
          <div style="text-align:left;">Range: ${desc.rangeText}</div>
        </div>

        ${pdfExceeded ? `
          <div id="reportLimitNote" class="inline-error-text">
            PDF supports up to ${MAX_PDF_CUMULATIVE_WEEKS} weeks in a single report (selected: ${rangeWeeks.length}). Use CSV for more weeks.
          </div>
        ` : ""}

        <div id="reportPreviewTable" class="${isStudentWise ? "bw-table-box" : "cum-colored-box"}">
          ${this.buildTableHtml(rangeWeeks)}
        </div>
      </div>
    `;

    const modeSel = document.getElementById("reportTypeSel");
    if (modeSel) {
      modeSel.onchange = (e) => {
        this.dateValidationMsg = "";
        this.reportType = e.target.value;
        this.render();
      };
    }

    const stuSel = document.getElementById("studentSelectReport");
    if (stuSel) {
      stuSel.onchange = (e) => {
        this.selectedStudentRoll = e.target.value;
        this.render();
      };
    }

    const handleDatePick = (e, targetProp) => {
      const picked = e.target.value;
      const check = this.validateCalendarDate(picked);
      if (!check.valid) {
        this.dateValidationMsg = check.reason || "Date not allowed.";
        e.target.value = "";
        return;
      }
      this.dateValidationMsg = "";
      this[targetProp] = picked;
      this.render();
    };

    const fromCal = document.getElementById("weekFromCal");
    if (fromCal) {
      fromCal.onchange = (e) => handleDatePick(e, "reportFromDate");
    }

    const toCal = document.getElementById("weekToCal");
    if (toCal) {
      toCal.onchange = (e) => handleDatePick(e, "reportToDate");
    }

    const rFromInp = document.getElementById("rangeFromPct");
    if (rFromInp) {
      rFromInp.oninput = (e) => {
        this.reportRangeFrom = e.target.value;
        document.getElementById("reportPreviewTable").innerHTML = this.buildTableHtml(rangeWeeks);
        this.updateDescriptionBox(rangeWeeks);
      };
    }

    const rToInp = document.getElementById("rangeToPct");
    if (rToInp) {
      rToInp.oninput = (e) => {
        this.reportRangeTo = e.target.value;
        document.getElementById("reportPreviewTable").innerHTML = this.buildTableHtml(rangeWeeks);
        this.updateDescriptionBox(rangeWeeks);
      };
    }

    document.getElementById("exportReportCsvBtn").onclick = () => {
      const wRange = this.reportType === "student_wise"
        ? allWeeks
        : this.getWeeksForDateRange(this.reportFromDate, this.reportToDate);
      this.downloadCsv(wRange);
    };

    document.getElementById("exportReportPdfBtn").onclick = () => {
      const wRange = this.reportType === "student_wise"
        ? allWeeks
        : this.getWeeksForDateRange(this.reportFromDate, this.reportToDate);
      if (this.reportType !== "student_wise" && wRange.length > MAX_PDF_CUMULATIVE_WEEKS) return;
      this.downloadPdf(wRange);
    };
  },

  buildTableHtml(rangeWeeks) {
    if (!rangeWeeks.length) {
      return `<table><tbody><tr><td style="text-align:center;">No exam records available</td></tr></tbody></table>`;
    }

    if (this.reportType === "student_wise") {
      const student = this.getSelectedStudentObj();
      const orderedSubs = FacultyApp.getOrderedSubjects();

      const rowsHtml = rangeWeeks.map((wk, idx) => {
        const wkRows = (FacultyApp.marks || []).filter(r => r.weekNo === wk);
        const stuRow = wkRows.find(r => String(r.rollNo) === String(student.rollNo));

        let totalMax = 0;
        let totalObtained = 0;
        let hasAnyEntry = false;

        const subCells = orderedSubs.map(sub => {
          const val = FacultyApp.getMarkValue(stuRow, sub.key);
          const subExamMax = this.getIndividualSubjectExamMax(stuRow, sub.key);
          const upper = String(val || "").trim().toUpperCase();

          if (upper === "AB") {
            if (subExamMax > 0) totalMax += subExamMax;
            totalObtained += 0;
            hasAnyEntry = true;
            return `<td style="text-align:center;">AB</td>`;
          }
          if (typeof val === "number" && !isNaN(val)) {
            if (subExamMax > 0) totalMax += subExamMax;
            totalObtained += val;
            hasAnyEntry = true;
            return `<td style="text-align:center;">${val}</td>`;
          }
          return `<td style="text-align:center;">-</td>`;
        }).join("");

        const pct = totalMax > 0 ? ((totalObtained / totalMax) * 100).toFixed(1) + "%" : "0.0%";

        return `
          <tr>
            <td style="text-align:center;">${idx + 1}</td>
            <td style="text-align:center;">${this.formatWeekLabel(wk)}</td>
            ${subCells}
            <td style="text-align:center;">${hasAnyEntry && totalMax > 0 ? totalMax : "-"}</td>
            <td style="text-align:center;">${hasAnyEntry ? totalObtained : "-"}</td>
            <td style="text-align:center;">${hasAnyEntry && totalMax > 0 ? pct : "-"}</td>
          </tr>
        `;
      }).join("");

      const headers = [
        "S.No",
        "Week",
        ...orderedSubs.map(s => s.name),
        "Max Marks",
        "Obtained Marks",
        "Percentage %"
      ];

      return `
        <table>
          <thead><tr>${headers.map(h => `<th style="white-space:nowrap;text-align:center;">${h}</th>`).join("")}</tr></thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      `;
    }

    const orderedSubs = FacultyApp.getOrderedSubjects();
    const subjectMaxMap = this.getSubjectRangeMaxMap(rangeWeeks);
    const students = FacultyApp.students || [];
    const minFilter = String(this.reportRangeFrom || "").trim() !== "" ? Number(this.reportRangeFrom) : null;
    const maxFilter = String(this.reportRangeTo || "").trim() !== "" ? Number(this.reportRangeTo) : null;

    const subjectTopHeaders = orderedSubs
      .map(s => `<th style="white-space:nowrap;text-align:center;">${s.name}</th>`)
      .join("");

    const subjectMaxSubHeaders = orderedSubs
      .map(s => {
        const subMax = Number(subjectMaxMap[s.key] || 0);
        return `<th style="white-space:nowrap;text-align:center;">${subMax > 0 ? subMax : "-"}</th>`;
      })
      .join("");

    const filteredRows = [];
    students.forEach(st => {
      const stats = this.computeStudentRangeStats(st, rangeWeeks, subjectMaxMap);

      if (minFilter !== null && !isNaN(minFilter) && stats.pctNum < minFilter) return;
      if (maxFilter !== null && !isNaN(maxFilter) && stats.pctNum > maxFilter) return;

      const subCells = stats.subjectStats
        .map(ss => `<td style="text-align:center;">${ss.obt}</td>`)
        .join("");

      const hasValidPct = stats.hasAny && typeof stats.totalMax === "number";
      const tier = hasValidPct ? this.getCumulativeTier(stats.pctNum) : null;
      const rowStyle = tier ? `style="background:${tier.rowBg};"` : "";
      const pctCell = tier
        ? `<span style="display:inline-block;padding:2px 8px;border-radius:999px;font-weight:700;background:${tier.badgeBg};color:${tier.badgeColor};border:1px solid ${tier.badgeBorder};">${stats.pctText}</span>`
        : stats.pctText;

      filteredRows.push(`
        <tr ${rowStyle}>
          <td style="text-align:center;">${filteredRows.length + 1}</td>
          <td style="text-align:center;">${stats.rollNo}</td>
          <td style="text-align:left;white-space:nowrap;">${stats.name}</td>
          ${subCells}
          <td style="text-align:center;">${stats.totalMax}</td>
          <td style="text-align:center;">${stats.totalObtained}</td>
          <td style="text-align:center;">${pctCell}</td>
        </tr>
      `);
    });

    const colSpanTotal = 6 + orderedSubs.length;
    const rowsHtml = filteredRows.length
      ? filteredRows.join("")
      : `<tr><td colspan="${colSpanTotal}" style="text-align:center;">No students in selected percentage range</td></tr>`;

    return `
      <table>
        <thead>
          <tr>
            <th rowspan="2" style="white-space:nowrap;text-align:center;">S.No</th>
            <th rowspan="2" style="white-space:nowrap;text-align:center;">Roll No</th>
            <th rowspan="2" style="white-space:nowrap;text-align:left;">Name</th>
            ${subjectTopHeaders}
            <th rowspan="2" style="white-space:nowrap;text-align:center;">Max Marks</th>
            <th rowspan="2" style="white-space:nowrap;text-align:center;">Obtained Marks</th>
            <th rowspan="2" style="white-space:nowrap;text-align:center;">Percentage %</th>
          </tr>
          <tr>
            ${subjectMaxSubHeaders}
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    `;
  },

  getExportFileBaseName() {
    if (this.reportType === "student_wise") {
      const student = this.getSelectedStudentObj();
      const cleanName = String(student && student.name ? student.name : "Student")
        .trim()
        .replace(/[^a-zA-Z0-9_-]+/g, "_");
      return `Student_Wise_${cleanName}`;
    }
    return "Cumulative";
  },

downloadCsv(rangeWeeks) {
    const desc = this.getSimpleReportDescription(rangeWeeks);
    HodReports.downloadCsv("#reportPreviewTable table", {
      title: desc.title,
      fromWeek: desc.fromWeakLabel,
      toWeek: desc.toWeakLabel,
      rangeLabel: desc.rangeText,
      fileBase: `${this.getExportFileBaseName()}_report`
    });
  },

  downloadPdf(rangeWeeks) {
    const desc = this.getSimpleReportDescription(rangeWeeks);
    HodReports.downloadPdf("#reportPreviewTable table", {
      title: desc.title,
      fromWeek: desc.fromWeakLabel,
      toWeek: desc.toWeakLabel,
      rangeLabel: desc.rangeText,
      fileBase: `${this.getExportFileBaseName()}_report`
    });
  }
};


const FacultySubmissionHelper = {
  isValidMarkEntry(val, maxMarks = 100) {
    if (val === undefined || val === null) return false;
    const raw = String(val).trim();
    if (raw === "") return false;
    if (raw.toUpperCase() === "AB") return true;
    const num = Number(raw);
    if (isNaN(num) || !isFinite(num)) return false;
    const cap = Number(maxMarks);
    if (!isNaN(cap) && cap > 0) {
      return num >= 0 && num <= cap;
    }
    return num >= 0;
  },

  evaluateSubmission(entries = [], maxMarks = 100) {
    const list = Array.isArray(entries) ? entries : [];
    let validCount = 0;
    const invalidItems = [];

    list.forEach((item, index) => {
      const val = item && typeof item === "object" ? item.value : item;
      const label = (item && typeof item === "object" && (item.rollNo || item.name))
        ? `${item.rollNo || ""} ${item.name || ""}`.trim()
        : `Row ${index + 1}`;

      const raw = val === undefined || val === null ? "" : String(val).trim();
      if (raw === "") {
        return;
      }

      if (this.isValidMarkEntry(raw, maxMarks)) {
        validCount += 1;
      } else {
        invalidItems.push({ index, label, value: raw });
      }
    });

    if (invalidItems.length > 0) {
      return {
        canSubmit: false,
        status: "Invalid",
        validCount,
        totalCount: list.length,
        invalidItems,
        message: `Fix invalid entries before submitting (${invalidItems.map(i => i.label).join(", ")}).`
      };
    }

    if (validCount === 0) {
      return {
        canSubmit: false,
        status: "Not Started",
        validCount: 0,
        totalCount: list.length,
        invalidItems: [],
        message: "Enter marks or AB for at least one student to submit."
      };
    }

    const status = validCount >= list.length && list.length > 0 ? "Completed" : "Partial";
    return {
      canSubmit: true,
      status,
      validCount,
      totalCount: list.length,
      invalidItems: [],
      message: status === "Partial"
        ? `Ready to submit partial marks (${validCount} / ${list.length} entered).`
        : `Ready to submit completed marks (${validCount} / ${list.length} entered).`
    };
  },

  getStatusBadgeStyle(status) {
    if (status === "Completed") {
      return { bg: "#dcfce7", color: "#166534", border: "#16a34a" };
    }
    if (status === "Partial") {
      return { bg: "#fef3c7", color: "#92400e", border: "#d97706" };
    }
    return { bg: "#fee2e2", color: "#991b1b", border: "#dc2626" };
  },

  computeFacultyStatusRows(students = [], marks = [], subjects = [], weekNo = "", monthWeekLabel = "") {
    const stuList = Array.isArray(students) ? students : [];
    const markList = Array.isArray(marks) ? marks : [];
    const subList = Array.isArray(subjects) ? subjects : [];
    const totalCount = stuList.length;

    const wkRows = markList.filter(r => !weekNo || String(r.weekNo) === String(weekNo));

    return subList.map((sub, idx) => {
      let postedCount = 0;

      stuList.forEach(st => {
        const rec = wkRows.find(r => String(r.rollNo) === String(st.rollNo));
        const rawVal = rec && typeof FacultyApp !== "undefined" && typeof FacultyApp.getMarkValue === "function"
          ? FacultyApp.getMarkValue(rec, sub.key)
          : (rec ? rec[sub.key] : "");

        const strVal = rawVal === undefined || rawVal === null ? "" : String(rawVal).trim();
        if (strVal !== "") {
          postedCount += 1;
        }
      });

      let status = "Not Started";
      if (totalCount > 0 && postedCount >= totalCount) {
        status = "Completed";
      } else if (postedCount > 0) {
        status = "Partial";
      }

      const pct = totalCount > 0 ? Number(((postedCount / totalCount) * 100).toFixed(1)) : 0;

      return {
        sNo: idx + 1,
        subjectKey: sub.key,
        subjectName: sub.name || sub.short || sub.key,
        monthWeek: monthWeekLabel || weekNo || "-",
        postedCount,
        totalCount,
        postedText: `${postedCount} / ${totalCount}`,
        completionPct: pct,
        status,
        badge: this.getStatusBadgeStyle(status)
      };
    });
  }
};

const PartialSubmissionManager = {
  isValidMark(value, maxMarks = 100) {
    if (value === undefined || value === null) return false;
    const raw = String(value).trim();
    if (!raw) return false;
    if (raw.toUpperCase() === "AB") return true;
    const num = Number(raw);
    if (Number.isNaN(num) || !Number.isFinite(num)) return false;
    const cap = Number(maxMarks);
    if (!Number.isNaN(cap) && cap > 0) {
      return num >= 0 && num <= cap;
    }
    return num >= 0;
  },

  validatePartialSubmission(entries = [], maxMarks = 100) {
    const list = Array.isArray(entries) ? entries : [];
    let validCount = 0;
    const invalidEntries = [];

    list.forEach((item, idx) => {
      const rawVal = item && typeof item === "object" ? item.value : item;
      const trimmed = rawVal === undefined || rawVal === null ? "" : String(rawVal).trim();
      if (trimmed === "") return;

      if (this.isValidMark(trimmed, maxMarks)) {
        validCount += 1;
      } else {
        invalidEntries.push({
          index: idx,
          rollNo: item && item.rollNo ? item.rollNo : "",
          name: item && item.name ? item.name : `Row ${idx + 1}`,
          value: trimmed
        });
      }
    });

    if (invalidEntries.length > 0) {
      return {
        canSubmit: false,
        status: "Invalid",
        validCount,
        totalCount: list.length,
        invalidEntries,
        message: "Fix invalid marks or AB entries before submitting."
      };
    }

    if (validCount === 0) {
      return {
        canSubmit: false,
        status: "Not Started",
        validCount: 0,
        totalCount: list.length,
        invalidEntries: [],
        message: "Enter at least one mark or AB before submitting."
      };
    }

    const status = list.length > 0 && validCount >= list.length ? "Completed" : "Partial";
    return {
      canSubmit: true,
      status,
      validCount,
      totalCount: list.length,
      invalidEntries: [],
      message: status === "Partial"
        ? `Partial submission ready (${validCount} / ${list.length} entered).`
        : `Completed submission ready (${validCount} / ${list.length} entered).`
    };
  },

  getSubjectStatusRows(students = [], weekMarks = [], subjects = [], monthWeekLabel = "") {
    const stuList = Array.isArray(students) ? students : [];
    const markList = Array.isArray(weekMarks) ? weekMarks : [];
    const subList = Array.isArray(subjects) ? subjects : [];
    const total = stuList.length;

    return subList.map((sub, i) => {
      let posted = 0;
      stuList.forEach(st => {
        const rec = markList.find(m => String(m.rollNo) === String(st.rollNo));
        const val = rec && typeof FacultyApp !== "undefined" && typeof FacultyApp.getMarkValue === "function"
          ? FacultyApp.getMarkValue(rec, sub.key)
          : (rec ? rec[sub.key] : "");
        if (val !== undefined && val !== null && String(val).trim() !== "") {
          posted += 1;
        }
      });

      const status = total > 0 && posted >= total
        ? "Completed"
        : (posted > 0 ? "Partial" : "Not Started");

      return {
        sNo: i + 1,
        subject: sub.name || sub.short || sub.key,
        monthWeek: monthWeekLabel,
        posted,
        total,
        postedText: `${posted} / ${total}`,
        status
      };
    });
  }
};