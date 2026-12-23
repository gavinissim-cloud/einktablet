// The page: documents, checking words against the handwriting, and the finished document.
"use strict";

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k != null)); return e; };
const way = (d) => (d === "L" ? "ltr" : "rtl");
const remember = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch {} return null; };
const pause = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const EDGE = 2600; // a page picture's longer side

const docs = new Map(), pages = new Map(), writers = new Map(), inks = new Map(), edits = new Map(); // inks: lines each person has checked, with their pictures; edits: see edit.js
const kept = (id) => docs.get(id) || writers.get(id) || inks.get(id) || edits.get(id);
const state = { doc: null, view: "check", sel: null, review: false, undo: [], reading: null };
store.onStatus = (s) => { $("saved").textContent = { saving: "Saving…", saved: "Saved", local: "Saved on this device" }[s] || ""; };

// ---------- Small helpers ----------
let toastTimer = 0;
function toast(text, action, run) {
  $("toast").replaceChildren(el("span", { textContent: text }), ...(action ? [el("button", { textContent: action, onclick: () => { $("toast").hidden = true; run(); } })] : []));
  $("toast").hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $("toast").hidden = true; }, action ? 8000 : 5000);
}
/** A question in the page. Resolves true (or what was typed), or null. */
function askBox(text, { ok = "OK", input = null } = {}) {
  const d = $("box"); $("boxText").textContent = text; $("boxOk").textContent = ok; $("boxInput").hidden = input === null; $("boxInput").value = input ?? "";
  d.returnValue = ""; d.showModal(); if (input !== null) $("boxInput").select();
  return new Promise((done) => { d.onclose = () => done(d.returnValue === "ok" ? (input === null ? true : $("boxInput").value.trim() || null) : null); });
}
const docPages = (doc) => doc.pages.map((id) => pages.get(id)).filter(Boolean);
const lang = () => state.doc?.lang || "he";
const docOf = (page) => docs.get(page.doc), langOf = (page) => docOf(page)?.lang || "he";
const writerOf = (doc) => doc && (writers.get(doc.writer) || currentWriter());
const inkOf = (w) => w && inks.get("ink-" + w.id);
const isUnsure = (w) => w.u && !w.ok;

// ---------- Page pictures ----------
const canvases = new Map(); // the last few pages, ready to cut from
async function pageCanvas(page) {
  let c = canvases.get(page.id);
  if (!c) {
    c = (async () => {
      const blob = await store.picture(page); if (!blob) return null;
      return toCanvas(await createImageBitmap(blob), EDGE);
    })().catch(() => null);
  } else canvases.delete(page.id);
  canvases.set(page.id, c);
  while (canvases.size > 4) canvases.delete(canvases.keys().next().value);
  const got = await c; if (!got) canvases.delete(page.id);
  return got;
}
let pdfLib = null;
async function pdfPages(file, each) {
  pdfLib ||= await import(new URL("pdf.js", document.baseURI).href);
  pdfLib.GlobalWorkerOptions.workerSrc = new URL("pdf.worker.js", document.baseURI).href;
  const pdf = await pdfLib.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false }).promise;
  for (let n = 1; n <= pdf.numPages; n++) {
    const p = await pdf.getPage(n), b = p.getViewport({ scale: 1 }), viewport = p.getViewport({ scale: EDGE / Math.max(b.width, b.height) });
    const c = document.createElement("canvas"); c.width = Math.round(viewport.width); c.height = Math.round(viewport.height);
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
    await p.render({ canvasContext: g, viewport }).promise;
    await each(c);
  }
}

// ---------- New pages ----------
/** Straighten a page, find its lines, keep it. */
async function addPage(doc, canvas) {
  const page = { id: newId("p"), kind: "page", doc: doc.id, status: "waiting", lines: [] };
  await setPicture(page, canvas, doc.lang);
  pages.set(page.id, page); doc.pages.push(page.id);
  store.save(page); store.save(doc);
  return page;
}
async function setPicture(page, canvas, lang) {
  choosing.get(page.id)?.abort();
  const level = levelPage(canvas).canvas || canvas;
  const found = findLinesInWriting(level), blob = await jpeg(level, 0.86);
  // From here on all at once: what is on the screen always belongs to the lines there are.
  page.noLines = !found?.length;
  page.lines = (found || []).map((box) => ({ id: newId("l"), box: trimLine(level, box), dir: lang === "mix" ? "L" : "R", words: [], st: "wait" }));
  page.asset = null; page.status = "waiting"; page.err = ""; page.v = 2; page.all = page.wide = 1; page.w = level.width; page.h = level.height;
  canvases.set(page.id, Promise.resolve(level));
  if (state.sel?.page === page) closePanel();
  renderPage(page);
  await store.savePicture(page, blob);
}
async function addFiles(files, doc) {
  const list = [...files].filter((f) => f.type.startsWith("image/") || f.type === "application/pdf" || /\.(pdf|jpe?g|png|webp|gif|heic|heif)$/i.test(f.name));
  if (!list.length) return toast("Choose photos (JPG or PNG) or a PDF.");
  if (!doc) {
    doc = { id: newId("d"), kind: "doc", title: list[0].name.replace(/\.[^.]+$/, ""), lang: document.querySelector("input[name=lang]:checked").value, writer: currentWriter().id, pages: [], created: Date.now(), flow: true };
    docs.set(doc.id, doc); store.save(doc);
    openDoc(doc);
  }
  const bad = [], fresh = [];
  const add = async (c) => { doc = docs.get(doc.id) || doc; if (!docs.has(doc.id)) return; fresh.push(await addPage(doc, c)); if (state.doc?.id === doc.id) renderCheck(); await pause(); };
  notice("Getting the pages ready…");
  for (const f of list) {
    try {
      if (f.type === "application/pdf" || /\.pdf$/i.test(f.name)) await pdfPages(f, add);
      else await add(toCanvas(await createImageBitmap(f, { imageOrientation: "from-image" }), EDGE));
    } catch (e) { console.warn(f.name, e); bad.push(f.name); }
  }
  showProgress();
  if (bad.length) toast(`Couldn't open ${bad.join(", ")}. Save it as JPG, PNG or PDF and try again.`);
  if (fresh.length && docs.has(doc.id)) readPages(doc, fresh);
}

// ---------- Reading ----------
/** Read pages of a document, two at a time; stops for good at the first failure that would repeat. */
async function readPages(doc, list) {
  const run = state.reading || (state.reading = { ctl: new AbortController(), halt: new AbortController(), list: [], read: [], active: 0 }); // ctl: stop at once; halt: ask nothing new, but let what Claude is writing arrive
  run.list.push(...list); choicesOff = false;
  for (const p of list) { p.status = "reading"; p.err = ""; renderPage(p); }
  showProgress();
  const worker = async () => {
    for (let p; (p = run.list.shift());) {
      if (!pages.has(p.id)) continue; // deleted while it waited
      try { await readPage(docs.get(p.doc) || doc, p, null, run.ctl.signal, run.halt.signal); run.read.push(p); }
      catch (e) {
        if (e?.code === "cancelled") continue;
        console.warn("Reading stopped:", e?.code, e?.message ?? e);
        if (["refused", "empty_completion", "image_rejected"].includes(e?.code)) { p.err = errorText(e); renderPage(p); } // this page only
        else { run.error ||= errorText(e); run.halt.abort(); choicesOff = true; }
      }
    }
    for (const p of run.read.splice(0)) getChoices(p); // only now: every page's text comes first
  };
  const mine = []; while (run.active < 2 && mine.length < list.length) { run.active++; mine.push(worker().finally(() => { run.active--; })); }
  await Promise.all(mine);
  if (run.active || state.reading !== run) return;
  state.reading = null;
  showProgress(run.error || (run.ctl.signal.aborted ? "Stopped. What was read is kept." : ""));
}
/** Read a page's lines that are still waiting (or just `only`). */
async function readPage(doc, page, only, signal, halt) {
  const canvas = await pageCanvas(page);
  if (!canvas) { page.status = "paused"; page.err = "The picture of this page isn't on this device."; renderPage(page); return; }
  page.status = "reading"; page.err = ""; widen(page, canvas);
  const waiting = () => (only || page.lines).filter((l) => l.st === "wait");
  const once = async () => {
    const todo = waiting(), first = page.lines.slice(), at = new Map(todo.map((l) => [first.indexOf(l) + 1, l])), had = new Map(), under = new Map(), found = page.noLines && !only;
    const kept = only ? only.flatMap((l) => (l.old || []).filter((w) => w.ok && !isStarred(w.t)).map((w) => w.t)) : [];
    const asRead = (r, box) => {
      const dir = doc.lang === "mix" ? lineWay(canvas, box, r.words, r.dir) : r.dir, words = lastIsFirst(canvas, box, r.words.map((w) => w.t), dir) ? [r.words.at(-1), ...r.words.slice(0, -1)] : r.words;
      return { dir, words: splitMarks(words.map((w, s) => ({ ...w, s })), dir), ai: words.map((w) => w.t) };
    };
    const onLine = (r) => {
      let line = at.get(r.n);
      if (r.after && !found) { // a line the line finder missed, standing under number n
        const over = under.get(r.n) || had.get(r.n) || first[r.n - 1], i = over ? page.lines.indexOf(over) + 1 : 0, next = page.lines[i];
        const top = over?.box ? over.box.bottom : 0, bottom = next?.box ? next.box.top : 1000, usual = median(first.filter((l) => l.box).map((l) => l.box.bottom - l.box.top)) || 40;
        line = { ...newLine(page, !under.has(r.n) && bottom - top > usual * 0.5 ? { top, bottom: Math.min(bottom, top + usual * 1.6), left: 0, right: 1000 } : null), ...asRead(r, null), st: "done" };
        page.lines.splice(i, 0, line); under.set(r.n, line); store.save(page); renderPageSoon(page); return;
      }
      if (found) { line = newLine(page, { top: Math.max(0, r.top ?? 0), bottom: Math.min(1000, r.bottom ?? 0), left: 0, right: 1000 }); if (!(line.box.bottom > line.box.top)) line.box = null; page.lines.push(line); }
      else if (!line) return;
      else if (had.has(r.n)) { const above = had.get(r.n); line = newLine(page, { ...above.box }); page.lines.splice(page.lines.indexOf(above) + 1, 0, line); } // two lines of writing in one picture
      had.set(r.n, line);
      delete line.m; delete line.cut; Object.assign(line, asRead(r, line.box), { st: r.words.length ? "done" : "empty" });
      if (line.old) { const ok = line.old.filter((w) => w.ok).map((w) => w.t); for (const w of line.words) { const k = ok.indexOf(w.t); if (k >= 0) { w.ok = 1; ok.splice(k, 1); } } delete line.old; }
      store.save(page); renderPageSoon(page); showProgress();
    };
    await readLines(canvas, found ? null : todo.map((l) => ({ n: first.indexOf(l) + 1, box: l.box })), { whole: !only && todo.length === first.length, lang: doc.lang, writer: writerOf(doc), ink: inkOf(writerOf(doc)), kept, onLine, signal, halt });
  };
  try {
    await once();
    if (waiting().length) await once(); // lines the answer left out: asked once more, not again and again
    for (const l of waiting()) { l.st = "missed"; if (l.old) { l.words = l.old; l.st = "done"; delete l.old; } }
    page.status = "done"; page.ask = 1; if (page.noLines && page.lines.length) page.noLines = false;
    if (doc.final && !only && doc.flow) await study(page);
    const f = doc.final;
    if (f && !only) { if (f.pages?.includes(page.id)) f.behind = true; else { f.paras.push(...paragraphs([page.lines], doc.flow)); (f.pages ||= []).push(page.id); } store.save(doc); } // a page added after the document was edited goes at its end
  } catch (e) {
    for (const l of only || []) if (l.old) { l.words = l.old; l.st = "done"; delete l.old; }
    if (page.noLines) page.lines = [];
    page.status = only || (page.lines.length && !waiting().length) ? "done" : "paused";
    throw e;
  } finally { store.save(page); tally(doc); renderPage(page); }
}
const newLine = (page, box) => ({ id: newId("l"), box, dir: langOf(page) === "mix" ? "L" : "R", words: [], st: "wait" });
async function readLineAgain(page, line) {
  if (!line.box || !page.lines.includes(line)) return;
  keepUndo(page);
  const before = lineText(line);
  if (line.words.length) line.old = line.words;
  line.words = []; line.st = "wait"; renderPage(page);
  try { await readPage(docOf(page), page, [line], null); lineChanged(page, line, before); if (state.doc?.id === page.doc) toast("Read again.", "Undo", undo); getChoices(page); }
  catch (e) { toast(errorText(e)); }
}

// ---------- Five choices for every word ----------
// Once a page's text is there, Claude goes over its Hebrew words and every word it wasn't sure of again,
// quietly, and writes down what else each could be. Any other word gets its choices when it is clicked.
// On an English and Hebrew page this also settles what the word is. There Claude tends to read a Hebrew word by the English
// around it, and to write the one the sentence seems to want, even its opposite. So where a word says something else when it
// is read by itself, Claude is asked once more, by the ink alone, which of the two it is, and the ink wins.
const choosing = new Map(); // page id -> its AbortController
let choicesOff = false; // the plan's limit was reached, or the connection broke: not again by itself
const INK_ROUND = 3, INK_CLOSE = 4; // w.k: where a word's choices are from (1 and 2: from before they were read from the ink alone)
const wantsChoices = (w) => !(w.k >= INK_ROUND) && !w.ok && !onlyMarks(w.t) && (isUnsure(w) || hasHebrew(w.t));
/** Put other readings on a word, those read from its ink alone first. k: INK_ROUND, the page's round; INK_CLOSE, a close look. */
function giveChoices(w, list, k) {
  const ink = tidyChoices(w.t, list, true), had = w.k && w.k < INK_ROUND ? [] : tidyChoices(w.t, w.a || [], w.k === INK_ROUND); // had: Claude's doubts when it read the line, or the round's
  w.a = uniq(k === INK_CLOSE ? [...ink, ...had] : [...ink.slice(0, 2), ...had.slice(0, 1), ...ink.slice(2, 4), ...had.slice(1), ...ink.slice(4)]).slice(0, 7); w.k = k;
}
/** Two readings with the same letters, whatever marks they have. */
const sameWord = (a, b) => a.replace(/[^\p{L}\p{N}]/gu, "") === b.replace(/[^\p{L}\p{N}]/gu, "");
let choiceList = [], choiceRun = false; // one page after the other
async function getChoices(page, first) {
  if (choicesOff || choosing.has(page.id) || choiceList.includes(page)) return;
  if (first) choiceList.unshift(page); else choiceList.push(page);
  if (choiceRun) return; choiceRun = true;
  while (choiceList.length && !choicesOff) await pageChoices(choiceList.shift());
  choiceRun = false; choiceList = [];
}
/** What a Hebrew word may be when its sentence and its ink say different things: what was read first, then what the ink looked
 *  like by itself, then the opposites that would suit the sentence as well. Null when they agree. */
function inDoubt(w, list) {
  const own = wordParts(w.t).core; if (!list.length || !hasHebrew(w.t) || isStarred(w.t) || [...own].length < 2 || sameWord(own, list[0])) return null;
  const opts = []; for (const t of [own, ...list.slice(0, 3).map((x) => wordParts(x).core), ...oppositesOf(own)]) if (hasHebrew(t) && !opts.some((x) => sameWord(x, t))) opts.push(t);
  return opts.length > 1 ? opts.slice(0, 6) : null;
}
/** Whether the same word stands elsewhere on the page, beyond doubt, in ink that looks just like this: then it was read right,
 *  and only written less clearly here. */
function writtenAlike(page, line, w) {
  const mine = lookOf(line, w.s); if (!mine) return false;
  return page.lines.some((l) => l.box && l.words.some((x) => { if (x === w || isUnsure(x) || x.q || !sameWord(wordParts(x.t).core, wordParts(w.t).core)) return false; const look = lookOf(l, x.s); return !!look && lookApart(mine, look) < 0.34; }));
}
/** What the ink says a word is (t: null when it is none of the words it could be). It is changed only when that is plain, and
 *  never when the person has settled it or is looking at it; it is always left to be checked, with what was read at first beside it. */
function byInk(page, line, w, t, sure) {
  const own = wordParts(w.t); delete w.q;
  if (w.ok) return;
  if (t && sameWord(t, own.core)) { if (sure && w.u === 2) delete w.u; return; } // (2: only this round doubted it)
  w.u = 1; if (!t) return;
  const now = own.pre + t + own.post;
  if (!sure || state.sel?.word === w || writtenAlike(page, line, w)) { w.a = uniq([now, ...(w.a || [])]).slice(0, 7); return; }
  const before = lineText(line); w.a = uniq([w.t, ...(w.a || [])]).filter((x) => !sameWord(x, now)).slice(0, 7); w.f = w.t; w.t = now;
  inFinal(page, line, before);
}
/** The page's lines that were read, as readChoices and readWord want them. */
const readLinesOf = (page) => page.lines.map((l, i) => ({ n: i + 1, id: l.id, box: l.box, ai: l.ai, dir: l.dir, words: l.words.map((w) => w.t), s: l.words.map((w) => w.s), sure: l.words.map((w) => !isUnsure(w)), ask: l.words.map(wantsChoices), st: l.st })).filter((l) => l.box && l.ai?.length && l.st === "done");
async function pageChoices(page) {
  if (page.status === "reading" || pages.get(page.id) !== page) return;
  const asked = readLinesOf(page).filter((l) => l.ask.some(Boolean)), doubtful = () => page.lines.flatMap((line) => line.words.filter((w) => w.q && !w.ok && line.box).map((w) => ({ line, w })));
  if (!asked.length && !doubtful().length) { delete page.ask; return; }
  const ctl = new AbortController(), byN = new Map(asked.map((l) => [l.n, l])); choosing.set(page.id, ctl);
  let got = 0;
  try {
    const canvas = await pageCanvas(page); if (!canvas) return;
    renderPage(page); showProgress();
    if (asked.length) await readChoices(canvas, asked, {
      lang: langOf(page), writer: writerOf(docOf(page)), signal: ctl.signal,
      onWord: ({ n, i, list, sure }) => { // the line may have been changed meanwhile: only the very word that was asked about
        const q = byN.get(n), line = page.lines.find((l) => l.id === q.id), w = line?.words[i]; if (!w || w.t !== q.words[i] || w.k >= INK_ROUND || w.ok || ctl.signal.aborted) return;
        const beside = [-2, -1, 1, 2].some((d) => q.words[i + d] && list[0] && sameWord(q.words[i + d], list[0])) && !sameWord(w.t, list[0]); // the cut was off: that is the word next to it
        const opts = langOf(page) === "mix" && !beside && inDoubt(w, list);
        giveChoices(w, beside ? [] : list, INK_ROUND); got++; if (opts) w.q = opts;
        if (sure && !beside && !w.u && w.a.length && !list.some((x) => sameWord(x, w.t))) { w.u = 2; renderPageSoon(page); } // the ink clearly says something else: to be checked
        if (state.sel?.word === w) state.sel.fresh?.();
      },
      onPart: () => store.save(page),
    });
    const doubts = doubtful().map(({ line, w }) => ({ id: line.id, w, t: w.t, line: line.box, box: wordBox(canvas, line, w.s), opts: w.q })).filter((x) => x.box);
    if (doubts.length) await study(page);
    if (doubts.length) await readInk(canvas, doubts, {
      lang: langOf(page), writer: writerOf(docOf(page)), lines: readLinesOf(page), signal: ctl.signal,
      onWord: ({ id, w, t }, said) => {
        const line = page.lines.find((l) => l.id === id); if (!line?.words.includes(w) || w.t !== t || ctl.signal.aborted) return;
        byInk(page, line, w, said.t, said.sure); got++; renderPageSoon(page); if (state.sel?.word === w) state.sel.fresh?.();
      },
    });
    delete page.ask; got++;
  } catch (e) { if (e?.code !== "cancelled") { console.warn("Choices stopped:", e?.code, e?.message ?? e); if (["refused", "empty_completion", "image_rejected"].includes(e?.code)) delete page.ask; else choicesOff = true; } }
  finally { choosing.delete(page.id); if (got && pages.has(page.id)) { store.save(page); tally(docOf(page)); } renderPage(page); showProgress(); }
}
// ---------- Lines that were never read ----------
const strays = new Map(); // page id -> writing that stands outside all of its lines (pages read before the line finder saw them)
/** Pages read while the line finder could cut a page's side off: every line gets the whole of its picture, once.
 *  What was read from a part of it can be read again (cut), unless something in it was already put right. */
function widen(page, canvas) {
  if (page.wide) return false; page.wide = 1; if (page.noLines) return false;
  const wider = widerLines(canvas, page.lines), mix = langOf(page) === "mix"; if (!wider.size) return false;
  for (const [line, box] of wider) {
    line.box = box; const t = mix && line.words.length ? joinMarks(line.words, line.dir) : [], dir = t.length ? lineWay(canvas, box, t, line.dir) : line.dir;
    if (dir !== line.dir) { line.words = splitMarks(t, dir); line.dir = dir; } // which way it runs is seen in the whole of its ink
    if (line.words.length && !line.words.some((w) => w.ok || w.c)) line.cut = 1;
  }
  state.undo = state.undo.filter((u) => u.page !== page); $("undo").disabled = !state.undo.length; return true;
}
async function widenPage(page) {
  if (page.wide || page.status === "reading") return; const canvas = await pageCanvas(page); if (!canvas || pages.get(page.id) !== page || page.status === "reading") return;
  await pause(); if (page.status !== "reading") { if (widen(page, canvas)) renderPage(page); store.save(page); }
}
const cutLines = (page) => page.lines.filter((l) => l.cut && l.st === "done" && l.words.length && !l.words.some((w) => w.ok || w.c));
async function readCut(page) {
  const list = cutLines(page); if (!list.length || page.status !== "done") return;
  choosing.get(page.id)?.abort(); closePanel(); keepUndo(page);
  for (const l of list) { l.old = l.words; l.words = []; l.st = "wait"; } renderPage(page);
  try { await readPage(docOf(page), page, list, null); if (docOf(page)?.final) { docOf(page).final.behind = true; store.save(docOf(page)); } if (state.doc?.id === page.doc) toast("Read again.", "Undo", undo); }
  catch (e) { toast(errorText(e)); }
  store.save(page); tally(docOf(page)); renderPage(page); getChoices(page);
}
async function findStrays(page) {
  if (page.all || page.status !== "done" || page.noLines || strays.has(page.id)) return;
  const canvas = await pageCanvas(page); if (!canvas || pages.get(page.id) !== page || page.status !== "done") return;
  await pause(); const out = strayLines(canvas, page.lines);
  if (out.length) { strays.set(page.id, out); renderPage(page); } else { page.all = 1; store.save(page); }
}
/** Read only those, and leave everything else on the page as it is. */
async function readStrays(page) {
  const canvas = await pageCanvas(page); if (!canvas || page.status !== "done" || !strays.has(page.id)) return;
  choosing.get(page.id)?.abort(); closePanel(); state.undo = state.undo.filter((u) => u.page !== page); $("undo").disabled = !state.undo.length;
  const list = strayLines(canvas, page.lines), fresh = list.map((x) => newLine(page, x.box)); strays.delete(page.id);
  for (let k = list.length; k--;) page.lines.splice(list[k].at, 0, fresh[k]);
  try {
    if (fresh.length) await readPage(docOf(page), page, fresh, null);
    page.all = 1; const f = docOf(page)?.final; if (f && fresh.some((l) => l.words.length)) { f.behind = true; store.save(docOf(page)); }
    toast(`${fresh.length} line${fresh.length > 1 ? "s" : ""} added. Your corrections are as they were.`);
  } catch (e) { page.lines = page.lines.filter((l) => !fresh.includes(l) || l.words.length); toast(errorText(e)); findStrays(page); }
  store.save(page); tally(docOf(page)); renderPage(page); getChoices(page);
}
function notice(text, ...buttons) { $("notice").hidden = !text; $("notice").replaceChildren(el("span", { textContent: text }), ...buttons); }
let progressNote = "";
function showProgress(note) {
  if (note !== undefined) progressNote = note;
  const doc = state.doc; if (!doc) return;
  const all = docPages(doc), lines = all.flatMap((p) => p.lines), left = all.some((p) => p.status === "paused" || p.status === "waiting");
  if (state.reading) {
    progressNote = "";
    const got = lines.filter((l) => l.st !== "wait").length;
    notice(got ? `Reading: ${got} of ${lines.length} lines. You can start checking.` : "Claude is studying the handwriting. The first lines take up to a minute or so. If Claude asks to allow this page, choose Allow.", el("button", { textContent: "Stop", onclick: () => state.reading?.ctl.abort() }));
  } else if (left) notice(progressNote || "Some lines haven't been read yet.", el("button", { className: "main", textContent: "Continue reading", onclick: () => readPages(doc, all.filter((p) => p.status === "paused" || p.status === "waiting")) }));
  else if (!progressNote && doc.lang === "mix" && all.some((p) => choosing.has(p.id))) notice("The text is here. Now each Hebrew word is being checked by its letters alone, without the sentence, so a word may still change. Those turn yellow.");
  else notice(progressNote || tierNote);
}

// ---------- Checking: the pages line by line ----------
const drawn = new IntersectionObserver((es) => { for (const e of es) { e.target.near = e.isIntersecting; if (e.isIntersecting) drawStrips(e.target); else if (e.target.strips) { e.target.strips = false; e.target.querySelectorAll(".strip canvas").forEach((c) => { c.style.aspectRatio = c.width / c.height; c.width = c.height = 1; }); } } }, { rootMargin: "1400px 0px" });
function renderCheck() {
  const box = $("checkView"), want = state.doc ? docPages(state.doc) : [];
  for (const s of [...box.children]) if (!want.some((p) => p.id === s.dataset.page)) { drawn.unobserve(s); s.remove(); }
  want.forEach((p, i) => { let s = box.querySelector(`[data-page="${p.id}"]`); if (!s) { s = el("section", { className: "pg" }); s.dataset.page = p.id; box.append(s); fillPage(s, p); drawn.observe(s); } if (box.children[i] !== s) box.insertBefore(s, box.children[i]); });
  countUnsure();
}
const soon = new Set();
function renderPageSoon(page) { if (!soon.size) requestAnimationFrame(() => { const now = [...soon]; soon.clear(); now.forEach(renderPage); }); soon.add(page); }
function renderPage(page) {
  if (!state.doc?.pages.includes(page.id) || pages.get(page.id) !== page) return; // another document is open, or none
  const s = $("checkView").querySelector(`[data-page="${page.id}"]`);
  if (s) fillPage(s, page);
  countUnsure();
}
/** Fills in a page, touching only the lines that changed (a line being typed in is left alone). */
function fillPage(s, page) {
  const n = state.doc.pages.indexOf(page.id) + 1, unsure = page.lines.reduce((a, l) => a + l.words.filter(isUnsure).length, 0), left = page.lines.filter((l) => l.st === "wait").length;
  let head = s.querySelector("header");
  if (!head) { head = el("header"); s.append(head); }
  const say = page.status === "reading" ? (left ? `reading, ${left} line${left > 1 ? "s" : ""} to go` : "reading") : page.err || (page.status === "done" ? (unsure ? `${unsure} to check` : page.lines.length ? "nothing left to check" : "no writing was found") : "not read yet");
  head.replaceChildren(el("h2", { textContent: state.doc.pages.length > 1 ? `Page ${n}` : "The page" }), el("span", { textContent: say + (choosing.has(page.id) ? (langOf(page) === "mix" ? " · checking the Hebrew letter by letter…" : " · getting word choices…") : "") }), el("button", { textContent: "Page options", onclick: (e) => pageMenu(page, e.currentTarget) }));
  const rows = new Map([...s.querySelectorAll(".line")].map((r) => [r.dataset.line, r])), widest = Math.max(1, ...page.lines.map((l) => (l.box ? l.box.right - l.box.left : 0)));
  let more = s.querySelector(".more"); const n2 = page.status === "done" ? strays.get(page.id)?.length || 0 : 0;
  if (!n2) more?.remove(); else { if (!more) { more = el("p", { className: "notice more" }); head.after(more); } if (more.n !== n2) { more.n = n2; more.replaceChildren(el("span", { textContent: n2 > 1 ? `${n2} lines of this page were never read.` : "One line of this page was never read." }), el("button", { className: "main", textContent: n2 > 1 ? "Read them" : "Read it", onclick: () => readStrays(page) })); } }
  let part = s.querySelector(".part"); const n3 = page.status === "done" ? cutLines(page).length : 0, plural = n3 > 1;
  if (!n3) part?.remove(); else {
    if (!part) { part = el("p", { className: "notice part" }); (n2 ? more : head).after(part); }
    if (part.n !== n3) { part.n = n3; part.replaceChildren(el("span", { textContent: `${plural ? `${n3} lines were` : "One line was"} read while the right or left side of the picture was cut off.` }), el("button", { className: "main", textContent: plural ? "Read them again" : "Read it again", onclick: () => readCut(page) }), el("button", { textContent: "Leave them".replace("them", plural ? "them" : "it"), onclick: () => { for (const l of page.lines) delete l.cut; store.save(page); renderPage(page); } })); }
  }
  let after = n3 ? part : n2 ? more : head;
  page.lines.forEach((line, i) => {
    const key = JSON.stringify([line.st, line.dir, line.words.map((w) => (isUnsure(w) ? [w.t] : w.t)), i, line.box && [line.box.left, line.box.right, line.box.top, line.box.bottom, widest]]);
    let r = rows.get(line.id); rows.delete(line.id);
    if (!r) { r = el("div", { className: "line" }); r.dataset.line = line.id; }
    if (r.key !== key && !r.querySelector(".edit")) { r.key = key; fillLine(r, page, line, i, widest); s.strips = false; }
    if (after.nextSibling !== r) after.after(r);
    after = r;
  });
  for (const r of rows.values()) r.remove();
  if (s.near && !s.strips) drawStrips(s);
  if (state.sel?.page === page) markSelected();
}
function fillLine(r, page, line, i, widest) {
  let strip = r.querySelector(".strip");
  if (line.box && !strip) { strip = el("div", { className: "strip" }, el("div", { className: "ink" }, el("canvas", { width: 1, height: 1 }))); r.append(strip); }
  if (strip) {
    // Its shape before it is drawn (cropLine's margins included), so nothing jumps.
    const c = strip.querySelector("canvas"), h = (line.box.bottom - line.box.top) * (page.h || 1300), of = [line.box.left, line.box.right, line.box.top, line.box.bottom].join(); if (c.of !== of) { c.of = of; c.width = c.height = 1; } // (another part of the page: drawn anew)
    if (c.width === 1) c.style.aspectRatio = ((line.box.right - line.box.left) * (page.w || 1000) + h * 0.1) / (h * 1.24 || 1);
    strip.style.setProperty("--w", Math.max(0.25, (line.box.right - line.box.left) / widest)); strip.style.marginInlineStart = line.dir === "R" ? "auto" : "0"; strip.dir = way(line.dir); // (a phone starts it at the line's beginning)
  }
  r.classList.toggle("none", line.st === "empty");
  r.querySelector(".words,.quiet,.wait,.edit")?.remove(); r.querySelector(".dots")?.remove();
  r.append(line.st === "wait" ? el("div", { className: "wait" }) : line.words.length ? wordsOf(page, line) : quietLine(page, line));
  if (line.st !== "wait") r.append(el("button", { className: "dots", textContent: "⋯", ariaLabel: `Line ${i + 1} options`, onclick: (e) => lineMenu(page, current(page, line), e.currentTarget) }));
}
/** A line as it is now (undo puts other copies of a page's lines in place; what is on screen may be older). */
const current = (page, line) => page.lines.find((l) => l.id === line.id) || line;
function quietLine(page, line) {
  return el("div", { className: "quiet" }, el("span", { textContent: line.st === "missed" ? "This line wasn't read." : "No writing seen here." }),
    line.box ? el("button", { textContent: "Read it again", onclick: () => readLineAgain(page, current(page, line)) }) : null, el("button", { textContent: "Type it", onclick: () => typeLine(page, current(page, line)) }));
}
/** A line's words, standing where they stand on the page. */
function wordsOf(page, line) {
  const ws = line.words.map((w) => w.t), ways = wordWays(ws, line.dir), p = el("p", { className: "words", dir: way(line.dir) });
  for (const run of wayRuns(ws, line.dir)) {
    const s = el("span", { dir: way(run.way) }); s.style.unicodeBidi = "isolate";
    for (let i = run.from; i < run.to; i++) {
      const w = line.words[i], b = el("span", { className: "w" + (isUnsure(w) ? " u" : ""), textContent: w.t, dir: way(hasHebrew(w.t) ? "R" : hasLatin(w.t) ? "L" : run.way), role: "button", tabIndex: -1 });
      b.dataset.i = i; if (i > run.from) s.append(" "); s.append(b);
    }
    if (isSpaced(ws, ways, run.from)) p.append(" ");
    p.append(s);
  }
  return p;
}
$("checkView").onclick = async (e) => {
  const b = e.target.closest(".w,.strip"); if (!b) return;
  const page = pages.get(b.closest(".pg").dataset.page), line = page?.lines.find((l) => l.id === b.closest(".line").dataset.line); if (!line) return;
  if (b.matches(".w")) return openWord(page, line, +b.dataset.i);
  // A tap on the handwriting: the typed word that stands there.
  if (!line.words.length) return;
  const r = b.querySelector(".ink").getBoundingClientRect(), at = (e.clientX - r.left) / r.width, canvas = await pageCanvas(page); if (!canvas || current(page, line) !== line) return;
  const [x0, x1] = stripSides(canvas, line), i = wordAt(canvas, line, ((x0 + at * (x1 - x0)) / canvas.width) * 1000);
  if (i >= 0) openWord(page, line, i);
};
/** The left and right side of a line's picture, in the page's pixels (cropLine's margins included). */
function stripSides(canvas, line) { const W = canvas.width, h = ((line.box.bottom - line.box.top) / 1000) * canvas.height; return [Math.max(0, (line.box.left / 1000) * W - h * 0.05), Math.min(W, (line.box.right / 1000) * W + h * 0.05)]; }
async function drawStrips(s) {
  s.strips = true;
  const page = pages.get(s.dataset.page), canvas = await pageCanvas(page); if (!canvas || !s.strips) return;
  for (const r of s.querySelectorAll(".line")) {
    const line = page.lines.find((l) => l.id === r.dataset.line), c = r.querySelector(".strip canvas");
    if (!line?.box || !c || c.width > 1) continue;
    const cut = cropLine(canvas, line.box), k = Math.min(1, 1300 / cut.width);
    c.width = Math.max(1, Math.round(cut.width * k)); c.height = Math.max(1, Math.round(cut.height * k)); c.style.aspectRatio = "";
    const g = c.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(cut, 0, 0, c.width, c.height);
  }
}
const rowOf = (line) => $("checkView").querySelector(`[data-line="${line.id}"]`);
/** The chosen word: outlined in the text and framed in the handwriting. */
async function markSelected() {
  $("checkView").querySelectorAll(".sel").forEach((x) => x.classList.remove("sel"));
  const sel = state.sel; if (!sel) return $("checkView").querySelectorAll(".strip i").forEach((x) => x.remove());
  const r = rowOf(sel.line); r?.querySelector(`.w[data-i="${sel.i}"]`)?.classList.add("sel");
  const canvas = await pageCanvas(sel.page); if (state.sel !== sel) return;
  $("checkView").querySelectorAll(".strip i").forEach((x) => x.remove());
  const line = sel.line, b = canvas && line.words[sel.i] && wordBox(canvas, line, line.words[sel.i].s);
  if (!b || !r) return;
  const W = canvas.width, [x0, x1] = stripSides(canvas, line);
  const f = el("i"); f.style.left = (((b.left / 1000) * W - x0) / (x1 - x0)) * 100 + "%"; f.style.width = (((b.right - b.left) / 1000) * W / (x1 - x0)) * 100 + "%";
  const strip = rowOf(line)?.querySelector(".strip"); if (!strip) return;
  strip.firstChild.append(f);
  if (strip.scrollWidth > strip.clientWidth + 1) { const a = strip.getBoundingClientRect(), c = f.getBoundingClientRect(); strip.scrollBy({ left: (c.left + c.right - a.left - a.right) / 2 }); }
}

// ---------- Changing words ----------
const lineText = (line) => lineString(line.words.map((w) => w.t), line.dir);
function keepUndo(page) {
  const doc = docOf(page), w = writerOf(doc), k = inkOf(w); if (state.doc?.id !== page.doc) return;
  state.undo.push({ page, lines: structuredClone(page.lines), final: doc.final && structuredClone(doc.final), writer: w, fixes: w && structuredClone(w.fixes), samples: w && [...w.samples], ink: k && [...k.lines] });
  if (state.undo.length > 40) state.undo.shift();
  $("undo").disabled = false;
}
function undo() {
  const u = state.undo.pop(); $("undo").disabled = !state.undo.length; if (!u) return;
  closePanel();
  for (const l of u.lines) { const now = u.page.lines.find((x) => x.id === l.id); l.words.forEach((w, i) => { const n = now?.words[i]; if (n?.k && !w.k && n.t === w.t) { w.a = n.a; w.k = n.k; } }); } // choices that came meanwhile stay
  u.page.lines = u.lines; if (u.final !== undefined) state.doc.final = u.final;
  if (u.writer) { u.writer.fixes = u.fixes; u.writer.samples = u.samples; store.save(u.writer); const k = inkOf(u.writer); if (k) { k.lines = u.ink || []; store.save(k); } }
  store.save(u.page); store.save(state.doc); tally(state.doc); renderPage(u.page); if (state.view === "text") renderText();
}
$("undo").onclick = undo;
/** After a line's words changed: save, show, and carry the change into a document that was edited by hand. */
function lineChanged(page, line, before) {
  const doc = docOf(page); if (!doc) return;
  inFinal(page, line, before);
  line.st = line.words.length ? "done" : "empty";
  store.save(page); tally(doc); renderPage(page); keepLine(page, line).catch(console.warn);
}
/** A changed line in the document as it was edited. */
function inFinal(page, line, before) {
  const doc = docOf(page), f = doc?.final, now = lineText(line); if (!f || now === before) return;
  const p = f.paras[findPara(f.paras, before, placeIn(doc, line))];
  if (p) p.text = p.text.replace(before, () => now).replace(/ {2,}/g, " "); else f.behind = true;
  store.save(doc);
}
/** How far down its document a line stands: 0 the start, 1 the end. */
function placeIn(doc, line) { const all = docPages(doc).flatMap((p) => p.lines); return Math.max(0, all.findIndex((l) => l.id === line.id)) / Math.max(1, all.length - 1); }
/** Word i becomes `text` (none: deleted; with spaces: several words). Returns the number of the word after it. */
function setWord(page, line, i, text) {
  const w = line.words[i], now = text.replace(INVISIBLE, "").split(/\s+/).filter(Boolean), after = line.words.length - i - 1;
  if (now.length === 1 && now[0] === w.t) {
    if (isUnsure(w)) { keepUndo(page); w.ok = 1; lineChanged(page, line, lineText(line)); keepSample(page, line, w.s, w.t, w.t).catch(console.warn); }
    else if (!w.ok) { w.ok = 1; store.save(page); } // looked at and left: nothing changes it any more
    return i + 1;
  }
  keepUndo(page);
  const before = lineText(line), was = w.t;
  line.words.splice(i, 1, ...now.map((t) => ({ t, s: w.s, ok: 1, c: 1, ...(now.length === 1 ? { a: uniq([was, ...(w.a || [])]).filter((x) => x !== t).slice(0, 7), ...(w.k ? { k: w.k } : {}) } : {}) })));
  line.words = splitMarks(line.words, line.dir);
  lineChanged(page, line, before);
  if (now.length === 1) learn(page, line, w.s, was, now[0]).catch(console.warn);
  return line.words.length - after;
}
/** Remember a correction for this person's handwriting, with a small picture of the word. */
async function learn(page, line, s, from, to) {
  const wr = writerOf(docOf(page)); if (!wr) return;
  const pair = learnFix(wr.fixes, from, to, Date.now()); if (!pair) return;
  store.save(wr);
  await keepSample(page, line, s, pair.from, pair.to);
}
/** A picture of a word that was misread or hard to read, with what it says: Claude is shown these before
 *  it reads this person's next page. */
async function keepSample(page, line, s, from, to) {
  if (isStarred(from) || isStarred(to)) return;
  const wr = writerOf(docOf(page)), canvas = await pageCanvas(page), b = canvas && wordBox(canvas, line, s), t = wordParts(to).core; if (!wr || !b || onlyMarks(t)) return;
  if (from !== to && !wr.fixes[from]?.some((f) => f.to === t)) return; // undone meanwhile
  const c = cleanPicture(cropLine(canvas, { top: line.box.top, bottom: line.box.bottom, left: b.left, right: b.right }, 72)); if (c.width >= 500) return;
  const was = wordParts(from).core, list = [{ t, from: was, img: c.toDataURL("image/jpeg", 0.7) }, ...wr.samples.filter((x) => x.t !== t || x.from !== was)];
  // The misread ones first, then a few that were only doubtful; a saved item has a size limit.
  let room = 150000; wr.samples = [...list.filter((x) => x.t !== x.from), ...list.filter((x) => x.t === x.from).slice(0, 14)].slice(0, 48).filter((x) => (room -= x.img.length) > 0);
  store.save(wr);
}
/** A line whose doubtful or wrong words are all settled is kept, with its picture, as a sample of this hand. */
async function keepLine(page, line) {
  if (line.words.some((w) => isStarred(w.t))) { // part of it couldn't be read: no sample, nor what was kept of it before
    const k = inkOf(writerOf(docOf(page))); if (k?.lines.some((l) => l.id === line.id)) { k.lines = k.lines.filter((l) => l.id !== line.id); store.save(k); }
    return;
  }
  const wr = writerOf(docOf(page)); if (!wr || !line.box || line.words.length < 3 || !line.words.some((w) => w.ok) || line.words.some(isUnsure)) return;
  const canvas = await pageCanvas(page); if (!canvas || current(page, line) !== line) return;
  const cut = cleanPicture(cropLine(canvas, line.box)), k = Math.min(1, 1100 / cut.width, 64 / cut.height), c = el("canvas", { width: Math.round(cut.width * k), height: Math.round(cut.height * k) });
  const g = c.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(cut, 0, 0, c.width, c.height);
  const id = "ink-" + wr.id, ink = inks.get(id) || { id, kind: "ink", lines: [] }; inks.set(id, ink);
  const all = [{ id: line.id, t: lineText(line), dir: line.dir, c: line.words.filter((w) => w.c).length, img: c.toDataURL("image/jpeg", 0.7) }, ...ink.lines.filter((l) => l.id !== line.id)];
  let room = 180000; ink.lines = all.filter((l, i) => i < 10 && (room -= l.img.length) > 0); store.save(ink);
}
/** The choices for a word: Claude's other readings of it, what this person corrected the same reading to before,
 *  and (alike) what other words on the page say whose ink looks like this one's. */
function choicesFor(w, alike = []) {
  const past = pastFixes(writerOf(state.doc)?.fixes, w.t).slice(0, 2), readings = (w.k && w.k < INK_ROUND ? (w.c ? w.a.slice(0, 1) : []) : w.a || []).filter((x) => x && x !== w.t && !onlyMarks(x) && !isStarred(x));
  const said = readings.map((t) => ({ t, first: t === w.f })), all = [...said.slice(0, 1), ...past.map((t) => ({ t, past: true })), ...said.slice(1, 3), ...alike.map((t) => ({ t, alike: true })), ...said.slice(3)], seen = new Set([w.t]);
  return all.filter((o) => !seen.has(o.t) && seen.add(o.t)).slice(0, 5);
}

// ---------- The panel for a word ----------
function openWord(page, line, i, { review = false } = {}) {
  closePanel();
  const w = line.words[i]; if (!w) return;
  const keys = matchMedia("(hover:hover)").matches; // a phone's keyboard comes up only when the field is touched
  const sel = (state.sel = { page, line, i, word: w, ctl: new AbortController() }); state.review = review;
  const zoom = el("div", { className: "zoom", hidden: true }), opts = el("div", { className: "opts" });
  const say = el("input", { id: "say", value: w.t, autocomplete: "off", spellcheck: false, ariaLabel: "The word" });
  say.setAttribute("autocapitalize", "off"); say.setAttribute("autocorrect", "off");
  const turn = () => { say.dir = way(hasHebrew(say.value) ? "R" : hasLatin(say.value) ? "L" : line.dir); };
  turn(); say.oninput = turn;
  const take = (text) => {
    if (sel.done) return; sel.done = true;
    const at = line.words.indexOf(w); if (at < 0 || current(page, line) !== line) return closePanel(); // the line was read again meanwhile
    const next = setWord(page, line, at, text);
    if (review) nextUnsure(page, line, next); else closePanel();
  };
  const form = el("form", {}, say, el("button", { className: "main", textContent: review ? "Right, next" : "Save" })); form.onsubmit = (e) => { e.preventDefault(); take(keepMarks(w.t, say.value)); };
  const pick = () => { const p = wordParts(say.value); say.setSelectionRange(p.pre.length, p.pre.length + p.core.length); }; // typing replaces the word, not the comma or bracket on it
  const look = el("button", { textContent: "Look closer", onclick: () => closer() });
  const other = line.words.findIndex((x, k) => k > i && !onlyMarks(x.t));
  const acts = el("div", { className: "row acts" }, look, el("button", { textContent: "Delete word", onclick: () => take("") }),
    other > 0 ? el("button", { textContent: "Swap with next word", onclick: () => { keepUndo(page); const b = lineText(line); [line.words[i], line.words[other]] = [line.words[other], line.words[i]]; closePanel(); lineChanged(page, line, b); } }) : null);
  let busy = false;
  const draw = () => {
    const list = choicesFor(w, lookAlikes(page.lines, line, w)); sel.choices = list.map((o) => o.t);
    opts.replaceChildren(...list.map((o) => { const b = el("button", { type: "button", onclick: () => take(o.t) }, el("bdi", { textContent: o.t }), o.past || o.alike || o.first ? el("small", { textContent: o.past ? "your correction" : o.first ? "what was read at first" : "looks like one on this page" }) : null); b.dataset.t = o.t; return b; }),
      ...(busy ? [el("p", { textContent: list.length ? "Getting more choices…" : "Claude is looking closely at this word…" })] : sel.err ? [el("p", { textContent: sel.err })] : list.length || w.k !== INK_CLOSE ? [] : [el("p", { textContent: "Claude sees no other reading of these strokes." })]));
    look.hidden = busy || !line.box || w.k === INK_CLOSE || onlyMarks(w.t);
  };
  sel.fresh = () => { draw(); place(sel); }; // choices came from the page's round
  /** Ask Claude for more readings of just this word. */
  const closer = async () => {
    if (busy) return; busy = true; sel.err = ""; draw();
    try {
      const canvas = await pageCanvas(page), box = canvas && wordBox(canvas, line, w.s); if (!box) throw { code: "none" };
      const got = await readWord(canvas, line, box, { lang: langOf(page), writer: writerOf(docOf(page)), lines: readLinesOf(page), signal: sel.ctl.signal });
      giveChoices(w, got, INK_CLOSE); store.save(page);
    } catch (e) { sel.err = e?.code === "none" ? "This word couldn't be found in the picture. Type it here." : e?.code === "cancelled" ? "" : errorText(e); }
    busy = false; if (state.sel === sel) { draw(); place(sel); }
  };
  $("panel").className = ""; $("panel").replaceChildren(zoom, opts, form, acts, ...(review && keys ? [el("p", { className: "keys", textContent: "Enter: right, go on. ↓: next choice. Tab: skip. Esc: stop." })] : []));
  $("panel").onkeydown = (e) => {
    if (e.key === "Escape") { e.preventDefault(); closePanel(); }
    else if (e.key === "Tab" && review) { e.preventDefault(); nextUnsure(page, line, i + 1); }
    else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && e.target === say && sel.choices.length) {
      e.preventDefault(); const l = [w.t, ...sel.choices], k = l.indexOf(say.value);
      say.value = l[(Math.max(0, k) + (e.key === "ArrowDown" ? 1 : l.length - 1)) % l.length]; turn(); pick();
      opts.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.t === say.value));
    }
  };
  draw(); $("panel").hidden = false; place(sel); markSelected();
  if (keys) { say.focus({ preventScroll: true }); pick(); }
  (async () => { // the word, enlarged
    const canvas = await pageCanvas(page), b = canvas && wordBox(canvas, line, w.s); if (!b || state.sel !== sel) return;
    zoom.replaceChildren(cropLine(canvas, { top: line.box.top, bottom: line.box.bottom, left: Math.max(0, b.left - 6), right: Math.min(1000, b.right + 6) })); zoom.hidden = false; place(sel);
  })();
  // Fewer than five choices ready: get them now, after a moment (someone may just be passing by).
  if (choicesFor(w).length < 5 && w.k !== INK_CLOSE && line.box && !onlyMarks(w.t)) { busy = true; draw(); setTimeout(() => { busy = false; if (state.sel !== sel) return; if (choicesFor(w).length < 5) closer(); else sel.fresh(); }, review ? 700 : 250); }
  if (!lookOf(line, w.s) && line.box && page.status === "done") study(page).then(() => { if (state.sel === sel && !sel.done && lookAlikes(page.lines, line, w).length) sel.fresh(); });
  if (!state.reading) getChoices(page, true); // a page read earlier, or whose round was cut short
}
/** Put the panel under its word (on a phone it sits at the bottom of the screen). */
function place(sel) {
  const p = $("panel"), a = sel.anchor || rowOf(sel.line)?.querySelector(`.w[data-i="${sel.i}"]`); if (!a) return;
  const r = a.getBoundingClientRect(), w = p.offsetWidth;
  p.style.left = Math.max(8, Math.min(document.documentElement.clientWidth - w - 8, r.left + r.width / 2 - w / 2)) + scrollX + "px"; p.style.top = r.bottom + scrollY + 8 + "px";
  if (sel.anchor) return;
  const row = rowOf(sel.line).getBoundingClientRect(), top = $("docView").querySelector(".bar").getBoundingClientRect().bottom + 8, need = matchMedia("(max-width:600px)").matches ? p.offsetHeight + 16 : 16, bottom = need > 16 ? row.bottom : p.getBoundingClientRect().bottom;
  const by = row.top < top ? row.top - top : bottom > innerHeight - need ? Math.min(row.top - top, bottom - innerHeight + need) : 0;
  const hidden = need > 16 ? Math.max(0, r.bottom + 6 - by - (innerHeight - need)) : 0; // on a small screen the word itself comes first
  if (by + hidden) scrollBy({ top: by + hidden, behavior: "instant" });
}
function closePanel() {
  state.sel?.ctl?.abort(); state.sel = null; state.review = false;
  $("panel").hidden = true; $("panel").replaceChildren(); markSelected(); for (const x of $("both").querySelectorAll(".sel")) x.classList.remove("sel");
}
document.addEventListener("pointerdown", (e) => { if (!$("panel").hidden && !e.target.closest("#panel,.w,.c,.dots,#next,#editNext,#toast,.pg>header button")) closePanel(); });
addEventListener("resize", () => state.sel && place(state.sel));

// ---------- The round of unsure words ----------
function unsureWords() { return docPages(state.doc).flatMap((page) => page.lines.flatMap((line) => line.words.map((w, i) => (isUnsure(w) ? { page, line, i } : null)).filter(Boolean))); }
function countUnsure() { const n = state.doc ? unsureWords().length : 0; $("next").disabled = !n; $("next").textContent = n ? `Check ${n} word${n > 1 ? "s" : ""}` : "All checked"; }
/** The next unsure word at or after word `i` of a line. */
function nextUnsure(page, line, i) {
  const all = unsureWords(), ps = state.doc.pages, pos = (x) => [ps.indexOf(x.page.id), x.page.lines.indexOf(x.line), x.i], from = page ? pos({ page, line, i }) : [0, 0, 0];
  const next = all.find((x) => { const a = pos(x); for (let k = 0; k < 3; k++) if (a[k] !== from[k]) return a[k] > from[k]; return true; });
  closePanel();
  if (next) openWord(next.page, next.line, next.i, { review: true });
  else toast(all.length ? `That was the last one. ${all.length} still to check.` : "Every word is checked.", "See the document", () => showView("text"));
}
$("next").onclick = () => { if (state.view !== "check") showView("check"); nextUnsure(); };

// ---------- Menus for a line and a page ----------
function menu(anchor, items) {
  closePanel();
  state.sel = { anchor, ctl: null, line: {}, i: -1 };
  $("panel").className = "menu"; $("panel").onkeydown = (e) => { if (e.key === "Escape") closePanel(); };
  $("panel").replaceChildren(...items.filter(Boolean).map(([t, f]) => el("button", { textContent: t, onclick: () => { closePanel(); f(); } })));
  $("panel").hidden = false; place(state.sel); $("panel").querySelector("button")?.focus({ preventScroll: true });
}
function lineMenu(page, line, anchor) {
  if (!page.lines.includes(line)) return;
  const change = (f) => () => { keepUndo(page); const b = lineText(line); f(); lineChanged(page, line, b); };
  menu(anchor, [
    ["Type this line yourself", () => typeLine(page, line)],
    line.box && ["Read this line again", () => readLineAgain(page, line)],
    lang() === "mix" && [line.dir === "L" ? "This line is right to left" : "This line is left to right", change(() => { const to = line.dir === "L" ? "R" : "L"; line.words = splitMarks(joinMarks(line.words, line.dir), to); line.dir = to; })],
    ["Add a line under it", () => { keepUndo(page); const l = { ...newLine(page, null), dir: line.dir, st: "empty" }; page.lines.splice(page.lines.indexOf(line) + 1, 0, l); store.save(page); renderPage(page); typeLine(page, l); }],
    ["Delete this line", () => { keepUndo(page); const b = lineText(line), f = state.doc.final, where = placeIn(state.doc, line); page.lines.splice(page.lines.indexOf(line), 1); if (f && b) { const k = findPara(f.paras, b, where), p = f.paras[k]; if (!p) f.behind = true; else if (p.text === b) f.paras.splice(k, 1); else p.text = p.text.replace(b, "").replace(/ {2,}/g, " ").trim(); store.save(state.doc); } store.save(page); tally(state.doc); renderPage(page); toast("Line deleted.", "Undo", undo); }],
  ]);
}
function pageMenu(page, anchor) {
  const other = lang() === "mix" ? "he" : "mix";
  const again = async (turned, as) => {
    if (page.lines.some((l) => l.words.length) && !(await askBox("Read this page again from the start? Your changes on it will be replaced.", { ok: "Read again" }))) return;
    const c = await pageCanvas(page); if (!c) return toast("The picture of this page isn't on this device.");
    let pic = c;
    if (turned) { pic = document.createElement("canvas"); pic.width = c.height; pic.height = c.width; const g = pic.getContext("2d"); g.translate(pic.width, 0); g.rotate(Math.PI / 2); g.drawImage(c, 0, 0); }
    state.undo = []; $("undo").disabled = true;
    if (as) { doc.lang = as; store.save(doc); }
    await setPicture(page, pic, doc.lang); if (!pages.has(page.id)) return;
    store.save(page); readPages(docOf(page) || doc, [page]);
  };
  const doc = state.doc, k = doc.pages.indexOf(page.id), move = (d) => () => { doc.pages.splice(k, 1); doc.pages.splice(k + d, 0, page.id); store.save(doc); renderCheck(); docPages(doc).forEach(renderPage); };
  const idle = page.status !== "reading";
  menu(anchor, [
    idle && ["Read this page again", () => again(false)],
    idle && [`Read it again as ${other === "mix" ? "English and Hebrew" : "Hebrew only"}`, () => again(false, other)],
    idle && ["The page is sideways: turn it", () => again(true)],
    k > 0 && ["Move the page up", move(-1)], k < doc.pages.length - 1 && ["Move the page down", move(1)],
    idle && ["Delete this page", async () => { if (!(await askBox("Delete this page and its text?", { ok: "Delete" }))) return; choosing.get(page.id)?.abort(); doc.pages.splice(doc.pages.indexOf(page.id), 1); pages.delete(page.id); state.undo = []; $("undo").disabled = true; if (doc.final?.pages?.includes(page.id)) doc.final.behind = true; store.save(doc); await store.forget(page); tally(doc); renderCheck(); showProgress(); }],
  ]);
}
/** Type over a whole line. Enter saves, Esc leaves it as it was. */
function typeLine(page, line) {
  const r = rowOf(line); if (!r || r.querySelector(".edit")) return;
  r.querySelector(".words,.quiet")?.remove();
  const t = el("textarea", { className: "edit", rows: 1, value: lineText(line), dir: way(line.dir), ariaLabel: "The line", spellcheck: false });
  const fit = () => { t.style.height = "auto"; t.style.height = t.scrollHeight + 4 + "px"; };
  let over = false;
  const end = (save) => {
    if (over) return; over = true;
    const text = stringWords(t.value, line.dir).join(" "), before = lineText(line); t.remove(); r.key = "";
    if (!save || text === line.words.map((w) => w.t).join(" ")) return renderPage(page);
    keepUndo(page);
    const { words, pairs } = retype(line.words, text); line.words = splitMarks(words, line.dir);
    if (!line.ai) line.ai = words.map((w, i) => ((w.s = i), w.t));
    lineChanged(page, line, before);
    (async () => { for (const [from, to, s] of pairs) await learn(page, line, s, from, to); })();
  };
  t.oninput = fit; t.onblur = () => end(true);
  t.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); end(true); } else if (e.key === "Escape") end(false); };
  r.append(t); fit(); t.focus(); t.setSelectionRange(t.value.length, t.value.length);
}

// ---------- The finished document ----------
const autoParas = (doc, flow = doc.flow) => paragraphs(docPages(doc).map((p) => p.lines), flow);
const paras = (doc) => doc.final?.paras || autoParas(doc);
function renderText() {
  const doc = state.doc, list = paras(doc);
  $("flow").value = doc.flow ? "flow" : "lines";
  $("page").replaceChildren(...(list.length ? list : [{ text: "", dir: lang() === "mix" ? "L" : "R" }]).map((p) => { const e = el("p", { dir: way(p.dir) }); if (p.text) e.textContent = p.text; else e.append(el("br")); return e; }));
  if (doc.flow && !doc.final) studyDoc(doc);
  drawEdited(); const b = $("behind"); b.hidden = !doc.final?.behind;
  if (!b.hidden) b.replaceChildren(el("span", { textContent: "Some words you changed under Check after editing here aren't in this document." }), el("button", { textContent: "Make the document again from Check", onclick: startOver }));
}
async function startOver() {
  const doc = state.doc, here = () => state.doc === doc; // the document may be closed while the question is open
  if (doc.final && !(await askBox("Make the document again from the checked lines? What you typed in the document itself will be lost.", { ok: "Make it again" }))) { if (here()) renderText(); return false; }
  if (!docs.has(doc.id)) return false;
  delete doc.final; store.save(doc); if (here()) renderText(); return true;
}
$("flow").onchange = async () => { const doc = state.doc, was = doc.flow; doc.flow = $("flow").value === "flow"; if (doc.final && !(await startOver())) doc.flow = was; if (!docs.has(doc.id)) return; store.save(doc); if (state.doc === doc) renderText(); };
/** Look at how a page's writing stands and what its words look like (kept with its lines; once for each reading). */
const studies = new Map();
function study(page) {
  let s = studies.get(page.id); if (s) return s;
  s = (async () => { const canvas = await pageCanvas(page).catch(() => null); if (canvas && (await studyPage(canvas, page.lines.slice(), () => pages.get(page.id) === page && page.status !== "reading"))) store.save(page); })().catch(console.warn).finally(() => studies.delete(page.id));
  studies.set(page.id, s); return s;
}
/** Look at the pages of a document that haven't been looked at yet, one after the other. Resolves how many there were. */
async function lookAt(doc) {
  const todo = docPages(doc).filter((p) => p.status === "done" && p.lines.some((l) => l.box && l.ai?.length && l.words.length && !l.m) && !unseen.has(p));
  for (const p of todo) { unseen.add(p); await study(p); }
  await Promise.all(docPages(doc).map((p) => studies.get(p.id))); return todo.length;
}
/** The paragraphs of a document whose pages haven't been looked at yet: once they have, it is shown again. */
async function studyDoc(doc) {
  if (!(await lookAt(doc))) return;
  if (state.doc === doc && state.view === "text" && doc.flow && !doc.final && !textTimer) renderText();
}
const unseen = new WeakSet(); // asked once: a line may have no ink to go by
let textTimer = 0;
function readText() { // what stands in the document now
  textTimer = 0;
  const doc = state.doc; if (!doc) return;
  const kids = [...$("page").childNodes].filter((n) => n.nodeType === 1 || n.textContent.trim());
  const list = kids.flatMap((n) => { const t = (n.innerText ?? n.textContent).replace(/\u00a0/g, " ").replace(/\n$/, ""); return t.split("\n").map((text) => ({ text, dir: n.dir === "ltr" ? "L" : n.dir === "rtl" ? "R" : mainWay(text) })); });
  doc.final = { paras: list, pages: doc.final?.pages || docPages(doc).filter((p) => p.status === "done").map((p) => p.id), ...(doc.final?.behind ? { behind: true } : {}) }; store.save(doc);
}
$("page").oninput = () => { for (const n of $("page").children) if (!n.dir) n.dir = way(mainWay(n.textContent)); clearTimeout(textTimer); textTimer = setTimeout(readText, 400); };
$("page").onpaste = (e) => { e.preventDefault(); document.execCommand("insertText", false, e.clipboardData.getData("text/plain")); };
const settle = () => { if (textTimer) { clearTimeout(textTimer); readText(); } };
const fileName = () => (state.doc.title || "Notes").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").trim().slice(0, 100) || "Notes";
const plainText = () => paras(state.doc).map((p) => p.text).join("\n");
async function saveFile(name, data) {
  const downloads = await window.claude?.use("downloads").catch(() => null);
  if (!downloads) return toast("Files can't be saved from this view. Use Copy, or open the page on claude.ai in a browser.");
  try { await downloads.save({ filename: name, data }); }
  catch (e) { if (e?.code !== "declined") toast(e?.code === "rate_limited" ? "Another file is still waiting for your answer." : "The file couldn't be saved here. Use Copy, or open the page in a browser."); }
}
$("word").onclick = () => { settle(); saveFile(fileName() + ".docx", wordFile("", paras(state.doc))); };
/** The same words set like a page of a sefer, always in paragraphs. The letters come along in the file. */
let seferRulers = null;
/** What stands on top of the sefer page. Kept with the document; a new one starts with the sefer's name last used. */
function askSefer(doc, list) {
  const d = $("seferBox"), was = doc.sefer || {}, head = isHeading(list) ? list[0].text.trim() : "", named = [...docs.values()].filter((x) => x.sefer?.name).sort((a, b) => b.updated - a.updated)[0];
  $("seferName").value = was.name ?? named?.sefer.name ?? ""; $("seferDaf").value = was.daf || ""; $("seferFrom").value = was.from || 1;
  $("seferTitle").value = was.head === head ? was.title : head; // the text's own heading, until another is typed
  $("seferTitle").disabled = $("seferMiddle").checked = !!was.middle; d.returnValue = ""; d.showModal();
  return new Promise((ok) => { d.onclose = () => {
    if (d.returnValue !== "ok") return ok(null);
    const said = (id) => $(id).value.trim().replace(/\s+/g, " "), top = { name: said("seferName"), daf: said("seferDaf"), title: said("seferTitle"), head, middle: $("seferMiddle").checked, from: Math.min(999, Math.max(1, Math.round(+$("seferFrom").value) || 1)) };
    if (docs.has(doc.id) && JSON.stringify(top) !== JSON.stringify(doc.sefer)) { doc.sefer = top; store.save(doc); }
    ok(top);
  }; });
}
$("seferMiddle").onchange = () => { $("seferTitle").disabled = $("seferMiddle").checked; };
$("sefer").onclick = async () => {
  settle(); const doc = state.doc, name = fileName(), list = doc.final?.paras || autoParas(doc, true), top = await askSefer(doc, list); if (!top) return;
  const fonts = await import(new URL("sefer-font.js", document.baseURI).href).catch(() => null);
  const kinds = fonts && { square: fonts.square, bold: fonts.bold, rashi: fonts.rashi }; seferRulers ||= seferRuler(kinds);
  saveFile(name + ".docx", seferFile(list, kinds, await seferRulers, { rashi: $("letters").value === "rashi", name: top.name, daf: top.daf, title: top.middle ? "" : top.title, first: top.from }));
};
$("letters").value = remember("hw-letters") === "rashi" ? "rashi" : "square";
$("letters").onchange = () => remember("hw-letters", $("letters").value);
$("plain").onclick = () => { settle(); saveFile(fileName() + ".txt", "\ufeff" + plainText()); };
$("copy").onclick = async () => { settle(); try { await navigator.clipboard.writeText(plainText()); toast("Copied."); } catch { getSelection().selectAllChildren($("page")); toast("Selected. Press Ctrl+C (Cmd+C on a Mac) to copy."); } };

// ---------- Documents ----------
function showView(v) {
  settle(); closePanel(); state.view = v;
  $("checkView").hidden = v !== "check"; $("textView").hidden = v !== "text";
  $("tabCheck").ariaSelected = v === "check"; $("tabText").ariaSelected = v === "text";
  if (v === "text") { renderText(); showEdit(editOpen && !!editOf(state.doc)); }
}
$("tabCheck").onclick = () => showView("check"); $("tabText").onclick = () => showView("text");
/** What a document's entry in the list says: how many words are still to be checked and, when none is
 *  left, how many of 100 words had been read right. */
function tally(doc) {
  if (!doc || !docs.has(doc.id)) return;
  const ps = docPages(doc); if (!ps.length) return;
  const words = ps.flatMap((p) => p.lines.flatMap((l) => l.words)).filter((w) => !onlyMarks(w.t)), unsure = words.filter(isUnsure).length;
  const right = !unsure && words.some((w) => w.ok) && ps.every((p) => p.status === "done") ? Math.floor((100 * words.filter((w) => !w.c).length) / words.length) : undefined;
  if (doc.unsure !== unsure || doc.right !== right) { doc.unsure = unsure; if (right === undefined) delete doc.right; else doc.right = right; store.save(doc); }
}
async function openDoc(doc) {
  if (state.doc !== doc) { state.undo = []; $("undo").disabled = true; }
  if (state.doc !== doc) editOpen = false; state.doc = doc; remember("hw-doc", doc.id); progressNote = "";
  $("homeView").hidden = true; $("docView").hidden = false; $("title").value = doc.title; $("checkView").replaceChildren(); docPages(doc).forEach(upgrade);
  showView("check"); renderCheck(); showProgress(); scrollTo(0, 0);
  if (doc.pages.some((id) => !pages.has(id)) || !doc.fresh) await loadPages(doc);
  if (state.doc?.id !== doc.id) return;
  for (const p of docPages(doc)) { await widenPage(p).catch(console.warn); if (p.ask && p.status === "done" && !state.reading) getChoices(p); await findStrays(p).catch(console.warn); if (state.doc?.id !== doc.id) return; } // a round that was cut short; writing that was passed over
}
/** A document's pages from the account (another device's work), when newer than here. */
async function loadPages(doc) {
  if (!store.db) return;
  doc = docs.get(doc.id); const missing = doc.pages.some((id) => !pages.has(id));
  if (missing && state.doc === doc) notice("Opening…");
  try {
    const got = await store.accountPages(doc.id);
    for (const p of got) {
      const here = pages.get(p.id), s = $("checkView").querySelector(`[data-page="${p.id}"]`), busy = here && (here.status === "reading" || choosing.has(p.id) || state.sel?.page === here || s?.querySelector(".edit"));
      if (p.kind !== "page" || busy || (here && p.updated <= here.updated)) continue;
      calm(p); upgrade(p); pages.set(p.id, p); store.keepLocal(p); s?.remove(); if (here?.asset !== p.asset) canvases.delete(p.id);
      if (here) { state.undo = state.undo.filter((u) => u.page !== here); $("undo").disabled = !state.undo.length; }
    }
    if (!got.cached) Object.defineProperty(doc, "fresh", { value: true, enumerable: false, configurable: true });
  } catch (e) { console.warn(e); if (missing) toast("This document couldn't be loaded from your account. Check the connection and open it again."); }
  if (state.doc?.id === doc.id) { renderCheck(); showProgress(); }
}
/** Pages read before marks beside a phrase in the other language stood on their own: put in order once. */
function upgrade(p) {
  if (p.v >= 2) return; p.v = 2;
  const mix = langOf(p) === "mix", most = mix && p.lines.filter((l) => l.dir === "L").length * 2 > p.lines.length;
  for (const l of p.lines) {
    const first = l.words.find((w) => hasHebrew(w.t) || hasLatin(w.t));
    if (most && l.dir === "R" && first && hasLatin(first.t)) l.dir = "L"; // an English sentence shown from right to left
    l.words = splitMarks(l.words, l.dir); for (const w of l.words) if (w.k) w.k = w.a?.length >= 5 ? w.k : 0;
  }
}
/** Pages that were being read when the page was closed wait for "Continue reading". */
function calm(p) { if (p.status === "reading") p.status = p.lines.length && !p.lines.some((l) => l.st === "wait") ? "done" : "paused"; for (const l of p.lines) if (l.old) { l.words = l.old; l.st = "done"; delete l.old; } }
function goHome() { settle(); closePanel(); state.doc = null; $("checkView").replaceChildren(); remember("hw-doc", ""); $("docView").hidden = true; $("homeView").hidden = false; renderHome(); scrollTo(0, 0); }
$("homeBtn").onclick = goHome;
$("title").onchange = () => { if (!state.doc) return; state.doc.title = $("title").value.trim() || "Notes"; $("title").value = state.doc.title; store.save(state.doc); };
$("title").onkeydown = (e) => { if (e.key === "Enter") e.target.blur(); };
let addTo = null;
$("more").onclick = () => { addTo = state.doc; $("files").click(); };
$("del").onclick = async () => {
  const doc = state.doc; if (!(await askBox(`Delete “${doc.title}” with its pages and text? This can't be undone.`, { ok: "Delete" }))) return;
  const list = docPages(doc); if (list.some((p) => p.status === "reading")) state.reading?.ctl.abort();
  for (const p of list) choosing.get(p.id)?.abort();
  dropEdit(doc); goHome(); docs.delete(doc.id); store.gone.add(doc); store.dirty.delete(doc.id); for (const p of list) pages.delete(p.id); renderHome();
  await Promise.all(list.map((p) => store.forget(p)));
  store.save({ id: doc.id, kind: "doc", deleted: true }); // so another device doesn't bring it back
};
function renderHome() {
  const list = [...docs.values()].sort((a, b) => b.created - a.created);
  $("noDocs").hidden = !!list.length;
  $("docs").replaceChildren(...list.map((d) => el("li", {}, el("button", { onclick: () => openDoc(d) }, el("b", {}, el("bdi", { textContent: d.title })), el("span", { textContent: `${d.pages.length} page${d.pages.length === 1 ? "" : "s"}${d.unsure ? `, ${d.unsure} to check` : d.right !== undefined ? `, checked: ${d.right}% was read right` : ""} · ${new Date(d.created).toLocaleDateString()}` })))));
  renderWriters();
}

// ---------- Whose handwriting ----------
function currentWriter() {
  // The first person has the same id on every device, and is saved only once there is something to
  // remember, so a new device never puts an empty one over what was learned.
  if (!writers.has("w-me")) writers.set("w-me", { id: "w-me", kind: "writer", name: "My handwriting", fixes: {}, samples: [], created: 0, updated: 0 });
  return writers.get(remember("hw-writer")) || writers.get("w-me");
}
function addWriter(name) { const w = { id: newId("w"), kind: "writer", name, fixes: {}, samples: [], created: Date.now() }; writers.set(w.id, w); store.save(w); return w; }
function renderWriters() {
  const now = currentWriter();
  $("writer").replaceChildren(...[...writers.values()].sort((a, b) => a.created - b.created).map((w) => el("option", { value: w.id, textContent: w.name, selected: w === now })), el("option", { value: "+", textContent: "Another person…" }));
  const list = recentFixes(now.fixes, 200), mixed = confusions(now.fixes, 6).filter(([a, b, n]) => n > 1 && a && b);
  $("learnt").hidden = !list.length;
  $("sofar").textContent = `${list.length} correction${list.length === 1 ? "" : "s"} so far for ${now.name === "My handwriting" ? "your handwriting" : now.name}.` + (mixed.length ? " Letters most often mixed up:" : "");
  $("mixed").replaceChildren(...mixed.map(([a, b, n]) => el("li", {}, el("bdi", { textContent: b }), " read as ", el("bdi", { textContent: a }), ` (${n} times)`)));
  $("fixes").replaceChildren(...list.map(([a, b]) => el("li", {}, el("bdi", { textContent: a }), " → ", el("bdi", { textContent: b }), el("button", { textContent: "Forget", onclick: () => { now.fixes[a] = now.fixes[a].filter((f) => f.to !== b); if (!now.fixes[a].length) delete now.fixes[a]; now.samples = now.samples.filter((s) => s.from !== a || s.t !== b); now.updated ||= 1; store.save(now); renderWriters(); } }))));
}
$("writer").onchange = async () => {
  if ($("writer").value === "+") { const name = await askBox("Whose handwriting is it?", { ok: "Add", input: "" }); if (name) remember("hw-writer", addWriter(name).id); }
  else remember("hw-writer", $("writer").value);
  renderWriters();
};
for (const r of document.querySelectorAll("input[name=lang]")) r.onchange = () => remember("hw-lang", r.value);
if (remember("hw-lang") === "mix") $("langMix").checked = true;

// ---------- Files in ----------
$("choose").onclick = (e) => { e.stopPropagation(); addTo = null; $("files").click(); };
$("drop").onclick = () => { addTo = null; $("files").click(); };
$("files").onclick = (e) => e.stopPropagation();
$("files").onchange = () => { const f = [...$("files").files]; $("files").value = ""; if (f.length) addFiles(f, addTo); };
addEventListener("dragover", (e) => { if (e.dataTransfer?.types.includes("Files")) { e.preventDefault(); $("drop").classList.add("over"); } });
addEventListener("dragleave", (e) => { if (!e.relatedTarget) $("drop").classList.remove("over"); });
addEventListener("drop", (e) => { if (!e.dataTransfer?.files.length) return; e.preventDefault(); $("drop").classList.remove("over"); addFiles(e.dataTransfer.files, state.doc); });
addEventListener("paste", (e) => { const f = [...(e.clipboardData?.files || [])]; if (f.length && !e.target.closest?.("#page,input,textarea")) { e.preventDefault(); addFiles(f, state.doc); } });
addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z" && state.doc && state.view === "check" && !e.target.closest?.("input,textarea") && state.undo.length) { e.preventDefault(); undo(); } });

// ---------- Backups ----------
const dataUrl = (b) => new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(b); });
const dataBlob = (u) => { const [h, b] = u.split(","), s = atob(b), a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return new Blob([a], { type: h.match(/data:([^;]+)/)?.[1] || "image/jpeg" }); };
$("backUp").onclick = async () => {
  toast("Putting the backup together…");
  for (const d of docs.values()) if (d.pages.some((id) => !pages.has(id))) await loadPages(d);
  const parts = [`{"app":"handwriting-claude","version":1,"writers":${JSON.stringify([...writers.values()])},"inks":${JSON.stringify([...inks.values()])},"edits":${JSON.stringify([...edits.values()].filter((x) => docs.has(x.doc)))},"docs":${JSON.stringify([...docs.values()])},"pages":[`]; let n = 0;
  for (const d of docs.values()) for (const p of docPages(d)) { const b = await store.picture(p); parts.push((n++ ? "," : "") + JSON.stringify({ ...p, asset: null, picture: b ? await dataUrl(b) : null })); }
  parts.push("]}");
  await saveFile(`handwriting-backup-${new Date().toLocaleDateString("en-CA")}.json`, new Blob(parts, { type: "application/json" }));
};
$("bringIn").onclick = () => $("backupFile").click();
$("backupFile").onchange = async () => {
  const f = $("backupFile").files[0]; $("backupFile").value = ""; if (!f) return;
  let data; try { data = JSON.parse(await f.text()); } catch { return toast("That file isn't a backup."); }
  try {
    const n = data?.app === "handwriting-claude" ? await bringOwn(data) : Array.isArray(data?.docs) && Array.isArray(data?.writers) ? await bringOld(data) : -1;
    if (n < 0) return toast("That file isn't a backup.");
    renderHome(); toast(`Brought in ${n} document${n === 1 ? "" : "s"} and the corrections.`);
  } catch (e) { console.warn(e); renderHome(); toast("The backup is damaged; only part of it could be brought in."); }
};
async function bringOwn(data) {
  for (const w of data.writers) {
    const have = writers.get(w.id); if (!have) { writers.set(w.id, w); store.save(w); continue; }
    for (const [from, l] of Object.entries(w.fixes || {})) for (const f of l) { const at = (have.fixes[from] ||= []); if (!at.some((x) => x.to === f.to)) at.push(f); }
    have.samples = [...have.samples, ...(w.samples || []).filter((s) => !have.samples.some((x) => x.t === s.t && x.from === s.from))].slice(0, 30); if (w.habits) have.habits = { ...w.habits, ...have.habits }; store.save(have);
  }
  for (const k of data.inks || []) if (!inks.has(k.id)) { inks.set(k.id, k); store.save(k); }
  for (const { picture, ...p } of data.pages) if (!pages.has(p.id)) { calm(p); pages.set(p.id, p); if (picture) await store.savePicture(p, dataBlob(picture)); store.save(p); }
  const fresh = data.docs.filter((d) => !docs.has(d.id)), n = fresh.length; for (const d of fresh) { docs.set(d.id, d); store.save(d); }
  for (const x of data.edits || []) if (fresh.some((d) => d.id === x.doc)) { edits.set(x.id, x); store.save(x); }
  return n;
}
/** A backup of the earlier converter: its pages with their lines, and what it learned. */
async function bringOld(data) {
  const who = new Map();
  for (const o of data.writers) {
    const w = [...writers.values()].find((x) => x.name === o.name) || (data.writers.length === 1 ? currentWriter() : null) || addWriter(o.name || "My handwriting"); who.set(o.id, w);
    for (const [from, x] of Object.entries(o.memory?.fixes || {})) if (x?.to) learnFix(w.fixes, from, x.to, Date.parse(x.at) || Date.now());
    for (const e of o.wordExamples || []) if (typeof e.crop === "string" && w.samples.length < 30) w.samples.push({ t: e.text, from: e.misread, img: e.crop });
    store.save(w);
  }
  const mixed = /english|mixed/i.test(data.app || ""); let n = 0;
  for (const o of data.docs) {
    const id = "d-old-" + String(o.id).replace(/[^\w-]/g, "").slice(0, 60); if (docs.has(id)) continue;
    const doc = { id, kind: "doc", title: o.title || o.name || "Notes", lang: mixed ? "mix" : "he", writer: (who.get(o.writerId) || currentWriter()).id, pages: [], created: Date.parse(o.createdAt || o.updatedAt || "") || Date.now(), flow: false };
    for (const q of o.pages || []) {
      if (typeof q.image !== "string") continue;
      const page = { id: newId("p"), kind: "page", doc: id, status: "done", lines: (q.lines || []).map((l) => {
        const t = answerWords((l.text || "").replace(/[⟦⟧]/g, "")), dir = l.dir === "ltr" ? "L" : l.dir === "rtl" ? "R" : mixed ? mainWay(l.text || "") : "R";
        return { id: newId("l"), box: l.top != null ? { top: l.top, bottom: l.bottom, left: l.left ?? 0, right: l.right ?? 1000 } : null, dir, words: t, ai: t.map((w) => w.t), st: t.length ? "done" : "empty" };
      }) };
      if (!page.lines.length) page.status = "waiting", page.noLines = true;
      await store.savePicture(page, dataBlob(q.image)); pages.set(page.id, page); store.save(page); doc.pages.push(page.id);
    }
    docs.set(id, doc); store.save(doc); n++;
  }
  return n;
}

// ---------- Start ----------
addEventListener("pagehide", () => { settle(); store.flush(); });
document.addEventListener("visibilitychange", () => { if (document.hidden) { settle(); store.flush(); } });
const takeItem = (i) => {
  const m = i.kind === "doc" ? docs : i.kind === "writer" ? writers : i.kind === "ink" ? inks : i.kind === "edit" ? edits : i.kind === "page" ? pages : null; if (!m) return;
  if (i.deleted) m.delete(i.id); else m.set(i.id, i);
};
const start = async () => {
  const local = await store.localItems(), here = new Map(local.map((i) => [i.id, i]));
  for (const i of local) { if (i.kind === "page") calm(i); takeItem(i); }
  renderHome();
  const last = docs.get(remember("hw-doc")); if (last && !state.doc) openDoc(last);
  let account = false;
  try {
    account = await store.connect();
    if (account) {
      for (const i of await store.accountItems()) {
        const h = here.get(i.id), live = kept(i.id);
        here.delete(i.id);
        if (Math.max(h?.updated || 0, live?.updated || 0) >= i.updated) { if ((live || h).updated > i.updated) store.push(live || h); continue; }
        takeItem(i); store.keepLocal(i);
        if (state.doc?.id === i.id && !i.deleted) { state.doc = docs.get(i.id); $("title").value = i.title; } else if (state.doc?.id === i.id) goHome();
      }
      for (const i of here.values()) if (i.sent !== i.updated) await store.push(kept(i.id) || pages.get(i.id) || i); // made here while the account couldn't be reached
      for (const p of pages.values()) if (!p.asset && docs.has(p.doc)) store.picture(p);
      if (state.doc) loadPages(state.doc);
    }
  } catch (e) { console.warn("Account storage:", e); }
  if (!state.doc) renderHome();
  $("saved").textContent = account ? "Saved in your Claude account" : "Saved on this device";
};
