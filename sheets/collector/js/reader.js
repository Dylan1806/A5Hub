// Sheet Reader: page analysis -> cadet grids with cell classifications.
(function () {
  "use strict";
  const C = window.SheetEngineCore;
  const LEVELS = C.LEVELS;

  // ---------- OCR ----------
  let ocrPromise = null;
  function assetQuery() {
    try {
      const meta = document.querySelector('meta[name="asset-version"]');
      const value = meta && meta.getAttribute("content");
      return value ? "?v=" + encodeURIComponent(value) : "";
    } catch (e) { return ""; }
  }
  function getOcr(base) {
    if (!ocrPromise) {
      const q = assetQuery();
      ocrPromise = Tesseract.createWorker("eng", 1, {
        workerPath: base + "vendor/tesseract/worker.min.js" + q,
        corePath: base + "vendor/tesseract/tesseract-core-simd-lstm.wasm.js" + q,
        langPath: base + "vendor/tesseract",
        gzip: true,
        logger: () => {},
      });
    }
    return ocrPromise;
  }

  // ---------- templates ----------
  const TEMPLATE_FONTS = [
    "bold 64px 'Times New Roman', serif", "bold 64px Arial, sans-serif", "64px 'Times New Roman', serif",
    "64px 'Kalam', cursive", "bold 64px 'Kalam', cursive", "64px 'Patrick Hand', cursive",
    "64px 'Architects Daughter', cursive", "64px 'Caveat Brush', cursive", "64px 'Shadows Into Light', cursive",
    "64px 'Gloria Hallelujah', cursive", "64px 'Indie Flower', cursive", "64px 'Comic Sans MS', cursive",
    "64px 'Segoe Print', cursive", "64px 'Bradley Hand', cursive",
  ];
  const TW = 24, TH = 32;
  let templates = null;

  // Turn a binary mask bbox into a normalized TW x TH bitmap (aspect preserved, centered).
  function normalizeBitmap(mask, W, x0, y0, x1, y1) {
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    const scale = Math.min((TW - 4) / bw, (TH - 4) / bh);
    const ow = Math.max(1, Math.round(bw * scale)), oh = Math.max(1, Math.round(bh * scale));
    const ox = Math.floor((TW - ow) / 2), oy = Math.floor((TH - oh) / 2);
    const out = new Float32Array(TW * TH);
    for (let y = 0; y < oh; y++) {
      for (let x = 0; x < ow; x++) {
        // area sampling
        const sx0 = x0 + (x / ow) * bw, sx1 = x0 + ((x + 1) / ow) * bw;
        const sy0 = y0 + (y / oh) * bh, sy1 = y0 + ((y + 1) / oh) * bh;
        let sum = 0, n = 0;
        for (let sy = Math.floor(sy0); sy < Math.ceil(sy1); sy++) {
          for (let sx = Math.floor(sx0); sx < Math.ceil(sx1); sx++) {
            if (sx < 0 || sy < 0) continue;
            sum += mask[sy * W + sx] ? 1 : 0; n++;
          }
        }
        out[(y + oy) * TW + (x + ox)] = n ? sum / n : 0;
      }
    }
    return { bmp: out, aspect: bw / bh };
  }

  function blurBmp(b) {
    const out = new Float32Array(b.length);
    for (let y = 0; y < TH; y++) for (let x = 0; x < TW; x++) {
      let s = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= TW || yy >= TH) continue;
        const wgt = dx === 0 && dy === 0 ? 2 : 1;
        s += b[yy * TW + xx] * wgt; n += wgt;
      }
      out[y * TW + x] = s / n;
    }
    return out;
  }

  function renderGlyph(text, font) {
    const c = document.createElement("canvas");
    c.width = 220; c.height = 140;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = "#000"; ctx.font = font; ctx.textBaseline = "middle"; ctx.textAlign = "center";
    ctx.fillText(text, 110, 70);
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    const mask = new Uint8Array(c.width * c.height);
    let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
      if (d[(y * c.width + x) * 4] < 128) {
        mask[y * c.width + x] = 1;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
    if (x1 < 0) return null;
    return { mask, W: c.width, x0, y0, x1, y1 };
  }

  function buildTemplates() {
    if (templates) return templates;
    templates = { glyph: {}, pair: [] };
    const glyphs = ["K", "P", "a", "b", "1", "2", "3"];
    for (const gch of glyphs) templates.glyph[gch] = [];
    for (const font of TEMPLATE_FONTS) {
      for (const gch of glyphs) {
        const r = renderGlyph(gch, font);
        if (!r) continue;
        const n = normalizeBitmap(r.mask, r.W, r.x0, r.y0, r.x1, r.y1);
        templates.glyph[gch].push({ bmp: blurBmp(n.bmp), aspect: n.aspect, font });
      }
      for (const lv of LEVELS) {
        const r = renderGlyph(lv, font);
        if (!r) continue;
        const n = normalizeBitmap(r.mask, r.W, r.x0, r.y0, r.x1, r.y1);
        templates.pair.push({ label: lv, bmp: blurBmp(n.bmp), aspect: n.aspect, font });
      }
    }
    return templates;
  }

  function dist(a, b) {
    let s = 0;
    for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; s += d * d; }
    return Math.sqrt(s / a.length);
  }

  function classifyGlyph(nb, candidates) {
    const T = buildTemplates();
    const bmp = blurBmp(nb.bmp);
    const scores = {};
    for (const cand of candidates) {
      let best = Infinity;
      for (const t of T.glyph[cand]) {
        const d = dist(bmp, t.bmp) + 0.25 * Math.abs(Math.log((nb.aspect + 0.05) / (t.aspect + 0.05)));
        if (d < best) best = d;
      }
      scores[cand] = best;
    }
    const sorted = Object.entries(scores).sort((a, b) => a[1] - b[1]);
    return { best: sorted[0][0], score: sorted[0][1], second: sorted[1] ? sorted[1][0] : null, margin: sorted[1] ? sorted[1][1] - sorted[0][1] : 1, scores };
  }

  function classifyPair(nb) {
    const T = buildTemplates();
    const bmp = blurBmp(nb.bmp);
    const scores = {};
    for (const t of T.pair) {
      const d = dist(bmp, t.bmp) + 0.2 * Math.abs(Math.log((nb.aspect + 0.05) / (t.aspect + 0.05)));
      if (!(t.label in scores) || d < scores[t.label]) scores[t.label] = d;
    }
    const sorted = Object.entries(scores).sort((a, b) => a[1] - b[1]);
    return { best: sorted[0][0], score: sorted[0][1], margin: sorted[1][1] - sorted[0][1], scores };
  }

  // ---------- cell analysis ----------
  function componentsOf(mask, W, H) {
    const labels = new Int32Array(W * H).fill(-1);
    const comps = [];
    const stack = [];
    for (let i = 0; i < mask.length; i++) {
      if (!mask[i] || labels[i] >= 0) continue;
      const id = comps.length;
      const comp = { id, x0: W, y0: H, x1: -1, y1: -1, area: 0 };
      stack.push(i); labels[i] = id;
      while (stack.length) {
        const p = stack.pop();
        const px = p % W, py = (p - px) / W;
        comp.area++;
        if (px < comp.x0) comp.x0 = px; if (px > comp.x1) comp.x1 = px;
        if (py < comp.y0) comp.y0 = py; if (py > comp.y1) comp.y1 = py;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const nx = px + dx, ny = py + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const q = ny * W + nx;
          if (mask[q] && labels[q] < 0) { labels[q] = id; stack.push(q); }
        }
      }
      comps.push(comp);
    }
    return { comps, labels };
  }

  function unionBox(list) {
    const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, area: 0 };
    for (const c of list) { b.x0 = Math.min(b.x0, c.x0); b.y0 = Math.min(b.y0, c.y0); b.x1 = Math.max(b.x1, c.x1); b.y1 = Math.max(b.y1, c.y1); b.area += c.area; }
    return b;
  }

  // Analyze one grid cell. Returns kind: blank | gray | na | mark | unknown
  function analyzeCell(img, x0, y0, x1, y1) {
    const ink = C.cellInk(img, x0, y0, x1, y1);
    const { W, H, bg } = ink;
    const gray = bg < 232 && bg > 150;
    let comps = ink.comps.filter((c) => c.area >= Math.max(4, 0.004 * W * H) && !(c.x1 - c.x0 < 2 && c.y1 - c.y0 < 2));
    // drop specks
    comps = comps.filter((c) => c.area >= 6);
    const totalArea = comps.reduce((s, c) => s + c.area, 0);
    if (!comps.length || totalArea < Math.max(10, 0.006 * W * H)) {
      return { kind: gray ? "gray" : "blank", bg, ink, comps };
    }
    // dashes: components that are wide and short
    const dashLike = comps.every((c) => (c.x1 - c.x0 + 1) >= 2.2 * (c.y1 - c.y0 + 1) && (c.y1 - c.y0 + 1) < 0.35 * H);
    if (dashLike && comps.length <= 3) return { kind: "na", bg, ink, comps, gray };

    const box = unionBox(comps);
    const result = { kind: "mark", bg, ink, comps, gray, box };

    // "not applicable" sometimes written as NA or N/A or a single slash: leave unknown for review.
    // Split glyphs by vertical projection gaps.
    const colSum = new Int32Array(W);
    const keep = new Set(comps.map((c) => c.id));
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const l = ink.labels[y * W + x];
      if (l >= 0 && keep.has(l)) colSum[x]++;
    }
    const groups = [];
    let start = -1;
    for (let x = box.x0; x <= box.x1 + 1; x++) {
      const on = x <= box.x1 && colSum[x] > 0;
      if (on && start < 0) start = x;
      if (!on && start >= 0) { groups.push([start, x - 1]); start = -1; }
    }
    // merge groups separated by tiny gaps (broken strokes)
    const merged = [];
    for (const g of groups) {
      const last = merged[merged.length - 1];
      if (last && g[0] - last[1] <= 2) last[1] = g[1];
      else merged.push(g.slice());
    }
    const glyphBoxes = merged.map(([gx0, gx1]) => {
      let gy0 = H, gy1 = -1, area = 0;
      for (let y = 0; y < H; y++) for (let x = gx0; x <= gx1; x++) {
        const l = ink.labels[y * W + x];
        if (l >= 0 && keep.has(l)) { area++; if (y < gy0) gy0 = y; if (y > gy1) gy1 = y; }
      }
      return { x0: gx0, x1: gx1, y0: gy0, y1: gy1, area };
    }).filter((g) => g.area >= 6);

    // mask limited to kept components
    const mask = new Uint8Array(W * H);
    for (let i = 0; i < mask.length; i++) { const l = ink.labels[i]; mask[i] = l >= 0 && keep.has(l) ? 1 : 0; }

    let first = null, second = null, method = "";
    if (glyphBoxes.length === 2) {
      method = "split";
      const g0 = glyphBoxes[0], g1 = glyphBoxes[1];
      first = classifyGlyph(normalizeBitmap(mask, W, g0.x0, g0.y0, g0.x1, g0.y1), ["K", "P"]);
      second = classifyGlyph(normalizeBitmap(mask, W, g1.x0, g1.y0, g1.x1, g1.y1), ["a", "b", "1", "2", "3"]);
    } else if (glyphBoxes.length > 2) {
      // group into two glyphs at the largest gap
      method = "split-merged";
      let bestGap = -1, cut = -1;
      for (let i = 0; i < glyphBoxes.length - 1; i++) {
        const gap = glyphBoxes[i + 1].x0 - glyphBoxes[i].x1;
        if (gap > bestGap) { bestGap = gap; cut = i; }
      }
      const left = glyphBoxes.slice(0, cut + 1), right = glyphBoxes.slice(cut + 1);
      const lb = unionBox(left), rb = unionBox(right);
      first = classifyGlyph(normalizeBitmap(mask, W, lb.x0, lb.y0, lb.x1, lb.y1), ["K", "P"]);
      second = classifyGlyph(normalizeBitmap(mask, W, rb.x0, rb.y0, rb.x1, rb.y1), ["a", "b", "1", "2", "3"]);
    }
    const pair = classifyPair(normalizeBitmap(mask, W, box.x0, box.y0, box.x1, box.y1));
    let guess = null, conf = 0;
    if (first && second) {
      const cand = first.best + second.best;
      if (LEVELS.includes(cand)) {
        guess = cand;
        conf = Math.min(1, (first.margin + second.margin) * 6);
        if (pair.best !== cand) conf *= 0.6;
        else conf = Math.min(1, conf + 0.2);
      } else {
        // e.g. K2 or Pa: inconsistent, fall back to pair and flag
        guess = pair.best;
        conf = 0.2;
        result.inconsistent = cand;
      }
    } else {
      method = "pair";
      guess = pair.best;
      conf = Math.min(0.6, pair.margin * 6);
    }
    result.guess = guess;
    result.templateConf = conf;
    result.method = method;
    result.glyphCount = glyphBoxes.length;
    result.pair = pair.best;
    // OCR image: ink box with padding, scaled to ~64px height
    const pad = 12;
    result.ocrRect = { x0: ink.ax0 + box.x0 - pad, y0: ink.ay0 + box.y0 - pad, x1: ink.ax0 + box.x1 + pad, y1: ink.ay0 + box.y1 + pad };
    const bh = box.y1 - box.y0 + 1;
    result.ocrScale = Math.max(1, Math.min(4, 70 / bh));
    return result;
  }

  async function ocrCanvas(worker, canvas, psm, whitelist) {
    await worker.setParameters({
      tessedit_pageseg_mode: String(psm),
      tessedit_char_whitelist: whitelist || "",
    });
    const res = await worker.recognize(canvas);
    return { text: (res.data.text || "").trim(), conf: res.data.confidence || 0 };
  }

  function combineMark(cell, ocr) {
    const o = ocr ? C.normalizeLevel(ocr.text) : null;
    const t = cell.guess;
    let value = t, conf = cell.templateConf, agree = false;
    if (o && LEVELS.includes(o)) {
      if (o === t) { agree = true; value = o; conf = Math.max(conf, 0.9); }
      else if (cell.templateConf < 0.35 && ocr.conf >= 60) { value = o; conf = 0.4; }
      else { value = t; conf = Math.min(conf, 0.3); }
    } else if (ocr && ocr.text) {
      conf = Math.min(conf, 0.5);
    }
    cell.ocrText = ocr ? ocr.text : "";
    cell.ocrValue = o;
    cell.value = value;
    cell.confidence = Math.round(conf * 100) / 100;
    cell.needsReview = !(agree && cell.templateConf >= 0.25) && !(agree && ocr && ocr.conf >= 70);
    if (agree && cell.templateConf >= 0.25) cell.needsReview = false;
    if (cell.inconsistent) cell.needsReview = true;
    return cell;
  }

  window.SheetReader = { getOcr, analyzeCell, ocrCanvas, combineMark, buildTemplates, LEVELS };
})();

// ---------------- page reading ----------------
(function () {
  const R = window.SheetReader;
  const C = window.SheetEngineCore;

  function textItemsToBoxes(tc, viewport) {
    const out = [];
    for (const it of tc.items) {
      if (!it.str || !it.str.trim()) continue;
      const tx = pdfjsLib.Util.transform(viewport.transform, it.transform);
      const h = Math.hypot(tx[2], tx[3]) || it.height * viewport.scale;
      const w = it.width * viewport.scale;
      const x = tx[4], yBase = tx[5];
      out.push({ str: it.str, x0: x, x1: x + w, y0: yBase - h * 0.85, y1: yBase + h * 0.25, cx: x + w / 2, cy: yBase - h * 0.3 });
    }
    return out;
  }

  function textInRect(items, x0, y0, x1, y1) {
    const hits = items.filter((t) => t.cx >= x0 && t.cx <= x1 && t.cy >= y0 && t.cy <= y1);
    hits.sort((a, b) => (Math.abs(a.cy - b.cy) > 6 ? a.cy - b.cy : a.cx - b.cx));
    // join words on same line with space, lines with space
    return hits.map((h) => h.str.trim()).join(" ").replace(/\s+/g, " ").trim();
  }

  function cleanName(s) {
    return (s || "").replace(/[*†‡]+/g, "").replace(/\s+/g, " ").trim();
  }

  function normKey(s) {
    return cleanName(s).toLowerCase().replace(/[^a-z0-9]/g, "");
  }

  // Parse an objective id from header text.
  function parseObjectiveId(s) {
    if (!s) return "";
    const t = s.replace(/\s+/g, "");
    const m = t.match(/\d+(?:\.\d+)+/) || t.match(/\b\d+\.\d+\b/);
    if (m) return m[0];
    const old = t.match(/[A-Z]{2,4}\d+(?:\.\d+)+/i);
    if (old) return old[0].toUpperCase();
    return "";
  }

  function binarizeCanvas(canvas) {
    const ctx = canvas.getContext("2d");
    const id = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = id.data;
    const hist = new Array(256).fill(0);
    for (let i = 0; i < d.length; i += 4) hist[d[i]]++;
    // background = most common bright value
    let bg = 255, best = -1;
    for (let v = 120; v < 256; v++) if (hist[v] > best) { best = hist[v]; bg = v; }
    const thr = bg - 50;
    for (let i = 0; i < d.length; i += 4) {
      const v = d[i] < thr ? 0 : 255;
      d[i] = d[i + 1] = d[i + 2] = v;
    }
    ctx.putImageData(id, 0, 0);
    return canvas;
  }

  async function ocrRect(worker, img, rect, psm, whitelist, scale, bin) {
    const canvas = C.cropCanvas(img, rect, scale || 1);
    if (bin) binarizeCanvas(canvas);
    return R.ocrCanvas(worker, canvas, psm, whitelist);
  }

  function lineThreshold(img) {
    return Math.min(C.otsu(img.g) + 30, 185);
  }

  // Prepare a rendered canvas: grayscale + deskew.
  function prepare(canvas) {
    let img = C.toGray(canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height));
    const skew = C.estimateSkew(img);
    if (Math.abs(skew) >= 0.15) img = C.rotateGray(img, skew);
    return { img, skew };
  }

  function findGrids(img) {
    const thr = lineThreshold(img);
    const lines = C.detectLines(img, thr);
    return { thr, tables: C.findTables(img, lines, thr) };
  }

  // Read one detected table. Returns null if it is not a cadet grid.
  async function readTable(img, table, textItems, worker, opts) {
    const { xs, ys } = table;
    const nRows = ys.length - 1, nCols = xs.length - 1;
    const cellText = [];
    for (let r = 0; r < nRows; r++) {
      const row = [];
      for (let c = 0; c < nCols; c++) row.push(textItems ? textInRect(textItems, xs[c], ys[r], xs[c + 1], ys[r + 1]) : "");
      cellText.push(row);
    }
    // find header row with AS-Lev / Name
    let headerRow = -1, asCol = -1, nameCol = -1;
    const isAS = (s) => /as\s*-?\s*lev/i.test(s) || /^as\s*level/i.test(s);
    if (textItems && textItems.length) {
      for (let r = 0; r < Math.min(nRows, 8) && headerRow < 0; r++) {
        for (let c = 0; c < nCols; c++) {
          if (isAS(cellText[r][c])) {
            headerRow = r; asCol = c;
            for (let k = 0; k < nCols; k++) if (/^name\b/i.test(cellText[r][k])) nameCol = k;
            break;
          }
        }
      }
    }
    let ocrUsed = false;
    if (headerRow < 0) {
      // OCR the left part of the first rows to locate the header
      for (let r = 0; r < Math.min(nRows, 8) && headerRow < 0; r++) {
        for (let c = 0; c < Math.min(nCols, 3); c++) {
          const res = await ocrRect(worker, img, { x0: xs[c] + 2, y0: ys[r] + 2, x1: xs[c + 1] - 2, y1: ys[r + 1] - 2 }, 7, "", 2);
          ocrUsed = true;
          if (isAS(res.text) || /a[s5]\W*le/i.test(res.text)) {
            headerRow = r; asCol = c;
            break;
          }
        }
      }
      if (headerRow < 0) return null;
      nameCol = asCol + 1;
    }
    if (nameCol < 0) nameCol = asCol + 1;
    const objCols = [];
    for (let c = nameCol + 1; c < nCols; c++) objCols.push(c);
    if (!objCols.length) return null;

    // objective ids
    const objectives = [];
    const objectives_digits = {}; const dbgText = {};
    for (const c of objCols) {
      let id = parseObjectiveId(cellText[headerRow][c]);
      let src = "text";
      if (!id) {
        const rect = { x0: xs[c] + 2, y0: ys[headerRow] + 2, x1: xs[c + 1] - 2, y1: ys[headerRow + 1] - 2 };
        const tries = [[4, 3, 7], [3, 4, 7], [6, 3, 6], [4, 3, 8]];
        let oid = "", digits = "", bestDigits = "";
        const seen = [];
        for (const [inset, sc, psm] of tries) {
          const rect = { x0: xs[c] + inset, y0: ys[headerRow] + inset, x1: xs[c + 1] - inset, y1: ys[headerRow + 1] - inset };
          const res = await ocrRect(worker, img, rect, psm, "", sc, false);
          seen.push(res.text.replace(/\s+/g, " "));
          const dg = (res.text.match(/[0-9]/g) || []).join("");
          if (dg.length > bestDigits.length) bestDigits = dg;
          const pid = parseObjectiveId(res.text);
          if (pid && pid.split(".").length >= 3) { oid = pid; break; }
          if (pid && !oid) oid = pid;
        }
        digits = oid ? oid.replace(/\D/g, "") : bestDigits;
        if (oid && digits.length < bestDigits.length) digits = bestDigits;
        id = oid;
        dbgText[c] = seen.join(" | ");
        objectives_digits[c] = digits;
        src = "ocr";
      }
      objectives.push({ col: c, id, src, raw: cellText[headerRow][c], digits: objectives_digits[c] || id.replace(/\D/g, ""), dbg: dbgText[c] });
    }

    const rows = [];
    const pending = [];
    for (let r = headerRow + 1; r < nRows; r++) {
      let name = cleanName(cellText[r][nameCol]);
      let asLev = (cellText[r][asCol] || "").trim();
      let nameSrc = "text";
      if (!textItems || !textItems.length) {
        let res = await ocrRect(worker, img, { x0: xs[nameCol] + 4, y0: ys[r] + 2, x1: xs[nameCol + 1] - 4, y1: ys[r + 1] - 2 }, 7, "", 3);
        name = cleanName(res.text);
        if (!name) {
          res = await ocrRect(worker, img, { x0: xs[nameCol] + 3, y0: ys[r] + 2, x1: xs[nameCol + 1] - 3, y1: ys[r + 1] - 2 }, 6, "", 3);
          name = cleanName(res.text);
        }
        nameSrc = "ocr";
        const ra = await ocrRect(worker, img, { x0: xs[asCol] + 4, y0: ys[r] + 3, x1: xs[asCol + 1] - 4, y1: ys[r + 1] - 3 }, 7, "", 3);
        asLev = ra.text.replace(/[^A-Za-z\/]/g, "").toUpperCase();
        if (!/^(BC|BCL|ICL|SCL|BC\/BCL|BCL\/BC)$/.test(asLev)) {
          const ra2 = await ocrRect(worker, img, { x0: xs[asCol] + 3, y0: ys[r] + 3, x1: xs[asCol + 1] - 3, y1: ys[r + 1] - 3 }, 8, "", 4);
          const alt = ra2.text.replace(/[^A-Za-z\/]/g, "").toUpperCase();
          asLev = /^(BC|BCL|ICL|SCL)$/.test(alt) ? alt : "";
        }
      }
      const example = /example/i.test(name) || /example/i.test(cellText[r][nameCol]);
      const row = { r, name, asLev, nameSrc, example, cells: [] };
      row.nameCrop = C.cropCanvas(img, { x0: xs[nameCol], y0: ys[r], x1: xs[nameCol + 1], y1: ys[r + 1] }, 1).toDataURL("image/png");
      for (let oi = 0; oi < objCols.length; oi++) {
        const c = objCols[oi];
        const rect = { x0: xs[c], y0: ys[r], x1: xs[c + 1], y1: ys[r + 1] };
        const t = (cellText[r][c] || "").trim();
        const cell = { row: r, col: c, objIndex: oi, rect, textLayer: t };
        const a = analyzeCellOnly(img, rect);
        Object.assign(cell, a);
        cell.crop = C.cropCanvas(img, { x0: rect.x0, y0: rect.y0, x1: rect.x1, y1: rect.y1 }, 1).toDataURL("image/png");
        if (t) {
          const lv = C.normalizeLevel(t);
          if (lv) { cell.digitalValue = lv; }
        }
        row.cells.push(cell);
        if (cell.kind === "mark" && !example) pending.push(cell);
      }
      rows.push(row);
    }

    // OCR handwritten marks
    for (const cell of pending) {
      const scale = cell.ocrScale;
      const canvas = C.cropCanvas(img, cell.ocrRect, scale);
      const ocr = await R.ocrCanvas(worker, canvas, 8, "KkabpP123");
      R.combineMark(cell, ocr);
    }

    // Decide the value shown for review.
    for (const row of rows) {
      for (const cell of row.cells) {
        let value = "", needsReview = false, confidence = null, note = "";
        if (row.example) { value = ""; note = "example"; }
        else if (cell.digitalValue && C.LEVELS.includes(cell.digitalValue)) {
          value = cell.digitalValue; confidence = 0.99; note = "typed text in PDF";
        } else if (cell.digitalValue === "--") { note = "not applicable"; }
        else if (cell.kind === "mark") {
          value = cell.value || "";
          confidence = cell.confidence;
          needsReview = true; // handwriting is always shown for review
          if (cell.gray) note = "written on a gray (already achieved) cell";
          if (cell.inconsistent) note = (note ? note + "; " : "") + "glyphs unclear";
        } else if (cell.kind === "na") { note = "not applicable"; }
        cell.value = value;
        cell.needsReview = needsReview;
        cell.confidence = confidence;
        cell.note = note;
      }
    }
    return { headerRow, asCol, nameCol, objectives, rows, ocrUsed, table, digital: !!(textItems && textItems.length) };
  }

  function analyzeCellOnly(img, rect) {
    const a = R.analyzeCell(img, rect.x0, rect.y0, rect.x1, rect.y1);
    return {
      kind: a.kind, bg: a.bg, gray: !!a.gray, guess: a.guess || null, templateConf: a.templateConf,
      method: a.method, ocrRect: a.ocrRect, ocrScale: a.ocrScale, inconsistent: a.inconsistent || null,
      glyphCount: a.glyphCount,
    };
  }

  R.textItemsToBoxes = textItemsToBoxes;
  R.prepare = prepare;
  R.findGrids = findGrids;
  R.readTable = readTable;
  R.normKey = normKey;
  R.cleanName = cleanName;
  R.parseObjectiveId = parseObjectiveId;
})();
