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

/** A star (or ??) in a word is the person's own note that they couldn't read it: nothing is learned from such a word. */
const isStarred = (t) => /[*\uff0a\u2605\u2606\u2731]|\?\?/.test(t || "");

const BREAKS = /^[.,:;!?()\[\]{}"'\-–—]+$/;
/** Each word's way, "R" or "L": by its letters; a number goes with the letters before it; marks
 *  alone go with both neighbours when they agree, else with the line. In an English line a dash or
 *  a stop between two Hebrew phrases takes the writer back to English order (טפח - ע"ש: the first
 *  stands left of the second), except inside a Hebrew phrase in quotes or brackets. */
function wordWays(words, dir) {
  let last = dir, open = "";
  const c = words.map((t) => {
    if (hasHebrew(t)) return (last = "R");
    if (hasLatin(t)) return (last = "L");
    return onlyMarks(t) ? "N" : last;
  });
  const inside = words.map((t, i) => { // is a Hebrew phrase's quote or bracket still open after this word?
    if (c[i] === "L") { open = ""; return false; }
    if (c[i] === "R") { const m = t.match(/^[^\p{L}\p{N}]*/u)[0], e = t.match(/[^\p{L}\p{N}]*$/u)[0]; if (/["(\[]/.test(m)) open = m.match(/["(\[]/)[0]; if (open && e.includes({ '"': '"', "(": ")", "[": "]" }[open])) open = ""; }
    return !!open;
  });
  return c.map((w, i) => {
    if (w !== "N") return w;
    if (dir === "L" && BREAKS.test(words[i]) && !inside[i]) return "L";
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
function isGlued(words, ways, i) { return i > 0 && onlyMarks(words[i]) && ways[i] !== ways[i - 1] && !/^[(\[–—\-־&=+]/.test(words[i]) && !isOpener(words, ways, i); }
/** An opening bracket or quote on the line's own side of a phrase: the phrase stands right up against it. */
function isOpener(words, ways, i) { return /^["(\[{]+$/.test(words[i] || "") && i + 1 < words.length && ways[i + 1] !== ways[i] && !(i && ways[i - 1] !== ways[i] && !/[(\[{]/.test(words[i])); }
/** Is there a space before word i? */
const isSpaced = (words, ways, i) => i > 0 && !isGlued(words, ways, i) && !isOpener(words, ways, i - 1);

const DAF = /^(?:[א-ט]|ט[וז]|[יכלמנסעפצ][א-ט]?|ק(?:[א-ט]|ט[וז]|[יכלמנסעפצ][א-ט]?)?)$/;
const TRACTATE = /^[(\["]*[בדוהל]?(?:דף|ברכות|שבת|ע[י]?רובין|פסחים|שקלים|יומא|סוכה|ביצה|ר"ה|ראש|תענית|מגילה|מו"ק|מ"ק|חגיגה|יבמות|כתובות|נדרים|נזיר|סוטה|גיטין|קידושין|קדושין|ב"ק|ב"מ|ב"ב|קמא|מציעא|בתרא|סנהדרין|מכות|שבועות|ע"ז|הוריות|זבחים|מנחות|חולין|בכורות|ערכין|תמורה|כריתות|מעילה|נדה)$/;
/** ו. and ו: after דף or a tractate's name: the dots are part of the page number and stand left of it. */
function isDaf(core, before) { const c = core.replace(/["'(\[]/g, ""); return DAF.test(c) && (TRACTATE.test(before || "") || (c.length === 1 && !before)); }
/** Marks at the two ends of a phrase in the other language belong to the line around it, as the writer
 *  puts them: in "he is פטור. [so" the stop stands right of the word. They become words of their
 *  own there. (Quotes stay on the phrase: they look the same either way.) */
function splitMarks(words, dir) {
  const texts = words.map((w) => w.t), ways = wordWays(texts, dir), cut = new Map();
  for (const run of wayRuns(texts, dir)) {
    if (run.way === dir) continue;
    const a = run.from, b = run.to - 1, whole = texts.slice(a, b + 1).join(" "); if (onlyMarks(whole)) continue;
    if (dir === "R") { const next = ways.slice(run.to).find((w, k) => !onlyMarks(texts[run.to + k])); if (next === "L") continue; }
    let head = texts[a].match(/^["(\[{]*/)[0], tail = texts[b].match(/[.,:;!?)\]}"]*$/)[0], core = texts[b].slice(0, texts[b].length - tail.length);
    if (run.way === "R" && /^[.:]/.test(tail) && isDaf(core, b > a ? texts[b - 1] : "")) { core += tail[0]; tail = tail.slice(1); }
    if (run.way === "L" && /^\.(?!\.)/.test(tail) && /^(?:[A-Za-z]|bec|etc|vs|mr|mrs|dr|e\.g|i\.e)$/i.test(core.replace(/^["(\[]+/, ""))) tail = tail.slice(1);
    const mid = whole.slice(head.length, whole.length - tail.length), quoted = head.includes('"') && tail.includes('"') && !mid.replace(/(\p{L})"(?=\p{L})/gu, "$1").includes('"');
    // What must stay on the words: a lone quote, and a bracket whose other half stands inside.
    const n = (s, c) => s.split(c).length - 1, inner = (o, c) => n(mid, o) - n(mid, c);
    if (!quoted) { head = head.split('"')[0]; tail = tail.slice(tail.lastIndexOf('"') + 1); }
    for (const [o, c] of [["(", ")"], ["[", "]"]]) { if (inner(o, c) > 0 && tail.includes(c)) tail = tail.slice(tail.indexOf(c) + 1); if (inner(o, c) < 0 && head.includes(o)) head = head.slice(0, head.indexOf(o)); }
    if (/^"*$/.test(head) && /^"*$/.test(tail)) continue;
    if (head) cut.set(a, { head });
    if (tail) cut.set(b, { ...(cut.get(b) || {}), tail });
  }
  if (!cut.size) return words;
  return words.flatMap((w, i) => {
    const { head = "", tail = "" } = cut.get(i) || {}; if (!head && !tail) return [w];
    const bare = (x) => { if (head && x.startsWith(head)) x = x.slice(head.length); if (tail && x.endsWith(tail)) x = x.slice(0, -tail.length); return x; }, t = bare(w.t);
    const own = { ...w, t, ...(w.a ? { a: uniq(w.a.map(bare)).filter((x) => x && x !== t) } : {}) }, mark = (m) => ({ t: m, s: w.s, ...(w.ok ? { ok: 1 } : {}) });
    return [...(head ? [mark(head)] : []), own, ...(tail ? [mark(tail)] : [])];
  });
}
/** Such marks back on their words (before a line's direction is changed). */
function joinMarks(words, dir) {
  const texts = words.map((w) => w.t), ways = wordWays(texts, dir), out = []; let lead = "";
  words.forEach((w, i) => {
    if (isOpener(texts, ways, i)) { lead += w.t; return; }
    if (isGlued(texts, ways, i) && out.length && !lead) { const p = out.at(-1); out[out.length - 1] = { ...p, t: p.t + w.t, ...(p.a ? { a: p.a.map((x) => x + w.t) } : {}) }; return; }
    out.push(lead ? { ...w, t: lead + w.t, ...(w.a ? { a: w.a.map((x) => lead + x) } : {}) } : w); lead = "";
  });
  return out;
}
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
    if (r.from) out += isSpaced(words, ways, r.from) ? " " : dir === "L" ? LRM : RLM;
    const alone = r.way === dir && onlyMarks(part) && r.from && r.to < words.length; // a dash between two phrases of the other language keeps the line's way
    const m = alone ? (dir === "L" ? LRM : RLM) : r.way === dir ? "" : r.way === "R" ? RLM : LRM, edge = /[\p{L}\p{N}]/u;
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
  const words = joinLoose(out); words.forEach((w, i) => { w.s = i; });
  return words;
}
/** Brackets, quotation marks and stops that stand loose between spaces, put against the word they belong to.
 *  A dot or dash before the first word stays by itself. */
function joinLoose(words) {
  const out = []; let open = false, before = ""; // open: inside a quotation; before: marks waiting for their word
  const add = (w, pre, post) => ({ ...w, t: pre + w.t + post, ...(w.a ? { a: w.a.map((x) => pre + x + post) } : {}) });
  for (const w of words) {
    const quote = w.t === '"', last = out.at(-1), onto = last && !onlyMarks(last.t);
    if (/^[(\[{]+$/.test(w.t) || (quote && !open)) { before += w.t; if (quote) open = true; continue; }
    if (!before && onto && (/^[)\]}.,:;!?]+$/.test(w.t) || quote)) { out[out.length - 1] = add(last, "", w.t); if (quote) open = false; continue; }
    if (/^[(\[{]*"/.test(w.t) && /[^"]/.test(w.t)) open = true;
    if (/"[)\]}.,:;!?]*$/.test(w.t) && w.t !== '"') open = false;
    out.push(before ? add(w, before, "") : w); before = "";
  }
  if (/^"+$/.test(before) && out.length && !onlyMarks(out.at(-1).t)) out[out.length - 1] = add(out.at(-1), "", before); // the end of a quotation that began on another line
  else if (before) out.push({ t: before });
  return out;
}
const uniq = (a) => [...new Set(a)];
/** The answer's finished lines: [{n, dir, words, top, bottom}]; `after`: a line that stands after number n and wasn't cut out. `done` = the answer is complete (its last line counts too). */
function parseAnswer(text, done) {
  const rows = text.split("\n");
  if (!done) rows.pop();
  const out = [];
  for (const row of rows) {
    const m = row.replace(INVISIBLE, "").match(/^[\s*`>]*(#?)\s*(\d{1,3})(\+?)(?:\s*@\s*(\d{1,4})\s*[-–]\s*(\d{1,4}))?(?:\s*[:.)|]?\s*([RL])(?:[:|]\s*|\s+\|\s*|\s+|$)|[:.)|]?(?:\s+|$))(.*)$/); // a mark after a space is the writer's own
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

/** Other readings for the word `t`, fit to be offered: each with the word's own marks around it, no
 *  repeats. Nothing of a quite different length, unless they were read from the ink alone (free): then the
 *  reading before may be what has the wrong length. */
function tidyChoices(t, list, free = false) {
  const own = wordParts(t), seen = new Set([own.core]), size = [...own.core].length, out = [];
  if (onlyMarks(own.core)) return out;
  for (const x of list) {
    const c = wordParts(x.replace(/\s+/g, " ").trim()).core;
    if (!c || onlyMarks(c) || seen.has(c) || c.split(" ").length > 2 || (!free && Math.abs([...c].length - size) > Math.max(2, Math.ceil(size / 2)))) continue;
    seen.add(c); out.push(own.pre + c + own.post);
  }
  return out;
}
/** The finished rows of an answer with choices for many words: [{n: its number, sure: no doubt about the first, list}]. */
function parseChoices(text, done) {
  const rows = text.split("\n"), out = []; if (!done) rows.pop();
  for (const row of rows) {
    const m = row.replace(INVISIBLE, "").match(/^[\s*`>#]*(\d{1,3})\s*(!?)\s*[:.)]?\s+(.*)$/); if (!m) continue;
    const list = m[3].replace(/[`*⟦⟧]/g, "").replace(/[\u201c\u201d\u201e\u05f4]/g, '"').replace(/[\u2018\u2019\u05f3]/g, "'").split("|").map((x) => x.trim()).filter((x) => x && !onlyMarks(x));
    out.push({ n: +m[1], sure: !!m[2] && list.length > 0, list }); // no list: nothing there that can be a word
  }
  return out;
}

// ---------- Corrections ----------
/** A word without the marks around it (an abbreviation's own ' and " stay): {pre, core, post}. */
function wordParts(t) {
  const m = String(t).match(/^([.,:;!?()\[\]{}\-–—"•·●▪◦…=+]*)(.*?)([.,:;!?()\[\]{}\-–—"•·●▪◦…=+]*)$/s);
  return m[2] ? { pre: m[1], core: m[2], post: m[3] } : { pre: "", core: String(t), post: "" };
}
/** What was typed over the word `was`, whose own marks were still standing around it: a mark typed again
 *  isn't doubled, and another one typed in its place takes it. */
function keepMarks(was, text) {
  const o = wordParts(was), t = text.trim(); if (!(o.pre + o.post) || wordParts(t).core === o.core || t.length <= o.pre.length + o.post.length || !t.startsWith(o.pre) || !t.endsWith(o.post)) return text;
  const n = wordParts(t.slice(o.pre.length, t.length - o.post.length)), one = (mine, own) => (!mine || own.includes(mine) ? own : mine);
  return onlyMarks(n.core) ? text : one(n.pre, o.pre) + n.core + one(n.post, o.post);
}
/** What this writer corrected this same reading to before, most often first, with this word's own marks. */
function pastFixes(fixes, t) {
  const p = wordParts(t), list = fixes && Object.hasOwn(fixes, p.core) ? fixes[p.core] : [];
  return list.filter((f) => !isStarred(p.core + f.to)).sort((a, b) => b.n - a.n || b.at - a.at).map((f) => p.pre + f.to + p.post);
}
/** Remember that `from` was really `to`. Returns the pair kept, or null when there's nothing to learn. */
function learnFix(fixes, from, to, now) {
  if (isStarred(from) || isStarred(to)) return null;
  const a = wordParts(from), b = wordParts(to);
  if (!a.core || !b.core || a.core === b.core || /\s/.test(b.core) || onlyMarks(a.core) || onlyMarks(b.core)) return null;
  const list = Object.hasOwn(fixes, a.core) ? fixes[a.core] : (fixes[a.core] = []);
  const had = list.find((f) => f.to === b.core);
  if (had) { had.n++; had.at = now; } else list.push({ to: b.core, n: 1, at: now });
  // Changing it back takes the earlier correction away, so the two don't go round in circles.
  if (Object.hasOwn(fixes, b.core)) { fixes[b.core] = fixes[b.core].filter((f) => f.to !== a.core); if (!fixes[b.core].length) delete fixes[b.core]; }
  return { from: a.core, to: b.core };
}
/** The newest `max` corrections as [from, to]; often: those made more than once come first. */
function recentFixes(fixes, max, often = false) {
  return Object.entries(fixes || {}).flatMap(([from, l]) => l.filter((f) => !isStarred(from + f.to)).map((f) => [from, f.to, f.at, often && f.n > 1 ? f.n : 0])).sort((a, b) => b[3] - a[3] || b[2] - a[2]).slice(0, max).map(([a, b]) => [a, b]);
}

/** Which letters were mistaken for which in this hand, from all its corrections, most often first:
 *  [[what was read, what it was, times]] ("" where a letter was missed, or read where there is none). */
function confusions(fixes, max = 14) {
  const count = new Map();
  for (const [from, list] of Object.entries(fixes || {})) for (const f of list) {
    if (isStarred(from + f.to)) continue;
    const a = [...from], b = [...f.to], D = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i && j ? 0 : i + j)));
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) D[i][j] = Math.min(D[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1), D[i - 1][j] + 1, D[i][j - 1] + 1);
    if (D[a.length][b.length] > Math.max(1, Math.max(a.length, b.length) / 2)) continue; // another word altogether
    for (let i = a.length, j = b.length; i || j; ) {
      let x = "", y = "";
      if (i && j && D[i][j] === D[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)) { x = a[--i]; y = b[--j]; } else if (i && D[i][j] === D[i - 1][j] + 1) x = a[--i]; else y = b[--j];
      if (x !== y) count.set(x + "\t" + y, (count.get(x + "\t" + y) || 0) + f.n);
    }
  }
  return [...count].sort((p, q) => q[1] - p[1]).slice(0, max).map(([k, n]) => [...k.split("\t"), n]);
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
/** The paragraph that holds a line's text, standing by itself in it; of several, the one nearest to
 *  where the line belongs (`where`: 0 the document's start, 1 its end). Returns its number, or -1. */
function findPara(paras, text, where) {
  const letter = /[\p{L}\p{N}]/u, whole = (p) => { for (let k = p.indexOf(text); k >= 0; k = p.indexOf(text, k + 1)) if (!(letter.test(p[k - 1] || "") && letter.test(text[0])) && !(letter.test(p[k + text.length] || "") && letter.test(text.at(-1)))) return true; return false; };
  if (!text) return -1;
  const far = (i) => Math.abs(i - where * Math.max(0, paras.length - 1)), pick = (ok) => paras.reduce((a, p, i) => (ok(p.text) && (a < 0 || far(i) < far(a)) ? i : a), -1);
  const same = pick((t) => t === text); return same >= 0 ? same : pick(whole);
}
/** A dot drawn before a line's first word: a new point begins there. */
const isBullet = (t) => /^[•·●▪◦■]$/.test(t);
/**
 * The paragraphs [{text, dir}] of pages of lines: one for each written line, or (flow) the lines joined, a
 * new paragraph starting where the handwriting shows one: a bigger space above, a line that starts further
 * in or with a dot before it, the line before ending well short, or a wide gap left inside a line. A paragraph may go on over the page.
 */
function paragraphs(pages, flow) {
  const whole = pages; pages = pages.map((lines) => lines.filter((l) => l.words?.length));
  if (!flow) return pages.flat().map((l) => ({ text: lineString(l.words.map((w) => w.t), l.dir), dir: l.dir }));
  const edge = (a, q) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor((s.length - 1) * q)]; }, ends = (l) => (l.m ? { left: l.m.l, right: l.m.r } : l.box); // where the writing begins and ends; not looked at yet: the line's box
  const out = []; let prev = null, short = 0; // short: how much of its width the line before left empty
  for (const [p, L] of pages.entries()) {
    const boxed = L.filter((l) => l.box), pitch = median(boxed.slice(1).map((l, i) => l.box.top - boxed[i].box.top).filter((d) => d > 0));
    const left = edge(boxed.map((l) => ends(l).left), 0.2) ?? 0, right = edge(boxed.map((l) => ends(l).right), 0.8) ?? 1000, width = right - left || 1;
    // The clear space above a line; a crossed-out line in between, which has no words, is not space.
    const above = (l, before) => { const at = whole[p], tops = at.slice(at.indexOf(before), at.indexOf(l) + 1).filter((x) => x === l || x === before || (x.box && x.box.right - x.box.left > width * 0.3)).map((x) => x.box.top).sort((a, b) => a - b); return Math.max(0, ...tops.slice(1).map((t, k) => t - tops[k])); };
    L.forEach((l, i) => {
      let fresh = !prev || prev.dir !== l.dir || isBullet(l.words[0].t) || (!i && !(prev.box && l.box));
      if (!fresh && prev.box && l.box && prev.box !== l.box) {
        const start = l.dir === "R" ? right - ends(l).right : ends(l).left - left;
        fresh = (i && pitch && above(l, prev) > pitch * 1.8) || start > width * 0.06 || short > 0.25;
      }
      const parts = [[]], seen = new Set(l.m?.b); // cut where a wide gap was left
      for (const w of l.words) { if (seen.delete(w.s) && parts.at(-1).length) parts.push([]); parts.at(-1).push(w.t); }
      parts.forEach((words, k) => {
        const cur = out.at(-1);
        if (fresh || k) out.push({ words: [...words], dir: l.dir });
        else if (/.[-־]$/.test(cur.words.at(-1)) && !/^[-–]/.test(words[0])) { const x = cur.words.pop(); cur.words.push((x.endsWith("-") && hasLatin(x) ? x.slice(0, -1) : x) + words[0], ...words.slice(1)); } // a word broken at the line's end
        else cur.words.push(...words);
      });
      prev = l; short = l.box ? (l.dir === "R" ? ends(l).left - left : right - ends(l).right) / width : 0;
    });
  }
  return out.map((p) => ({ text: lineString(p.words, p.dir), dir: p.dir }));
}
