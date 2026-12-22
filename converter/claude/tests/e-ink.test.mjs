// Where the words are on a page with crossed out words, blots, underlines, and printed lines that bend.
import { open, upload, answers, settled, texts, check, done } from "./rig.mjs";
const errs = [];
/** A page of ruled paper written word by word: rows of [word, how], how = "" | "out" | "blot" | "line" | "gap" | "over:…" | "pale" (the pen pressed less). */
const paper = (page, rows, { pen = "#1a1a22", ruled = "#8fb0dc", bend = 14 } = {}) => page.evaluate(({ rows, pen, ruled, bend }) => {
  const W = 1500, STEP = 92, c = document.createElement("canvas"); c.width = W; c.height = 200 + rows.length * STEP; const g = c.getContext("2d"), truth = [];
  g.fillStyle = "#fdfdfb"; g.fillRect(0, 0, W, c.height); g.lineCap = "round";
  const dip = (x) => (x < 620 ? (bend * x) / 620 : bend - (bend * 1.6 * (x - 620)) / 880); // the paper bends
  g.strokeStyle = ruled; g.lineWidth = 2; for (let y = 60; y < c.height; y += STEP) { g.beginPath(); for (let x = 0; x <= W; x += 10) g.lineTo(x, y + dip(x)); g.stroke(); }
  g.strokeStyle = "#e79a9a"; g.beginPath(); g.moveTo(130, 0); g.lineTo(130, c.height); g.stroke();
  g.font = "38px 'DejaVu Sans',Arial,sans-serif"; g.textAlign = "right"; g.direction = "rtl"; g.fillStyle = g.strokeStyle = pen;
  rows.forEach((row, i) => { const at = []; let x = W - 110, y = 60 + STEP * (i + 1) - 3;
    for (const [t, how = ""] of row) { const w = g.measureText(t).width, l = x - w, Y = y + dip(x - w / 2), cut = (dy, k = 4) => { g.lineWidth = k; g.beginPath(); for (let u = l - 3; u <= x + 3; u += 6) g.lineTo(u, Y + dy + Math.sin(u / 9) * 1.2); g.stroke(); };
      if (how === "blot") { g.beginPath(); g.ellipse(x - 16, Y - 14, 17, 15, 0, 0, 7); g.fill(); x -= 56; continue; }
      if (how === "pale") g.globalAlpha = 0.6; g.fillText(t, x, Y); g.globalAlpha = 1; if (how === "out") { cut(-10); cut(-15); } if (how === "line") cut(9, 3);
      if (how.startsWith("over:")) { cut(-9); cut(-14); g.save(); g.font = "24px 'DejaVu Sans',Arial,sans-serif"; g.fillText(how.slice(5), x, Y - 34); g.restore(); at.push([how.slice(5), l, x]); } else if (how !== "out") at.push([t, l, x]);
      x = l - (how === "gap" ? 260 : 24); }
    truth.push(at); });
  return { url: c.toDataURL("image/png"), truth, W }; }, { rows, pen, ruled, bend });
/** The words whose frame isn't on their own ink. */
const astray = (page, truth, W) => page.evaluate(async ({ truth, W }) => { const p = docPages(state.doc)[0], c = await pageCanvas(p), out = []; const lines = p.lines.filter((l) => l.words.length);
  truth.forEach((at, i) => at.filter(([t]) => !/^[-–]$/.test(t)).forEach(([t, l, r], k) => { const w = lines[i]?.words.filter((x) => !/^[-–]$/.test(x.t))[k], b = w && wordBox(c, lines[i], w.s); if (!b) return out.push(`${i + 1}:${t}?`); const a = (l / W) * 1000, z = (r / W) * 1000, o = Math.min(b.right, z) - Math.max(b.left, a); if (w.t !== t || o < 0.7 * (z - a) || b.right - b.left > (z - a) * 1.9 + 14) out.push(`${i + 1}:${t}`); }));
  return [...(lines.length === truth.length ? [] : [`${lines.length} lines`]), ...out]; }, { truth, W });
const rows = [
  [["ענין", "line"], ["הלואה", "line"], ["וריבית", "line"]],
  [["כתב"], ["הרב"], ["שאין"], ["ללמוד", "out"], ["לומר"], ["כאן"], ["דבר"], ["חדש"]],
  [["אמנם"], ["נראה"], ["-"], ["דלא"], ["קשה"], ["כלל,"], ["דהא"], ["המלוה", "out"], ["הלוה"], ["נתן"]],
  [["עכ\"ל.", "gap"], ["ולפי"], ["זה"], ["צריך"], ["לבאר"], ["את"], ["כל"], ["הסוגיא"]],
  [["", "blot"], ["ועוד"], ["יש"], ["לדון"], ["בזה"], ["הרבה"], ["מאד"], ["לענין"]],
  [["ואם"], ["תאמר"], ["למה"], ["נקט"], ["שטר", "over:ספר"], ["ולא"], ["אמר"], ["כן"]],
  [["לכן"], ["פירש"], ["דהכל", "out"], ["תלוי", "out"], ["בדעת"], ["הקונה"], ["לחוד,"], ["ודוק"]],
  [["ובזה"], ["יתיישב"], ["היטב", "pale"], ["לשון"], ["הברייתא"], ["דלעיל", "pale"], ["לפי"], ["ענין"]],
];
for (const [name, look] of [["dark pen", {}], ["blue pen", { pen: "#27348b" }], ["straight paper", { bend: 0 }], ["pencil on grey lines", { pen: "#3a3a44", ruled: "#8c8c94", bend: 8 }]]) {
  const { page, errors } = await open(); errs.push(errors); const { url, truth, W } = await paper(page, rows, look), said = truth.map((at) => at.map(([t]) => t).join(" "));
  // Claude reads the lone word at the right edge of the fourth line last
  const blank = await page.evaluate(async (url) => { const im = new Image(); im.src = url; await im.decode(); const c = toCanvas(im, 2600); let n = 0; for (const b of findLinesInWriting(c)) { if (penInk(c, b)) break; n++; } return n; }, url); // (a printed line taken for writing)
  await answers(page, [...Array(blank).fill(["R", "-"]), ...said.map((t, i) => ["R", i === 3 ? t.split(" ").slice(1).concat(t.split(" ")[0]).join(" ") : t])]); await upload(page, Buffer.from(url.split(",")[1], "base64")); await settled(page);
  const off = await astray(page, truth, W); check(!off.length, `${name}: every word is framed where it stands`, off.join(" "));
  check((await texts(page)).filter(Boolean)[3] === said[3], `${name}: a word alone at the right edge comes first`, (await texts(page))[3]);
  await page.close();
}
{ // a page read before with that word last: its text stays, and the frames are right all the same
  const { page, errors } = await open(); errs.push(errors); const { url, truth, W } = await paper(page, rows), said = truth.map((at) => at.map(([t]) => t).join(" ")); await answers(page, said.map((t) => ["R", t])); await upload(page, Buffer.from(url.split(",")[1], "base64")); await settled(page);
  const got = await page.evaluate(async ({ at, W }) => { const p = docPages(state.doc)[0], l = p.lines.filter((l) => l.words.length)[3], c = await pageCanvas(p); l.words.push(l.words.shift()); l.ai = l.words.map((w) => w.t); l.words.forEach((w, s) => { w.s = s; }); return l.words.map((w) => { const b = wordBox(c, l, w.s), [, a, z] = at.find(([t]) => t === w.t); return Math.min(b.right, (z / W) * 1000) - Math.max(b.left, (a / W) * 1000) > 0.7 * ((z - a) / W) * 1000; }); }, { at: truth[3], W });
  check(got.every(Boolean), "an older reading is framed right too", got.join()); await page.close();
}
{ // what Claude is told
  const { page, errors } = await open(); errs.push(errors); const p = await page.evaluate(() => ["he", "mix"].map((lang) => linesPrompt({ lang, items: [{ n: 1 }], sheets: 1, overview: true })));
  check(p.every((t) => t.includes("Never guess.") && t.includes("the strokes win") && !/take the one that is a real word/.test(t)), "never guesses from the sense"); check(p.every((t) => /alone/.test(t)), "a word alone at the right edge comes first"); await page.close();
}
await done("ink", errs.flat());
