// Editing the notes with Claude: the person's own words stay, and only what needs mending is changed.
// Claude never hands back a new text. It lists single changes, each is found again in the person's words and
// checked here (see `guard`), and what isn't on that list can't differ from what was written.
//
// A change: {p: paragraph, a, b: its words from a up to b, to: what stands there instead ("" for nothing),
//   kind: "fix" | "add" | "mark" (stops and commas only) | "ask", why, new: [which of its words were added],
//   page: "new" (the handwriting already says it: it was typed wrong) | "old" | "?", say: 1 yes, 0 no, own: 1 typed by the person}
"use strict";

const EDIT_CHARS = 1700; // about this much text goes in one request
const plainWord = (t) => t.replace(INVISIBLE, "").replace(/[\u201c\u201d\u201e\u05f4]/g, '"').replace(/[\u2018\u2019\u05f3]/g, "'");
const textWords = (text) => String(text).split(/\s+/).filter((t) => t.replace(INVISIBLE, ""));
const bareWord = (t) => plainWord(t).replace(/[^\p{L}\p{N}*]/gu, "").toLowerCase();
const isMark = (t) => !bareWord(t);

// ---------- What must not be touched ----------
/** Which words stand inside a quotation: after וז"ל up to עכ"ל, or between quotation marks. Its words are somebody else's. */
function quotedWords(words) {
  const w = words.map(plainWord), out = w.map(() => false), core = w.map((t) => wordParts(t).core);
  const begins = (t) => /^[ודבכש]?(?:ז"ל|זה לשונו|זל"ה)$/.test(t) || /^וז"ל$/.test(t), ends = (t) => /^(?:עכ"ל|עכל"ה|עכ"ד|עכל"ק|ע"כ)$/.test(t);
  for (let i = 0; i < w.length; i++) if (begins(core[i])) {
    if (core[i] === 'ז"ל' && !/[:"]$/.test(w[i])) continue; // after a name: of blessed memory
    let e = i + 1; while (e < w.length && !ends(core[e])) e++;
    for (let k = i + 1; k < e; k++) out[k] = true; i = e;
  }
  let open = -1;
  w.forEach((t, i) => {
    const head = /^[(\[]*"/.test(t) && /[^"]/.test(t), tail = /"[)\]}.,:;!?]*$/.test(t) && t !== '"' && !/^[(\[]*"[)\].,:;!?]*$/.test(t);
    if (open < 0 && head) open = i;
    if (open >= 0 && tail) { if (i - open < 60) for (let k = open; k <= i; k++) out[k] = true; open = -1; }
  });
  return out;
}
const PLACE = /^(?:[ובכלדשמה]{0,2})(?:דף|עמוד|סימן|סעיף|ס"ק|פרק|משנה|הלכה|אות|שער|מצוה|פסוק|פרשת|ספר|מסכת|page|chapter|verse|siman|daf|perek|sefer|volume)$/i;
/** Does an added word say where something is written, or shorten a name? Then it is a source, and nobody but the writer can give one. */
const isSource = (t) => { const c = wordParts(plainWord(t)).core; return /\p{L}["']\p{L}|\p{L}'$/u.test(c) && !/^[A-Za-z]+'[a-z]{1,2}$/.test(c) || /\d/.test(c) || PLACE.test(c); };
const NOT = /^(?:[ושדהכבמ]{0,3}(?:לא|אין|אינו|אינה|אינם|אינן|איני|ליכא|בלא|בלי|לאו|ליתא)|not|no|never|without|nor|cannot|\w+n't)$/i;
const TURNED = [["איכא", "ליכא"], ["אסור", "מותר"], ["איסור", "היתר"], ["חייב", "פטור"], ["כשר", "פסול"], ["טמא", "טהור"], ["יש", "אין"], ["דאורייתא", "דרבנן"], ["חמור", "קל"], ["לכתחילה", "בדיעבד"]];
const stem = (t) => bareWord(t).replace(/^[ושדהכבמל]{1,2}(?=[\u05d0-\u05ea]{3})/, "");
const SMALL = new Set("אבל אלא אינו אינה אינם אינן כיון משום היינו דהוי והוי הוי אפילו אפשר כאשר מפני כדי לפי שהוא שהיא שהם דהוא דהיא והוא והיא אותו אותה אותם שאינו שאינה דאינו דאינה וכיון ולכן לכן מהו איכא דאיכא ליכא דליכא נמי הרי שיש דיש that this with from have been does were they them their there then than when what which into only also because".split(" "));
const starsOf = (words) => words.flatMap((t) => t.match(/\*+/g) || []).join(" ");
/** Would the change turn the meaning around? */
function turns(was, now) {
  const n = (l) => l.filter((t) => NOT.test(bareWord(t))).length; if (n(was) % 2 !== n(now) % 2) return true;
  const has = (l, x) => l.some((t) => bareWord(t) === x || stem(t) === x || bareWord(t).replace(/^[ושדהכבמל]/, "") === x);
  return TURNED.some(([a, b]) => (has(was, a) && has(now, b) && !has(was, b)) || (has(was, b) && has(now, a) && !has(was, a)));
}

// ---------- Claude's list of changes ----------
/** The rows of an answer: [{p, at, from, to, kind, why}] (p and at from 1). `done`: the answer is complete. */
function parseEdits(text, done) {
  const rows = text.split("\n"), out = []; if (!done) rows.pop();
  for (const row of rows) {
    const c = row.replace(INVISIBLE, "").replace(/^[\s*`>-]+/, "").split("|").map((x) => x.trim()), m = c[0]?.match(/^#?(\d+)[.:]?$/); if (!m || c.length < 5 || !/^@?\d+$/.test(c[1])) continue;
    const kind = c[4].toLowerCase().match(/fix|add|page|ask/)?.[0]; if (!kind || !c[2]) continue;
    const none = (x) => (/^[-–—]$|^\((?:nothing|none)\)$/i.test(x) ? "" : plainWord(x));
    out.push({ p: +m[1], at: +c[1].replace("@", ""), from: plainWord(c[2]), to: kind === "ask" && !c[3] ? null : none(c[3]), kind, why: c.slice(5).join(" ").trim().slice(0, 300) });
  }
  return out;
}
/** Where a change's words stand in the paragraph: the place nearest to the one Claude gave, or -1. */
function findWords(words, from, at) {
  const f = textWords(from), same = [(t) => plainWord(t), (t) => bareWord(t) || plainWord(t)];
  for (const key of same) {
    let best = -1; const w = words.map(key), g = f.map(key);
    for (let i = 0; i + g.length <= w.length; i++) if (g.every((t, k) => t === w[i + k]) && (best < 0 || Math.abs(i - at) < Math.abs(best - at))) best = i;
    if (best >= 0) return best;
  }
  return -1;
}
/** Old and new words side by side: [[i or -1, j or -1]], words of the same letters together. */
function matchWords(was, now) {
  const n = was.length, m = now.length, near = (a, b) => (plainWord(a) === plainWord(b) ? 2 : bareWord(a) && bareWord(a) === bareWord(b) ? 1.8 : isMark(a) || isMark(b) ? 0 : kin(a, b));
  const D = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) { const s = near(was[i], now[j]); D[i][j] = Math.max(D[i + 1][j], D[i][j + 1], s > 0 ? D[i + 1][j + 1] + s : 0); }
  const out = []; let i = 0, j = 0;
  while (i < n && j < m) { const s = near(was[i], now[j]); if (s > 0 && D[i][j] === D[i + 1][j + 1] + s) out.push([i++, j++]); else if (D[i][j] === D[i + 1][j]) out.push([i++, -1]); else out.push([-1, j++]); }
  while (i < n) out.push([i++, -1]); while (j < m) out.push([-1, j++]);
  return out;
}
/** Is one word the other in another form (הק' and הקשה, ביאור and ביאר)? 0: no, up to 1. */
function kin(a, b) {
  const x = bareWord(a), y = bareWord(b); if (!x || !y) return 0; const s = sameLetters(x, y), heads = (t) => [t, ...(/^[ושדהכבמל]/.test(t) ? [t.slice(1)] : [])];
  if (/'$/.test(wordParts(plainWord(a)).core) && heads(x).some((p) => [...p].length > 1 && heads(y).some((q) => q.startsWith(p)))) return 0.9; // written short
  return s >= (Math.min([...x].length, [...y].length) < 4 ? 0.66 : 0.5) ? s : 0;
}
/**
 * One row of Claude's list as changes that can be shown: cut to the words that really differ, each checked.
 * What would put in more than small words, a source, or another meaning, and any word of a quotation, is not
 * changed: it becomes a question.
 */
function guard(paras, row) {
  const p = row.p - 1, words = paras[p]; if (!words) return [];
  const at = findWords(words, row.from, row.at - 1), len = textWords(row.from).length; if (at < 0) return [];
  const ask = (a, b, why, to = null) => ({ p, a, b, to, kind: "ask", why });
  if (row.kind === "ask" || row.to === null) return [ask(at, at + len, row.why || "What did you mean here?", null)];
  const was = words.slice(at, at + len), now = textWords(row.to), pairs = matchWords(was, now), quoted = quotedWords(words), out = [];
  for (let k = 0; k < pairs.length; ) { // each stretch that differs is a change of its own
    if (pairs[k][0] >= 0 && pairs[k][1] >= 0 && plainWord(was[pairs[k][0]]) === plainWord(now[pairs[k][1]])) { k++; continue; }
    let e = k; while (e < pairs.length && !(pairs[e][0] >= 0 && pairs[e][1] >= 0 && plainWord(was[pairs[e][0]]) === plainWord(now[pairs[e][1]]))) e++;
    const part = pairs.slice(k, e), old = part.filter((x) => x[0] >= 0).map((x) => x[0]), put = part.filter((x) => x[1] >= 0).map((x) => x[1]);
    const before = pairs.slice(0, k).filter((x) => x[0] >= 0).length, a = at + (old[0] ?? before), b = old.length ? at + old.at(-1) + 1 : a, o = words.slice(a, b), t = put.map((j) => now[j]), to = t.join(" ");
    k = e;
    const lone = part.filter((x) => x[0] < 0 && !isMark(now[x[1]])).length, gone = part.filter((x) => x[1] < 0 && !isMark(was[x[0]])).length, swaps = Math.min(lone, gone); // swaps: another word in a word's place
    const added = part.filter((x) => x[0] < 0 && !isMark(now[x[1]])).map((x) => put.indexOf(x[1])).slice(lone > gone ? 0 : lone), more = lone - swaps;
    const why = row.why, bare = (l) => l.map(bareWord).filter(Boolean).join(" "), near = (i) => quoted[i] === true;
    if (starsOf(o) !== starsOf(t)) continue; // stars stay
    if (o.length ? o.some((_, i) => near(a + i)) : near(a) && near(a - 1)) { // somebody else's words
      if (bare(o) !== bare(t)) out.push(ask(a, b, "This is inside a quotation, so it stays as you have it. Is it written so in the sefer?", to)); continue;
    }
    if (bare(o) === bare(t)) { if (!/["']/.test(plainWord(o.join("")) + to) || plainWord(o.join(" ")).replace(/[^"'\p{L}\p{N} ]/gu, "") === to.replace(/[^"'\p{L}\p{N} ]/gu, "")) { out.push({ p, a, b, to, kind: "mark", why }); continue; } out.push({ p, a, b, to, kind: "fix", why }); continue; }
    const short = part.filter((x) => x[1] >= 0 && x[0] < 0).map((x) => now[x[1]]), source = short.some(isSource) && !(swaps && !more && o.some((x) => /["']/.test(plainWord(x))));
    if (source) { out.push(ask(a, b, "Something may be missing here, but only you know the source. What is it?")); continue; }
    if (more > 3 || put.length > old.length + 3) { out.push(ask(a, b, "This sentence seems to need more words. What did you want to say?")); continue; }
    if (gone - swaps > 2) { out.push(ask(a, b, "Are these words needed?")); continue; }
    if (swaps > 2) { out.push(ask(a, b, "This isn't clear. What did you want to say?")); continue; }
    if (turns(o, t)) { out.push(ask(a, b, "This would turn the meaning around, so it isn't changed. Which did you mean?", to)); continue; }
    const other = short.find((x) => [...bareWord(x)].length > 3 && !SMALL.has(bareWord(x)));
    if (swaps && other && row.kind !== "page") { out.push(ask(a, b, "This puts another word in place of yours. Is it what you meant?", to)); continue; }
    if (row.kind === "page") { out.push({ ...ask(a, b, why || "This word doesn't fit here. Which is it?", to), look: 1 }); continue; }
    out.push({ p, a, b, to, kind: more > 0 ? "add" : "fix", why, ...(more > 0 ? { new: added } : {}) });
  }
  return out;
}
/** Changes that stand beside others already there: a place is changed once. Marks give way to words. */
function putIn(list, fresh) {
  for (const c of fresh) {
    const hits = list.filter((x) => x.p === c.p && (x.a === x.b || c.a === c.b ? x.a <= c.b && c.a <= x.b && (x.a === c.a || x.b > c.a && c.b > x.a) : x.a < c.b && c.a < x.b));
    if (hits.length && !(c.kind !== "mark" && hits.every((x) => x.kind === "mark" && x.say === undefined))) continue;
    for (const h of hits) list.splice(list.indexOf(h), 1);
    list.push(c);
  }
  return list.sort((x, y) => x.p - y.p || x.a - y.a || x.b - y.b);
}
/** The changes with their numbers; stops and commas have none. */
const numberEdits = (list) => { let n = 0; for (const c of list) if (c.kind === "mark") delete c.n; else c.n = ++n; return list; };
const isIn = (c) => (c.to !== null && c.to !== undefined && (c.kind === "ask" ? c.say === 1 : c.say !== 0));

/** A paragraph in pieces, for showing: [{t: words, c: its change or none}] with the person's words (own) or the edited ones. */
function editPieces(words, list, own) {
  const out = []; let at = 0; const plain = (e) => { if (e > at) out.push({ t: words.slice(at, e).join(" ") }); at = e; };
  for (const c of list) { plain(c.a); const w = words.slice(c.a, c.b).join(" "); out.push({ t: own || !isIn(c) ? w : c.to, c, put: !own && isIn(c) }); at = c.b; }
  plain(words.length); return out;
}
/** Added words nobody has said yes to yet stand in [brackets]. */
function bracketed(c) { const t = c.to.split(" "); if (!c.new?.length || c.say === 1) return c.to; return t.map((x, i) => { if (!c.new.includes(i)) return x; const p = wordParts(x); return `${p.pre}${c.new.includes(i - 1) ? "" : "["}${p.core}${c.new.includes(i + 1) ? "" : "]"}${p.post}`; }).join(" "); }
/** The edited paragraphs: [{text, dir}]. */
function editedParas(from, list) {
  return from.map((q, p) => {
    const mine = list.filter((c) => c.p === p && isIn(c)); if (!mine.length) return { ...q };
    const text = editPieces(textWords(q.text), mine).map((x) => (x.c ? bracketed(x.c) : x.t)).filter(Boolean).join(" ").replace(/ +([,.:;?!])(?=\s|$)/g, "$1");
    return { ...q, text: hasLatin(text) && hasHebrew(text) ? lineString(splitMarks(stringWords(text, q.dir).map((t) => ({ t })), q.dir).map((w) => w.t), q.dir) : text };
  }).filter((q) => q.text.trim());
}

// ---------- Asking Claude ----------
const EDIT_RULES = (lang) => `You are mending somebody's own Torah notes so that they read like a printed sefer. ${lang === "mix" ? "They are in English with Hebrew and Torah words in it." : "They are in the Hebrew and Aramaic of the yeshivos."} Every thought and every word that can stay is the writer's. You only mend.

What you may change
- fix: a word that is no word, spelling, grammar, a wrong form (one and many, he and she, a missing or wrong ${lang === "mix" ? "ending or prefix" : "ב כ ל מ ד ה ו ש in front"}), a spare word (${lang === "mix" ? "“the the”" : "הוי מותר for מותר"}), an abbreviation written wrongly (קלב' for קל"ב), one spelling for the same word all through.
- add: a small word the sentence can't be read without, at most three in one place. Only a word that anyone reading the sentence would put there.
- page: a word that is a real word but can't be right here, and another that looks nearly the same in handwriting plainly is (היבן for היכן). It will be compared with the handwriting.
- Stops and commas, where the sentence needs them. Give these as fix.

What you must never do
- Never add a thought, reason, question, answer, proof, ending or title. Never add a source: no name, sefer, daf, siman or number that isn't there. If one is missing or looks wrong, ask.
- Never change what is said, how sure the writer is, or the order. Never leave a sentence out, join two thoughts or shorten.
- Never put a nicer word for a good one. Keep the writer's own style${lang === "mix" ? ": a yeshivish English stays yeshivish, in its own spelling of Torah words" : ": דאיכא, מיירי, כו\"ע and the like stay, and nothing becomes modern Hebrew"}. If a sentence is right, leave it.
- Never change words that are quoted: between וז"ל and עכ"ל, or in quotation marks. If one looks wrong, ask.
- Stars (****) are places the writer still has to fill in. Leave them, and don't ask about them.
- If you aren't sure what was meant, don't guess: ask. Ask also when a sentence can be read in two ways, or doesn't say whose or what is meant. Ask only what the writer has to decide, in one short plain English question.`;
/** The request to mend some paragraphs. todo: [{n, words}]; rest: the others, only to understand. */
function editPrompt({ lang, todo, rest }) {
  const numbered = (w) => w.map((t, i) => (i && i % 10 === 0 ? `⟦${i + 1}⟧ ` : "") + plainWord(t)).join(" ");
  return `${EDIT_RULES(lang)}
${rest ? `\nThe other paragraphs of these notes, only so that you understand:\n${rest}\n` : ""}
The paragraphs to go over. ⟦11⟧ stands before the eleventh word of a paragraph, and so on; it isn't part of the text.
${todo.map(({ n, words }) => `#${n} ${numbered(words)}`).join("\n")}

Go through each paragraph word by word, in order. Answer with one row for each change or question and nothing else:
paragraph | number of the first word | the words as they stand now | the words as they should be | fix, add, page or ask | why, in a few plain English words
- Copy the words as they stand exactly, with their marks. Take only the words that change; for an added word also the word before and after it.
- The same mistake again is a row again. Give the same kind of mistake the same words under why each time.
- For ask, leave the fourth place empty and write the question last.
For example:
${lang === "mix" ? `2 | 14 | he say that | he says that | fix | he says, not he say
2 | 31 | goes the store | goes to the store | add | missing word
3 | 5 | in it | | ask | In the gemara or in Rashi?` : `2 | 14 | דהוי מותר | דמותר | fix | הוי isn't needed here
2 | 31 | נכנס הבית | נכנס לתוך הבית | add | missing word
3 | 5 | על זה | | ask | On the question or on the answer?`}
If nothing needs mending, answer only: none`;
}
/** Paragraphs shared out over requests. */
function editParts(paras, want) {
  const parts = []; let size = 0;
  for (const p of want) { const n = paras[p].join(" ").length; if (!parts.length || size + n > EDIT_CHARS) { parts.push([]); size = 0; } parts.at(-1).push(p); size += n; }
  return parts;
}
/** Go over paragraphs `want` (numbers) of `paras` (lists of words). onRows gets rows as they are written; onPart the paragraphs that are done. */
async function askEdits(paras, want, { lang, signal, onRows, onPart }) {
  const all = paras.map((w, i) => `#${i + 1} ${w.map(plainWord).join(" ")}`), whole = all.join("\n").length < 16000;
  const results = await Promise.allSettled(editParts(paras, want).map((part) => (async () => {
    for (let left = part, tries = 0; left.length && tries < 3; tries++) {
      const around = all.filter((_, i) => !left.includes(i) && (whole || left.some((p) => Math.abs(p - i) < 3))).join("\n"); let given = 0;
      const take = (text, done) => { const rows = parseEdits(text, done).filter((r) => left.includes(r.p - 1)); if (rows.length > given) { onRows(rows.slice(given)); given = rows.length; } return rows; };
      const r = await inTurn(async () => { if (signal?.aborted) throw { code: "cancelled" }; return ask(editPrompt({ lang, todo: left.map((p) => ({ n: p + 1, words: paras[p] })), rest: around }), [], { signal, words: true, onText: ({ text }) => take(text, false) }); });
      const rows = take(r.text, !r.truncated), last = r.truncated ? Math.max(-1, ...rows.map((x) => x.p - 1)) : Infinity, done = left.filter((p) => p < last || tries === 2); // cut off: the paragraph it was in is gone over again
      onPart(done); left = left.filter((p) => !done.includes(p));
    }
  })()));
  const bad = results.find((r) => r.status === "rejected" && r.reason?.code !== "cancelled") || results.find((r) => r.status === "rejected"); if (bad) throw bad.reason;
}

// ---------- The handwriting of a changed word ----------
/** Each word of the paragraphs with its place on the pages: (p, i) -> {page, line, i} or null. lines: [{page, line}]. */
function wordPlaces(paras, lines) {
  const ink = lines.flatMap(({ page, line }) => line.words.map((w, i) => ({ t: bareWord(w.t), page, line, i }))).filter((x) => x.t), out = paras.map((w) => w.map(() => null)), text = paras.flatMap((w, p) => w.map((t, i) => ({ t: bareWord(t), p, i }))).filter((x) => x.t);
  let i = 0, j = 0; const same = (a, b) => text[a] && ink[b] && text[a].t === ink[b].t;
  while (i < text.length && j < ink.length) {
    if (same(i, j)) { out[text[i].p][text[i].i] = ink[j]; i++; j++; continue; }
    let step = null; // the nearest place where they run together again
    for (let d = 1; d <= 60 && !step; d++) for (let a = 0; a <= d && !step; a++) if (same(i + a, j + d - a) && (same(i + a + 1, j + d - a + 1) || i + a + 1 >= text.length || j + d - a + 1 >= ink.length)) step = [a, d - a];
    if (!step) { i++; j++; continue; }
    if (step[0] === step[1]) for (let k = 0; k < step[0]; k++) out[text[i + k].p][text[i + k].i] = ink[j + k]; // changed in the document, one for one
    i += step[0]; j += step[1];
  }
  return (p, k) => out[p]?.[k] || null;
}
/** The words of a change on the page, when they stand in one line: {page, line, from, to (words of the line)}. */
function changePlace(c, placed, size) {
  const [a, b] = c.a === c.b ? [Math.max(0, c.a - 1), Math.min(size, c.a + 1)] : [c.a, c.b], got = []; for (let k = a; k < b; k++) { const x = placed(c.p, k); if (x) got.push(x); }
  if (!got.length) return null; const same = got.filter((x) => x.line === got[0].line); return { page: same[0].page, line: same[0].line, from: Math.min(...same.map((x) => x.i)), to: Math.max(...same.map((x) => x.i)) + 1, whole: same.length === b - a };
}
/** The box around words of a line on the picture of its page. */
function boxOfWords(canvas, line, from, to) {
  const got = []; for (let i = from; i < to; i++) { const b = line.words[i] && wordBox(canvas, line, line.words[i].s); if (b) got.push(b); }
  return got.length ? { top: line.box.top, bottom: line.box.bottom, left: Math.min(...got.map((b) => b.left)), right: Math.max(...got.map((b) => b.right)) } : null;
}
function comparePrompt({ lang, cells, sheets, hand }) {
  return `The numbered cells are words cut out of one writer's handwritten notes. The pictures, in order:
- ${sheets > 1 ? `(${sheets} pictures) ` : ""}the words, each in its own cell with our blue number in the corner. Read the black ink; anything pale beside it belongs to other words.${hand ? `\n- ${HAND}.` : ""}

For each cell there are two ways to read it, A and B. Say which of the two the ink shows. Go letter by letter: how many letters, which rise above the others, which go below the line. Only the ink counts. Don't think about which is the better word or the better spelling: writers make mistakes, and the mistake may be just what is written.
${LETTERS[lang === "mix" ? "mix" : "he"]} When A and B differ only in letters that this writer makes alike, answer - for that cell.

${cells.map((c) => `${c.n} A: ${c.flip ? c.now : c.was}   B: ${c.flip ? c.was : c.now}`).join("\n")}

Answer with one row for each cell and nothing else: its number, then A, B or - (neither, or it can't be told). Put ! after A or B only when every letter that tells them apart is plain in the ink. For example:
1 A!
2 -
3 B`;
}
/** Which way of reading each cell shows: Map(n -> "A" | "B" | "-", with ! when plain). */
function parseCompare(text) { const out = new Map(); for (const row of text.split("\n")) { const m = row.replace(INVISIBLE, "").match(/^[\s*`>#]*(\d{1,3})\s*[:.)]?\s*([AB]|[-–—])\s*(!?)/); if (m) out.set(+m[1], (/[AB]/.test(m[2]) ? m[2] : "-") + m[3]); } return out; }
/** Compare changed words of one page with its picture. items: [{c, was, now, line, box}]. Sets each change's `page`. */
async function compareWords(canvas, items, { lang, writer, lines, signal }) {
  const { pictures } = await claudeSample(), hand = pictures > 1 ? await handOf(canvas, lines, writer, lang) : {};
  for (let k = 0; k < items.length; k += 60) {
    const cells = items.slice(k, k + 60).map((x, i) => ({ ...x, n: i + 1, line: x.line.box, flip: (x.c.a * 7 + x.c.p + i) % 2 === 1 })), sheets = wordSheets(canvas, cells, Math.max(1, Math.min(3, pictures - !!hand.picture)));
    const r = await inTurn(async () => { if (signal?.aborted) throw { code: "cancelled" }; return ask(comparePrompt({ lang, cells, sheets: sheets.length, hand: !!hand.picture }), [...sheets, hand.picture].filter(Boolean), { signal }); }), said = parseCompare(r.text);
    for (const c of cells) { const s = said.get(c.n) || "-", mine = s[0] === "-" ? "?" : (s[0] === "A") === !c.flip ? "old" : "new"; c.c.page = mine === "?" || !s.endsWith("!") ? "?" : mine; }
  }
}
/** After the comparison: a word taken for a misreading is changed only when the handwriting plainly says so. */
function settleLooks(list) {
  for (const c of [...list]) if (c.look) {
    if (c.page === "new") { c.kind = "fix"; delete c.look; } else if (c.page) { delete c.look; if (c.page === "old") c.why = "Your page says this too, but it doesn't seem to fit. Is it right?"; }
  }
}

// ---------- What comes up over and over ----------
function habitPrompt({ list, known }) {
  return `These are the mistakes that were mended in one writer's notes: number | what was written | what it should be | why.
${list.map((c) => `${c.n} | ${c.was} | ${c.to} | ${c.why || ""}`).join("\n")}

Which kinds of mistake did this writer make again and again? Put together only rows that are really the same mistake, at least two, so that one rule would have saved them all. A spelling that is only a matter of taste isn't one. The most frequent first, at most eight.
${known.length ? `If one of them is a kind found in earlier notes of this writer, use exactly the same name for it: ${known.map((k) => `“${k}”`).join(", ")}\n` : ""}Answer with one row for each and nothing else: the mistake in a few plain English words with one Hebrew or English example from the rows | how to write it, short | the numbers of the rows
For example: a word written twice: את את | את | 3, 8, 12
If there are none, answer only: none`;
}
/** The habits in an answer. Only numbers that are on the list count, so the count is ours and not Claude's: [{t, better, ns}]. */
function parseHabits(text, list) {
  const known = new Set(list.map((c) => c.n)), used = new Set();
  return text.split("\n").map((row) => { const c = row.replace(INVISIBLE, "").replace(/^[\s*`>-]+/, "").split("|").map((x) => x.trim()); if (c.length < 3) return null; const ns = uniq((c.at(-1).match(/\d+/g) || []).map(Number)).filter((n) => known.has(n) && !used.has(n)); if (ns.length < 2 || !c[0]) return null; ns.forEach((n) => used.add(n)); return { t: c[0].slice(0, 160), better: c.slice(1, -1).join(" ").slice(0, 160), ns }; }).filter(Boolean).slice(0, 8);
}
async function askHabits(list, known, signal) {
  const r = await inTurn(async () => { if (signal?.aborted) throw { code: "cancelled" }; return ask(habitPrompt({ list, known }), [], { signal, words: true }); });
  return parseHabits(r.text, list);
}
