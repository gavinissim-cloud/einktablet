// "Edit my notes": the person's words beside the edited ones, every change numbered, with yes or no for each.
// What was changed, and why, is notes.js's work; here it is asked for, shown, kept and put into the document.
//
// Kept for each document: {id: "edit-…", kind: "edit", doc, from: [{text, dir}] (the person's words), list: changes,
//   todo: paragraphs still to go over, looked: compared with the handwriting, habits: [{t, better, ns}],
//   back: {final, flow} (the document before the edited words were put in it), used: what was put in it}
"use strict";

let editRun = null; // {doc, item, ctl, step}: one document at a time
let editOpen = false, editError = "";
const editOf = (doc) => (doc ? edits.get("edit-" + doc.id) : null);
const nowParas = (doc) => (doc.final?.paras || autoParas(doc, true)).filter((p) => p.text.trim());
/** A short number for a text, to see later whether it is still the same. */
function markOf(list) { let a = 5381, b = 52711; for (const c of list.map((p) => p.text.trim()).filter(Boolean).join("\n")) { const k = c.codePointAt(0); a = (a * 33) ^ k; b = (b * 31 + k) | 0; } return (a >>> 0).toString(36) + (b >>> 0).toString(36); }
/** Is the document still the one that was edited (or the edited one itself)? */
const isSame = (doc, item) => { const now = markOf(nowParas(doc)); return now === markOf(item.from) || now === item.used; };
const isLive = (c) => c.n && c.say === undefined;

// ---------- Going over the notes ----------
$("edit").onclick = () => { settle(); if (editOf(state.doc)) showEdit(true); else return startEdit(state.doc); };
async function startEdit(doc) {
  if (editRun) return toast("Another document is still being edited. Wait until it is done.");
  if (docPages(doc).some((p) => p.status === "reading")) return toast("The pages are still being read. Edit when they are done.");
  const left = docPages(doc).flatMap((p) => p.lines.flatMap((l) => l.words.filter(isUnsure))).length;
  if (left && !editOf(doc) && !(await askBox(`${left} word${left > 1 ? "s" : ""} on these pages ${left > 1 ? "aren't" : "isn't"} checked yet. If a word was read wrong, it may be taken for your mistake. Edit now anyway?`, { ok: "Edit now" }))) return;
  if (!doc.final) await lookAt(doc); // where the paragraphs are
  if (editRun || !docs.has(doc.id)) return;
  const from = nowParas(doc).map(({ text, dir }) => ({ text: text.trim(), dir })), old = editOf(doc); if (!from.length) return toast("There are no words to edit yet.");
  // What was gone over before stays; a paragraph that is the edited one already needs nothing.
  const done = old ? new Set(editedParas(old.from, old.list).map((p) => p.text)) : new Set(), list = [], todo = [];
  from.forEach((q, p) => {
    const k = old ? old.from.findIndex((x, i) => x.text === q.text && !old.todo.includes(i)) : -1;
    if (k >= 0) list.push(...old.list.filter((c) => c.p === k).map((c) => ({ ...c, p }))); else if (!done.has(q.text)) todo.push(p);
  });
  const item = { id: "edit-" + doc.id, kind: "edit", doc: doc.id, from, list: numberEdits(list), todo, ...(old?.back ? { back: old.back } : {}) };
  edits.set(item.id, item); store.save(item);
  if (state.doc === doc) { if (state.view !== "text") showView("text"); showEdit(true); }
  await runEdit(doc, item);
}
/** Everything that is still to be done for these notes: the changes, the handwriting, the habits. */
async function runEdit(doc, item) {
  if (editRun) return toast("Another document is still being edited. Wait until it is done.");
  const run = (editRun = { doc, item, ctl: new AbortController(), step: "edit" }), signal = run.ctl.signal, words = item.from.map((q) => textWords(q.text)), here = () => edits.get(item.id) === item; editError = "";
  const step = (s) => { if (signal.aborted) throw { code: "cancelled" }; run.step = s; drawEdit(); };
  try {
    step("edit");
    if (item.todo.length) await askEdits(words, [...item.todo], { lang: doc.lang, signal,
      onRows: (rows) => { for (const r of rows) putIn(item.list, guard(words, r)); numberEdits(item.list); drawEditSoon(); },
      onPart: (done) => { item.todo = item.todo.filter((p) => !done.includes(p)); if (here()) store.save(item); drawEditSoon(); } });
    if (!item.looked) { step("look"); await lookEdits(doc, item, words, signal); settleLooks(item.list); numberEdits(item.list); item.looked = 1; if (here()) store.save(item); }
    if (!item.habits) { step("habits"); await findHabits(doc, item, words, signal); if (here()) store.save(item); }
  } catch (e) { if (e?.code !== "cancelled") { console.warn("Editing stopped:", e?.code, e?.message ?? e); editError = errorText(e).replace("What was read is kept", "What is done is kept").replace("declined to read", "declined to edit"); } else if (here()) editError = "Stopped. What is done is kept."; }
  finally { editRun = null; if (here()) store.save(item); drawEdit(); }
}
const linesOf = (doc) => docPages(doc).flatMap((page) => page.lines.filter((l) => l.words.length).map((line) => ({ page, line })));
/** Was it written so, or read wrong? Each changed word is compared with its place in the handwriting. */
async function lookEdits(doc, item, words, signal) {
  const placed = wordPlaces(words, linesOf(doc)), by = new Map();
  for (const c of item.list) {
    if (c.page || c.own || !c.to || c.a === c.b || !(c.kind === "fix" || c.look)) continue;
    const at = changePlace(c, placed, words[c.p].length); if (!at?.whole || !at.line.box) { if (c.look) c.page = "?"; continue; }
    if (at.line.words.slice(at.from, at.to).every((w) => w.ok)) { c.page = "old"; continue; } // the person checked these words, or typed them
    by.set(at.page, [...(by.get(at.page) || []), { c, was: words[c.p].slice(c.a, c.b).map(plainWord).join(" "), now: c.to, at }]);
  }
  for (const [page, list] of by) {
    const canvas = await pageCanvas(page), items = canvas ? list.map((x) => ({ ...x, line: x.at.line, box: boxOfWords(canvas, x.at.line, x.at.from, x.at.to) })).filter((x) => x.box) : [];
    if (items.length) await compareWords(canvas, items, { lang: doc.lang, writer: writerOf(doc), lines: readLinesOf(page), signal });
    for (const x of list) x.c.page ||= "?"; drawEditSoon();
  }
}
/** The mistakes that came up again and again, and how often they did in this person's other notes. */
async function findHabits(doc, item, words, signal) {
  const w = writerOf(doc), list = item.list.filter((c) => c.n && (c.kind === "fix" || c.kind === "add") && c.page !== "new" && c.say !== 0 && !c.own).slice(0, 200).map((c) => ({ n: c.n, was: words[c.p].slice(c.a, c.b).map(plainWord).join(" ") || "(nothing)", to: c.to || "(nothing)", why: c.why }));
  item.habits = list.length < 3 ? [] : await askHabits(list, Object.keys(w.habits || {}).slice(0, 20), signal);
  const all = (w.habits ||= {}), size = words.reduce((a, x) => a + x.length, 0);
  for (const h of Object.values(all)) delete h.seen[doc.id];
  for (const h of item.habits) { const k = (all[h.t] ||= { seen: {} }); k.better = h.better; k.seen[doc.id] = [h.ns.length, size, Date.now()]; }
  for (const [t, h] of Object.entries(all)) if (!Object.keys(h.seen).length) delete all[t];
  if (item.habits.length) store.save(w);
}
/** How a habit is going: compared with this person's notes edited before these. */
function habitTrend(doc, h) {
  const seen = writerOf(doc)?.habits?.[h.t]?.seen, now = seen?.[doc.id]; if (!now) return "";
  const before = Object.entries(seen).filter(([id, x]) => id !== doc.id && x[2] < now[2]).map(([, x]) => x); if (!before.length) return "";
  const n = before.reduce((a, x) => a + x[0], 0), size = before.reduce((a, x) => a + x[1], 0), rate = now[0] / now[1] / (n / size);
  return `In your notes before: ${n} time${n > 1 ? "s" : ""} in ${size} words. Here: ${now[0]} in ${now[1]}. ${rate < 0.75 ? "It is getting better." : rate > 1.33 ? "It came up more this time." : "About the same."}`;
}

// ---------- The two versions side by side ----------
function showEdit(on) { closePanel(); editOpen = on; for (const x of document.querySelectorAll("#textView>:not(#editView)")) x.classList.toggle("away", on); $("editView").hidden = !on; if (on) { drawEdit(); scrollTo(0, 0); } else if (state.doc) renderText(); }
let drawTimer = 0;
function drawEditSoon() { drawTimer ||= setTimeout(drawEdit, 180); }
const changeKey = (c) => `${c.p}.${c.a}.${c.b}`;
const nodesOf = (c) => [...$("both").querySelectorAll(`.c[data-k="${changeKey(c)}"]`)];
function drawEdit() {
  clearTimeout(drawTimer); drawTimer = 0;
  const doc = state.doc, item = editOf(doc); if (!editOpen || state.view !== "text") return;
  if (!item) return showEdit(false);
  const run = editRun?.item === item ? editRun : null, list = item.list, asks = list.filter((c) => c.kind === "ask"), open = asks.filter((c) => c.say === undefined), nums = list.filter((c) => c.n && c.kind !== "ask"), left = list.filter(isLive).length, stale = !run && !isSame(doc, item);
  // what is going on
  const say = run ? { edit: item.todo.length ? `Going over your notes: ${item.from.length - item.todo.length} of ${item.from.length} paragraphs done…` : "Going over your notes…", look: "Comparing the changed words with your handwriting…", habits: "Looking for what comes up again and again…" }[run.step] : stale ? "The document was changed after it was edited." : editError && (item.todo.length || !item.looked || !item.habits) ? editError : item.todo.length || !item.looked || !item.habits ? "These notes aren't finished yet." : "";
  $("editNote").hidden = !say;
  $("editNote").replaceChildren(el("span", { textContent: say }), run ? el("button", { textContent: "Stop", onclick: () => run.ctl.abort() }) : el("button", { className: "main", textContent: stale ? "Edit what changed" : "Continue", onclick: () => (stale ? startEdit(doc) : runEdit(doc, item)) }));
  $("editSay").textContent = nums.length || asks.length ? `${nums.length} change${nums.length === 1 ? "" : "s"}, ${asks.length} question${asks.length === 1 ? "" : "s"}. ${left ? `${left} you haven't looked at yet.` : "You looked at all of them."}` : run || item.todo.length ? "" : "Nothing needed changing.";
  $("editNext").disabled = !left; $("editNext").textContent = left ? `Go through ${left}` : "All looked at"; $("editUse").disabled = !!run || stale || !list.length;
  // questions
  $("asks").hidden = !open.length; $("asksHead").textContent = open.length === 1 ? "A question for you" : `${open.length} questions for you`;
  $("askList").replaceChildren(...open.map((c) => { const w = textWords(item.from[c.p].text); return el("li", {}, el("button", { onclick: () => openChange(c) }, el("b", { textContent: c.n }), el("bdi", { dir: way(item.from[c.p].dir) }, w.slice(Math.max(0, c.a - 3), c.a).join(" ") + " ", el("mark", { textContent: w.slice(c.a, c.b).join(" ") || "…" }), " " + w.slice(c.b, c.b + 3).join(" ")), ...(c.to ? [el("span", {}, "→ ", el("bdi", { textContent: c.to }))] : []), el("span", { textContent: c.why }))); }));
  // the notes
  const both = $("both"), rows = [...both.querySelectorAll(".two")]; both.dir = way(doc.lang === "mix" ? "L" : "R");
  item.from.forEach((q, p) => {
    const mine = list.filter((c) => c.p === p), wait = item.todo.includes(p), key = JSON.stringify([q, wait, mine]); let r = rows[p];
    if (!r) { r = el("div", { className: "two" }); both.append(r); } if (r.key === key) return; r.key = key;
    const w = textWords(q.text), side = (own) => el("p", { dir: way(q.dir), lang: q.dir === "R" ? "he" : "en" }, ...editPieces(w, mine, own).flatMap((x, i) => [i ? " " : "", x.c ? changeNode(x, own) : x.t]));
    const a = side(true), b = side(false); a.className = "own"; b.className = "new" + (wait && run ? " still" : ""); r.replaceChildren(a, b);
  });
  rows.slice(item.from.length).forEach((r) => r.remove());
  if (state.sel?.change) { const at = nodesOf(state.sel.change); if (at.length) { state.sel.anchor = at.find((x) => x.offsetParent) || at[0]; at.forEach((x) => x.classList.add("sel")); place(state.sel); } }
  // what comes up again and again
  const had = (item.habits || []).map((h) => ({ h, list: h.ns.map((n) => list.find((c) => c.n === n)).filter((c) => c && c.say !== 0 && !c.own) })).filter((x) => x.list.length > 1).sort((x, y) => y.list.length - x.list.length);
  $("habits").hidden = !had.length;
  $("habitList").replaceChildren(...had.map(({ h, list: l }) => el("li", {}, el("p", {}, el("b", { textContent: `${l.length} times: ` }), el("span", { textContent: h.t, dir: "auto" })), h.better ? el("p", {}, "Write: ", el("bdi", { textContent: h.better })) : null, el("p", { className: "small nums" }, "Numbers ", ...l.map((c) => el("button", { textContent: c.n, onclick: () => openChange(c) }))), ...[habitTrend(doc, h)].filter(Boolean).map((t) => el("p", { className: "small", textContent: t })))));
}
/** A change inside the text. On the person's side it shows what was there, on the other what stands there now. */
function changeNode({ t, c, put }, own) {
  const kind = c.kind === "ask" ? (c.say === undefined ? "ask" : isIn(c) ? "fix" : "no") : c.say === 0 ? "no" : c.kind;
  const e = el("span", { className: `c ${kind}${c.say === 1 ? " yes" : ""}`, tabIndex: 0, role: "button", onclick: () => openChange(c), onkeydown: (x) => { if (x.key === "Enter" || x.key === " ") { x.preventDefault(); openChange(c); } } });
  e.dataset.k = changeKey(c); const text = put ? bracketed(c) : t; if (text) e.append(el("span", { textContent: text }));
  if (c.n) e.append(el("sup", { textContent: c.n + (c.say === 1 ? "✓" : "") })); else if (!text) e.append(el("span", { textContent: "‸" }));
  return e;
}

// ---------- Yes or no ----------
function openChange(c, { review = false } = {}) {
  closePanel(); const doc = state.doc, item = editOf(doc), nodes = nodesOf(c); if (!item || !nodes.length) return;
  const words = textWords(item.from[c.p].text), mine = words.slice(c.a, c.b).join(" "), dir = way(item.from[c.p].dir), keys = matchMedia("(hover:hover)").matches, sel = (state.sel = { anchor: nodes.find((x) => x.offsetParent) || nodes[0], change: c, line: {}, i: -1 }); state.review = review;
  nodes.forEach((x) => x.classList.add("sel")); sel.anchor.scrollIntoView({ block: keys ? "center" : "nearest", behavior: "instant" });
  const first = c.sug ?? c.to, say = el("input", { id: "say", value: (c.say === 0 ? null : c.to) ?? first ?? mine, autocomplete: "off", spellcheck: false, dir, ariaLabel: "The edited words" });
  const zoom = el("div", { className: "zoom", hidden: true }), take = (text) => { if (state.sel !== sel) return; decide(doc, item, c, text); if (review) nextChange(c); else closePanel(); };
  const form = el("form", {}, say, el("button", { className: "main", textContent: c.kind === "ask" && first === null ? "Use this" : review ? "Yes, next" : "Yes" })); form.onsubmit = (e) => { e.preventDefault(); take(say.value); };
  const seen = { new: "Your page seems to say this already, so it was read wrong and isn't your mistake.", old: "Your page says it the way it stands here." }[c.page];
  let place2 = null, whole = false; const more = el("button", { textContent: "Show the whole line", hidden: true, onclick: () => { whole = !whole; more.textContent = whole ? "Show just the word" : "Show the whole line"; show(); } });
  const show = () => { const { canvas, line, box } = place2; zoom.replaceChildren(cropLine(canvas, whole ? line.box : { ...box, left: Math.max(0, box.left - 6), right: Math.min(1000, box.right + 6) })); zoom.classList.toggle("whole", whole); zoom.hidden = false; place(sel); };
  $("panel").className = "change"; $("panel").replaceChildren(zoom,
    el("p", { className: "was" }, el("span", { textContent: mine ? "You have: " : "Added here: " }), el("bdi", { textContent: mine || first || "" })),
    ...(c.why ? [el("p", { className: c.kind === "ask" ? "" : "small", textContent: c.why })] : []), ...(seen ? [el("p", { className: "small", textContent: seen })] : []), form,
    el("div", { className: "row acts" }, el("button", { textContent: c.a === c.b ? "Leave it out" : "Keep mine", onclick: () => take(mine) }), more),
    ...(review && keys ? [el("p", { className: "keys", textContent: "Enter: yes, go on. ↓: your own words. Tab: skip. Esc: stop." })] : []));
  $("panel").onkeydown = (e) => {
    if (e.key === "Escape") { e.preventDefault(); closePanel(); }
    else if (e.key === "Tab" && review) { e.preventDefault(); nextChange(c); }
    else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && e.target === say) { e.preventDefault(); say.value = say.value === mine ? (first ?? mine) : mine; say.select(); }
  };
  $("panel").hidden = false; place(sel); if (keys) { say.focus({ preventScroll: true }); say.select(); }
  (async () => { // its place in the handwriting
    const at = changePlace(c, wordPlaces(item.from.map((q) => textWords(q.text)), linesOf(doc)), words.length); if (!at?.line.box) return;
    const canvas = await pageCanvas(at.page), box = canvas && boxOfWords(canvas, at.line, at.from, at.to); if (!box || state.sel !== sel) return;
    place2 = { canvas, line: at.line, box, at }; more.hidden = false; show();
  })();
}
/** The person's answer: the edited words, their own, or something else they typed. */
function decide(doc, item, c, text) {
  const mine = textWords(item.from[c.p].text).slice(c.a, c.b).join(" "), now = text.replace(INVISIBLE, "").trim().replace(/\s+/g, " ");
  if (plainWord(now) === plainWord(mine)) c.say = 0;
  else {
    const first = c.sug ?? c.to; if (now !== c.to) { if (c.sug === undefined) c.sug = c.to; c.to = now; }
    if (now === first) delete c.own; else { c.own = 1; delete c.new; }
    c.say = 1;
    // Read wrong, and the person says so too: remembered for this handwriting like any other correction.
    if (c.page === "new" && !c.own && c.b - c.a === 1 && !/\s/.test(now)) { const at = changePlace(c, wordPlaces(item.from.map((q) => textWords(q.text)), linesOf(doc)), textWords(item.from[c.p].text).length); if (at?.whole) learn(at.page, at.line, at.line.words[at.from].s, mine, now).catch(console.warn); }
  }
  store.save(item); drawEdit();
}
function nextChange(c) {
  const item = editOf(state.doc), all = item.list.filter(isLive), next = c ? all.find((x) => x.n > c.n) : all[0]; closePanel();
  if (next) openChange(next, { review: true });
  else toast(all.length ? `That was the last one. ${all.length} still to look at.` : "You looked at every change.", editRun ? "" : "Put it in the document", useEdit);
}
$("editNext").onclick = () => nextChange(); $("editClose").onclick = () => showEdit(false); $("editUse").onclick = () => useEdit();

// ---------- Into the document, and back ----------
async function useEdit() {
  const doc = state.doc, item = editOf(doc); if (!item || editRun?.item === item) return; closePanel();
  if (!isSame(doc, item) && !(await askBox("The document was changed after it was edited. Put the edited words in its place anyway?", { ok: "Put them in" }))) return;
  const out = editedParas(item.from, item.list), brackets = item.list.filter((c) => c.new?.length && isIn(c) && c.say !== 1).length, asks = item.list.filter((c) => c.kind === "ask" && c.say === undefined).length;
  item.back ||= { final: doc.final ? structuredClone(doc.final) : null, flow: doc.flow };
  doc.final = { paras: out, pages: doc.final?.pages || docPages(doc).filter((p) => p.status === "done").map((p) => p.id) }; doc.flow = true; item.used = markOf(out);
  state.undo = []; $("undo").disabled = true; store.save(doc); store.save(item);
  if (state.doc !== doc) return; showEdit(false); scrollTo(0, 0);
  toast("The edited words are in the document." + (brackets ? " Added words you didn't say yes to are in [brackets]." : "") + (asks ? ` ${asks} question${asks > 1 ? "s" : ""} left; your own words stay there.` : ""));
}
async function putBack() {
  const doc = state.doc, item = editOf(doc); if (!item?.back) return;
  if (markOf(nowParas(doc)) !== item.used && !(await askBox("Put your own words back? What you typed in the document since then will be lost.", { ok: "Put them back" }))) return;
  if (!docs.has(doc.id) || !item.back) return;
  if (item.back.final) doc.final = item.back.final; else delete doc.final; doc.flow = item.back.flow; delete item.back; delete item.used;
  state.undo = []; $("undo").disabled = true; store.save(doc); store.save(item); if (state.doc === doc) { renderText(); toast("Your own words are back. The edited ones are kept under Edit my notes."); }
}
/** What stands over the document while the edited words are in it. */
function drawEdited() {
  const on = !!editOf(state.doc)?.back; $("edited").hidden = !on;
  if (on) $("edited").replaceChildren(el("span", { textContent: "This is the edited version." }), el("button", { textContent: "Put my own words back", onclick: putBack }));
}
function dropEdit(doc) { const item = editOf(doc); if (!item) return; if (editRun?.item === item) editRun.ctl.abort(); edits.delete(item.id); store.forget(item); }

start(); // everything is loaded: see the end of app.js
