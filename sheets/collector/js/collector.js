// A5 collector: digital trainer submissions (.json) + optional returned PDF/image sheets
// -> one combined Excel workbook (same layout as the Objective Sheet Reader).
function assetQuery() {
  try {
    const meta = document.querySelector('meta[name="asset-version"]');
    const value = meta && meta.getAttribute("content");
    return value ? "?v=" + encodeURIComponent(value) : "";
  } catch (e) { return ""; }
}
const ASSET_Q = assetQuery();
let pdfjsLib = null;
try {
  pdfjsLib = await import("../vendor/pdfjs/pdf.min.mjs" + ASSET_Q);
  if (pdfjsLib && pdfjsLib.GlobalWorkerOptions) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = new URL("../vendor/pdfjs/pdf.worker.min.mjs" + ASSET_Q, import.meta.url).href;
  }
} catch (e) { pdfjsLib = null; }

const R = window.SheetReader;
const SC = window.SheetCombine;
const BASE = new URL("../", import.meta.url).href;
const LEVELS = ["Ka", "Kb", "P1", "P2", "P3", "A", "NCG"];

const state = { sheets: [], packets: [], master: null, masterName: "", busy: false };
window.collectorState = state;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function setProgress(frac, text) {
  const progress = $("progress"), fill = $("progressFill"), label = $("progressText");
  if (progress) progress.classList.remove("hidden");
  if (fill) fill.style.width = Math.round(frac * 100) + "%";
  if (label) label.textContent = text;
}

// ---------- digital submissions ----------
function submissionToSheet(sub, fileName) {
  const objectives = (sub.objectives || []).map((id) => ({ id: String(id), finalId: String(id) }));
  const rows = (sub.rows || []).map((r) => ({
    name: r.name, finalName: r.name, asLev: r.className || "", example: false, include: true,
    cells: objectives.map((o, oi) => {
      const v = Array.isArray(r.values) ? r.values[oi] : "";
      const locked = Array.isArray(r.locked) ? r.locked[oi] : null;
      const val = !locked && LEVELS.includes(v) ? v : "";
      return { kind: val ? "mark" : "blank", value: val, finalValue: null, needsReview: false, confirmed: true, digitalValue: val || null };
    }),
  }));
  const when = sub.submittedAt ? new Date(sub.submittedAt) : null;
  return {
    id: `sub:${fileName}:${Math.random().toString(36).slice(2, 7)}`,
    file: `${sub.trainer || "Trainer"} (digital${when && !isNaN(when) ? ", " + when.toLocaleString([], { month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" }) : ""})`,
    sourceFile: fileName, page: 1, include: true, digital: true, kind: "digital",
    trainer: sub.trainer || "", sheetId: sub.sheetId || "", sheetTitle: sub.sheetTitle || "", packetId: sub.packetId || "",
    weekLabel: sub.weekLabel || "", submittedAt: sub.submittedAt || "",
    objectives, rows,
  };
}

async function readJson(file) {
  const data = JSON.parse(await file.text());
  if (data && data.format === "det250-digital-submission") {
    state.sheets.push(submissionToSheet(data, file.name));
    return true;
  }
  if (data && data.format === "det250-digital-week-packet") {
    state.packets.push({ file: file.name, packet: data });
    return true;
  }
  return false;
}

// ---------- PDF / image fallback (same engine as the Objective Sheet Reader) ----------
async function renderPdfPages(file) {
  if (!pdfjsLib) throw new Error("PDF reader failed to load.");
  const buf = await file.arrayBuffer();
  const doc = await pdfjsLib.getDocument({ data: buf }).promise;
  const pages = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const vp = page.getViewport({ scale: 200 / 72 });
    const c = document.createElement("canvas");
    c.width = Math.round(vp.width); c.height = Math.round(vp.height);
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    const tc = await page.getTextContent();
    const items = tc.items.filter((i) => i.str && i.str.trim()).length >= 5 ? R.textItemsToBoxes(tc, vp) : [];
    pages.push({ canvas: c, items, page: p });
  }
  return pages;
}

async function renderImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const long = Math.max(img.naturalWidth, img.naturalHeight);
    const scale = long < 1400 ? 2200 / long : long > 3200 ? 2600 / long : 1;
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * scale); c.height = Math.round(img.naturalHeight * scale);
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return [{ canvas: c, items: [], page: 1 }];
  } finally { URL.revokeObjectURL(url); }
}

function toSheet(g, file, page) {
  return {
    id: `${file}#${page}#${Math.random().toString(36).slice(2, 7)}`,
    file, sourceFile: file, page, digital: g.digital, include: true, kind: "pdf",
    objectives: g.objectives.map((o) => ({ id: o.id, digits: o.digits, src: o.src, finalId: null })),
    rows: g.rows.map((r) => ({
      name: r.name, finalName: null, asLev: r.asLev, example: r.example, include: true,
      cells: r.cells.map((c) => ({
        kind: c.kind, value: c.value, finalValue: null, needsReview: c.needsReview, confirmed: false,
        confidence: c.confidence, note: c.note, digitalValue: c.digitalValue || null, gray: c.gray,
      })),
    })),
  };
}

async function processFiles(fileList) {
  const files = [...fileList];
  if (!files.length || state.busy) return;
  state.busy = true;
  const skipped = [];
  let worker = null;
  let done = 0;
  for (const file of files) {
    setProgress(done / files.length, `Reading ${file.name}…`);
    try {
      if (/\.json$/i.test(file.name) || file.type === "application/json") {
        if (!(await readJson(file))) skipped.push(`${file.name} (not a submission or week packet)`);
      } else {
        const isPdf = /pdf$/i.test(file.name) || file.type === "application/pdf";
        const pages = isPdf ? await renderPdfPages(file) : await renderImage(file);
        let found = 0;
        for (const pg of pages) {
          const { img } = R.prepare(pg.canvas);
          const { tables } = R.findGrids(img);
          for (const t of tables) {
            if (!worker) worker = await R.getOcr(BASE);
            setProgress((done + 0.5) / files.length, `Reading ${file.name}, page ${pg.page}…`);
            const g = await R.readTable(img, t, pg.items, worker, {});
            if (!g) continue;
            found++;
            state.sheets.push(toSheet(g, file.name, pg.page));
          }
        }
        if (!found) skipped.push(file.name);
      }
    } catch (err) {
      console.error(err);
      skipped.push(`${file.name} (${err.message || err})`);
    }
    done++;
  }
  state.busy = false;
  $("progress").classList.add("hidden");
  if (skipped.length) alert("Could not read: " + skipped.join(", "));
  applyMaster();
  render();
}

// Same objective/name matching the sheet reader does for PDF sheets.
function applyMaster() {
  for (const sh of state.sheets) {
    if (sh.kind === "digital") continue;
    for (const o of sh.objectives) {
      if (o.userEdited) continue;
      const m = SC.matchObjective(o, state.master);
      o.finalId = m.id;
      if (!state.master) {
        const cur = o.finalId || "";
        const dg = (cur || o.digits || "").replace(/\D/g, "");
        if (dg && window.S27_OBJECTIVE_IDS) {
          const hits = window.S27_OBJECTIVE_IDS.filter((id) => id.replace(/\D/g, "") === dg);
          if (hits.length === 1) { o.finalId = hits[0]; continue; }
        }
        if (!o.finalId) o.finalId = cur || dg;
      }
    }
    for (const r of sh.rows) {
      if (r.example) continue;
      const m = SC.matchCadet(r.finalName != null ? r.finalName : r.name, state.master, { className: r.asLev });
      if (state.master && m && m.how !== "ambiguous" && r.finalName == null && m.score >= 0.75) r.finalName = m.cadet.name;
    }
  }
}

function currentValue(cell) { return cell.finalValue != null ? cell.finalValue : cell.value; }

function missingTrainers() {
  const out = [];
  for (const { packet } of state.packets) {
    for (const s of packet.sheets || []) {
      const got = state.sheets.some((sh) => sh.kind === "digital" && sh.include !== false &&
        ((sh.sheetId && sh.sheetId === s.id) || (sh.trainer && sh.trainer.toLowerCase() === String(s.trainer).toLowerCase())));
      if (!got) out.push({ week: packet.weekLabel, trainer: s.trainer, title: s.title });
    }
  }
  return out;
}

function render() {
  const has = state.sheets.length > 0 || state.packets.length > 0;
  $("results").classList.toggle("hidden", !has);
  if (!has) return;
  const res = SC.combine(state.sheets, state.master);
  const digital = state.sheets.filter((s) => s.kind === "digital").length;
  const pdf = state.sheets.filter((s) => s.kind === "pdf").length;
  const review = res.entries.filter((e) => e.needsReview).length;
  const missing = missingTrainers();
  $("summaryCards").innerHTML = [
    [`${digital}`, "digital submissions"],
    [`${pdf}`, "PDF / image sheets"],
    [`${new Set(res.entries.map((e) => e.key)).size}`, "cadets with values"],
    [`${res.entries.length}`, "values entered"],
    [`${res.conflicts.length}`, "conflicts", res.conflicts.length > 0],
    [`${review}`, "PDF cells to double-check", review > 0],
  ].map(([n, l, w]) => `<div class="card ${w ? "warn" : ""}"><b>${n}</b>${l}</div>`).join("");

  $("missingBox").innerHTML = state.packets.length
    ? (missing.length
      ? `<div class="missing-box"><b>Not submitted yet (${missing.length}):</b> ${missing.map((m) => esc(m.trainer) + " — " + esc(m.title)).join("; ")}</div>`
      : `<div class="ok-box">Every trainer in the week packet has submitted.</div>`)
    : "";

  $("conflictBox").innerHTML = res.conflicts.length
    ? `<div class="conflict-box"><b>${res.conflicts.length} conflict(s):</b> the same cadet and objective got different values.<ul>` +
      res.conflicts.map((c, i) => `<li>${esc(c.name)} · ${esc(c.objective)}: ` +
        c.entries.map((e) => `${esc(e.value)} from ${esc(e.source)}`).join(" vs ") +
        ` — use <select data-conflict="${i}"><option value="">keep CONFLICT</option>` +
        [...new Set(c.entries.map((e) => e.value))].map((v) => `<option value="${esc(v)}">${esc(v)}</option>`).join("") +
        `</select></li>`).join("") + `</ul></div>`
    : `<div class="ok-box">No conflicts.</div>`;
  state.lastConflicts = res.conflicts;

  const srcRows = state.sheets.map((sh, i) => {
    const n = res.entries.filter((e) => e.sheet === sh).length;
    const type = sh.kind === "digital" ? "Digital submission" : (sh.digital ? "Digital / Apple Pencil PDF (text layer)" : "Scan / image (OCR)");
    return `<tr><td><input type="checkbox" data-include="${i}" ${sh.include === false ? "" : "checked"}></td>
      <td>${esc(sh.sourceFile || sh.file)}</td><td>${esc(sh.kind === "digital" ? sh.trainer : "p." + sh.page)}</td><td>${esc(sh.sheetTitle || "")}</td>
      <td>${type}</td><td>${sh.rows.filter((r) => !r.example).length}</td><td>${esc(sh.objectives.map((o) => o.finalId != null ? o.finalId : o.id).join(", "))}</td><td>${n}</td></tr>`;
  }).join("");
  const pkRows = state.packets.map((p) => `<tr><td></td><td>${esc(p.file)}</td><td></td><td>${esc(p.packet.weekLabel || "")}</td><td>Week packet (expected trainers: ${(p.packet.sheets || []).length})</td><td></td><td></td><td></td></tr>`).join("");
  $("sourcesTable").innerHTML = `<tr><th>Use</th><th>File</th><th>Trainer / page</th><th>Sheet</th><th>Type</th><th>Cadet rows</th><th>Objectives</th><th>Values</th></tr>` + srcRows + pkRows;

  renderMasterLayout(res);

  const sorted = res.entries.slice().sort((a, b) => (a.masterRow || 1e6) - (b.masterRow || 1e6) || a.name.localeCompare(b.name));
  $("entriesTable").innerHTML = `<tr><th>Master Row</th><th>Cadet</th><th>Objective</th><th>Value</th><th>Source</th><th>Status</th></tr>` +
    sorted.map((e) => `<tr class="${e.conflict ? "conflict" : ""}"><td>${e.masterRow || ""}</td><td>${esc(e.masterName || e.displayName || e.name)}</td><td>${esc(e.objective)}</td><td>${esc(e.value)}</td><td>${esc(e.source)}</td><td>${esc(statusText(e))}</td></tr>`).join("");
}

function statusText(e) {
  const s = [];
  if (e.conflict) s.push("CONFLICT");
  if (e.needsReview) s.push("Needs review (PDF reading)");
  if (e.duplicate) s.push("Same value on more than one sheet");
  if (e.matchHow === "unmatched") s.push("Name not matched to master");
  if (e.matchHow === "ambiguous") s.push("Name match ambiguous");
  if (e.masterValue && e.masterValue !== e.value) s.push(`Master currently has ${e.masterValue}`);
  return s.join("; ") || "OK";
}

// Mirrors the Master Layout sheet written by combine.js buildWorkbook.
function renderMasterLayout(res) {
  const master = state.master;
  let objectives, cadetRows;
  const sheetObjs = [...new Set(res.entries.map((e) => e.objective))];
  if (master) {
    objectives = master.objectives.slice();
    cadetRows = master.cadets.map((c) => ({ row: c.row, name: c.name, as: c.asLevel, key: "M:" + c.name }));
  } else {
    objectives = sheetObjs.slice().sort((a, b) => String(a).localeCompare(String(b), undefined, { numeric: true }));
    cadetRows = [];
    for (const e of res.entries) if (!cadetRows.find((x) => x.key === e.key)) cadetRows.push({ row: "", name: e.displayName || e.name, as: e.asLev, key: e.key });
  }
  const html = [`<tr><th>Master Row</th><th>Cadet Name</th><th>AS Level</th>${objectives.map((o) => `<th>${esc(o)}</th>`).join("")}</tr>`];
  for (const cr of cadetRows) {
    const tds = [];
    for (const o of objectives) {
      const list = res.entries.filter((e) => e.key === cr.key && e.objective === o);
      if (!list.length) { tds.push("<td></td>"); continue; }
      const vs = [...new Set(list.map((e) => e.value))];
      if (vs.length > 1) tds.push(`<td class="conflict">CONFLICT: ${esc(list.map((e) => e.value).join(" / "))}</td>`);
      else tds.push(`<td class="${list.some((e) => e.needsReview) ? "review" : "v"}">${esc(vs[0])}</td>`);
    }
    html.push(`<tr><td>${cr.row}</td><td>${esc(cr.name)}</td><td>${esc(cr.as || "")}</td>${tds.join("")}</tr>`);
  }
  $("masterLayout").innerHTML = html.join("");
}

async function download() {
  const { buffer } = await SC.buildWorkbook(state.sheets, state.master);
  const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  const d = new Date();
  a.download = `Objective_Sheets_Combined_${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}.xlsx`;
  document.body.appendChild(a); a.click(); a.remove();
  return true;
}
window.collectorDownload = download;

async function loadMasterBuffer(buf, name) {
  try {
    const m = await SC.parseMasterWorkbook(buf);
    state.master = m; state.masterName = name;
    $("masterStatus").textContent = `Loaded ${name}: sheet "${m.sheetName}", ${m.cadets.length} cadets, ${m.objectives.length} objective columns.`;
  } catch (err) {
    state.master = null;
    $("masterStatus").textContent = "Could not read that workbook: " + (err.message || err);
  }
  applyMaster();
  render();
}


// ---------- pull from the submissions folder ----------
// Submissions saved by the Apps Script in the Google Drive folder 'S27 Objective Tracker Sheets' are
// downloaded (or synced with Google Drive for desktop) and loaded with "Choose synced folder".
// Keeps the newest submission per trainer + sheet; older resubmissions are kept as backups but not combined.

async function loadSyncedFolder(fileList) {
  const loaded = [];
  let packets = 0;
  for (const file of fileList) {
    if (!/\.json$/i.test(file.name)) continue;
    try {
      const data = JSON.parse(await file.text());
      if (data.format === "det250-digital-submission") loaded.push({ sub: data, name: file.webkitRelativePath || file.name });
      else if (data.format === "det250-digital-week-packet") { state.packets.push({ file: file.name, packet: data }); packets++; }
    } catch (e) { /* skip unreadable */ }
  }
  addFolderSubmissions(loaded, "synced folder");
}

function addFolderSubmissions(loaded, label) {
  // newest per trainer+sheet wins
  const newest = new Map();
  for (const x of loaded) {
    const k = (x.sub.packetId || "") + "|" + (x.sub.sheetId || x.sub.trainer || "");
    const cur = newest.get(k);
    if (!cur || String(x.sub.submittedAt) > String(cur.sub.submittedAt)) newest.set(k, x);
  }
  let added = 0, skippedOld = 0, already = 0;
  for (const x of loaded) {
    const k = (x.sub.packetId || "") + "|" + (x.sub.sheetId || x.sub.trainer || "");
    if (newest.get(k) !== x) { skippedOld++; continue; }
    if (state.sheets.some((sh) => sh.kind === "digital" && sh.submittedAt === x.sub.submittedAt && sh.sheetId === x.sub.sheetId)) { already++; continue; }
    const sh = submissionToSheet(x.sub, x.name);
    sh.sourceFile = x.name;
    state.sheets.push(sh);
    added++;
  }
  $("folderStatus").textContent = `${label}: ${loaded.length} submission file(s) found, ${added} loaded` +
    (skippedOld ? `, ${skippedOld} older resubmission(s) kept as backup only` : "") +
    (already ? `, ${already} already loaded` : "") + ".";
  applyMaster();
  render();
  return { added, skippedOld, already };
}


// ---------- direct pull from Google Drive via Apps Script ----------
const COLLECTOR_ENDPOINT = new URLSearchParams(location.search).get("endpoint") || "https://script.google.com/macros/s/AKfycbysA8KmTYwYmaL7Z62519mvGc7e7L-kvTsyMH7GCU34tLazSEQFoz_Z_s1MH0-ys0tN0g/exec";
const ADMIN_CODE_KEY = "det250-a5-admin-code";

function loadSavedCode() {
  try { return localStorage.getItem(ADMIN_CODE_KEY) || ""; } catch (e) { return ""; }
}
function saveCode(code) {
  try {
    if (code) localStorage.setItem(ADMIN_CODE_KEY, code);
    else localStorage.removeItem(ADMIN_CODE_KEY);
  } catch (e) { /* private mode */ }
}

function setDriveStatus(text, kind) {
  const el = $("drivePullStatus");
  if (!el) return;
  el.textContent = text;
  el.className = "status" + (kind ? " " + kind : "");
}

async function pullFromDrive() {
  const weekLabel = $("weekFilterSelect").value || "";
  const btn = $("pullDriveBtn");
  btn.disabled = true;
  setDriveStatus("Pulling submissions from Google Drive…", "");
  try {
    const res = await fetch(COLLECTOR_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "listSubmissions",
        weekLabel: weekLabel,
      }),
    });
    if (!res.ok) throw new Error("Server answered " + res.status);
    const data = await res.json();
    if (!data || data.ok === false) {
      throw new Error((data && data.error) || "Could not pull submissions from Drive.");
    }

    // Update week dropdown options
    if (Array.isArray(data.weeks)) {
      const sel = $("weekFilterSelect");
      const prev = sel.value;
      sel.innerHTML = '<option value="">All weeks</option>' +
        data.weeks.map((w) => `<option value="${esc(w)}">${esc(w)}</option>`).join("");
      if (data.weeks.includes(prev)) sel.value = prev;
    }

    // Load current published packet automatically so Missing Trainers works without dropping the packet file
    if (data.packet && data.packet.format === "det250-digital-week-packet") {
      state.packets = state.packets.filter((p) => p.file !== "Current_Week_Packet.json (Drive)");
      state.packets.push({ file: "Current_Week_Packet.json (Drive)", packet: data.packet });
    }

    const items = Array.isArray(data.submissions) ? data.submissions : [];
    const loaded = items
      .filter((x) => x && x.submission && x.submission.format === "det250-digital-submission")
      .map((x) => ({ sub: x.submission, name: x.name || "Drive_submission.json" }));

    const summary = addFolderSubmissions(loaded, "Google Drive");
    setDriveStatus(
      `✓ Pulled from Google Drive: ${loaded.length} submission file(s) found, ${summary.added} loaded` +
      (summary.skippedOld ? `, ${summary.skippedOld} older resubmission(s) skipped` : "") +
      (summary.already ? `, ${summary.already} already loaded` : "") +
      (data.packet ? ` · current packet "${data.packet.weekLabel || "active"}" loaded` : "") + ".",
      "ok"
    );
    return true;
  } catch (err) {
    setDriveStatus("Could not pull from Drive: " + (err.message || err), "err");
    return false;
  } finally {
    btn.disabled = false;
  }
}
window.collectorPullFromDrive = pullFromDrive;

function init() {
  const dz = $("dropzone"), fi = $("fileInput");
  if (!dz || !fi || !$("masterInput") || !$("downloadBtn") || !$("folderInput") || !$("clearBtn") || !$("sourcesTable") || !$("conflictBox") || !$("pullDriveBtn") || !$("weekFilterSelect")) return;
  dz.onclick = () => fi.click();
  fi.onchange = () => { processFiles(fi.files); fi.value = ""; };
  ["dragenter", "dragover"].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add("dragover"); }));
  ["dragleave", "drop"].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove("dragover"); }));
  dz.addEventListener("drop", (e) => processFiles(e.dataTransfer.files));
  $("masterInput").onchange = (e) => { if (e.target.files[0]) e.target.files[0].arrayBuffer().then((b) => loadMasterBuffer(b, e.target.files[0].name)); };
  $("downloadBtn").onclick = download;
  $("folderInput").onchange = (e) => { loadSyncedFolder([...e.target.files]); e.target.value = ""; };
  $("clearBtn").onclick = () => { state.sheets = []; state.packets = []; render(); };
  $("sourcesTable").onchange = (e) => {
    const cb = e.target.closest("[data-include]");
    if (cb) { state.sheets[+cb.dataset.include].include = cb.checked; render(); }
  };
  $("conflictBox").onchange = (e) => {
    const sel = e.target.closest("[data-conflict]");
    if (!sel || !sel.value) return;
    const c = state.lastConflicts[+sel.dataset.conflict];
    for (const en of c.entries) en.cell.finalValue = sel.value;
    render();
  };
  $("pullDriveBtn").onclick = () => pullFromDrive();
  $("weekFilterSelect").onchange = () => pullFromDrive();
  window.collectorReady = true;
}
try { init(); } catch (e) { /* keep the static collector page visible */ }
