// Finding the writing on a photo of a page: straightening it, its lines, and the words in a line.
// Works in the browser on canvases; boxes are in thousandths of the page (0-1000).
// (Carried over from converter/hebrew-converter.html, where its history is.)
"use strict";

function toCanvas(src, maxEdge) {
  const scale = Math.min(1, maxEdge / Math.max(src.width, src.height));
  const c = document.createElement("canvas");
  c.width = Math.round(src.width * scale); c.height = Math.round(src.height * scale);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

/** Cut a line (0–1000 box) out of a page image. */
function cropLine(bitmap, box, height = 0) {
  const W = bitmap.width, H = bitmap.height;
  const h = ((box.bottom - box.top) / 1000) * H;
  const padY = h * 0.12, padX = h * 0.05;
  const x = Math.max(0, (box.left / 1000) * W - padX), y = Math.max(0, (box.top / 1000) * H - padY);
  const w = Math.min(W, (box.right / 1000) * W + padX) - x, hh = Math.min(H, (box.bottom / 1000) * H + padY) - y;
  const scale = height ? Math.min(1, height / hh) : 1;
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w * scale)); c.height = Math.max(1, Math.round(hh * scale));
  c.getContext("2d").drawImage(bitmap, x, y, w, hh, 0, 0, c.width, c.height);
  return c;
}

/** Ink map of an image scaled to `width`: Uint8Array (1 = ink), with ruled lines removed. */
function inkMap(src, width) {
  const scale = Math.min(1, width / src.width);
  const W = Math.max(1, Math.round(src.width * scale)), H = Math.max(1, Math.round(src.height * scale));
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d", { willReadFrequently: true });
  g.fillStyle = "#fff"; g.fillRect(0, 0, W, H); g.drawImage(src, 0, 0, W, H);
  const px = g.getImageData(0, 0, W, H).data;
  const gray = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) gray[i] = px[i * 4] * 0.299 + px[i * 4 + 1] * 0.587 + px[i * 4 + 2] * 0.114;
  // Ink is clearly darker than its surroundings (copes with shadows and uneven light).
  const I = new Float64Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) { let row = 0; for (let x = 0; x < W; x++) { row += gray[y * W + x]; I[(y + 1) * (W + 1) + x + 1] = I[y * (W + 1) + x + 1] + row; } }
  // Pen ink is far darker than the paper; printed ruled lines, grid lines and shadows are only a
  // little darker. So ink must also be well on the way from the paper's shade to the darkest ink.
  const sorted = Float32Array.from(gray).sort();
  const paper = sorted[Math.floor(sorted.length * 0.6)], darkest = sorted[Math.floor(sorted.length * 0.003)];
  const inkLevel = paper - Math.max(40, (paper - darkest) * 0.42);
  const r = Math.max(8, Math.round(W / 60));
  const ink = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(H, y + r + 1);
    for (let x = 0; x < W; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(W, x + r + 1);
      const mean = (I[y1 * (W + 1) + x1] - I[y0 * (W + 1) + x1] - I[y1 * (W + 1) + x0] + I[y0 * (W + 1) + x0]) / ((y1 - y0) * (x1 - x0));
      const g = gray[y * W + x];
      ink[y * W + x] = g < mean - 18 && g < inkLevel ? 1 : 0;
    }
  }
  // Background around the paper (a table, a shadow, a dark border): dark over a wide area, unlike
  // thin pen strokes. Such areas, and a margin around them, are not writing.
  const R = r * 4, bgLevel = paper - (paper - darkest) * 0.5;
  for (let y = 0; y < H; y++) {
    const y0 = Math.max(0, y - R), y1 = Math.min(H, y + R + 1);
    for (let x = 0; x < W; x++) {
      if (!ink[y * W + x]) continue;
      const x0 = Math.max(0, x - R), x1 = Math.min(W, x + R + 1);
      const wide = (I[y1 * (W + 1) + x1] - I[y0 * (W + 1) + x1] - I[y1 * (W + 1) + x0] + I[y0 * (W + 1) + x0]) / ((y1 - y0) * (x1 - x0));
      if (wide < bgLevel) ink[y * W + x] = 0;
    }
  }
  // A dark border around the paper (the table under a photo) is not writing: rows and columns that
  // are almost all dark are cleared.
  for (let y = 0; y < H; y++) { let n = 0; for (let x = 0; x < W; x++) n += gray[y * W + x] < inkLevel; if (n > W * 0.5) for (let x = 0; x < W; x++) ink[y * W + x] = 0; }
  for (let x = 0; x < W; x++) { let n = 0; for (let y = 0; y < H; y++) n += gray[y * W + x] < inkLevel; if (n > H * 0.5) for (let y = 0; y < H; y++) ink[y * W + x] = 0; }
  // Printed ruled lines: very long horizontal runs of ink. Handwriting never runs that far flat.
  const long = W / 7;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W;) {
      if (!ink[y * W + x]) { x++; continue; }
      const row = y * W, at = (k) => k < W && ink[row + k];
      let e = x; while (e < W && (at(e) || at(e + 1) || at(e + 2) || at(e + 3))) e++;
      if (e - x > long) for (let k = x; k < e; k++) ink[y * W + k] = 0;
      x = e + 1;
    }
  }
  return { ink, W, H, scale };
}

/** The page's tilt in degrees (lines of writing are made horizontal by rotating by minus this). */
function estimateSkew(src) {
  const { ink, W, H } = inkMap(src, 800);
  const pts = [];
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) if (ink[y * W + x]) pts.push(x, y);
  if (pts.length < 400) return 0; // hardly any writing: nothing to level
  const step = Math.max(1, Math.floor(pts.length / 2 / 60000)) * 2;
  let best = 0, bestScore = -1, score0 = 0;
  for (let a = -6; a <= 6.001; a += 0.25) {
    const t = Math.tan((a * Math.PI) / 180), prof = new Float64Array(H + 200);
    for (let i = 0; i < pts.length; i += step) { const y = Math.round(pts[i + 1] - pts[i] * t) + 100; if (y >= 0 && y < prof.length) prof[y]++; }
    let s = 0; for (const v of prof) s += v * v;
    if (s > bestScore) { bestScore = s; best = a; }
    if (Math.abs(a) < 0.01) score0 = s;
  }
  // Only turn the page when that clearly lines the writing up better.
  return bestScore > score0 * 1.03 ? best : 0;
}

/** A copy of the page turned so its lines are level (or the page itself when it already is). */
function levelPage(src) {
  const a = estimateSkew(src);
  if (Math.abs(a) < 0.3) return { canvas: null, angle: 0 };
  const rad = (-a * Math.PI) / 180 * -1; // rotate by -a: lines that rise by a degrees become level
  const W = src.width, H = src.height;
  const cw = Math.round(Math.abs(W * Math.cos(rad)) + Math.abs(H * Math.sin(rad)));
  const chh = Math.round(Math.abs(W * Math.sin(rad)) + Math.abs(H * Math.cos(rad)));
  const c = document.createElement("canvas"); c.width = cw; c.height = chh;
  const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, cw, chh);
  g.translate(cw / 2, chh / 2); g.rotate(-rad); g.drawImage(src, -W / 2, -H / 2);
  return { canvas: c, angle: a };
}

/**
 * Where the writing is in a photo, in pixels {x, y, w, h}, or null for the whole picture. A phone
 * photo often shows the table or cloth around the page, and the page has empty space, its printed
 * lines, a margin line and punch holes: lines found there are read as junk text
 * and every line's picture takes in the edges. First the paper (the bright, smooth part, as one
 * piece), then the writing on it: clearly dark ink, without long thin strokes (printed lines).
 */
function writingArea(src) {
  const scale = Math.min(1, 500 / Math.max(src.width, src.height));
  const W = Math.max(1, Math.round(src.width * scale)), H = Math.max(1, Math.round(src.height * scale));
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d", { willReadFrequently: true });
  g.drawImage(src, 0, 0, W, H);
  const px = g.getImageData(0, 0, W, H).data, gray = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) gray[i] = px[i * 4] * 0.299 + px[i * 4 + 1] * 0.587 + px[i * 4 + 2] * 0.114;
  // Paper: smooth (a table, cloth or wood has texture; light on a page changes only slowly) and not
  // dark. Its texture is measured over a small patch, so that ink and printed lines on it, and a
  // shadow across it, hardly count.
  const tex = new Float32Array(W * H);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; tex[i] = Math.abs(gray[i + 1] - gray[i - 1]) + Math.abs(gray[i + W] - gray[i - W]); }
  const I = new Float64Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) { let row = 0; for (let x = 0; x < W; x++) { row += tex[y * W + x]; I[(y + 1) * (W + 1) + x + 1] = I[y * (W + 1) + x + 1] + row; } }
  const R = 4, patch = (x, y) => { const a = Math.max(0, x - R), b = Math.max(0, y - R), c2 = Math.min(W, x + R + 1), d = Math.min(H, y + R + 1); return (I[d * (W + 1) + c2] - I[b * (W + 1) + c2] - I[d * (W + 1) + a] + I[b * (W + 1) + a]) / ((c2 - a) * (d - b)); };
  const tones = Array.from(gray).sort((a, b) => a - b), light = tones[Math.floor(tones.length * 0.9)];
  // Rough and smooth parts of a photo apart (Otsu's threshold on the patches' texture).
  const tv = []; for (let y = 0; y < H; y += 3) for (let x = 0; x < W; x += 3) tv.push(Math.min(63, patch(x, y)) | 0);
  const th = new Array(64).fill(0); for (const v of tv) th[v]++;
  let ts = 0; for (let t = 0; t < 64; t++) ts += t * th[t];
  let tsB = 0, twB = 0, tBest = 0, tThr = 8;
  for (let t = 0; t < 64; t++) { twB += th[t]; if (!twB) continue; const wF = tv.length - twB; if (!wF) break; tsB += t * th[t]; const v = twB * wF * (tsB / twB - (ts - tsB) / wF) ** 2; if (v > tBest) { tBest = v; tThr = t; } }
  const bright = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; bright[i] = patch(x, y) <= tThr && gray[i] > light * 0.6 ? 1 : 0; }
  // The paper: the columns, then the rows (within those columns), that are mostly bright and smooth.
  // Thin printed lines, ink and punch holes hardly change that; cloth, wood and shadow do.
  // (averaged over a few rows or columns: on lined paper, rows of printed line and rows between
  // them take turns being rough and smooth)
  const avg = (a, k) => a.map((_, i) => { let s = 0, n = 0; for (let d = -k; d <= k; d++) if (a[i + d] !== undefined) { s += a[i + d]; n++; } return s / n; });
  const longestRun = (frac, lim) => { let s = -1, bs = 0, be = -1; for (let k = 0; k <= frac.length; k++) { if (k < frac.length && frac[k] >= lim) { if (s < 0) s = k; } else if (s >= 0) { if (k - 1 - s > be - bs) { bs = s; be = k - 1; } s = -1; } } return be >= bs ? [bs, be] : null; };
  const colF = new Array(W).fill(0);
  for (let x = 0; x < W; x++) { let n = 0; for (let y = 0; y < H; y++) n += bright[y * W + x]; colF[x] = n / H; }
  colF.splice(0, W, ...avg(colF, Math.round(W * 0.01)));
  // (a column or row of table or cloth is smooth in under 15% of it; of paper in over 35%, even where
  // it is written on, ink and printed lines being texture too. A page filling the picture: all of it)
  const PAPER = 0.25, cr = longestRun(colF, PAPER);
  if (!cr) return null;
  const rowF = new Array(H).fill(0);
  for (let y = 0; y < H; y++) { let n = 0; for (let x = cr[0]; x <= cr[1]; x++) n += bright[y * W + x]; rowF[y] = n / (cr[1] - cr[0] + 1); }
  rowF.splice(0, H, ...avg(rowF, Math.round(H * 0.025)));
  const rr = longestRun(rowF, PAPER);
  if (!rr) return null;
  const paper = { x0: cr[0], x1: cr[1], y0: rr[0], y1: rr[1] }, most = (cr[1] - cr[0] + 1) * (rr[1] - rr[0] + 1);
  if (!paper || most < W * H * 0.15) return null; // no clear page: the whole picture, as before
  const m = Math.round(Math.min(W, H) * 0.01); // a little in from the paper's edge (its shadow)
  const px0 = paper.x0 + m, px1 = paper.x1 - m, py0 = paper.y0 + m, py1 = paper.y1 - m;
  if (px1 - px0 < W * 0.2 || py1 - py0 < H * 0.2) return null;
  // The writing on the paper: pen ink, clearly darker than the paper.
  const vals = []; for (let y = py0; y <= py1; y += 2) for (let x = px0; x <= px1; x += 2) vals.push(gray[y * W + x]);
  vals.sort((a, b) => a - b);
  const dark = vals[Math.floor(vals.length * 0.005)], paperV = vals[Math.floor(vals.length * 0.5)];
  const inkThr = dark + (paperV - dark) * 0.5;
  const ink = new Uint8Array(W * H);
  for (let y = py0; y <= py1; y++) for (let x = px0; x <= px1; x++) if (gray[y * W + x] < inkThr) ink[y * W + x] = 1;
  for (let y = py0; y <= py1; y++) for (let x = px0; x <= px1;) { // printed lines: long thin strokes across
    if (!ink[y * W + x]) { x++; continue; }
    const s = x; while (x <= px1 && ink[y * W + x]) x++;
    if (x - s > W * 0.12) for (let k = s; k < x; k++) ink[y * W + k] = 0;
  }
  for (let x = px0; x <= px1; x++) for (let y = py0; y <= py1;) { // a margin line: a long thin stroke down
    if (!ink[y * W + x]) { y++; continue; }
    const s = y; while (y <= py1 && ink[y * W + x]) y++;
    if (y - s > H * 0.12) for (let k = s; k < y; k++) ink[k * W + x] = 0;
  }
  const rows = new Array(H).fill(0), cols = new Array(W).fill(0); let total = 0;
  for (let y = py0; y <= py1; y++) for (let x = px0; x <= px1; x++) if (ink[y * W + x]) { rows[y]++; cols[x]++; total++; }
  if (total < 50) return null;
  // Where the ink is, without the last specks at its edges (dust, a stray dot).
  const span = (a, lo, hi) => { let acc = 0, s = lo, e = hi; for (let k = lo; k <= hi; k++) { acc += a[k]; if (acc > total * 0.002) { s = k; break; } } acc = 0; for (let k = hi; k >= lo; k--) { acc += a[k]; if (acc > total * 0.002) { e = k; break; } } return [s, e]; };
  const [wy0, wy1] = span(rows, py0, py1), [wx0, wx1] = span(cols, px0, px1);
  const padY = Math.round(H * 0.05), padX = Math.round(W * 0.03); // about a line's room around the writing (the line finder needs some blank paper around it)
  const x = Math.max(px0, wx0 - padX), y = Math.max(py0, wy0 - padY), x2 = Math.min(px1, wx1 + padX), y2 = Math.min(py1, wy1 + padY);
  if (x2 - x < W * 0.1 || y2 - y < H * 0.03) return null;
  // Little to cut away (a scan, a photo taken close): the whole picture, as before (cutting changes
  // the line finder's measure of the spacing a little, and gains nothing there).
  if ((x2 - x) * (y2 - y) > W * H * 0.85) return null;
  return { x: x / scale, y: y / scale, w: (x2 - x) / scale, h: (y2 - y) / scale };
}

/** Whether the picture's edges are all paper, about as light as its lightest part. */
function frameIsPaper(src) {
  const c = toCanvas(src, 300), px = c.getContext("2d").getImageData(0, 0, c.width, c.height).data, all = [], edge = [];
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
    const v = px[(y * c.width + x) * 4 + 1]; all.push(v);
    if (x < 4 || y < 4 || x >= c.width - 4 || y >= c.height - 4) edge.push(v);
  }
  const light = all.sort((a, b) => a - b)[Math.floor(all.length * 0.9)];
  return edge.filter((v) => v > light * 0.85).length > edge.length * 0.93;
}
/** The lines of writing, found only where the writing is (see writingArea), as 0–1000 boxes of the whole picture. */
function findLinesInWriting(src) {
  const a = writingArea(src);
  if (!a) return findLines(src);
  const c = document.createElement("canvas"); c.width = Math.round(a.w); c.height = Math.round(a.h);
  c.getContext("2d").drawImage(src, a.x, a.y, a.w, a.h, 0, 0, c.width, c.height);
  const lines = findLines(c), whole = !lines || frameIsPaper(src) ? findLines(src) : null;
  // A clean picture with paper right up to its edges (a scan, a drawing app) needs no cutting; there
  // the cut can take a gap between lines for the paper. The whole picture, when it shows far more.
  if (!lines || (whole && whole.length >= lines.length * 2)) return whole;
  return lines.map((l) => ({ ...l,
    top: ((a.y + (l.top / 1000) * a.h) / src.height) * 1000, bottom: ((a.y + (l.bottom / 1000) * a.h) / src.height) * 1000,
    left: ((a.x + (l.left / 1000) * a.w) / src.width) * 1000, right: ((a.x + (l.right / 1000) * a.w) / src.width) * 1000 }));
}

/**
 * The lines of writing on a (level) page, top to bottom, as 0–1000 boxes; null
 * when the page doesn't look like lines of writing (then the page is read in strips).
 * Works without blank space between lines: it finds the regular spacing of the
 * lines, the middle of each line, and cuts halfway where the ink is thinnest.
 */
function findLines(src) {
  const { ink, W, H } = inkMap(src, 1000);
  const rows = new Float64Array(H);
  for (let y = 0; y < H; y++) { let n = 0; for (let x = 0; x < W; x++) n += ink[y * W + x]; rows[y] = n; }
  const total = rows.reduce((a, b) => a + b, 0);
  if (total < W * 2) return null; // hardly any writing
  const smoothBy = (k) => {
    const out = new Float64Array(H);
    for (let y = 0; y < H; y++) { let s = 0, n = 0; for (let d = -k; d <= k; d++) if (y + d >= 0 && y + d < H) { s += rows[y + d]; n++; } out[y] = s / n; }
    return out;
  };
  // The distance from one line to the next: the strongest repeat in the ink profile.
  const mean = total / H, centred = rows.map((v) => v - mean);
  const lo = Math.max(6, Math.round(H / 150)), hi = Math.round(H / 2);
  const corr = new Float64Array(hi + 2);
  for (let lag = lo; lag <= hi; lag++) { let c = 0; for (let y = 0; y + lag < H; y++) c += centred[y] * centred[y + lag]; corr[lag] = c / (H - lag); }
  // The first clear repeat (twice the spacing repeats too, but the first one is the line spacing).
  const top = Math.max(...corr.slice(lo, hi + 1));
  let pitch = 0;
  if (top > 0) for (let lag = lo + 1; lag < hi; lag++) if (corr[lag] >= corr[lag - 1] && corr[lag] >= corr[lag + 1] && corr[lag] >= top * 0.5) { pitch = lag; break; }
  // Too little repetition (a single line, or very few): measure the ink band itself.
  if (!pitch) {
    let t = 0, b = H - 1; const m = Math.max(...rows);
    while (t < H && rows[t] < m * 0.2) t++;
    while (b > t && rows[b] < m * 0.2) b--;
    pitch = Math.max(8, (b - t + 1) * 1.6);
  }
  const smooth = smoothBy(Math.max(1, Math.round(pitch / 5)));
  const max = Math.max(...smooth);
  // The middle of each line: the highest points of the profile, at least ~2/3 of a line apart.
  // A line stands out from the paper around it: either it has plenty of ink, or (a short line
  // such as a title) it rises clearly above the dips on both sides.
  const prominence = (y) => {
    const w = Math.round(pitch);
    let l = Infinity, r = Infinity;
    for (let k = Math.max(0, y - w); k <= y; k++) l = Math.min(l, smooth[k]);
    for (let k = y; k <= Math.min(H - 1, y + w); k++) r = Math.min(r, smooth[k]);
    return smooth[y] - Math.max(l, r);
  };
  const cand = [];
  for (let y = 1; y < H - 1; y++) {
    if (!(smooth[y] >= smooth[y - 1] && smooth[y] > smooth[y + 1] && smooth[y] > max * 0.03)) continue;
    if (smooth[y] > max * 0.25 || prominence(y) >= smooth[y] * 0.7) cand.push(y);
  }
  cand.sort((a, b) => smooth[b] - smooth[a]);
  const peaks = [];
  for (const y of cand) if (peaks.every((p) => Math.abs(p - y) >= pitch * 0.6)) peaks.push(y);
  peaks.sort((a, b) => a - b);
  if (!peaks.length || peaks.length > 80) return null;
  // Cut halfway between neighbouring lines, where the ink is thinnest.
  const cuts = [];
  for (let i = 0; i + 1 < peaks.length; i++) {
    let cut = peaks[i], low = Infinity;
    for (let y = peaks[i]; y <= peaks[i + 1]; y++) if (smooth[y] < low) { low = smooth[y]; cut = y; }
    cuts.push(cut);
  }
  const bands = peaks.map((p, i) => {
    let t = i ? cuts[i - 1] : Math.max(0, Math.round(p - pitch)), b = i < cuts.length ? cuts[i] : Math.min(H - 1, Math.round(p + pitch));
    // Trim empty paper above and below.
    const thin = smooth[p] * 0.04;
    while (t < p && smooth[t] <= thin) t++;
    while (b > p && smooth[b] <= thin) b--;
    return [t, b];
  });
  const kept = bands;
  return kept.map(([t, b]) => {
    const cols = new Float64Array(W);
    for (let y = t; y <= b; y++) for (let x = 0; x < W; x++) cols[x] += ink[y * W + x];
    const sum = cols.reduce((s, v) => s + v, 0);
    let acc = 0, left = 0, right = W - 1;
    for (let x = 0; x < W; x++) { acc += cols[x]; if (acc > sum * 0.003) { left = x; break; } }
    acc = 0;
    for (let x = W - 1; x >= 0; x--) { acc += cols[x]; if (acc > sum * 0.003) { right = x; break; } }
    const padX = pitch * 0.3, padY = pitch * 0.08;
    return {
      top: Math.max(0, Math.round(((t - padY) / H) * 1000)), bottom: Math.min(1000, Math.round(((b + padY) / H) * 1000)),
      left: Math.max(0, Math.round(((left - padX) / W) * 1000)), right: Math.min(1000, Math.round(((right + padX) / W) * 1000)),
    };
  });
}

function cleanPicture(src) {
  const c = document.createElement("canvas"); c.width = src.width; c.height = src.height;
  const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(src, 0, 0);
  const img = g.getImageData(0, 0, c.width, c.height), d = img.data, n = c.width * c.height;
  const gray = new Float32Array(n);
  for (let i = 0; i < n; i++) gray[i] = d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114;
  const sorted = Array.from(gray).sort((a, b) => a - b);
  const ink = sorted[Math.floor(n * 0.01)], paper = sorted[Math.floor(n * 0.6)];
  const span = Math.max(20, paper - ink);
  for (let i = 0; i < n; i++) {
    const v = Math.min(1, Math.max(0, (gray[i] - ink) / span)) ** 1.6 * 255; // ink darker, paper white
    d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v;
  }
  g.putImageData(img, 0, 0);
  return c;
}

// ---------- The words in a line ----------
/**
 * The pen's ink in a cut-out line, 100 pixels high: {cols: ink in each column, runs: [[from, to]]
 * from left to right, w, scale, x0}. Shadows, the table beside the page, printed lines, the margin
 * line, and the bits of the lines above and below don't count. With `all`, whatever might be
 * writing counts.
 */
function penInk(page, box, all = false) {
  const x0 = (box.left / 1000) * page.width, x1 = (box.right / 1000) * page.width, y0 = (box.top / 1000) * page.height, y1 = (box.bottom / 1000) * page.height, H = 100;
  if (y1 - y0 < 6 || x1 - x0 < 6) return null;
  const scale = H / (y1 - y0), W = Math.round((x1 - x0) * scale); if (W < 10 || W > 9000) return null;
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d", { willReadFrequently: true }); g.fillStyle = "#fff"; g.fillRect(0, 0, W, H); g.drawImage(page, x0, y0, x1 - x0, y1 - y0, 0, 0, W, H);
  const px = g.getImageData(0, 0, W, H).data, v = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) v[i] = px[i * 4] * 0.299 + px[i * 4 + 1] * 0.587 + px[i * 4 + 2] * 0.114;
  // The paper's shade, in patches: what most of each patch is as light as.
  const S = 25, bw = Math.ceil(W / S), bh = H / S, paper = new Float32Array(bw * bh);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    const a = []; for (let y = by * S; y < by * S + S; y += 2) for (let x = bx * S; x < Math.min(W, bx * S + S); x += 2) a.push(v[y * W + x]);
    a.sort((p, q) => p - q); paper[by * bw + bx] = a[Math.floor(a.length * 0.75)];
  }
  const light = Array.from(paper).sort((p, q) => p - q)[Math.floor(paper.length * 0.7)];
  const shade = (x, y) => { // between the patches' middles
    const fx = Math.min(bw - 1, Math.max(0, x / S - 0.5)), fy = Math.min(bh - 1, Math.max(0, y / S - 0.5)), ax = Math.floor(fx), ay = Math.floor(fy), bx = Math.min(bw - 1, ax + 1), by = Math.min(bh - 1, ay + 1), tx = fx - ax, ty = fy - ay;
    return (paper[ay * bw + ax] * (1 - tx) + paper[ay * bw + bx] * tx) * (1 - ty) + (paper[by * bw + ax] * (1 - tx) + paper[by * bw + bx] * tx) * ty;
  };
  const dark = new Float32Array(W * H), hist = []; // how much darker than the paper: 0 to 1
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const s = shade(x, y), d = s < light * 0.62 ? 0 : Math.max(0, 1 - v[y * W + x] / s); dark[y * W + x] = d; if (d > 0.12) hist.push(d); }
  // Beside the page (the table, the next page's fold): much darker, from a sharp edge on.
  const col = Array.from({ length: bw }, (_, b) => Array.from({ length: bh }, (_, y) => paper[y * bw + b]).sort((p, q) => p - q)[bh >> 1]);
  let from = 0, to = W;
  for (let b = 0; b < bw * 0.45; b++) if (col[b] < light * 0.86 && col[b] < Math.max(col[b + 1] || 0, col[b + 2] || 0) * 0.9) from = Math.min(W, (b + 1) * S + 22);
  for (let b = bw - 1; b > bw * 0.55; b--) if (col[b] < light * 0.86 && col[b] < Math.max(col[b - 1] || 0, col[b - 2] || 0) * 0.9) to = Math.max(0, b * S - 22);
  if (hist.length < 30) return null;
  hist.sort((p, q) => p - q);
  const thr = Math.max(0.16, hist[Math.floor(hist.length * 0.9)] * 0.48), ink = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) ink[i] = dark[i] > thr && (all || (i % W >= from && i % W < to)) ? 1 : 0;
  // Printed lines across: thin, and far longer than any stroke. Small breaks in them don't matter.
  const ruled = new Int16Array(W).fill(-99);
  for (let y = 0; y < H; y++) for (let x = 0; x < W;) {
    if (!ink[y * W + x]) { x++; continue; }
    let e = x, hole = 0; for (let k = x; k < W && hole < 3; k++) { if (ink[y * W + k]) { e = k; hole = 0; } else hole++; }
    if (e - x > 70) for (let k = x; k <= e; k++) { let up = 0, dn = 0; while (up < 7 && y - up - 1 >= 0 && ink[(y - up - 1) * W + k] === 1) up++; while (dn < 7 && y + dn + 1 < H && ink[(y + dn + 1) * W + k] === 1) dn++; if (ink[y * W + k] && up + dn + 1 <= 7) { ink[y * W + k] = 2; ruled[k] = y; } }
    x = e + 1;
  }
  for (let i = 0; i < W * H; i++) if (ink[i] === 2) ink[i] = 0;
  // How the line slopes, from the printed lines: up and down are measured along it.
  const steps = []; for (let x = 0; x + 40 < W; x += 5) if (ruled[x] > 0 && ruled[x + 40] > 0 && Math.abs(ruled[x + 40] - ruled[x]) < 7) steps.push((ruled[x + 40] - ruled[x]) / 40);
  const slope = steps.length > 8 ? steps.sort((a, b) => a - b).slice(steps.length >> 2, Math.ceil(steps.length * 0.75)).reduce((a, b, _, s) => a + b / s.length, 0) : 0, tilt = (x) => slope * (x - W / 2);
  // The margin line: ink that can be followed from top to bottom, also where writing touches it.
  const margins = [];
  for (let x0 = 0; x0 < W; x0++) {
    if (!ink[2 * W + x0]) continue;
    const path = [x0]; let x = x0, hole = 0;
    for (let y = 3; y < H - 2 && hole < 12; y++) { const n = [0, -1, 1].find((d) => ink[y * W + x + d] && x + d >= 0 && x + d < W); if (n === undefined) hole++; else { hole = 0; x += n; } path.push(x); }
    const lean = (path.at(-1) - x0) / (path.length - 1); if (hole >= 12 || Math.abs(path.at(-1) - x0) > 14 || path.some((c, k) => Math.abs(c - x0 - lean * k) > 3)) continue; // a ruler's line, not a pen's
    path.forEach((c, k) => { for (let d = -5; d <= 5; d++) if (c + d >= 0 && c + d < W) for (const y of k ? [k + 2] : [0, 1, 2]) ink[y * W + c + d] = 0; });
    for (let y = H - 2; y < H; y++) for (let d = -5; d <= 5; d++) if (x + d >= 0 && x + d < W) ink[y * W + x + d] = 0;
    margins.push(x0);
  }
  // The strokes, each a connected piece of ink.
  const seen = new Uint8Array(W * H), cols = new Float32Array(W), top = new Int16Array(W).fill(H), low = new Int16Array(W).fill(-1), stack = [], pieces = [];
  for (let i = 0; i < W * H; i++) {
    if (!ink[i] || seen[i]) continue;
    const own = []; seen[i] = 1; stack.push(i); let l = W, r = 0, t = H, b = 0;
    while (stack.length) {
      const p = stack.pop(), x = p % W, y = (p - x) / W; own.push(p); if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy, q = Y * W + X; if (X >= 0 && X < W && Y >= 0 && Y < H && ink[q] && !seen[q]) { seen[q] = 1; stack.push(q); } }
    }
    const d = own.map((q) => dark[q]).sort((p, q) => p - q); pieces.push({ own, l, r, t, b, d: d[Math.floor(d.length * 0.8)] });
  }
  // How dark this pen writes. Much fainter strokes show through from the back of the paper.
  const by = pieces.filter((p) => p.own.length > 40).map((p) => p.d).sort((p, q) => p - q), pen = by.length ? by[Math.floor(by.length * 0.85)] : 0;
  for (const p of pieces) {
    const w = p.r - p.l + 1, h = p.b - p.t + 1;
    if (p.own.length < 6) continue; // dust
    if (all) { for (const q of p.own) cols[q % W]++; continue; }
    if (p.d < pen * 0.66) continue;
    if (h < 8 && w < 46) { const far = h < 5 ? 250 : 30; let on = false; for (let x = Math.max(0, p.l - far); x < Math.min(W, p.r + far) && !on; x++) on = Math.abs(ruled[x] - (p.t + p.b) / 2) < 5; if (on) continue; } // a piece of a broken printed line
    if (h > 88 && w < 22) { margins.push(p.l); continue; } // a margin line, or the page's edge
    if (h < 7 && w > 45) continue; // left over from a printed line
    const dy = tilt((p.l + p.r) / 2); if ((p.t < 3 && p.b - dy < 34) || (p.b > H - 4 && p.t - dy > 68)) continue; // the lines above and below
    for (const q of p.own) { const x = q % W, y = (q - x) / W; cols[x]++; if (y < top[x]) top[x] = y; if (y > low[x]) low[x] = y; }
  }
  const runs = [];
  for (let x = 0; x < W;) { if (!cols[x]) { x++; continue; } const s = x; while (x < W && cols[x]) x++; runs.push([s, x]); }
  // A narrow bit standing alone at either end: a dashed page edge, or a mark beside the margin line.
  if (!all) for (const end of [0, 1]) for (let again = true; again && runs.length > 1;) {
    again = false; let k = 1; const at = (i) => runs[end ? runs.length - 1 - i : i], gap = (i) => (end ? at(i - 1)[0] - at(i)[1] : at(i)[0] - at(i - 1)[1]);
    while (k < runs.length && gap(k) < 60) k++;
    if (k === runs.length) break;
    const l = end ? at(k - 1)[0] : at(0)[0], r = end ? at(0)[1] : at(k - 1)[1]; let t = H, b = -1, n = 0; for (let x = l; x < r; x++) { t = Math.min(t, top[x]); b = Math.max(b, low[x]); n += cols[x]; }
    const dy = tilt((l + r) / 2);
    if (n <= 60 || (b - t < 4 && r - l > 40) || b - dy < 22 || t - dy > 74 || (r - l < 16 && (end ? W - r : l) < 60) || (r - l < 45 && b - t > 72) || (r - l < 30 && margins.some((m) => m > l - 25 && m < r + 25))) { runs.splice(end ? runs.length - k : 0, k); again = true; }
  }
  return runs.length ? { cols, runs, w: W, scale, x0 } : null;
}
/** How wide a word is when written, roughly, in letters. */
function writtenWidth(t) {
  let n = 0;
  for (const ch of t) n += /["'׳״.,:;!?()[\]\-־–]/.test(ch) ? 0.35 : /[יוןזliIjt1]/.test(ch) ? 0.55 : /[שמwmWM]/.test(ch) ? 1.3 : 1;
  return Math.max(0.4, n);
}
/**
 * Where each of `words` (in the order they stand, from right to left) is in the line: [box]. The
 * breaks between them are chosen together: wide gaps in the ink are likelier breaks, and each word
 * should get about the width its letters need. Ink that is no word here (crossed out, a drawing)
 * can be passed over.
 */
function placeWords(page, box, words) {
  const pen = penInk(page, box); if (!pen || !words.length) return null;
  const { runs, cols, w: W } = pen, need = words.map(writtenWidth), N = words.length;
  const L = runs[0][0], R = runs.at(-1)[1], unit = Math.max(4, Math.min(90, (R - L) / (need.reduce((a, b) => a + b, 0) + 0.7 * (N - 1))));
  // Places where one word may end and the next begin, from the right: {a: right side, b: left side}.
  const cuts = [{ a: R, b: R }];
  for (let i = runs.length - 1; i >= 0; i--) {
    const [s, e] = runs[i];
    if (e - s > unit * 2.2) { // words that touch: also where the ink is thinnest, about every half letter
      const step = unit * 0.6; for (let x = e - step; x > s + step * 0.5; x -= step) { let at = Math.round(x); for (let k = Math.round(x - step / 2); k < x + step / 2; k++) if (cols[k] < cols[at]) at = k; if (at < cuts.at(-1).b - 2) cuts.push({ a: at, b: at, forced: Math.min(1, cols[at] / 12) }); }
    }
    cuts.push(i ? { a: s, b: runs[i - 1][1] } : { a: L, b: L });
  }
  const C = cuts.length, cost = Array.from({ length: N + 1 }, () => new Float64Array(C).fill(1e9)), from = Array.from({ length: N + 1 }, () => new Array(C).fill(null));
  cost[0][0] = 0;
  const sum = new Float64Array(W + 1); for (let x = 0; x < W; x++) sum[x + 1] = sum[x] + cols[x];
  const gaps = new Uint16Array(W + 1); for (let x = 0; x < W; x++) gaps[x + 1] = gaps[x] + (cols[x] ? 0 : 1);
  const thick = (l, r) => (sum[r] - sum[l]) / Math.max(1, r - l), usual = runs.map(([s, e]) => thick(s, e)).sort((a, b) => a - b)[runs.length >> 1];
  const gain = (j) => { if (j === C - 1) return 0; const c = cuts[j], gap = (c.a - c.b) / unit; return c.forced !== undefined ? -0.55 - c.forced * 0.5 : Math.min(1.1, gap * 1.1) - 0.25; };
  for (let j = 1; j < C; j++) for (let i = j - 1; i >= 0; i--) {
    const wide = (cuts[i].b - cuts[j].a) / unit; if (wide > 24) break; if (wide <= 0) continue;
    const g = gain(j), l = cuts[j].a, r = cuts[i].b, much = thick(l, r) / usual;
    // crossed out: thick with ink, or one long unbroken scribble
    const pass = wide > 1.5 && much > 1.45 ? 0.35 : wide > 2.2 && much > 1.2 && gaps[r] === gaps[l] ? 0.6 : 1.1 + wide * 0.35;
    for (let n = 0; n <= N; n++) {
      if (cost[n][i] > 1e8) continue;
      const skip = cost[n][i] + pass - g * 0.5; if (skip < cost[n][j]) { cost[n][j] = skip; from[n][j] = [n, i]; } // no word of ours
      if (n < N) { const off = Math.log((wide + 0.35) / (need[n] + 0.35)), k = cost[n][i] + off * off * (1 + Math.min(4, need[n]) * 0.6) - g; if (k < cost[n + 1][j]) { cost[n + 1][j] = k; from[n + 1][j] = [n, i]; } }
    }
  }
  if (cost[N][C - 1] > 1e8) return null;
  const out = new Array(N), toPage = (x) => ((pen.x0 + x / pen.scale) / page.width) * 1000;
  for (let n = N, j = C - 1; j > 0;) {
    const [m, i] = from[n][j];
    if (m < n) { const pad = (j2, side) => Math.min(unit * 0.3, Math.max(0, (cuts[j2].a - cuts[j2].b) / 2)) * side; out[m] = { top: box.top, bottom: box.bottom, right: Math.min(box.right, toPage(Math.min(W, cuts[i].b + (i ? pad(i, 1) : unit * 0.25)))), left: Math.max(box.left, toPage(Math.max(0, cuts[j].a - (j < C - 1 ? pad(j, 1) : unit * 0.25)))) }; }
    n = m; j = i;
  }
  out.cost = cost[N][C - 1] / N; // how badly the words fit the ink
  return out;
}
/** A line's box cut to its writing from left to right (the page's edge or the table beside it isn't writing). */
function trimLine(page, box) {
  const pen = penInk(page, box, true); if (!pen) return box;
  let l = 0, r = pen.w - 1; while (l < r && !pen.cols[l]) l++; while (r > l && !pen.cols[r]) r--;
  const at = (x) => ((pen.x0 + x / pen.scale) / page.width) * 1000;
  return { ...box, left: Math.max(box.left, Math.floor(at(l - 45))), right: Math.min(box.right, Math.ceil(at(r + 45))) };
}
