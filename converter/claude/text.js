// Words, directions and answers: everything about the text that needs no page and no picture.
//
// A line is {dir: "R"|"L", words: [...]}. Words are kept in READING order (a Hebrew phrase in an
// English line: its first word first). Where they stand on the page follows from that: Hebrew words
// next to each other run right to left, English ones left to right, the runs in the line's own way.
"use strict";

const hasHebrew = (t) => /[\u05d0-\u05ea]/.test(t);
const hasLatin = (t) => /[A-Za-z\u00c0-\u024f]/.test(t);
const LRM = "\u200e", RLM = "\u200f";
const INVISIBLE = /[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;
const onlyMarks = (t) => !/[\p{L}\p{N}]/u.test(t);

/** Each word's way, "R" or "L": by its letters; a number goes with the letters before it; marks
 *  alone go with both neighbours when they agree, else with the line. */
function wordWays(words, dir) {
  let last = dir;
  const c = words.map((t) => {
    if (hasHebrew(t)) return (last = "R");
    if (hasLatin(t)) return (last = "L");
    return onlyMarks(t) ? "N" : last;
  });
  return c.map((w, i) => {
    if (w !== "N") return w;
    let a = dir, b = dir;
    for (let j = i - 1; j >= 0; j--) if (c[j] !== "N") { a = c[j]; break; }
    for (let j = i + 1; j < c.length; j++) if (c[j] !== "N") { b = c[j]; break; }
    return a === b ? a : dir;
  });
}
/** The line's stretches of one way: [{way, from, to}] (to is not included). */
function wayRuns(words, dir) {
  const ways = wordWays(words, dir), out = [];
  ways.forEach((way, i) => { const r = out.at(-1); if (r && r.way === way) r.to = i + 1; else out.push({ way, from: i, to: i + 1 }); });
  return out;
}
/** Marks on the line's own side of a phrase in the other language ("ברכות" then ":" to its right in
 *  an English line) are a word of their own, but stand right up against it. */
function isGlued(words, ways, i) { return i > 0 && onlyMarks(words[i]) && ways[i] !== ways[i - 1] && !/^[(\[–—\-־&=+]/.test(words[i]); }
/** The words' numbers as they stand on the page, from right to left (the order of the word pictures). */
function placeOrder(words, dir) {
  const runs = wayRuns(words, dir), out = [];
  for (const r of dir === "R" ? runs : runs.reverse()) {
    const idx = []; for (let i = r.from; i < r.to; i++) idx.push(i);
    out.push(...(r.way === "R" ? idx : idx.reverse()));
  }
  return out;
}
/** A line as plain text that every program shows in the right order: invisible direction marks go
 *  around a phrase in the other language when it starts or ends with a mark. */
function lineString(words, dir) {
  const ways = wordWays(words, dir);
  let out = "";
  for (const r of wayRuns(words, dir)) {
    const part = words.slice(r.from, r.to).join(" ");
    const glued = isGlued(words, ways, r.from);
    if (r.from) out += glued ? (dir === "L" ? LRM : RLM) : " ";
    const m = r.way === dir ? "" : r.way === "R" ? RLM : LRM, edge = /[\p{L}\p{N}]/u;
    out += (m && !edge.test(part[0]) ? m : "") + part + (m && !edge.test(part.at(-1)) ? m : "");
  }
  return out;
}
/** The words of such a text again (a glued mark becomes a word of its own). */
function stringWords(text, dir) {
  const own = dir === "L" ? LRM : RLM;
  return String(text).split(own).join(" ").replace(INVISIBLE, "").split(/\s+/).filter(Boolean);
}
/** "R" or "L" for a text: the way of most of its letters. */
function mainWay(text) {
  const h = (text.match(/[\u05d0-\u05ea]/g) || []).length, l = (text.match(/[A-Za-z]/g) || []).length;
  return l > h ? "L" : "R";
}

// ---------- Claude's answer ----------
const OPEN = "\u27e6", CLOSE = "\u27e7"; // ⟦best|other|other⟧
/** A line's text from the answer as words: {t, s (its place in the reading), a: [other readings], u: 1 when unsure}. */
function answerWords(text) {
  text = text.replace(INVISIBLE, "").replace(/\[\[/g, OPEN).replace(/\]\]/g, CLOSE).replace(/[\u201c\u201d\u201e\u05f4]/g, '"').replace(/[\u2018\u2019\u05f3]/g, "'").trim();
  const out = [];
  // words are split at spaces, but not inside the brackets
  for (const part of text.match(new RegExp(`(?:${OPEN}[^${CLOSE}]*${CLOSE}|[^\\s${OPEN}])+|${OPEN}`, "g")) || []) {
    if (!part.includes(OPEN)) { const t = part.replaceAll(CLOSE, ""); if (t) out.push({ t }); continue; }
    const bits = part.split(new RegExp(`${OPEN}([^${CLOSE}]*)${CLOSE}`)); // plain, inside, plain, inside, ...
    const choices = bits.map((b, k) => (k % 2 ? b.split("|").map((x) => x.trim()).filter(Boolean) : [b.replaceAll(OPEN, "")]));
    const best = choices.map((c) => c[0] ?? "").join("").trim();
    const others = [];
    choices.forEach((c, k) => { if (k % 2) for (const o of c.slice(1)) others.push(choices.map((d, j) => (j === k ? o : d[0] ?? "")).join("").trim()); });
    const ws = best.split(/\s+/).filter(Boolean);
    ws.forEach((t) => out.push({ t, u: 1, ...(ws.length === 1 ? { a: uniq(others).filter((o) => o !== t).slice(0, 5) } : {}) }));
  }
  out.forEach((w, i) => { w.s = i; });
  return out;
}
const uniq = (a) => [...new Set(a)];
/** The answer's finished lines: [{n, dir, words, top, bottom}]; `after`: a line that stands after number n and wasn't cut out. `done` = the answer is complete (its last line counts too). */
function parseAnswer(text, done) {
  const rows = text.split("\n");
  if (!done) rows.pop();
  const out = [];
  for (const row of rows) {
    const m = row.replace(INVISIBLE, "").match(/^[\s*`>]*(#?)\s*(\d{1,3})(\+?)(?:\s*@\s*(\d{1,4})\s*[-–]\s*(\d{1,4}))?\s*[:.)]?\s*([RL])?(?:\s*[:|]\s*|\s+|$)(.*)$/);
    if (!m || (!m[1] && !m[6])) continue;
    const body = m[7].trim(), words = /^[-–—]?$/.test(body) ? [] : answerWords(body);
    if (m[3] && !words.length) continue;
    out.push({ n: +m[2], ...(m[3] ? { after: true } : {}), dir: m[6] || null, words, ...(m[4] ? { top: +m[4], bottom: +m[5] } : {}) });
  }
  return out;
}
/** The readings in an answer about one word, one on each row. */
function parseReadings(text) {
  return uniq(text.split("\n").map((r) => r.replace(INVISIBLE, "").replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").replace(/[`*⟦⟧]/g, "").replace(/[\u201c\u201d\u05f4]/g, '"').replace(/[\u2018\u2019\u05f3]/g, "'").trim())
    .filter((r) => r && r.length <= 40 && r.split(/\s+/).length <= 3));
}

// ---------- Corrections ----------
/** A word without the marks around it (an abbreviation's own ' and " stay): {pre, core, post}. */
function wordParts(t) {
  const m = String(t).match(/^([.,:;!?()\[\]\-–]*)(.*?)([.,:;!?()\[\]\-–]*)$/s);
  return m[2] ? { pre: m[1], core: m[2], post: m[3] } : { pre: "", core: String(t), post: "" };
}
/** What this writer corrected this same reading to before, most often first, with this word's own marks. */
function pastFixes(fixes, t) {
  const p = wordParts(t), list = fixes && Object.hasOwn(fixes, p.core) ? fixes[p.core] : [];
  return [...list].sort((a, b) => b.n - a.n || b.at - a.at).map((f) => p.pre + f.to + p.post);
}
/** Remember that `from` was really `to`. Returns the pair kept, or null when there's nothing to learn. */
function learnFix(fixes, from, to, now) {
  const a = wordParts(from), b = wordParts(to);
  if (!a.core || !b.core || a.core === b.core || /\s/.test(b.core) || onlyMarks(a.core) || onlyMarks(b.core)) return null;
  const list = Object.hasOwn(fixes, a.core) ? fixes[a.core] : (fixes[a.core] = []);
  const had = list.find((f) => f.to === b.core);
  if (had) { had.n++; had.at = now; } else list.push({ to: b.core, n: 1, at: now });
  // Changing it back takes the earlier correction away, so the two don't go round in circles.
  if (Object.hasOwn(fixes, b.core)) { fixes[b.core] = fixes[b.core].filter((f) => f.to !== a.core); if (!fixes[b.core].length) delete fixes[b.core]; }
  return { from: a.core, to: b.core };
}
/** The newest `max` corrections as [from, to]. */
function recentFixes(fixes, max) {
  return Object.entries(fixes || {}).flatMap(([from, l]) => l.map((f) => [from, f.to, f.at])).sort((a, b) => b[2] - a[2]).slice(0, max).map(([a, b]) => [a, b]);
}

// ---------- Editing ----------
/** A line typed over as a whole: words that didn't change keep what is known about them. */
function retype(words, text) {
  const now = text.replace(INVISIBLE, "").split(/\s+/).filter(Boolean), n = words.length, m = now.length;
  const L = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = words[i].t === now[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = [], pairs = []; let i = 0, j = 0;
  const flush = (oldW, newT) => { // a stretch that changed: one for one when the counts agree
    newT.forEach((t, k) => {
      const w = oldW[Math.min(oldW.length - 1, Math.floor((k * oldW.length) / newT.length))];
      out.push({ t, s: w?.s ?? out.at(-1)?.s ?? 0, ok: 1 });
      if (oldW.length === newT.length) pairs.push([w.t, t, w.s]);
    });
  };
  let oldW = [], newT = [];
  while (i < n || j < m) {
    if (i < n && j < m && words[i].t === now[j]) { flush(oldW, newT); oldW = []; newT = []; out.push(words[i]); i++; j++; }
    else if (j >= m || (i < n && L[i + 1][j] >= L[i][j + 1])) oldW.push(words[i++]);
    else newT.push(now[j++]);
  }
  flush(oldW, newT);
  return { words: out, pairs };
}

// ---------- The finished document ----------
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };
/**
 * A page's paragraphs [{text, dir}]: one for each written line, or (flow) its lines joined, a new
 * paragraph starting where the handwriting shows one: a bigger space above, a line that starts
 * further in, or the line before ending well short.
 */
function pageParagraphs(lines, flow) {
  const L = lines.filter((l) => l.words?.length);
  if (!flow) return L.map((l) => ({ text: lineString(l.words.map((w) => w.t), l.dir), dir: l.dir }));
  const boxed = L.filter((l) => l.box), pitch = median(boxed.slice(1).map((l, i) => l.box.top - boxed[i].box.top).filter((d) => d > 0));
  const edge = (a, q) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor((s.length - 1) * q)]; };
  const left = edge(boxed.map((l) => l.box.left), 0.2) ?? 0, right = edge(boxed.map((l) => l.box.right), 0.8) ?? 1000, width = right - left || 1;
  const out = []; let prev = null;
  for (const l of L) {
    let fresh = !prev || prev.dir !== l.dir;
    if (!fresh && prev.box && l.box && prev.box !== l.box) {
      const a = prev.box, b = l.box, start = l.dir === "R" ? right - b.right : b.left - left, short = l.dir === "R" ? a.left - left : right - a.right;
      fresh = (pitch && b.top - a.top > pitch * 1.8) || start > width * 0.06 || short > width * 0.25;
    }
    const words = l.words.map((w) => w.t), cur = out.at(-1);
    if (fresh) out.push({ words: [...words], dir: l.dir });
    else if (/.[-־]$/.test(cur.words.at(-1)) && !/^[-–]/.test(words[0])) { const x = cur.words.pop(); cur.words.push((x.endsWith("-") && hasLatin(x) ? x.slice(0, -1) : x) + words[0], ...words.slice(1)); } // a word broken at the line's end
    else cur.words.push(...words);
    prev = l;
  }
  return out.map((p) => ({ text: lineString(p.words, p.dir), dir: p.dir }));
}
/** A Word file of [{text, dir}] under a title. */
function wordFile(title, paras) {
  const x = (s) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const run = (t, way, bold) => `<w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/>${bold ? "<w:b/><w:bCs/>" : ""}<w:sz w:val="${bold ? 32 : 26}"/><w:szCs w:val="${bold ? 32 : 26}"/>${way === "R" ? "<w:rtl/>" : ""}</w:rPr><w:t xml:space="preserve">${x(t)}</w:t></w:r>`;
  const para = (text, dir, bold) => {
    const words = stringWords(text, dir), ways = wordWays(words, dir);
    const runs = wayRuns(words, dir).map((r) => (r.from && !isGlued(words, ways, r.from) ? run(" ", dir, bold) : "") + run(words.slice(r.from, r.to).join(" "), r.way, bold)).join("");
    return `<w:p><w:pPr>${dir === "R" ? "<w:bidi/>" : ""}<w:spacing w:after="120"/></w:pPr>${runs}</w:p>`;
  };
  const body = (title ? para(title, mainWay(title), true) : "") + paras.map((p) => para(p.text, p.dir, false)).join("");
  return zip([
    ["[Content_Types].xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'],
    ["_rels/.rels", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'],
    ["word/document.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr/></w:body></w:document>`],
  ]);
}
