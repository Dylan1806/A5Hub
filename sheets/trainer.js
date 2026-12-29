// iPad trainer page: auto-loads the published week packet -> pick your name ->
// tap proficiencies (limited to each class's target level + A/NCG, with PDF-style descriptions) -> submit.
(function () {
  "use strict";
  const PROF_LEVELS = ["Ka", "Kb", "P1", "P2", "P3"];
  const LEVEL_RANK = { Ka: 1, Kb: 2, P1: 3, P2: 4, P3: 5 };
  const LEVEL_SHORT = {
    Ka: "Remember",
    Kb: "Understand",
    P1: "Partially Proficient",
    P2: "Competent",
    P3: "Highly Proficient",
  };
  const LEVEL_GENERAL = {
    Ka: "Remember — recall facts, terms, or basic concepts.",
    Kb: "Understand — explain ideas, concepts, or procedures.",
    P1: "Partially Proficient — do or participate with few mistakes.",
    P2: "Competent — perform, command, or direct with no mistakes.",
    P3: "Highly Proficient — coach, mentor, supervise, or instruct others.",
  };

  const PACKET_KEY = "det250-digital-packet";
  const DRAFT_PREFIX = "det250-digital-draft:";
  const DONE_PREFIX = "det250-digital-done:";
  const OUTBOX_KEY = "det250-digital-outbox";
  const DEFAULT_ENDPOINT = "https://script.google.com/macros/s/AKfycbysA8KmTYwYmaL7Z62519mvGc7e7L-kvTsyMH7GCU34tLazSEQFoz_Z_s1MH0-ys0tN0g/exec";
  const SUBMIT_ENDPOINT = new URLSearchParams(location.search).get("endpoint") || DEFAULT_ENDPOINT;

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  const state = { packet: null, packetSource: "", sheet: null, marks: {}, picker: null, lastSubmission: null };
  window.trainerState = state;

  function lsGet(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } }

  function normalizeLevel(v) {
    if (v == null) return "";
    const c = String(v).replace(/\s+/g, "").toUpperCase();
    if (c === "KA") return "Ka";
    if (c === "KB") return "Kb";
    if (c === "P1") return "P1";
    if (c === "P2") return "P2";
    if (c === "P3") return "P3";
    return "";
  }

  function packetId(p) {
    const s = JSON.stringify([p.weekLabel, p.createdAt, p.sheets.map((x) => [x.trainer, x.title, x.cadets.length, x.objectives.map((o) => o.id)])]);
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return "pk" + (h >>> 0).toString(36);
  }

  function show(view) {
    for (const id of ["loadView", "pickView", "sheetView", "doneView"]) {
      const node = $(id);
      if (node) node.classList.toggle("hidden", id !== view);
    }
    const bar = document.querySelector(".submit-bar");
    if (bar) bar.style.display = view === "sheetView" ? "" : "none";
  }

  function setBanner(text, isWarn) {
    const b = $("packetBanner");
    if (!b) return;
    if (!text) { b.classList.add("hidden"); b.textContent = ""; return; }
    b.textContent = text;
    b.classList.toggle("warn", Boolean(isWarn));
    b.classList.remove("hidden");
  }

  function validatePacket(p) {
    if (!p || p.format !== "det250-digital-week-packet" || !Array.isArray(p.sheets)) {
      throw new Error("That file is not a digital week packet exported from the Objective Tracker.");
    }
    if (!p.sheets.length) throw new Error("The packet has no sheets.");
  }

  function setPacket(p, sourceLabel, isWarn) {
    validatePacket(p);
    p.packetId = packetId(p);
    state.packet = p;
    state.packetSource = sourceLabel || "";
    lsSet(PACKET_KEY, p);
    $("weekLabel").textContent = p.weekLabel || "";
    $("changePacketBtn").style.display = "";
    $("refreshPacketBtn").style.display = "";
    setBanner(sourceLabel || "", isWarn);
    renderTrainers();
    show("pickView");
  }

  function draftKey(sheet) { return DRAFT_PREFIX + state.packet.packetId + ":" + sheet.id; }
  function doneKey(sheet) { return DONE_PREFIX + state.packet.packetId + ":" + sheet.id; }

  function isOpen(cell) { return cell.status === "needed" || cell.status === "partial"; }

  function counts(sheet, marks) {
    let open = 0, filled = 0;
    sheet.cadets.forEach((c, ci) => c.cells.forEach((cell, oi) => {
      if (!isOpen(cell)) return;
      open++;
      if (marks[ci + ":" + oi]) filled++;
    }));
    return { open, filled };
  }

  // Determine the single required proficiency level for a cadet on an objective.
  // Order: 1) cell.requiredLevel from packet v2, 2) obj.required[className] (handling combined classes
  // like BCL/BC by taking the higher required level), 3) sheet.examples fallback, 4) "" (unknown -> fallback).
  function resolveRequiredLevel(sheet, cadet, obj, cell, oi) {
    const direct = normalizeLevel(cell && cell.requiredLevel);
    if (direct) return direct;

    const cls = String((cadet && cadet.className) || "").trim();
    if (cls && obj && obj.required) {
      const parts = cls.includes("/") ? cls.split("/").map((p) => p.trim()).filter(Boolean) : [cls];
      let best = "";
      for (const p of parts) {
        const lvl = normalizeLevel(obj.required[p]);
        if (lvl && (!best || (LEVEL_RANK[lvl] || 0) > (LEVEL_RANK[best] || 0))) best = lvl;
      }
      if (best) return best;
    }

    if (cls && Array.isArray(sheet.examples)) {
      const parts = cls.includes("/") ? cls.split("/").map((p) => p.trim()).filter(Boolean) : [cls];
      let best = "";
      for (const p of parts) {
        const ex = sheet.examples.find((e) => e.className === p);
        const lvl = normalizeLevel(ex && ex.targets && ex.targets[oi]);
        if (lvl && (!best || (LEVEL_RANK[lvl] || 0) > (LEVEL_RANK[best] || 0))) best = lvl;
      }
      if (best) return best;
    }

    return "";
  }

  function levelDescription(obj, lvl) {
    const text = obj && obj.levels && obj.levels[lvl] ? String(obj.levels[lvl]).trim() : "";
    if (text) return { text, fromWorkbook: true };
    if (obj && obj.isKnowledge && (lvl === "Ka" || lvl === "Kb")) {
      const extra = obj.achievement ? ` (Achievement: ${obj.achievement})` : "";
      return { text: LEVEL_GENERAL[lvl] + extra, fromWorkbook: false };
    }
    return { text: LEVEL_GENERAL[lvl] || "", fromWorkbook: false };
  }

  function renderTrainers() {
    const p = state.packet;
    $("trainerGrid").innerHTML = p.sheets.map((s, i) => {
      const marks = lsGet(draftKey(s)) || {};
      const c = counts(s, marks);
      const done = lsGet(doneKey(s));
      return `<button type="button" class="trainer-card" data-sheet="${i}">
        <div class="name">${esc(s.trainer)}</div>
        <div class="meta">${esc(s.title)}${s.room ? " · Room " + esc(s.room) : ""}</div>
        <div class="meta">${s.cadets.length} cadets · ${s.objectives.length} objectives</div>
        ${done ? `<div class="done">✓ Submitted ${esc(new Date(done).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }))}</div>` : (c.filled ? `<div class="meta">In progress: ${c.filled}/${c.open} marked</div>` : "")}
      </button>`;
    }).join("");
  }

  function openSheet(i) {
    const s = state.packet.sheets[i];
    state.sheet = s;
    state.marks = lsGet(draftKey(s)) || {};
    $("sheetTitle").textContent = s.title;
    $("sheetMeta").textContent = [`Trainer: ${s.trainer}`, s.room ? `Room ${s.room}` : "", s.teamLead ? `Team Lead: ${s.teamLead}` : "", state.packet.weekLabel || ""].filter(Boolean).join(" · ");
    $("submitMsg").textContent = "";
    renderGrid();
    show("sheetView");
    window.scrollTo(0, 0);
  }

  function renderGrid() {
    const s = state.sheet;
    const head1 = `<tr class="ids"><th class="cls">Class</th><th class="name">Cadet</th>${s.objectives.map((o, oi) => `<th class="obj-col"><button type="button" class="obj-head-btn" data-obj-info="${oi}" title="Tap to see proficiency meanings for ${esc(o.id)}"><span class="obj-head-id">${esc(o.id)} <span class="obj-head-info" aria-hidden="true">ⓘ</span></span><div class="lbl">${esc(o.label)}</div></button></th>`).join("")}</tr>`;
    const examples = (s.examples || []).map((ex) => `<tr class="example"><td class="cls">${esc(ex.className)}</td><td class="name">[Example]</td>${ex.targets.map((t) => `<td class="${t === "--" ? "gray" : ""}">${esc(t)}</td>`).join("")}</tr>`).join("");
    let prevCls = null;
    const rows = s.cadets.map((c, ci) => {
      const groupStart = prevCls !== null && c.className !== prevCls;
      prevCls = c.className;
      const cells = c.cells.map((cell, oi) => {
        if (cell.status === "na") return `<td class="cell gray"><span class="box">--</span></td>`;
        if (cell.status === "met") return `<td class="cell gray"><span class="box"></span></td>`;
        const v = state.marks[ci + ":" + oi] || "";
        const prior = cell.status === "partial" && cell.prior ? `<span class="prior">now ${esc(cell.prior)}</span>` : "";
        return `<td class="cell open ${v ? "filled" : ""} ${v === "A" || v === "NCG" ? "alt" : ""}"><button type="button" class="box" data-ci="${ci}" data-oi="${oi}" aria-label="${esc(c.name)} ${esc(s.objectives[oi].id)}">${esc(v)}${v ? "" : prior}</button></td>`;
      }).join("");
      const openIdx = c.cells.map((cell, oi) => (isOpen(cell) ? oi : -1)).filter((oi) => oi >= 0);
      const allAbsent = openIdx.length > 0 && openIdx.every((oi) => state.marks[ci + ":" + oi] === "A");
      const rowBtn = openIdx.length ? `<button type="button" class="row-absent ${allAbsent ? "on" : ""}" data-row-absent="${ci}" title="Mark every open box in this row A (absent)">${allAbsent ? "A ✓" : "A row"}</button>` : "";
      return `<tr class="${groupStart ? "group-start" : ""}"><td class="cls">${esc(c.className)}</td><td class="name"><span>${esc(c.name)}</span>${rowBtn}</td>${cells}</tr>`;
    }).join("");
    $("grid").innerHTML = `<thead>${head1}</thead><tbody>${examples}${rows}</tbody>`;
    updateProgress();
  }

  function updateProgress() {
    const c = counts(state.sheet, state.marks);
    $("progressPill").textContent = `${c.filled} of ${c.open} open boxes marked`;
  }

  function openPicker(ci, oi) {
    state.picker = { ci, oi };
    const s = state.sheet;
    const cadet = s.cadets[ci];
    const obj = s.objectives[oi];
    const cell = cadet.cells[oi];
    const cur = state.marks[ci + ":" + oi] || "";
    const req = resolveRequiredLevel(s, cadet, obj, cell, oi);

    $("pickerLabel").textContent = `${cadet.name} (${cadet.className || "Unclassed"}) · ${obj.id} ${obj.label}`;

    const subEl = $("pickerSub");
    const critEl = $("pickerCriteria");
    const profBox = $("pickerProfButtons");

    if (req) {
      const priorText = cell.status === "partial" && cell.prior ? `Currently ${cell.prior} · ` : "";
      subEl.textContent = `${priorText}Target proficiency for ${cadet.className || "this cadet"}: ${req} (${LEVEL_SHORT[req] || req})`;
      subEl.className = "picker-sub";
      subEl.classList.remove("hidden");

      const info = levelDescription(obj, req);
      critEl.innerHTML = `<div class="crit-title">What ${esc(req)} means for ${esc(obj.id)}:</div><div>${esc(info.text)}</div>`;
      critEl.classList.remove("hidden");

      profBox.className = "picker-buttons single";
      profBox.innerHTML = `<button type="button" data-level="${esc(req)}" class="${cur === req ? "current" : ""}">${esc(req)}<small>${esc(LEVEL_SHORT[req] || "")}</small></button>`;
    } else {
      subEl.textContent = "Required proficiency for this class isn't in the packet — showing all levels.";
      subEl.className = "picker-sub warn";
      subEl.classList.remove("hidden");

      // Show available objective descriptions if any exist
      const hasAny = obj.levels && PROF_LEVELS.some((l) => obj.levels[l]);
      if (hasAny) {
        const lines = PROF_LEVELS.filter((l) => obj.levels[l]).map((l) => `<div><b>${l}:</b> ${esc(obj.levels[l])}</div>`).join("");
        critEl.innerHTML = `<div class="crit-title">Proficiency descriptions for ${esc(obj.id)}:</div>${lines}`;
        critEl.classList.remove("hidden");
      } else {
        critEl.classList.add("hidden");
      }

      profBox.className = "picker-buttons";
      profBox.innerHTML = PROF_LEVELS.map((l) => `<button type="button" data-level="${l}" class="${cur === l ? "current" : ""}">${l}<small>${esc(LEVEL_SHORT[l])}</small></button>`).join("");
    }

    document.querySelectorAll("#picker .picker-buttons.other button[data-level]").forEach((b) => {
      b.classList.toggle("current", b.dataset.level === cur);
    });
    $("picker").classList.remove("hidden");
  }

  function closePicker() { $("picker").classList.add("hidden"); state.picker = null; }

  // Objective header detail: the objective's row from the workbook tab "Objective Proficiencies",
  // shown exactly as written (same column headers, empty cells left blank, no paraphrases).
  const TAB_FIELDS = ["number", "description", "ka", "kb", "p1", "p2", "p3", "requiredLevel", "achievement"];
  function exactText(v) { return typeof v === "string" ? v : (v == null ? "" : String(v)); }

  function tabRowHtml(row) {
    return "<tr>" + TAB_FIELDS.map((f) => '<td data-field="' + f + '" class="tab-' + f + '">' + esc(exactText(row[f])) + "</td>").join("") + "</tr>";
  }

  function openObjectiveModal(oi) {
    const s = state.sheet;
    if (!s || !s.objectives[oi]) return;
    const o = s.objectives[oi];
    const note = $("objTabNote");
    if (o.proficiencyTab && typeof o.proficiencyTab === "object") {
      $("objTabBody").innerHTML = tabRowHtml(o.proficiencyTab);
      note.textContent = "";
      note.classList.add("hidden");
    } else {
      // Older packet without the verbatim tab row: show only workbook text the packet does carry,
      // never the short label or general scale wording, and say the packet needs re-publishing.
      const levels = o.levels || {};
      $("objTabBody").innerHTML = tabRowHtml({ number: o.id, description: o.description, ka: levels.Ka, kb: levels.Kb, p1: levels.P1, p2: levels.P2, p3: levels.P3, requiredLevel: "", achievement: o.achievement });
      note.textContent = "This week packet was made before the exact Objective Proficiencies text was included. Ask the A5 to publish the packet again from the Objective Tracker.";
      note.classList.remove("hidden");
    }
    $("objModal").classList.remove("hidden");
  }

  function closeObjectiveModal() { $("objModal").classList.add("hidden"); }

  function setMark(level) {
    if (!state.picker) return;
    const k = state.picker.ci + ":" + state.picker.oi;
    if (level) state.marks[k] = level; else delete state.marks[k];
    lsSet(draftKey(state.sheet), state.marks);
    closePicker();
    renderGrid();
  }

  // Per-cadet absent: set every open box in the row to A (or clear them if all are already A).
  function toggleRowAbsent(ci, forceSet) {
    const c = state.sheet.cadets[ci];
    const openIdx = c.cells.map((cell, oi) => (isOpen(cell) ? oi : -1)).filter((oi) => oi >= 0);
    const allAbsent = openIdx.length > 0 && openIdx.every((oi) => state.marks[ci + ":" + oi] === "A");
    const others = openIdx.some((oi) => state.marks[ci + ":" + oi] && state.marks[ci + ":" + oi] !== "A");
    if (allAbsent && !forceSet) {
      for (const oi of openIdx) delete state.marks[ci + ":" + oi];
    } else {
      if (others && !confirm(`${c.name} already has marks in this row. Replace them with A (absent)?`)) return;
      for (const oi of openIdx) state.marks[ci + ":" + oi] = "A";
    }
    lsSet(draftKey(state.sheet), state.marks);
    renderGrid();
  }

  function buildSubmission() {
    const s = state.sheet;
    const p = state.packet;
    const rows = s.cadets.map((c, ci) => ({
      name: c.name,
      className: c.className,
      masterRow: c.masterRow || null,
      values: c.cells.map((cell, oi) => (isOpen(cell) ? (state.marks[ci + ":" + oi] || "") : null)),
      locked: c.cells.map((cell) => (cell.status === "met" ? "met" : cell.status === "na" ? "na" : null)),
    }));
    return {
      format: "det250-digital-submission",
      version: 2,
      packetId: p.packetId,
      weekLabel: p.weekLabel || "",
      trainer: s.trainer,
      sheetId: s.id,
      sheetTitle: s.title,
      submittedAt: new Date().toISOString(),
      objectives: s.objectives.map((o) => o.id),
      rows,
    };
  }

  function submissionFileName(sub) {
    const safe = (x) => String(x || "").replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^_+|_+$/g, "");
    return `Submission_${safe(sub.weekLabel) || "week"}_${safe(sub.trainer)}.json`;
  }

  function outbox() { return lsGet(OUTBOX_KEY) || []; }
  function setOutbox(list) { lsSet(OUTBOX_KEY, list); }

  async function deliver(item) {
    const res = await fetch(SUBMIT_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(item.submission),
    });
    if (!res.ok) throw new Error("Server answered " + res.status);
    const receipt = await res.json().catch(() => ({}));
    if (receipt && receipt.ok === false) throw new Error(receipt.error || "Rejected by receiver");
    return receipt;
  }

  async function flushOutbox() {
    const pending = outbox();
    const left = [];
    let sent = 0;
    for (const item of pending) {
      try { item.receipt = await deliver(item); sent++; } catch (e) { item.error = e.message || String(e); left.push(item); }
    }
    setOutbox(left);
    return { sent, left: left.length };
  }

  function setDoneState(kind, text) {
    $("doneStatus").textContent = text;
    $("doneStatus").dataset.kind = kind;
    const failed = kind !== "sent";
    $("shareBtn").hidden = !failed;
    $("retryBtn").hidden = !failed;
  }

  async function submit() {
    const c = counts(state.sheet, state.marks);
    if (c.filled < c.open && !confirm(`${c.open - c.filled} open box(es) are still blank. Submit anyway?`)) return;
    const sub = buildSubmission();
    state.lastSubmission = sub;
    lsSet(doneKey(state.sheet), sub.submittedAt);
    const fname = submissionFileName(sub);
    $("doneTitle").textContent = `Submitted: ${sub.trainer}`;
    $("doneText").textContent = `${c.filled} entries recorded for "${sub.sheetTitle}".`;
    show("doneView");
    setDoneState("sending", "Sending to the S27 Objective Tracker Sheets folder…");
    try {
      const receipt = await deliver({ submission: sub });
      setDoneState("sent", `✓ Sent automatically and saved as ${receipt.file || fname}${receipt.folder ? " in " + receipt.folder : ""}. Nothing else to do.`);
    } catch (e) {
      const list = outbox().filter((x) => !(x.submission.sheetId === sub.sheetId && x.submission.submittedAt === sub.submittedAt));
      list.push({ submission: sub, queuedAt: new Date().toISOString(), error: e.message || String(e) });
      setOutbox(list);
      setDoneState("queued", `Not sent yet (${e.message || e}). It is saved on this iPad and will be retried automatically. If it still fails, use Share / Save as a backup.`);
    }
    $("doneHint").textContent = "The A5 collector pulls every submitted file from Google Drive and builds one combined Excel.";
  }

  async function shareOrSave() {
    const sub = state.lastSubmission;
    if (!sub) return;
    const fname = submissionFileName(sub);
    const blob = new Blob([JSON.stringify(sub, null, 2)], { type: "application/json" });
    const file = new File([blob], fname, { type: "application/json" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: fname }); return; } catch (e) { if (e && e.name === "AbortError") return; }
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = fname;
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  async function loadPacketFile(file) {
    try {
      setPacket(JSON.parse(await file.text()), "Loaded manually from local file (" + file.name + ").", false);
      $("loadMsg").textContent = "";
    } catch (e) {
      $("loadMsg").textContent = e.message || "Could not read that file.";
    }
  }

  // URL option: ?packet=<url> lets a hosted packet load directly.
  async function loadFromQuery() {
    const url = new URLSearchParams(location.search).get("packet");
    if (!url) return false;
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error("HTTP " + res.status);
      setPacket(await res.json(), "Loaded from packet URL.", false);
      return true;
    } catch (e) {
      $("loadMsg").textContent = "Could not load packet from " + url;
      return false;
    }
  }

  // Automatically fetch the published week packet from the Apps Script endpoint.
  async function loadPublishedPacket(isManualRefresh) {
    if (!isManualRefresh) {
      $("loadTitle").textContent = "Loading this week's sheets…";
      $("loadSub").textContent = "Checking for the week packet published by the A5.";
      $("loadMsg").textContent = "";
      show("loadView");
    } else {
      $("refreshPacketBtn").disabled = true;
      $("refreshPacketBtn").textContent = "Refreshing…";
    }
    try {
      const sep = SUBMIT_ENDPOINT.includes("?") ? "&" : "?";
      const res = await fetch(SUBMIT_ENDPOINT + sep + "action=packet&t=" + Date.now());
      if (!res.ok) throw new Error("Server answered " + res.status);
      const data = await res.json();
      if (!data || data.ok === false || !data.packet) {
        throw new Error((data && (data.message || data.error)) || "No published packet found.");
      }
      const when = data.updatedAt ? new Date(data.updatedAt).toLocaleString([], { month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
      setPacket(data.packet, `Loaded published packet${when ? " (updated " + when + ")" : ""} automatically.`, false);
      return true;
    } catch (e) {
      const saved = lsGet(PACKET_KEY);
      if (saved) {
        try {
          setPacket(saved, `Could not reach published packet (${e.message || e}). Showing cached packet from this device.`, true);
          return true;
        } catch (err) { /* ignore invalid cache */ }
      }
      $("loadTitle").textContent = "Published packet unavailable";
      $("loadSub").textContent = "Ask the A5 to publish this week's packet from the Objective Tracker, or load a backup packet (.json) file below.";
      $("loadMsg").textContent = e.message || "Could not load published packet.";
      $("changePacketBtn").style.display = "none";
      show("loadView");
      return false;
    } finally {
      $("refreshPacketBtn").disabled = false;
      $("refreshPacketBtn").textContent = "Refresh packet";
    }
  }

  function init() {
    const required = ["packetInput", "changePacketBtn", "refreshPacketBtn", "retryPacketBtn", "trainerGrid", "grid", "picker", "objModal", "backBtn", "nextTrainerBtn", "submitBtn", "shareBtn", "retryBtn", "clearBtn", "loadMsg", "loadTitle", "loadSub"];
    if (required.some((id) => !$(id))) return;
    $("packetInput").onchange = (e) => { if (e.target.files[0]) loadPacketFile(e.target.files[0]); e.target.value = ""; };
    $("changePacketBtn").onclick = () => {
      $("loadTitle").textContent = "Load a packet file (fallback)";
      $("loadSub").textContent = "Use this only if the published packet cannot be reached.";
      $("loadMsg").textContent = "";
      show("loadView");
    };
    $("refreshPacketBtn").onclick = () => loadPublishedPacket(true);
    $("retryPacketBtn").onclick = () => loadPublishedPacket(false);
    $("trainerGrid").onclick = (e) => { const b = e.target.closest("[data-sheet]"); if (b) openSheet(+b.dataset.sheet); };
    $("grid").onclick = (e) => {
      const ob = e.target.closest("[data-obj-info]");
      if (ob) { openObjectiveModal(+ob.dataset.objInfo); return; }
      const rb = e.target.closest("[data-row-absent]");
      if (rb) { toggleRowAbsent(+rb.dataset.rowAbsent); return; }
      const b = e.target.closest("button.box[data-ci]");
      if (b) openPicker(+b.dataset.ci, +b.dataset.oi);
    };
    $("picker").onclick = (e) => {
      const b = e.target.closest("[data-level]");
      if (b) { setMark(b.dataset.level); return; }
      if (e.target.closest("#rowAbsentBtn") && state.picker) { const ci = state.picker.ci; closePicker(); toggleRowAbsent(ci, true); return; }
      if (e.target.id === "pickerObjInfoBtn" && state.picker) { const oi = state.picker.oi; closePicker(); openObjectiveModal(oi); return; }
      if (e.target.id === "pickerClose" || e.target.id === "picker") closePicker();
    };
    $("objModal").onclick = (e) => {
      if (e.target.id === "objModalClose" || e.target.id === "objModal") closeObjectiveModal();
    };
    $("backBtn").onclick = () => { renderTrainers(); show("pickView"); };
    $("nextTrainerBtn").onclick = () => { renderTrainers(); show("pickView"); };
    $("submitBtn").onclick = submit;
    $("shareBtn").onclick = shareOrSave;
    $("retryBtn").onclick = async () => {
      setDoneState("sending", "Retrying…");
      await flushOutbox();
      const still = outbox().some((x) => state.lastSubmission && x.submission.submittedAt === state.lastSubmission.submittedAt);
      if (still) setDoneState("queued", "Still not sent. It stays saved on this iPad and will retry when the connection is back.");
      else setDoneState("sent", "✓ Sent automatically and saved in the S27 Objective Tracker Sheets folder. Nothing else to do.");
    };
    window.addEventListener("online", () => { flushOutbox(); });
    setInterval(() => { if (outbox().length) flushOutbox(); }, 30000);
    if (outbox().length) flushOutbox();
    $("clearBtn").onclick = () => { if (confirm("Clear all marks on this sheet?")) { state.marks = {}; lsSet(draftKey(state.sheet), {}); renderGrid(); } };

    loadFromQuery().then((ok) => {
      if (ok) return;
      loadPublishedPacket(false);
    }).catch(() => { /* keep the load screen if packet fetch fails unexpectedly */ });
  }
  try { init(); } catch (e) { /* keep the static trainer page visible */ }
})();
