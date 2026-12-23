// Finding the writing on a photo of a page: straightening it, its lines, and the words in a line.
// Works in the browser on canvases; boxes are in thousandths of the page (0-1000).
// (Carried over from converter/hebrew-converter.html, where its history is.)
"use strict";

function toCanvas(src, maxEdge) {
  const scale = Math.min(1, maxEdge / Math.max(src.width, src.height));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(src.width * scale)); c.height = Math.max(1, Math.round(src.height * scale));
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
  const a = writingArea(src), whole = findLines(src);
  if (!a) return whole;
  const linesIn = ({ x, y, w, h }) => {
    const c = document.createElement("canvas"); c.width = Math.round(w); c.height = Math.round(h);
    c.getContext("2d").drawImage(src, x, y, w, h, 0, 0, c.width, c.height);
    return findLines(c)?.map((l) => ({ ...l,
      top: ((y + (l.top / 1000) * h) / src.height) * 1000, bottom: ((y + (l.bottom / 1000) * h) / src.height) * 1000,
      left: ((x + (l.left / 1000) * w) / src.width) * 1000, right: ((x + (l.right / 1000) * w) / src.width) * 1000 }));
  };
  const lines = linesIn(a), clean = frameIsPaper(src);
  // A clean picture with paper right up to its edges (a scan, a drawing app) needs no cutting; there
  // the cut can take a gap between lines for the paper. The whole picture, when it shows far more.
  if (!lines || !whole) return lines || whole;
  if (clean && whole.length >= lines.length * 2) return whole;
  // The cut must never leave out writing: rows full of close writing on ruled paper can look as rough as a table, and the
  // paper then seems to end there. What the whole picture shows above and below the cut, within the page's sides, is looked at,
  // and so is what it shows beside the cut: in a clean picture any writing there; in a photo (a table, the page beside this one)
  // only when line after line runs straight on through the cut, as no writing does at the edge of a page.
  const l = (a.x / src.width) * 1000, r = ((a.x + a.w) / src.width) * 1000, t = (a.y / src.height) * 1000, b = ((a.y + a.h) / src.height) * 1000;
  const lost = whole.filter((x) => { const mid = (x.top + x.bottom) / 2; return (mid < t || mid > b) && written(src, { ...x, left: Math.max(l, x.left), right: Math.min(r, x.right) }); });
  const inside = whole.filter((x) => { const mid = (x.top + x.bottom) / 2; return mid >= t && mid <= b; });
  const beyond = (x0, x1) => inside.some((x) => written(src, { ...x, left: Math.max(x.left, x0), right: Math.min(x.right, x1) }));
  if (clean) return lost.length || beyond(r, 1000) || beyond(0, l) ? whole : lines;
  const through = (at) => (x) => [at - 30, at].every((left) => penInk(src, { ...x, left: Math.max(0, left), right: Math.min(1000, left + 30) })?.runs.length);
  const right = inside.filter((x) => x.right > r + 15).filter(through(r)), left = inside.filter((x) => x.left < l - 15).filter(through(l)), many = Math.max(3, inside.length * 0.6);
  const x0 = left.length >= many ? Math.min(...left.map((x) => x.left)) : l, x1 = right.length >= many ? Math.max(...right.map((x) => x.right)) : r;
  if (!lost.length && x0 === l && x1 === r) return lines;
  const pad = src.height * 0.02, from = Math.max(0, Math.min(a.y, ...lost.map((x) => (x.top / 1000) * src.height - pad))), to = Math.min(src.height, Math.max(a.y + a.h, ...lost.map((x) => (x.bottom / 1000) * src.height + pad)));
  return linesIn({ x: (x0 / 1000) * src.width, y: from, w: ((x1 - x0) / 1000) * src.width, h: to - from }) || whole;
}
/** Whether there is writing in this box: more than a stroke, a smudge or the page's edge. */
function written(page, box) { const pen = box.right > box.left && penInk(page, box); return !!pen && pen.runs.reduce((n, [a, b]) => n + b - a, 0) >= 150; }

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
  // Ink is about half as dark as the pen's strokes are: judged column by column, so that one blackened
  // word doesn't make the rest look faint.
  const most = []; for (let x = 0; x < W; x++) { let m = 0; for (let y = 4; y < H - 4; y++) if (dark[y * W + x] > m) m = dark[y * W + x]; if (m > 0.12) most.push(m); }
  most.sort((p, q) => p - q);
  const thr = Math.max(0.16, Math.min(hist[Math.floor(hist.length * 0.9)] * 0.48, (most[Math.floor(most.length * 0.7)] || 1) * 0.5)), ink = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) ink[i] = dark[i] > thr && (all || (i % W >= from && i % W < to)) ? 1 : 0;
  // The strokes, each a connected piece of ink; and how dark this pen writes. Much fainter strokes
  // show through from the back of the paper.
  const strokes = () => {
    const seen = new Uint8Array(W * H), stack = [], pieces = [];
    for (let i = 0; i < W * H; i++) {
      if (!ink[i] || seen[i]) continue;
      const own = []; seen[i] = 1; stack.push(i); let l = W, r = 0, t = H, b = 0;
      while (stack.length) {
        const p = stack.pop(), x = p % W, y = (p - x) / W; own.push(p); if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy, q = Y * W + X; if (X >= 0 && X < W && Y >= 0 && Y < H && ink[q] && !seen[q]) { seen[q] = 1; stack.push(q); } }
      }
      const d = own.map((q) => dark[q]).sort((p, q) => p - q); pieces.push({ own, l, r, t, b, d: d[Math.floor(d.length * 0.8)] });
    }
    const by = pieces.filter((p) => p.own.length > 40).map((p) => p.d).sort((p, q) => p - q);
    return { pieces, pen: by.length ? Math.min(by[Math.floor(by.length * 0.85)], by[by.length >> 1] * 1.4) : 0 };
  };
  // Printed lines across, followed along their bends.
  const ruled = new Int16Array(W).fill(-99), inkOf = strokes(); let pen = inkOf.pen, pieces = inkOf.pieces;
  if (printedLines({ ink, dark, pen, W, H, ruled })) ({ pieces, pen } = strokes());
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
  if (margins.length) ({ pieces, pen } = strokes());
  const dots = [], cols = new Float32Array(W), gone = new Float32Array(W), black = new Uint8Array(W), top = new Int16Array(W).fill(H), low = new Int16Array(W).fill(-1), crossed = all ? null : crossedOut({ pieces, ink, dark, pen, W, H });
  const pale = []; // strokes a little lighter than this pen's
  const take = (p) => {
    const w = p.r - p.l + 1, h = p.b - p.t + 1;
    if (p.own.length < 6) return; // dust
    if (all) { for (const q of p.own) cols[q % W]++; return; }
    if (h < 8 && w < 46) { const far = h < 5 ? 250 : 30; let on = false; for (let x = Math.max(0, p.l - far); x < Math.min(W, p.r + far) && !on; x++) on = Math.abs(ruled[x] - (p.t + p.b) / 2) < 5; if (on) return; } // a piece of a broken printed line
    if (h > 88 && w < 22) { margins.push(p.l); return; } // a margin line, or the page's edge
    if (h < 7 && w > 45) return; // left over from a printed line
    const dy = tilt((p.l + p.r) / 2); if ((p.t < 3 && p.b - dy < 34) || (p.b > H - 4 && p.t - dy > 68)) return; // the lines above and below
    const out = crossed.not.has(p); if (!out && crossed.perhaps.has(p)) black.fill(1, p.l, p.r + 1);
    for (const q of p.own) { const x = q % W, y = (q - x) / W; cols[x]++; if (out) { gone[x]++; continue; } dots.push(q); if (y < top[x]) top[x] = y; if (y > low[x]) low[x] = y; }
  };
  for (const p of pieces) if (all || p.d >= pen * 0.66) take(p); else if (p.d > pen * 0.55 && p.own.length > 50) pale.push(p);
  const runs = [], find = () => { runs.length = 0; for (let x = 0; x < W;) { if (!cols[x]) { x++; continue; } const s = x; while (x < W && cols[x]) x++; runs.push([s, x]); } };
  find();
  // A narrow bit standing alone at either end: a dashed page edge, or a mark beside the margin line.
  if (!all) for (const end of [0, 1]) for (let again = true; again && runs.length > 1;) {
    again = false; let k = 1; const at = (i) => runs[end ? runs.length - 1 - i : i], gap = (i) => (end ? at(i - 1)[0] - at(i)[1] : at(i)[0] - at(i - 1)[1]);
    while (k < runs.length && gap(k) < 60) k++;
    if (k === runs.length) break;
    const l = end ? at(k - 1)[0] : at(0)[0], r = end ? at(0)[1] : at(k - 1)[1]; let t = H, b = -1, n = 0; for (let x = l; x < r; x++) { t = Math.min(t, top[x]); b = Math.max(b, low[x]); n += cols[x]; }
    const dy = tilt((l + r) / 2);
    if (n <= 60 || (b - t < 4 && r - l > 40) || b - dy < 22 || t - dy > 74 || (r - l < 16 && (end ? W - r : l) < 60) || (r - l < 45 && b - t > 72) || (r - l < 30 && margins.some((m) => m > l - 25 && m < r + 25))) { runs.splice(end ? runs.length - k : 0, k); again = true; }
  }
  // Lighter strokes with clear writing on both sides, where the line would have a hole without them: the pen pressed less
  // there. At the line's ends such strokes are the margin, a punched hole, the table, or the back of the paper.
  if (pale.length && runs.length) {
    const from = runs[0][0], to = runs.at(-1)[1], hole = pale.filter((p) => { let on = 0; for (let x = p.l; x <= p.r; x++) if (cols[x]) on++; return p.l > from && p.r < to && on < (p.r - p.l + 1) * 0.3; });
    if (hole.length) { hole.forEach(take); for (let x = 0; x < W; x++) if (x < from || x >= to) cols[x] = 0; find(); }
  }
  return runs.length ? { cols, runs, w: W, scale, x0, black, dots: Int32Array.from(dots), ...(all ? {} : letterShapes({ cols, gone, black, top, low, runs, W, H, nib: crossed.nib })) } : null;
}
/**
 * Rub the paper's printed lines out of `ink`: long thin lines that run across, straight or in a slow
 * bend, fainter than the pen or going on far past any pen stroke. Where writing crosses one, the
 * writing stays. Notes their height in `ruled`. Returns whether there were any.
 */
function printedLines({ ink, dark, pen, W, H, ruled }) {
  const LEAST = 90, best = new Float32Array(W * H), came = new Int8Array(W * H), val = new Float32Array(W * H), past = new Uint8Array(W * H); let found = 0;
  // How well a line through each point would lie on thin ink.
  const weigh = (x) => { for (let y = 0; y < H;) { if (!ink[y * W + x]) { val[y * W + x] = -1; y++; continue; } let e = y; while (e < H && ink[e * W + x]) e++; const v = e - y <= 7 ? 1 : 0.15; for (let k = y; k < e; k++) val[k * W + x] = past[k * W + x] ? -1 : v; y = e; } };
  for (let x = 0; x < W; x++) weigh(x);
  for (let round = 0; round < 8; round++) {
    let top = 0, end = -1;
    for (let x = 0; x < W; x++) for (let y = 0; y < H; y++) {
      const q = y * W + x; let b = 0, c = 9;
      if (x) for (let d = -1; d <= 1; d++) { const Y = y + d; if (Y < 0 || Y >= H) continue; const v = best[Y * W + x - 1] - (d ? 0.25 : 0); if (v > b) { b = v; c = d; } }
      best[q] = Math.max(0, b + val[q]); came[q] = best[q] > 0 ? c : 9; if (best[q] > top) { top = best[q]; end = q; }
    }
    if (top < LEAST * 0.7) break;
    const path = []; for (let q = end; ;) { const x = q % W, y = (q - x) / W; path.push([x, y]); if (came[q] === 9 || !x) break; q = (y + came[q]) * W + x - 1; }
    path.reverse();
    // Only as far as it runs smoothly: a pen's letters wander up and down.
    const n = path.length, sum = [0]; for (const [, y] of path) sum.push(sum.at(-1) + y);
    const flat = path.map(([, y], i) => { const r = Math.min(22, i, n - 1 - i), a = i - r, b = i + r + 1; return Math.abs((sum[b] - sum[a]) / (b - a) - y) < 1.8; });
    let from = 0, to = 0; for (let i = 0; i < n;) { if (!flat[i]) { i++; continue; } let e = i, bad = 0; for (let k = i; k < n && bad < 6; k++) if (flat[k]) { e = k; bad = 0; } else bad++; if (e - i > to - from) { from = i; to = e; } i = e + 1; }
    const part = path.slice(from, to + 1), on = part.filter(([x, y]) => ink[y * W + x]), shade = on.map(([x, y]) => { let d = 0; for (let k = -2; k <= 2; k++) if (y + k >= 0 && y + k < H) d = Math.max(d, dark[(y + k) * W + x]); return d; }).sort((a, b) => a - b)[on.length >> 1];
    const printed = part.length > LEAST && on.length > part.length * (shade < pen * 0.62 && part.length > 260 ? 0.5 : 0.8) && (shade < pen * 0.74 || part.length > Math.max(260, W * 0.4));
    for (const [x, y] of printed ? part : path) {
      let a = y, b = y; while (a > 0 && ink[(a - 1) * W + x] && y - a < 9) a--; while (b < H - 1 && ink[(b + 1) * W + x] && b - y < 9) b++;
      if (!printed) { for (let k = a; k <= b; k++) { past[k * W + x] = 1; val[k * W + x] = -1; } continue; } // a pen's stroke: look past it
      ruled[x] = y; for (let k = a; k <= b; k++) if (shade >= pen * 0.74 ? b - a < 7 : (b - a < 7 || Math.abs(k - y) < 4) && dark[k * W + x] < (b - a < 5 ? Math.max(0.78 * pen, shade * 1.22) : 0.68 * pen)) ink[k * W + x] = 0; else past[k * W + x] = 1;
      weigh(x);
    }
    if (printed) found++;
  }
  return found > 0;
}
/**
 * The pieces of ink in a line that are no writing: {not, perhaps: Sets of pieces, nib: the pen's
 * thickness}. A word crossed out has long flat strokes through its letters. Blackened ink is perhaps
 * one, a blot, or the shadow of a punched hole, but it can be a word written over again. An
 * underline is only rubbed out: its word stands.
 */
function crossedOut({ pieces, ink, dark, pen, W, H }) {
  const not = new Set(), perhaps = new Set(), D = new Uint8Array(W * H), at = (x, y) => (x >= 0 && y >= 0 && x < W && y < H ? D[y * W + x] : 0); // D: how deep inside the ink
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (ink[y * W + x]) D[y * W + x] = 1 + Math.min(at(x - 1, y), at(x, y - 1), at(x - 1, y - 1), at(x + 1, y - 1));
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) if (ink[y * W + x]) D[y * W + x] = Math.min(at(x, y), 1 + Math.min(at(x + 1, y), at(x, y + 1), at(x + 1, y + 1), at(x - 1, y + 1)));
  let area = 0, edge = 0; for (const p of pieces) if (p.own.length > 40) for (const q of p.own) { area++; if (D[q] === 1) edge++; }
  const nib = Math.max(2, (2 * area) / Math.max(1, edge)); // the pen's usual thickness
  for (const p of pieces) {
    const w = p.r - p.l + 1, h = p.b - p.t + 1; if (w < nib * 4 || h < nib * 1.6 || p.d < pen * 0.66) continue;
    let solid = 0; for (const q of p.own) if (2 * D[q] - 1 > 2 * nib && dark[q] > pen * 0.7) solid++;
    if (solid > nib * nib * 1.9) perhaps.add(p);
    if (w < nib * 11) continue;
    for (let again = 0; again < 4; again++) {
      const on = new Set(p.own), mid = (p.l + p.r) / 2; let flat = 0, best = null; // the longest straight flat stroke
      for (let s = -0.2; s <= 0.201; s += 0.04) for (let y = p.t - 3; y <= p.b + 3; y++) {
        let run = 0, hole = 0, from = 0;
        for (let x = p.l; x <= p.r; x++) {
          const Y = Math.round(y + s * (x - mid)), q = Y * W + x;
          if (Y >= 0 && Y < H && on.has(q) && dark[q] > pen * 0.66) { if (!run) from = x; run += 1 + hole; hole = 0; if (run > flat) { flat = run; best = { s, y, from, to: x }; } } else if (run && ++hole > 2) { run = 0; hole = 0; }
        }
      }
      if (!best || flat < nib * 11) break;
      let up = 0, down = 0; const reach = Math.round(nib * 5.5), at = (x) => Math.round(best.y + best.s * (x - mid));
      for (let x = best.from; x <= best.to; x++) {
        const Y = at(x); let gap = false;
        for (let k = 1; k <= reach; k++) if (Y - k < 0 || !ink[(Y - k) * W + x]) gap = true; else if (gap) { up++; break; }
        for (let k = Math.ceil(nib * 1.2); k <= reach; k++) if (Y + k < H && ink[(Y + k) * W + x]) { down++; break; }
      }
      up /= flat; down /= flat;
      if (flat > nib * 16 ? down > 0.35 || (up > 0.3 && down > 0.2) : up > 0.5 && down > 0.7) { not.add(p); break; }
      if (flat < nib * 16 || down > 0.2) break;
      // An underline: rubbed out from there on both ways, for as long as it goes on (it may bend).
      const line = new Set(), rub = (x, y) => { for (let k = -Math.ceil(nib); k <= Math.ceil(nib); k++) line.add((y + k) * W + x); };
      for (let x = best.from; x <= best.to; x++) rub(x, at(x));
      for (const [x0, step] of [[best.from, -1], [best.to, 1]]) for (let x = x0 + step, y = at(x0), hole = 0; x >= p.l && x <= p.r && hole < 5; x += step) {
        const d = [0, 1, -1, 2, -2].find((d) => on.has((y + d) * W + x)); if (d === undefined) { hole++; continue; }
        let a = y + d, b = a; while (on.has((a - 1) * W + x) && b - a < nib * 6) a--; while (on.has((b + 1) * W + x) && b - a < nib * 6) b++;
        hole = 0; if (b - a < nib * 2.2) { y = Math.round((a + b) / 2); rub(x, y); } // (else a letter crosses it)
      }
      p.own = p.own.filter((q) => !line.has(q));
      if (p.own.length < 6) break;
      let t = H, b = 0; for (const q of p.own) { const y = Math.floor(q / W); if (y < t) t = y; if (y > b) b = y; } p.t = t; p.b = b;
    }
  }
  return { not, perhaps, nib };
}
/**
 * What the ink of a line looks like, column by column: {none: 1 where it is no word (crossed out with
 * nothing written over it, or a comma standing alone), tall, deep: 1 at each stroke that rises above
 * the letters (ל, b, h) or goes below them (ן, ק, p, y)}.
 */
function letterShapes({ cols, gone, black, top, low, runs, W, H, nib }) {
  const none = new Uint8Array(W), tall = new Uint8Array(W), deep = new Uint8Array(W), at = [];
  for (let x = 0; x < W;) { // each crossed out stretch
    if (!gone[x]) { x++; continue; }
    let e = x, over = 0; while (e < W && gone[e]) { if (low[e] >= 0) over++; e++; }
    (over < (e - x) * 0.25 ? none : black).fill(1, x, e); x = e;
  }
  for (let x = 0; x < W; x++) if (low[x] >= 0 && !none[x]) at.push(x);
  if (at.length < 20) return { none, tall, deep };
  const share = (a, k) => a.sort((p, q) => p - q)[Math.min(a.length - 1, Math.floor(a.length * k))];
  // The letters' own top and foot, around each place (the line may bend).
  const STEP = 40, tops = [], feet = []; let all = [];
  for (let x = 0; x < W + STEP; x += STEP) { let near = at.filter((c) => Math.abs(c - x) < 95); if (near.length < 60) near = at.filter((c) => Math.abs(c - x) < 170); tops.push(near.length > 25 ? share(near.map((c) => top[c]), 0.4) : null); feet.push(near.length > 25 ? share(near.map((c) => low[c]), 0.62) : null); if (near.length > 25) all.push(feet.at(-1) - tops.at(-1)); }
  if (!all.length) return { none, tall, deep };
  const size = Math.max(nib * 3, share(all, 0.5)), put = (on, mark) => { for (let x = 0; x < W;) { if (!on(x)) { x++; continue; } let e = x, hole = 0, n = 0, high = 0; for (let k = x; k < W && hole < 4; k++) if (on(k)) { e = k; n++; hole = 0; high = Math.max(high, low[k] - top[k]); } else hole++; if (n > 1 && high > size * 0.6) mark[(x + e) >> 1] = 1; x = e + 1; } };
  const T = (x) => tops[Math.round(x / STEP)], F = (x) => feet[Math.round(x / STEP)];
  put((x) => low[x] >= 0 && T(x) != null && top[x] < T(x) - size * 0.6, tall); put((x) => low[x] >= 0 && F(x) != null && low[x] > F(x) + size * 0.6, deep);
  for (const [s, e] of runs) { // a dash by itself (short, flat, at the letters' middle), a comma, a dot
    if (e - s > size * 2.2 || none[s] || T(s) == null) continue; let t = H, b = -1; for (let x = s; x < e; x++) { t = Math.min(t, top[x]); b = Math.max(b, low[x]); }
    if (t > F(s) + size * 0.3 || (e - s < size * 0.6 && b - t < size * 0.7 && t > F(s) - size * 0.35 && (b > F(s) + size * 0.15 || b - t < nib * 1.5))) { none.fill(1, s, e); continue; }
    if (e - s < nib * 2.5) continue;
    if (b - t < Math.max(nib * 2.2, (e - s) * 0.45) && t > T(s) + size * 0.1 && b < F(s) + size * 0.15) black.fill(1, s, e); // (perhaps: it can be inside a word)
  }
  return { none, tall, deep };
}
/** How many strokes of a word rise above the letters, and go below them: [[fewest, most], [fewest, most]]. */
function wordShape(t) {
  const n = (re) => (t.match(re) || []).length, up = n(/[לbdfhkl]/g), down = n(/[ןךףץקgpqyj]/g);
  return [[up, up + n(/["'׳״tijA-Z0-9()[\]!?]/g)], [down, down + n(/[,;fzQ()[\]]/g)]];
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
const inkCache = new WeakMap(); // by the line's box: its ink is looked at once
function placeWords(page, box, words) {
  let kept = inkCache.get(box); if (kept?.page !== page) inkCache.set(box, (kept = { page, pen: penInk(page, box) }));
  const pen = kept.pen; if (!pen || !words.length) return null;
  const { runs, cols, w: W } = pen, need = words.map(writtenWidth), shape = words.map(wordShape), N = words.length;
  const adder = (a) => { const s = new Float64Array(W + 1); for (let x = 0; x < W; x++) s[x + 1] = s[x] + a[x]; return s; }, none = adder(pen.none), black = adder(pen.black), tall = adder(pen.tall), deep = adder(pen.deep);
  const off = (n, [least, most]) => (n < least ? least - n : n > most ? n - most : 0);
  // How wide a letter is here. A gap much wider than others in the line is no measure of that.
  const L = runs[0][0], R = runs.at(-1)[1], letters = need.reduce((a, b) => a + b, 0) + 0.7 * (N - 1); let unit = 90;
  for (let k = 0; k < 3; k++) { let long = R - L - none[W]; if (k) for (let i = 1; i < runs.length; i++) long -= Math.max(0, runs[i][0] - runs[i - 1][1] - unit * 2.5); unit = Math.max(4, Math.min(90, long / letters)); }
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
  const sum = adder(cols);
  const gaps = new Uint16Array(W + 1); for (let x = 0; x < W; x++) gaps[x + 1] = gaps[x] + (cols[x] ? 0 : 1);
  const thick = (l, r) => (sum[r] - sum[l]) / Math.max(1, r - l), usual = runs.map(([s, e]) => thick(s, e)).sort((a, b) => a - b)[runs.length >> 1];
  const gain = (j) => { if (j === C - 1) return 0; const c = cuts[j], gap = (c.a - c.b) / unit; return c.forced !== undefined ? -0.55 - c.forced * 0.5 : Math.min(1.1, gap * 1.1) - 0.25; };
  for (let j = 1; j < C; j++) for (let i = j - 1; i >= 0; i--) {
    const wide = (cuts[i].b - cuts[j].a) / unit; if (wide > 24) break; if (wide <= 0) continue;
    const g = gain(j), l = cuts[j].a, r = cuts[i].b, much = thick(l, r) / usual, gone = (none[r] - none[l]) / (r - l), dark = (black[r] - black[l]) / (r - l), ups = tall[r] - tall[l], downs = deep[r] - deep[l];
    // crossed out: thick with ink, or one long unbroken scribble
    const pass = gone > 0.3 ? 0.1 + wide * (1 - gone) * 0.7 : dark > 0.5 ? 0.25 + wide * (1 - dark) * 0.7 : wide > 1.5 && much > 1.45 ? 0.35 : wide > 2.2 && much > 1.2 && gaps[r] === gaps[l] ? 0.6 : 1.1 + wide * 0.35;
    for (let n = 0; n <= N; n++) {
      if (cost[n][i] > 1e8) continue;
      const skip = cost[n][i] + pass - g * 0.5; if (skip < cost[n][j]) { cost[n][j] = skip; from[n][j] = [n, i]; } // no word of ours
      if (n < N) {
        const size = Math.log((wide * (1 - gone) + 0.35) / (need[n] + 0.35)), looks = Math.min(1.1, 0.4 * off(ups, shape[n][0]) + 0.3 * off(downs, shape[n][1]));
        const k = cost[n][i] + size * size * (1 + Math.min(4, need[n]) * 0.6) + looks - g + gone * 2; if (k < cost[n + 1][j]) { cost[n + 1][j] = k; from[n + 1][j] = [n, i]; }
      }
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
// ---------- What a line and its words look like ----------
/** How a line's writing stands: {l, r: its two ends, gaps: [[width, s]]: the clear paper before each word}, in
 *  thousandths of the page. boxes: [[s, box]] of its words in reading order. */
function lineShape(page, line, boxes) {
  const pen = inkCache.get(line.box)?.pen; if (!pen) return null;
  const k = pen.scale * page.width / 1000, to = (x) => Math.round((pen.x0 / page.width) * 1000 + x / k), un = (x) => x * k - pen.x0 * pen.scale, gaps = [];
  for (let i = 1; i < boxes.length; i++) {
    const [a, b] = boxes[i - 1][1].left >= boxes[i][1].left ? [boxes[i][1], boxes[i - 1][1]] : [boxes[i - 1][1], boxes[i][1]]; let best = 0, run = 0; // a: the left one
    for (let x = Math.max(0, Math.round(un(a.right - 12))); x < Math.min(pen.w, un(b.left + 12)); x++) { run = pen.cols[x] ? 0 : run + 1; if (run > best) best = run; }
    gaps.push([Math.round(best / k), boxes[i][0]]);
  }
  return { l: to(pen.runs[0][0]), r: to(pen.runs.at(-1)[1]), gaps };
}
const LOOK = 14; // heights told apart
/** What a word looks like: for every few columns of its ink, how much of it lies at each height.
 *  tall: how high this page's lines usually are, in the picture's pixels. */
function wordLook(page, line, b, tall) {
  const pen = inkCache.get(line.box)?.pen; if (!pen || !b) return null;
  const k = pen.scale * page.width / 1000, W = pen.w, x1 = b.left * k - pen.x0 * pen.scale, x2 = b.right * k - pen.x0 * pen.scale, f = tall * pen.scale / 100, mine = pen.dots.filter((q) => q % W >= x1 && q % W < x2); if (mine.length < 12) return null;
  const rows = new Uint32Array(100); let l = W, r = 0; for (const q of mine) { const x = q % W; rows[(q - x) / W]++; if (x < l) l = x; if (x > r) r = x; }
  let mid = 0; for (let n = 0; mid < 99 && (n += rows[mid]) < mine.length / 2; mid++);
  const wide = (r - l + 1) / f, N = Math.max(3, Math.round(wide / 3)), F = Array.from({ length: N }, () => new Float32Array(LOOK)); let all = 0;
  for (const q of mine) {
    const x = q % W, p = (((q - x) / W - mid) / (76 * f) + 0.5) * LOOK - 0.5, a = Math.floor(p), at = ((x - l + 0.5) / (r - l + 1)) * N - 0.5;
    for (let i = Math.max(0, Math.ceil(at - (3 * N) / wide)); i <= Math.min(N - 1, at + (3 * N) / wide); i++) { if (a >= 0 && a < LOOK) F[i][a] += (1 - p + a) / f; if (a >= -1 && a + 1 < LOOK) F[i][a + 1] += (p - a) / f; }
  }
  for (const v of F) for (let i = 0; i < LOOK; i++) { all += v[i]; v[i] = Math.sqrt(v[i]); }
  const even = 1 / Math.sqrt(all / N || 1); for (const v of F) for (let i = 0; i < LOOK; i++) v[i] *= even;
  return { F, wide };
}
/** How unlike two words look: 0 the same; the same word written twice is mostly under 0.3. */
function lookApart(a, b) {
  const A = a.F, B = b.F, n = A.length, m = B.length; if (Math.max(a.wide, b.wide) > Math.min(a.wide, b.wide) * 1.5 + 6) return 9;
  const band = Math.max(3, Math.abs(n - m) + Math.ceil(Math.max(n, m) * 0.15)); let p = new Float32Array(m + 1).fill(1e9), L = new Uint16Array(m + 1); p[0] = 0;
  for (let i = 1; i <= n; i++) {
    const q = new Float32Array(m + 1).fill(1e9), M = new Uint16Array(m + 1), c = Math.round((i * m) / n);
    for (let j = Math.max(1, c - band); j <= Math.min(m, c + band); j++) {
      let d = 0; const x = A[i - 1], y = B[j - 1]; for (let k = 0; k < LOOK; k++) d += (x[k] - y[k]) ** 2;
      let v = p[j - 1] + d, s = L[j - 1]; const more = d * 1.1 + 0.05; if (p[j] + more < v) { v = p[j] + more; s = L[j]; } if (q[j - 1] + more < v) { v = q[j - 1] + more; s = M[j - 1]; }
      q[j] = v; M[j] = s + 1;
    }
    p = q; L = M;
  }
  return p[m] / (L[m] || 1);
}
/** Lines whose picture stops where the writing goes on at its side, with the whole width of them: Map line -> box. */
function widerLines(page, lines) {
  const found = findLinesInWriting(page) || [], out = new Map(), mid = (b) => (b.top + b.bottom) / 2, holds = (b, m) => b.top <= m && b.bottom >= m;
  for (const line of lines) {
    const b = line.box, f = b && found.find((f) => holds(b, mid(f)) && holds(f, mid(b))); if (!f || (f.left >= b.left - 15 && f.right <= b.right + 15)) continue;
    const box = trimLine(page, { ...b, left: Math.min(b.left, f.left), right: Math.max(b.right, f.right) });
    if (written(page, { ...b, right: b.left, left: box.left }) || written(page, { ...b, left: b.right, right: box.right })) out.set(line, box);
  }
  return out;
}
/** Writing on the page that stands outside all of its `lines` ([{box, words}]), as lines of their own: [{box, at: how many of `lines` come before it}]. */
function strayLines(page, lines) {
  const out = [];
  for (const f of findLinesInWriting(page) || []) {
    const mid = (f.top + f.bottom) / 2; // one holds the middle of the other: the same line (its box may take in half of the next one)
    if (lines.some(({ box: b }) => b && ((b.top <= mid && b.bottom >= mid) || (f.top <= (b.top + b.bottom) / 2 && f.bottom >= (b.top + b.bottom) / 2)))) continue;
    if (!written(page, f)) continue;
    let at = 0; lines.forEach(({ box: b }, i) => { if (b && (b.top + b.bottom) / 2 < mid) at = i + 1; });
    out.push({ box: trimLine(page, f), at });
  }
  // Lines that were read but whose place on the page isn't known: the first ones found there are those.
  const known = new Map(); for (const { at } of out) if (!known.has(at)) { let n = 0; while (lines[at + n] && !lines[at + n].box) n++; known.set(at, lines.slice(at, at + n).filter((l) => l.words?.length).length); }
  return out.filter(({ at }) => { const n = known.get(at); if (n) known.set(at, n - 1); return !n; });
}
/** A line's box cut to its writing from left to right (the page's edge or the table beside it isn't writing). */
function trimLine(page, box) {
  const pen = penInk(page, box, true); if (!pen) return box;
  let l = 0, r = pen.w - 1; while (l < r && !pen.cols[l]) l++; while (r > l && !pen.cols[r]) r--;
  const at = (x) => ((pen.x0 + x / pen.scale) / page.width) * 1000;
  return { ...box, left: Math.max(box.left, Math.floor(at(l - 45))), right: Math.min(box.right, Math.ceil(at(r + 45))) };
}
