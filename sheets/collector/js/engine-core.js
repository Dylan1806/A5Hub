// Sheet Reader engine core: image helpers, skew, grid-line and table detection, cell ink extraction.
(function () {
  "use strict";
  const LEVELS = ["Ka", "Kb", "P1", "P2", "P3"];

  function toGray(imageData) {
    const { width: w, height: h, data } = imageData;
    const g = new Uint8Array(w * h);
    for (let i = 0, j = 0; i < g.length; i++, j += 4) {
      const a = data[j + 3] / 255;
      const v = 0.299 * data[j] + 0.587 * data[j + 1] + 0.114 * data[j + 2];
      g[i] = Math.round(v * a + 255 * (1 - a));
    }
    return { w, h, g };
  }

  function otsu(g) {
    const hist = new Float64Array(256);
    for (let i = 0; i < g.length; i++) hist[g[i]]++;
    const total = g.length;
    let sum = 0;
    for (let t = 0; t < 256; t++) sum += t * hist[t];
    let sumB = 0, wB = 0, best = 0, thr = 128;
    for (let t = 0; t < 256; t++) {
      wB += hist[t];
      if (!wB) continue;
      const wF = total - wB;
      if (!wF) break;
      sumB += t * hist[t];
      const mB = sumB / wB, mF = (sum - sumB) / wF;
      const between = wB * wF * (mB - mF) * (mB - mF);
      if (between > best) { best = between; thr = t; }
    }
    return thr;
  }

  function rotateGray(img, angleDeg) {
    if (Math.abs(angleDeg) < 0.01) return img;
    const { w, h, g } = img;
    const a = (-angleDeg * Math.PI) / 180;
    const cos = Math.cos(a), sin = Math.sin(a);
    const cx = w / 2, cy = h / 2;
    const out = new Uint8Array(w * h).fill(255);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dx = x - cx, dy = y - cy;
        const sx = cx + dx * cos - dy * sin;
        const sy = cy + dx * sin + dy * cos;
        const x0 = Math.floor(sx), y0 = Math.floor(sy);
        if (x0 < 0 || y0 < 0 || x0 >= w - 1 || y0 >= h - 1) continue;
        const fx = sx - x0, fy = sy - y0;
        const i = y0 * w + x0;
        out[y * w + x] = Math.round(
          g[i] * (1 - fx) * (1 - fy) + g[i + 1] * fx * (1 - fy) +
          g[i + w] * (1 - fx) * fy + g[i + w + 1] * fx * fy);
      }
    }
    return { w, h, g: out };
  }

  function estimateSkew(img) {
    const f = Math.max(1, Math.round(img.w / 850));
    const w = Math.floor(img.w / f), h = Math.floor(img.h / f);
    const small = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) small[y * w + x] = img.g[(y * f) * img.w + x * f];
    const s = { w, h, g: small };
    const thr = Math.min(otsu(small) + 20, 170);
    function score(angle) {
      const r = rotateGray(s, angle);
      const rows = new Float64Array(h);
      for (let y = 0; y < h; y++) {
        let c = 0;
        for (let x = 0; x < w; x++) if (r.g[y * w + x] < thr) c++;
        rows[y] = c;
      }
      let sc = 0;
      for (let y = 0; y < h; y++) sc += rows[y] * rows[y];
      return sc;
    }
    let best = 0, bestScore = -1;
    for (let a = -6; a <= 6.001; a += 0.5) { const sc = score(a); if (sc > bestScore) { bestScore = sc; best = a; } }
    const coarse = best;
    for (let a = coarse - 0.5; a <= coarse + 0.5 + 1e-9; a += 0.1) { const sc = score(a); if (sc > bestScore) { bestScore = sc; best = a; } }
    return Math.round(best * 10) / 10;
  }

  function groupPositions(list, gap) {
    const groups = [];
    for (const p of list) {
      const last = groups[groups.length - 1];
      if (last && p.pos - last[last.length - 1].pos <= gap) last.push(p);
      else groups.push([p]);
    }
    return groups.map((grp) => {
      let wsum = 0, psum = 0, start = Infinity, end = -Infinity;
      for (const p of grp) { wsum += p.weight; psum += p.pos * p.weight; start = Math.min(start, p.start); end = Math.max(end, p.end); }
      return { pos: psum / wsum, start, end, thickness: grp.length };
    });
  }

  function longestRun(get, n, isDark, maxGap) {
    let best = 0, bestS = 0, bestE = 0, runS = -1, gap = 0, lastDark = -1;
    for (let i = 0; i < n; i++) {
      if (isDark(get(i))) {
        if (runS < 0) runS = i;
        lastDark = i; gap = 0;
      } else if (runS >= 0) {
        gap++;
        if (gap > maxGap) {
          if (lastDark - runS + 1 > best) { best = lastDark - runS + 1; bestS = runS; bestE = lastDark; }
          runS = -1; gap = 0;
        }
      }
    }
    if (runS >= 0 && lastDark - runS + 1 > best) { best = lastDark - runS + 1; bestS = runS; bestE = lastDark; }
    return { len: best, start: bestS, end: bestE };
  }

  function detectLines(img, thr) {
    const { w, h, g } = img;
    const isDark = (v) => v < thr;
    const minH = Math.max(40, w * 0.12);
    const minV = Math.max(30, h * 0.05);
    const hLines = [], vLines = [];
    for (let y = 0; y < h; y++) {
      const r = longestRun((x) => g[y * w + x], w, isDark, 3);
      if (r.len >= minH) hLines.push({ pos: y, start: r.start, end: r.end, weight: r.len });
    }
    for (let x = 0; x < w; x++) {
      const r = longestRun((y) => g[y * w + x], h, isDark, 3);
      if (r.len >= minV) vLines.push({ pos: x, start: r.start, end: r.end, weight: r.len });
    }
    return { h: groupPositions(hLines, 3), v: groupPositions(vLines, 3) };
  }

  // Does a vertical rule exist near x within y0..y1? Allows a rule to be slightly slanted after deskew.
  function vRuleCoverage(img, thr, x, y0, y1, slant) {
    const { w, g } = img;
    const len = y1 - y0;
    let hit = 0, n = 0;
    for (let y = Math.round(y0) + 2; y < y1 - 2; y++) {
      n++;
      const xc = x + (slant || 0) * ((y - y0) / Math.max(1, len) - 0.5);
      let ok = false;
      for (let dx = -3; dx <= 3; dx++) {
        const xx = Math.round(xc) + dx;
        if (xx >= 0 && xx < w && g[y * w + xx] < thr) { ok = true; break; }
      }
      if (ok) hit++;
    }
    return hit / Math.max(1, n);
  }

  function bandCrossings(img, thr, lines, y0, y1, left, right) {
    const out = [];
    for (const v of lines.v) {
      if (v.pos < left - 6 || v.pos > right + 6) continue;
      let hit = 0, n = 0;
      for (let y = Math.round(y0) + 2; y < y1 - 2; y++) {
        n++;
        for (let dx = -3; dx <= 3; dx++) {
          const xx = Math.round(v.pos) + dx;
          if (xx >= 0 && xx < img.w && img.g[y * img.w + xx] < thr) { hit++; break; }
        }
      }
      if (n > 0 && hit / n > 0.7) out.push(v.pos);
    }
    return out;
  }

  function findTables(img, lines, thr) {
    const hs = lines.h.slice().sort((a, b) => a.pos - b.pos);
    const used = new Array(hs.length).fill(false);
    const tables = [];
    for (let i = 0; i < hs.length; i++) {
      if (used[i]) continue;
      const base = hs[i];
      const group = [base];
      used[i] = true;
      for (let j = i + 1; j < hs.length; j++) {
        if (used[j]) continue;
        const c = hs[j];
        const tol = Math.max(12, (base.end - base.start) * 0.03);
        if (Math.abs(c.start - base.start) <= tol && Math.abs(c.end - base.end) <= tol) { group.push(c); used[j] = true; }
      }
      if (group.length < 3) continue;
      const left = Math.min(...group.map((l) => l.start)), right = Math.max(...group.map((l) => l.end));
      // Split the group into separate stacked tables. A band with no vertical rules is a gap;
      // a band whose interior rules are disjoint from the table so far starts a new table.
      const segments = [];
      let cur = null;
      for (let k = 0; k < group.length - 1; k++) {
        const y0 = group[k].pos, y1 = group[k + 1].pos;
        const cross = bandCrossings(img, thr, lines, y0, y1, left, right);
        const interior = cross.filter((x) => x > left + 8 && x < right - 8);
        if (cross.length === 0) { cur = null; continue; }
        if (cur && interior.length && cur.interior.size) {
          let shared = 0;
          for (const x of interior) for (const z of cur.interior) if (Math.abs(x - z) <= 5) { shared++; break; }
          if (!shared) cur = null;
        }
        if (!cur) { cur = { lines: [group[k]], interior: new Set() }; segments.push(cur); }
        cur.lines.push(group[k + 1]);
        for (const x of interior) cur.interior.add(x);
      }
      for (const seg of segments) {
        if (seg.lines.length < 3) continue;
        const top = seg.lines[0].pos, bottom = seg.lines[seg.lines.length - 1].pos;
        const cands = lines.v.filter((v) => {
          const ov = Math.min(v.end, bottom) - Math.max(v.start, top);
          return ov > 0.3 * (bottom - top) && v.pos >= left - 6 && v.pos <= right + 6;
        }).map((v) => v.pos).sort((a, b) => a - b);
        const xs = [];
        for (const x of cands) {
          let best = 0;
          for (const slant of [-4, -2, 0, 2, 4]) {
            best = Math.max(best, vRuleCoverage(img, thr, x, top + (bottom - top) * 0.45, bottom, slant));
          }
          if (best > 0.85 && (!xs.length || x - xs[xs.length - 1] > 6)) xs.push(x);
        }
        if (!xs.length || Math.abs(xs[0] - left) > 6) xs.unshift(left);
        if (Math.abs(xs[xs.length - 1] - right) > 6) xs.push(right);
        if (xs.length < 4) continue;
        tables.push({ xs, ys: seg.lines.map((l) => l.pos), left: xs[0], right: xs[xs.length - 1], top, bottom });
      }
    }
    return tables;
  }

  function cellInk(img, x0, y0, x1, y1) {
    const { w, h, g } = img;
    const cw = x1 - x0, ch = y1 - y0;
    const insetX = Math.max(3, Math.round(cw * 0.025));
    const insetY = Math.max(3, Math.round(ch * 0.10));
    const ax0 = Math.max(0, Math.round(x0 + insetX)), ax1 = Math.min(w, Math.round(x1 - insetX));
    const ay0 = Math.max(0, Math.round(y0 + insetY)), ay1 = Math.min(h, Math.round(y1 - insetY));
    const W = ax1 - ax0, H = ay1 - ay0;
    if (W <= 2 || H <= 2) return { bg: 255, W, H, mask: new Uint8Array(0), comps: [], ax0, ay0 };
    const vals = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) vals[y * W + x] = g[(ay0 + y) * w + ax0 + x];
    const sorted = Array.from(vals).sort((a, b) => a - b);
    const bg = sorted[Math.floor(sorted.length * 0.75)];
    const inkThr = Math.min(bg - 45, 170);
    const mask = new Uint8Array(W * H);
    for (let i = 0; i < vals.length; i++) mask[i] = vals[i] < inkThr ? 1 : 0;
    for (let x = 0; x < W; x++) {
      let c = 0; for (let y = 0; y < H; y++) c += mask[y * W + x];
      if (c > 0.9 * H) for (let y = 0; y < H; y++) mask[y * W + x] = 0;
    }
    for (let y = 0; y < H; y++) {
      let c = 0; for (let x = 0; x < W; x++) c += mask[y * W + x];
      if (c > 0.9 * W) for (let x = 0; x < W; x++) mask[y * W + x] = 0;
    }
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
    return { bg, W, H, mask, comps, ax0, ay0, labels };
  }

  function cropCanvas(img, rect, scale) {
    const { w, g } = img;
    const x0 = Math.max(0, Math.floor(rect.x0)), y0 = Math.max(0, Math.floor(rect.y0));
    const x1 = Math.min(img.w, Math.ceil(rect.x1)), y1 = Math.min(img.h, Math.ceil(rect.y1));
    const cw = Math.max(1, x1 - x0), ch = Math.max(1, y1 - y0);
    const c = document.createElement("canvas");
    c.width = cw; c.height = ch;
    const ctx = c.getContext("2d");
    const id = ctx.createImageData(cw, ch);
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
      const v = g[(y0 + y) * w + x0 + x];
      const k = (y * cw + x) * 4;
      id.data[k] = id.data[k + 1] = id.data[k + 2] = v; id.data[k + 3] = 255;
    }
    ctx.putImageData(id, 0, 0);
    if (!scale || scale === 1) return c;
    const c2 = document.createElement("canvas");
    c2.width = Math.round(cw * scale); c2.height = Math.round(ch * scale);
    const ctx2 = c2.getContext("2d");
    ctx2.imageSmoothingEnabled = true;
    ctx2.fillStyle = "#fff"; ctx2.fillRect(0, 0, c2.width, c2.height);
    ctx2.drawImage(c, 0, 0, c2.width, c2.height);
    return c2;
  }

  function normalizeLevel(raw) {
    if (raw == null) return null;
    let s = String(raw).trim();
    if (!s) return null;
    if (/^[-–—_=~\s]{1,4}$/.test(s) && /[-–—_~=]/.test(s)) return "--";
    s = s.replace(/[\s.,'’`()\[\]|]/g, "");
    const first = { k: "K", K: "K", p: "P", P: "P" };
    const second = { a: "a", A: "a", b: "b", B: "b", "6": "b", "1": "1", l: "1", I: "1", i: "1", "!": "1", "2": "2", z: "2", Z: "2", "3": "3" };
    if (s.length === 2) {
      const cand = (first[s[0]] || "") + (second[s[1]] || "");
      if (LEVELS.includes(cand)) return cand;
    }
    return null;
  }

  window.SheetEngineCore = {
    LEVELS, toGray, otsu, rotateGray, estimateSkew, detectLines, findTables, cellInk, cropCanvas, normalizeLevel,
  };
})();
