// iPad trainer page: pick your name -> load the sheet the A5 built for you in the
// Objective Tracker (from the week packet) -> tap proficiencies -> submit.
(function () {
  "use strict";
  const LEVELS = ["Ka", "Kb", "P1", "P2", "P3", "A", "NCG"];
  const PACKET_KEY = "det250-digital-packet";
  const DRAFT_PREFIX = "det250-digital-draft:";
  const DONE_PREFIX = "det250-digital-done:";
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  const state = { packet: null, sheet: null, marks: {}, picker: null, lastSubmission: null };
  window.trainerState = state;

  function lsGet(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } }

  function packetId(p) {
    // Stable id from content so drafts/submissions belong to one packet.
    const s = JSON.stringify([p.weekLabel, p.createdAt, p.sheets.map((x) => [x.trainer, x.title, x.cadets.length, x.objectives.map((o) => o.id)])]);
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return "pk" + (h >>> 0).toString(36);
  }

  function show(view) {
    for (const id of ["loadView", "pickView", "sheetView", "doneView"]) $(id).classList.toggle("hidden", id !== view);
    document.querySelector(".submit-bar").style.display = view === "sheetView" ? "" : "none";
  }

  function validatePacket(p) {
    if (!p || p.format !== "det250-digital-week-packet" || !Array.isArray(p.sheets)) throw new Error("That file is not a digital week packet exported from the Objective Tracker.");
    if (!p.sheets.length) throw new Error("The packet has no sheets.");
  }

  function setPacket(p) {
    validatePacket(p);
    p.packetId = packetId(p);
    state.packet = p;
    lsSet(PACKET_KEY, p);
    $("weekLabel").textContent = p.weekLabel || "";
    $("changePacketBtn").style.display = "";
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
    const head1 = `<tr class="ids"><th class="cls">Class</th><th class="name">Cadet</th>${s.objectives.map((o) => `<th>${esc(o.id)}<div class="lbl">${esc(o.label)}</div></th>`).join("")}</tr>`;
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
    $("pickerLabel").textContent = `${s.cadets[ci].name} (${s.cadets[ci].className}) · ${s.objectives[oi].id} ${s.objectives[oi].label}`;
    const cur = state.marks[ci + ":" + oi] || "";
    document.querySelectorAll(".picker-buttons button").forEach((b) => b.classList.toggle("current", b.dataset.level === cur));
    $("picker").classList.remove("hidden");
  }
  function closePicker() { $("picker").classList.add("hidden"); state.picker = null; }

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

  // Where Submit delivers the file automatically: the Apps Script web app that saves each submission
  // into the Google Drive folder "S27 Objective Tracker Sheets". Override with ?endpoint=<url> (for testing).
  const SUBMIT_ENDPOINT = new URLSearchParams(location.search).get("endpoint") || "https://script.google.com/macros/s/AKfycbysA8KmTYwYmaL7Z62519mvGc7e7L-kvTsyMH7GCU34tLazSEQFoz_Z_s1MH0-ys0tN0g/exec";
  const OUTBOX_KEY = "det250-digital-outbox";

  function outbox() { return lsGet(OUTBOX_KEY) || []; }
  function setOutbox(list) { lsSet(OUTBOX_KEY, list); }

  async function deliver(item) {
    const res = await fetch(SUBMIT_ENDPOINT, {
      method: "POST",
      // text/plain keeps this a "simple" cross-origin request (no CORS preflight), which an
      // Apps Script web app needs because it cannot answer OPTIONS preflight requests.
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(item.submission),
    });
    if (!res.ok) throw new Error("Server answered " + res.status);
    const receipt = await res.json().catch(() => ({}));
    if (receipt && receipt.ok === false) throw new Error(receipt.error || "Rejected by receiver");
    return receipt;
  }

  // Try to send every queued submission; keep the ones that fail for the next try.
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
    $("doneHint").textContent = "The A5 collector pulls every submitted file from the Google Drive folder S27 Objective Tracker Sheets and builds one combined Excel.";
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
      setPacket(JSON.parse(await file.text()));
      $("loadMsg").textContent = "";
    } catch (e) {
      $("loadMsg").textContent = e.message || "Could not read that file.";
    }
  }

  // URL option: trainer.html?packet=<url> lets a hosted packet load automatically.
  async function loadFromQuery() {
    const url = new URLSearchParams(location.search).get("packet");
    if (!url) return false;
    try { const res = await fetch(url); setPacket(await res.json()); return true; } catch (e) { $("loadMsg").textContent = "Could not load packet from " + url; return false; }
  }

  function init() {
    $("packetInput").onchange = (e) => { if (e.target.files[0]) loadPacketFile(e.target.files[0]); e.target.value = ""; };
    $("changePacketBtn").onclick = () => { show("loadView"); };
    $("trainerGrid").onclick = (e) => { const b = e.target.closest("[data-sheet]"); if (b) openSheet(+b.dataset.sheet); };
    $("grid").onclick = (e) => {
      const rb = e.target.closest("[data-row-absent]");
      if (rb) { toggleRowAbsent(+rb.dataset.rowAbsent); return; }
      const b = e.target.closest("button.box[data-ci]"); if (b) openPicker(+b.dataset.ci, +b.dataset.oi);
    };
    $("picker").onclick = (e) => {
      const b = e.target.closest("[data-level]");
      if (b) { setMark(b.dataset.level); return; }
      if (e.target.closest("#rowAbsentBtn") && state.picker) { const ci = state.picker.ci; closePicker(); toggleRowAbsent(ci, true); return; }
      if (e.target.id === "pickerClose" || e.target.id === "picker") closePicker();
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
      const saved = lsGet(PACKET_KEY);
      if (saved) { try { setPacket(saved); return; } catch (e) { /* ignore */ } }
      $("changePacketBtn").style.display = "none";
      show("loadView");
    });
  }
  init();
})();
