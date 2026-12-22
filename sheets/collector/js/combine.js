// Combines reviewed sheets into Results / Master Layout / Conflicts data and an .xlsx workbook.
(function () {
  "use strict";
  // Proficiency levels plus status codes used in past trackers (some weekly tracker sheets use "A" and "NCG" per cell).
  const LEVELS = ["Ka", "Kb", "P1", "P2", "P3", "A", "NCG"];

  function cleanName(s) { return (s || "").replace(/[†‡]+/g, "").replace(/\s+/g, " ").trim(); }
  function normKey(s) { return cleanName(s).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, ""); }

  function lev(a, b) {
    const m = a.length, n = b.length;
    if (!m) return n; if (!n) return m;
    let prev = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) {
      const cur = [i];
      for (let j = 1; j <= n; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      prev = cur;
    }
    return prev[n];
  }
  function similarity(a, b) {
    if (!a || !b) return 0;
    const d = lev(a, b);
    return 1 - d / Math.max(a.length, b.length);
  }

  // master: { sheetName, headerRow, cadets: [{row, name, asLevel, flight, values:{obj:val}}], objectives: [ids] }
  async function parseMasterWorkbook(arrayBuffer) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(arrayBuffer);
    let best = null;
    wb.eachSheet((ws) => {
      const maxR = Math.min(ws.rowCount, 30);
      for (let r = 1; r <= maxR; r++) {
        const row = ws.getRow(r);
        let nameCol = -1, asCol = -1, flightCol = -1;
        row.eachCell({ includeEmpty: false }, (cell, c) => {
          const v = cellText(cell).toLowerCase();
          if (v === "cadet name" || v === "name") nameCol = c;
          if (v === "as level") asCol = c;
          if (v === "flight") flightCol = c;
        });
        if (nameCol > 0) {
          const objs = [];
          row.eachCell({ includeEmpty: false }, (cell, c) => {
            if (c <= nameCol) return;
            const v = cellText(cell).trim();
            if (/^\d+(\.\d+)*$/.test(v) || /^[A-Z]{2,4}\s*\d+(\.\d+)+$/i.test(v)) objs.push({ col: c, id: v });
          });
          if (objs.length >= 3 && (!best || objs.length > best.objectives.length)) {
            best = { ws, headerRow: r, nameCol, asCol, flightCol, objectives: objs };
          }
        }
      }
    });
    if (!best) throw new Error("Could not find a header row with 'Cadet Name' and objective IDs.");
    const ws = best.ws;
    const cadets = [];
    for (let r = best.headerRow + 1; r <= ws.rowCount; r++) {
      const name = cellText(ws.getRow(r).getCell(best.nameCol)).trim();
      if (!name) continue;
      const values = {};
      for (const o of best.objectives) {
        const v = cellText(ws.getRow(r).getCell(o.col)).trim();
        if (v) values[o.id] = v;
      }
      cadets.push({
        row: r, name,
        asLevel: best.asCol > 0 ? cellText(ws.getRow(r).getCell(best.asCol)).trim() : "",
        flight: best.flightCol > 0 ? cellText(ws.getRow(r).getCell(best.flightCol)).trim() : "",
        className: (() => { let cc = -1; ws.getRow(best.headerRow).eachCell((cell, c) => { if (cellText(cell).trim().toLowerCase() === "class") cc = c; }); return cc > 0 ? cellText(ws.getRow(r).getCell(cc)).trim() : ""; })(),
        values,
      });
    }
    return { sheetName: ws.name, headerRow: best.headerRow, cadets, objectives: best.objectives.map((o) => o.id) };
  }

  function cellText(cell) {
    const v = cell.value;
    if (v == null) return "";
    if (typeof v === "object") {
      if (v.richText) return v.richText.map((t) => t.text).join("");
      if (v.result != null) return String(v.result);
      if (v.text) return String(v.text);
      return "";
    }
    return String(v);
  }

  function matchCadet(name, master, opts) {
    if (!master || !name) return null;
    // "**" marks can distinguish two cadets with the same name, so try the exact printed form first.
    const starred = master.cadets.filter((c) => cleanName(c.name).toLowerCase() === cleanName(name).toLowerCase());
    if (starred.length === 1 && /\*/.test(name)) return { cadet: starred[0], score: 1, how: "exact" };
    const key = normKey(name);
    if (!key) return null;
    let exact = master.cadets.filter((c) => normKey(c.name) === key);
    if (exact.length === 1) return { cadet: exact[0], score: 1, how: "exact" };
    if (exact.length > 1) {
      const cls = ((opts && opts.className) || "").toUpperCase().replace(/\s/g, "");
      const byClass = cls ? exact.filter((c) => (c.className || "").toUpperCase() === cls) : [];
      if (byClass.length === 1) return { cadet: byClass[0], score: 1, how: "class" };
      return { cadet: exact[0], score: 1, how: "ambiguous", candidates: exact.map((c) => `${c.name} (row ${c.row}, ${c.className})`) };
    }
    let best = null, second = 0;
    for (const c of master.cadets) {
      const k = normKey(c.name);
      let s = similarity(key, k);
      // OCR often adds junk at the end: compare against the prefix of the same length
      if (key.length > k.length) s = Math.max(s, similarity(key.slice(0, k.length), k) - 0.05);
      // last name only match boost
      if (s > (best ? best.score : 0)) { second = best ? best.score : second; best = { cadet: c, score: s, how: "fuzzy" }; }
      else if (s > second) second = s;
    }
    if (best && best.score >= 0.75 && best.score - second >= 0.08) return best;
    if (best && best.score >= 0.75) {
      // Several master cadets share this name (e.g. one printed with "**"): use the class column from the sheet.
      const top = master.cadets.filter((c) => similarity(key, normKey(c.name)) >= best.score - 0.001 || (key.length > normKey(c.name).length && similarity(key.slice(0, normKey(c.name).length), normKey(c.name)) - 0.05 >= best.score - 0.001));
      const cls = (opts && opts.className || "").toUpperCase().replace(/\s/g, "");
      if (cls) {
        const byClass = top.filter((c) => (c.className || "").toUpperCase() === cls);
        if (byClass.length === 1) return { cadet: byClass[0], score: best.score, how: "class" };
      }
      return { cadet: best.cadet, score: best.score, how: "ambiguous", candidates: top.map((c) => `${c.name} (row ${c.row}, ${c.className})`) };
    }
    return null;
  }

  function matchObjective(obj, master) {
    // returns { id, how }
    const raw = (obj.id || "").trim();
    if (master) {
      if (raw && master.objectives.includes(raw)) return { id: raw, how: "exact" };
      const digits = (obj.digits || raw.replace(/\D/g, ""));
      if (digits) {
        const hits = master.objectives.filter((o) => o.replace(/\D/g, "") === digits);
        if (hits.length === 1) return { id: hits[0], how: raw === hits[0] ? "exact" : "digits" };
      }
      return { id: raw, how: "unmatched" };
    }
    return { id: raw, how: raw ? "sheet" : "missing" };
  }

  // sheets: [{ id, file, page, label, objectives:[{id, digits, finalId}], rows:[{name, finalName, asLev, example, include, cells:[{value, state, needsReview, confidence, ...}]}]}]
  function combine(sheets, master) {
    const entries = [];
    for (const sh of sheets) {
      if (sh.include === false) continue;
      for (const row of sh.rows) {
        if (row.example || row.include === false) continue;
        const name = cleanName(row.finalName != null ? row.finalName : row.name);
        row.cells.forEach((cell, oi) => {
          const v = cell.finalValue != null ? cell.finalValue : cell.value;
          if (!LEVELS.includes(v)) return;
          const obj = sh.objectives[oi];
          const objId = obj.finalId != null ? obj.finalId : obj.id;
          entries.push({
            sheet: sh, row, cell, name, asLev: row.asLev || "", objective: objId,
            value: v, source: sh.kind === "digital" ? sh.file : `${sh.file} (p.${sh.page})`,
            needsReview: !!cell.needsReview && !cell.confirmed,
            confidence: cell.confidence,
            handwritten: cell.kind === "mark" && !cell.digitalValue,
          });
        });
      }
    }
    // match names
    const nameInfo = new Map();
    for (const e of entries) {
      if (!nameInfo.has(e.name)) {
        const m = matchCadet(e.name, master, { className: e.row.asLev });
        nameInfo.set(e.name, m);
      }
      const m = nameInfo.get(e.name);
      e.masterRow = m && m.how !== "ambiguous" ? m.cadet.row : null;
      e.masterName = m && m.how !== "ambiguous" ? m.cadet.name : null;
      e.matchHow = m ? m.how : (master ? "unmatched" : "no master");
      e.key = e.masterName ? "M:" + e.masterName : "N:" + normKey(e.name);
    }
    if (!master) {
      // Group OCR spellings of the same cadet across sheets (e.g. "Liamb." vs "Liam B.").
      const keys = [...new Set(entries.map((e) => normKey(e.name)).filter(Boolean))];
      const canon = new Map();
      for (const k of keys) {
        let found = null;
        for (const [c, members] of canon) {
          const sim = Math.max(similarity(k, c), k.length > c.length ? similarity(k.slice(0, c.length), c) - 0.05 : 0, c.length > k.length ? similarity(c.slice(0, k.length), k) - 0.05 : 0);
          if (sim >= 0.85) { found = c; break; }
        }
        if (found) canon.get(found).push(k); else canon.set(k, [k]);
      }
      const toCanon = new Map();
      for (const [c, members] of canon) {
        // prefer the spelling that appears most often, then the shortest
        const counts = members.map((mm) => [mm, entries.filter((e) => normKey(e.name) === mm).length]);
        counts.sort((a, b) => b[1] - a[1] || a[0].length - b[0].length);
        for (const mm of members) toCanon.set(mm, counts[0][0]);
      }
      const display = new Map();
      for (const e of entries) {
        const k = normKey(e.name);
        if (!k) continue;
        const c = toCanon.get(k) || k;
        if (!display.has(c) || (normKey(e.name) === c && e.name.length < display.get(c).length)) display.set(c, e.name);
      }
      for (const e of entries) {
        const k = normKey(e.name);
        if (!k) { e.key = "N:row:" + e.sheet.id + ":" + e.sheet.rows.indexOf(e.row); continue; }
        const c = toCanon.get(k) || k;
        e.key = "N:" + c;
        e.displayName = display.get(c) || e.name;
      }
    }

    // Rows whose name could not be read/matched: if the rows above and below on the same sheet match
    // consecutive master rows, use the master row in between (flagged for review).
    if (master) {
      for (const sh of sheets) {
        const rows = sh.rows.filter((r) => !r.example);
        rows.forEach((row, i) => {
          const es = entries.filter((e) => e.row === row);
          if (!es.length || es[0].masterRow) return;
          const nm = cleanName(row.finalName != null ? row.finalName : row.name);
          if (nm && es[0].matchHow !== "unmatched") return;
          const prev = entries.find((e) => e.sheet === sh && e.row === rows[i - 1] && e.masterRow);
          const next = entries.find((e) => e.sheet === sh && e.row === rows[i + 1] && e.masterRow);
          let cand = null;
          if (prev && next && next.masterRow > prev.masterRow) {
            const between = master.cadets.filter((c) => c.row > prev.masterRow && c.row < next.masterRow);
            if (between.length === next.masterRow - prev.masterRow - 1 && between.length === 1) cand = between[0];
          }
          if (cand) {
            for (const e of es) { e.masterRow = cand.row; e.masterName = cand.name; e.matchHow = "row order"; e.key = "M:" + cand.name; e.inferredName = true; }
            row.inferred = cand;
          }
        });
      }
    }
    // AS level: scanned AS-Lev. column OCR is unreliable; prefer the master value when matched.
    for (const e of entries) {
      if (e.masterRow) {
        const mc = master.cadets.find((c) => c.row === e.masterRow);
        if (mc) { e.asLev = mc.asLevel || e.asLev; e.masterClass = mc.className; }
      } else if (!/^(BC|BCL|ICL|SCL|BC\/BCL|BCL\/BC)$/i.test((e.asLev || "").trim())) {
        e.asLev = "";
      }
    }

    // group by cadet+objective
    const groups = new Map();
    for (const e of entries) {
      const k = e.key + "|" + e.objective;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(e);
    }
    const conflicts = [];
    for (const [k, list] of groups) {
      const vals = [...new Set(list.map((e) => e.value))];
      const conflict = vals.length > 1;
      for (const e of list) {
        e.conflict = conflict;
        e.duplicate = list.length > 1 && !conflict;
        if (master && e.masterRow) {
          const mc = master.cadets.find((c) => c.row === e.masterRow);
          e.masterValue = mc && mc.values[e.objective] ? mc.values[e.objective] : "";
        } else e.masterValue = "";
      }
      if (conflict) conflicts.push({ key: k, name: list[0].masterName || list[0].name, objective: list[0].objective, entries: list });
    }
    return { entries, groups, conflicts, nameInfo };
  }

  function statusOf(e) {
    const s = [];
    if (e.conflict) s.push("CONFLICT");
    if (e.needsReview) s.push("Needs review");
    if (e.duplicate) s.push("Duplicate (same value on " + "multiple sheets)");
    if (e.matchHow === "unmatched") s.push("Name not matched to master");
    if (e.matchHow === "ambiguous") s.push("Name match ambiguous");
    if (e.matchHow === "fuzzy") s.push("Name matched approximately");
    if (e.matchHow === "class") s.push("Duplicate name in master; matched using the sheet's AS-Lev. column");
    if (e.matchHow === "row order") s.push("Name unreadable; matched by row order on the sheet - check");
    if (e.masterValue && e.masterValue !== e.value) s.push(`Master currently has ${e.masterValue}`);
    if (e.masterValue === "NA") s.push("Master marks this NA");
    if (!s.length) s.push(e.handwritten ? "OK (checked)" : "OK");
    return s.join("; ");
  }

  async function buildWorkbook(sheets, master) {
    const res = combine(sheets, master);
    const wb = new ExcelJS.Workbook();
    wb.creator = "A5 Sheet Reader";
    const headFill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F3864" } };
    const headFont = { bold: true, color: { argb: "FFFFFFFF" } };

    // Results
    const ws = wb.addWorksheet("Results", { views: [{ state: "frozen", ySplit: 1 }] });
    ws.columns = [
      { header: "Cadet Name", key: "name", width: 28 },
      { header: "AS Level", key: "as", width: 10 },
      { header: "Objective", key: "obj", width: 11 },
      { header: "Entered Value", key: "val", width: 13 },
      { header: "Source file", key: "src", width: 34 },
      { header: "Confidence / Needs review", key: "status", width: 44 },
      { header: "Master Row", key: "mrow", width: 11 },
      { header: "Master Name", key: "mname", width: 28 },
      { header: "Current Master Value", key: "mval", width: 12 },
    ];
    const sorted = res.entries.slice().sort((a, b) => {
      const ra = a.masterRow || 1e6, rb = b.masterRow || 1e6;
      if (ra !== rb) return ra - rb;
      if (a.name !== b.name) return a.name.localeCompare(b.name);
      return String(a.objective).localeCompare(String(b.objective), undefined, { numeric: true });
    });
    for (const e of sorted) {
      const conf = e.confidence != null ? ` (${Math.round(e.confidence * 100)}%)` : "";
      const row = ws.addRow({
        name: e.masterName || e.displayName || e.name, as: e.asLev, obj: e.objective, val: e.value, src: e.source,
        status: statusOf(e) + (e.handwritten ? conf : ""), mrow: e.masterRow || "", mname: e.masterName || "", mval: e.masterValue || "",
      });
      if (e.conflict) row.eachCell((c) => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8CBAD" } }; });
      else if (e.needsReview) row.eachCell((c) => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFF2CC" } }; });
    }
    styleHeader(ws, headFill, headFont);
    ws.autoFilter = { from: "A1", to: "I1" };

    // Master Layout
    const ml = wb.addWorksheet("Master Layout", { views: [{ state: "frozen", xSplit: 3, ySplit: 2 }] });
    let objectives, cadetRows;
    const sheetObjs = [];
    for (const e of res.entries) if (e.objective && !sheetObjs.includes(e.objective)) sheetObjs.push(e.objective);
    if (master) {
      objectives = master.objectives.slice();
      for (const o of sheetObjs) if (!objectives.includes(o)) objectives.push(o);
      cadetRows = master.cadets.map((c) => ({ row: c.row, name: c.name, as: c.asLevel, key: "M:" + c.name }));
      // unmatched names appended
      const extra = [];
      for (const e of res.entries) if (!e.masterRow && !extra.find((x) => x.key === e.key)) extra.push({ row: "", name: e.name + " (not in master)", as: e.asLev, key: e.key });
      cadetRows = cadetRows.concat(extra);
    } else {
      objectives = sheetObjs.slice().sort((a, b) => String(a).localeCompare(String(b), undefined, { numeric: true }));
      cadetRows = [];
      for (const e of res.entries) if (!cadetRows.find((x) => x.key === e.key)) cadetRows.push({ row: "", name: e.displayName || e.name, as: e.asLev, key: e.key });
    }
    const note = master
      ? `Rows follow ${master.sheetName} column B order (Master Row = Excel row). Columns follow ${master.sheetName} row ${master.headerRow} objective order. Only newly entered values are filled.`
      : "No master workbook loaded: rows are the cadets found on the sheets, columns are the objective IDs found on the sheets. Load the master workbook to align rows and columns with it.";
    ml.addRow([note]);
    ml.getRow(1).font = { italic: true, color: { argb: "FF555555" } };
    const hdr = ml.addRow(["Master Row", "Cadet Name", "AS Level", ...objectives]);
    hdr.eachCell((c) => { c.fill = headFill; c.font = headFont; c.alignment = { horizontal: "center", vertical: "middle", wrapText: true }; });
    ml.getColumn(1).width = 8; ml.getColumn(2).width = 28; ml.getColumn(3).width = 9;
    for (let i = 0; i < objectives.length; i++) ml.getColumn(4 + i).width = 6.5;
    const conflictFill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8CBAD" } };
    const reviewFill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFF2CC" } };
    const okFill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE2EFDA" } };
    for (const cr of cadetRows) {
      const vals = [cr.row, cr.name, cr.as];
      const marks = [];
      for (const o of objectives) {
        const list = res.entries.filter((e) => e.key === cr.key && e.objective === o);
        if (!list.length) { vals.push(null); marks.push(null); continue; }
        const vs = [...new Set(list.map((e) => e.value))];
        if (vs.length > 1) { vals.push("CONFLICT: " + list.map((e) => e.value).join(" / ")); marks.push("conflict"); }
        else { vals.push(vs[0]); marks.push(list.some((e) => e.needsReview) ? "review" : "ok"); }
      }
      const row = ml.addRow(vals);
      marks.forEach((m, i) => {
        if (!m) return;
        const c = row.getCell(4 + i);
        c.alignment = { horizontal: "center" };
        c.fill = m === "conflict" ? conflictFill : m === "review" ? reviewFill : okFill;
        if (m === "conflict") { c.font = { bold: true, color: { argb: "FF9C0006" } }; ml.getColumn(4 + i).width = 16; }
      });
    }

    // Conflicts
    const cf = wb.addWorksheet("Conflicts");
    cf.columns = [
      { header: "Cadet Name", key: "name", width: 28 },
      { header: "Objective", key: "obj", width: 11 },
      { header: "Values", key: "vals", width: 20 },
      { header: "Sources", key: "src", width: 70 },
    ];
    for (const c of res.conflicts) {
      cf.addRow({ name: c.name, obj: c.objective, vals: c.entries.map((e) => e.value).join(" / "), src: c.entries.map((e) => `${e.value} from ${e.source}`).join("; ") });
    }
    if (!res.conflicts.length) cf.addRow({ name: "No conflicts found" });
    styleHeader(cf, headFill, headFont);

    // Sheets processed
    const sp = wb.addWorksheet("Sheets");
    sp.columns = [
      { header: "Source file", key: "f", width: 36 }, { header: "Page", key: "p", width: 7 },
      { header: "Included", key: "i", width: 9 }, { header: "Type", key: "t", width: 22 },
      { header: "Cadet rows", key: "c", width: 10 }, { header: "Objectives", key: "o", width: 60 },
      { header: "Values entered", key: "v", width: 12 },
    ];
    for (const sh of sheets) {
      const n = res.entries.filter((e) => e.sheet === sh).length;
      sp.addRow({ f: sh.file, p: sh.page, i: sh.include === false ? "No" : "Yes", t: sh.kind === "digital" ? "Digital trainer submission" : sh.digital ? "Digital PDF (text layer)" : "Scan / image (OCR)", c: sh.rows.filter((r) => !r.example).length, o: sh.objectives.map((o) => o.finalId != null ? o.finalId : o.id).join(", "), v: n });
    }
    styleHeader(sp, headFill, headFont);

    const buf = await wb.xlsx.writeBuffer();
    return { buffer: buf, result: res, masterLayout: { objectives, cadetRows } };
  }

  function styleHeader(ws, fill, font) {
    ws.getRow(1).eachCell((c) => { c.fill = fill; c.font = font; c.alignment = { vertical: "middle", wrapText: true }; });
  }

  window.SheetCombine = { parseMasterWorkbook, combine, buildWorkbook, matchCadet, matchObjective, normKey, cleanName, similarity };
})();
