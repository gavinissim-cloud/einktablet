// Reading with Claude, on the viewer's own Claude plan (the page's `sample` capability).
// A page's lines are cut out, cleaned and numbered on sheets; Claude sees them together with the
// whole page, and answers one row for each line, with its other readings of any word it isn't sure of.
"use strict";

const PIXELS = 1.2e6; // Claude sees each picture at about this many pixels
const LINES_A_CALL = 14;

/** A picture of `src` scaled down to about `PIXELS`. */
function toPixels(src, pixels = PIXELS) {
  const k = Math.min(1, Math.sqrt(pixels / (src.width * src.height)));
  const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(src.width * k)); c.height = Math.max(1, Math.round(src.height * k));
  const g = c.getContext("2d"); g.imageSmoothingQuality = "high"; g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(src, 0, 0, c.width, c.height);
  return c;
}
const jpeg = (c, q = 0.92) => new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("no picture"))), "image/jpeg", q));

/** The lines cut out of the page, cleaned, under each other with their numbers: [canvas]. Shared out
 *  evenly over as many sheets (at most `max`) as it takes for the letters to be big enough. */
function lineSheets(page, items, max = 9) {
  const GAP = 16, LABEL = 64, strips = items.map(({ n, box }) => ({ n, c: cleanPicture(cropLine(page, box)) }));
  const wide = Math.max(...strips.map(({ c }) => c.width / c.height)), fits = (h, rows) => wide * h + LABEL <= 2200 && rows * (h + GAP) * Math.max(900, wide * h + LABEL) <= PIXELS;
  const tallest = (rows) => { let h = 190; while (h > 40 && !fits(h, rows)) h -= 2; return h; };
  let k = 1; while (k < max && k < strips.length && tallest(Math.ceil(strips.length / k)) < 88) k++;
  const rows = Math.ceil(strips.length / k), each = tallest(rows), W = Math.round(Math.max(900, wide * each + LABEL));
  const placed = strips.map(({ n, c }) => { const s = Math.min(each / c.height, (W - LABEL) / c.width); return { n, c, w: Math.round(c.width * s), h: Math.round(c.height * s) }; });
  const sheets = []; for (let i = 0; i < placed.length; i += rows) sheets.push(placed.slice(i, i + rows));
  return sheets.map((rows) => {
    const s = document.createElement("canvas"); s.width = W; s.height = rows.reduce((a, r) => a + r.h + GAP, 0);
    const g = s.getContext("2d"); g.imageSmoothingQuality = "high"; g.fillStyle = "#fff"; g.fillRect(0, 0, s.width, s.height);
    let top = GAP / 2;
    for (const r of rows) {
      g.drawImage(r.c, W - r.w, top, r.w, r.h);
      g.fillStyle = "#0a58ff"; g.font = "bold 30px Arial, sans-serif"; g.textAlign = "left"; g.textBaseline = "middle"; g.fillText(String(r.n), 4, top + r.h / 2);
      top += r.h + GAP;
    }
    return s;
  });
}
/** A page whose lines weren't found: the whole page with a ruler (thousandths of its height) beside it. */
function ruledPage(page) {
  const M = Math.round(page.width * 0.07), c = document.createElement("canvas"); c.width = page.width + M; c.height = page.height;
  const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(page, M, 0);
  g.fillStyle = "#0a58ff"; g.textBaseline = "middle"; g.font = `bold ${Math.round(M * 0.36)}px Arial, sans-serif`;
  for (let v = 0; v <= 1000; v += 20) { const y = (v / 1000) * page.height, big = v % 100 === 0; g.fillRect(M - (big ? M * 0.25 : M * 0.12), y - 1, big ? M * 0.25 : M * 0.12, 3); if (v % 100 === 0) g.fillText(String(v), 2, Math.min(page.height - M * 0.2, Math.max(M * 0.2, y))); }
  return toPixels(c);
}
/** Words this writer corrected before, each picture with what it says printed under it. */
async function learnedSheet(samples) {
  const cells = [];
  for (const s of samples.slice(0, 24)) { try { const im = new Image(); im.src = s.img; await im.decode(); cells.push({ im, t: s.t }); } catch {} }
  if (!cells.length) return null;
  const CW = 240, CH = 120, cols = Math.min(6, cells.length), c = document.createElement("canvas");
  c.width = CW * cols; c.height = CH * Math.ceil(cells.length / cols);
  const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.textAlign = "center"; g.strokeStyle = "#ccc";
  cells.forEach(({ im, t }, i) => {
    const x = (i % cols) * CW, y = Math.floor(i / cols) * CH, k = Math.min((CW - 16) / im.width, 70 / im.height, 1.6);
    g.drawImage(im, x + (CW - im.width * k) / 2, y + 4 + (70 - im.height * k) / 2, im.width * k, im.height * k);
    g.fillStyle = "#0a58ff"; g.font = "26px Arial, sans-serif"; g.direction = hasHebrew(t) ? "rtl" : "ltr"; g.fillText(t, x + CW / 2, y + 106);
    g.strokeRect(x + 0.5, y + 0.5, CW - 1, CH - 1);
  });
  return c;
}

// ---------- What Claude is asked ----------
const RULES = {
  exact: `Write exactly what the pen wrote, letter by letter, in the writer's own spelling, grammar and shorthand. Do not correct, complete, expand, translate or smooth anything, and never put in a word because the sentence seems to call for it. If the strokes give a word that is odd or misspelled, write that.
Use the rest of the writing to learn how this writer forms each letter, and to tell apart letters that look alike in this hand; where the strokes and the sense disagree, the strokes win.`,
  marks: `Copy every mark that was written: " ' ( ) [ ] . , : ; ! ? - – = + and numbers. Add none that wasn't.
Abbreviations are very common (רש"י, ת"ר, ד"ה, וכו', גמ', ע"ש, א"כ, ר' and thousands more). A short group of letters with a small stroke or two near its end is usually one: write it as written, with ' or ", never spelled out.`,
  unsure: `When the strokes of a word can honestly be read in more than one way, write it as ⟦best|second|third⟧: your best reading first, then up to four others, likeliest first. Every reading must fit those same strokes; not a synonym, not a guess from the sense. One word in each bracket. Do this for every word you would not bet on, and leave the words you are sure of plain.
If a word can hardly be read at all, still give your best readings of its strokes this way.`,
  extras: `Leave out words the writer crossed out. Put a word written above the line where it belongs in the line.`,
};
/** The request for lines `items` ([{n}]) of a page. `lang` is "he" (Hebrew only) or "mix". */
function linesPrompt({ lang, items, sheets, overview, learned, fixes, ruler, kept, first, last, whole }) {
  const nums = items.map((i) => i.n), pics = [];
  if (overview) pics.push("the whole page, so you can see the hand, the subject and how the lines run");
  if (sheets) pics.push(`${sheets > 1 ? `(${sheets} pictures) ` : ""}${overview ? "the same page's" : "a handwritten page's"} lines cut out one under the other. The blue number at the left of each line is ours, not the writer's`);
  if (ruler) pics.push("the page, with a blue ruler we added at its left: 0 is the top of the page, 1000 the bottom");
  if (learned) pics.push("words by this same writer that were read wrongly before, each with what it really says in blue under it. Learn this writer's letter shapes from them");
  const letters = lang === "he"
    ? `The page is in Hebrew handwriting, usually cursive (ktav), often Torah study notes: Hebrew, Aramaic, or Yiddish. Use only Hebrew letters, numbers and marks, unless a word is plainly written in English letters. Every line is written right to left: R.`
    : `The page mixes English and Hebrew handwriting (Hebrew usually cursive), often Torah study notes: English sentences with Hebrew or Aramaic words and phrases in them. Use only English letters, Hebrew letters, numbers and marks. Write each word in the alphabet it is written in; never translate or transliterate. A word in the middle of an English line that makes no English word is very likely Hebrew.
For each line say which way it was written: L for a line written left to right (English, also when it starts with a Hebrew word), R for one written right to left.
Write the words in the order they are read. In an L line, a Hebrew phrase of several words is read from its right end: write its rightmost word first. In an R line, an English phrase is read from its left end.
A mark right after a word in the other alphabet: attach it to the word when it stands where that word's own language ends it (left of a Hebrew word, right of an English word), as in דף ו: with the dots left of the ו. When it stands on the other side, put a space before it.`;
  return `Read this handwriting for the person who wrote it. They need to know what the page says, not what it should say.

The pictures, in order:
${pics.map((p) => `- ${p}.`).join("\n")}

${letters}

${RULES.exact}

${RULES.marks}

${RULES.unsure}

${RULES.extras}
${ruler ? "" : "A cut-out line may show bits of the lines above and below it at its edges: leave those out.\n"}${fixes?.length ? `\nReadings of this writer that were wrong before, and what the word really was: ${fixes.map(([a, b]) => `${a} → ${b}`).join(" ; ")}\nThis shows which letters get confused in this hand. The same reading can well be right elsewhere: go by the strokes each time.\n` : ""}${kept?.length ? `\nThe writer has confirmed these words in it: ${kept.join(" , ")}\n` : ""}
${ruler ? `Answer with one row for each written line, top to bottom, and nothing else:
#number@top-bottom ${lang === "he" ? "R" : "R or L"} the line's words
where top and bottom are where the line's writing begins and ends on the blue ruler. For example:
#1@112-158 R הלך ⟦אצל|אצלו⟧ וכו' שם` : `Answer with one row for each numbered line, in order, and nothing else: ${nums.length === 1 ? `line ${nums[0]}` : `lines ${nums[0]} to ${nums.at(-1)}`}.
#number ${lang === "he" ? "R" : "R or L"} the line's words
For example:
#${nums[0]} ${lang === "he" ? `R הלך ⟦אצל|אצלו⟧ וכו' שם` : `L They went to ⟦אצל|אצלו⟧ וכו' and ⟦then|there⟧ left`}
For a cut-out with no writing in it, or only crossed-out writing: #number -
If one cut-out clearly holds two full lines of writing, give two rows with the same number, the upper line first. If it holds parts of two separate columns (a drawn divider or a wide gap between them), give each column's part its own row with that number, ${lang === "he" ? "the right column first" : "in the order they are read"}.${overview && (first || last || whole) ? `
The lines were cut out by a simple program that can miss some. When you have read them, look over the whole page ${first && last ? "" : first ? `from its top to line ${nums.at(-1)} ` : last ? `from line ${nums[0]} to its bottom ` : `between line ${nums[0]} and line ${nums.at(-1)} `}for lines of writing that are in none of the cut-outs. Give each its own row at the end, with the number of the line it stands under and a plus sign: #${nums[0]}+ ${lang === "he" ? "R" : "R or L"} the line's words. ${first ? "(#0+ for one above line 1.) " : ""}Usually there are none.` : ""}`}`;
}
/** The request for one word's other readings. */
function wordPrompt({ lang, words, i, now, learned, fixes }) {
  const around = words.map((w, k) => (k === i ? `[${w}]` : w)).slice(Math.max(0, i - 6), i + 7).join(" ");
  return `One handwritten word needs a closer look. The pictures, in order:
- the word, cut out and enlarged (bits of its neighbours may show at the edges).
- its whole line, with the word framed in blue.${learned ? "\n- words by this same writer that were read wrongly before, each with what it really says in blue under it." : ""}

The line was read as (the word in square brackets, in reading order): ${around}
The word was read as "${now}", and the writer wants to see what else it could be. If the frame is a little off, it is still the word in square brackets.
${fixes?.length ? `Wrong readings of this writer before: ${fixes.map(([a, b]) => `${a} → ${b}`).join(" ; ")}\n` : ""}
Go stroke by stroke, comparing with how this writer makes the same letters elsewhere in the line. ${lang === "he" ? "It is Hebrew handwriting, usually cursive; the word may be Hebrew, Aramaic, Yiddish or an abbreviation with ' or \"." : "It may be English, Hebrew (usually cursive), Aramaic or an abbreviation with ' or \"."}
Give the five readings that fit these strokes best, likeliest first. Real readings of what is on the paper: not synonyms, and not words that only suit the sentence. Give "${now}" too if it belongs among them. If fewer than five fit, give fewer.
Answer with the readings only, one on each row, nothing else.`;
}

// ---------- Asking ----------
const ENDED = new Set(["not_granted", "sampling_disabled", "not_declared", "capability_disabled", "capability_removed", "images_unavailable"]);
/** What to tell the person about a failure. */
function errorText(e) {
  switch (e?.code) {
    case "not_granted": return "This page isn't allowed to ask Claude yet. Reload it, read again, and choose Allow when Claude asks.";
    case "sampling_disabled": case "not_declared": case "capability_disabled": case "capability_removed": return "Claude can't be used from this page on this account.";
    case "images_unavailable": return "This view can't send pictures to Claude. Open the page on claude.ai in a browser.";
    case "rate_limited": return e.reason === "usage_limit" ? "You've reached your Claude plan's limit for now. What was read is kept; continue when the limit resets." : "Claude is busy with other requests from you. Wait a minute, then continue.";
    case "session_expired": return "You were signed out of Claude. Sign in again, then continue.";
    case "image_rejected": return "Claude couldn't open this picture. Try another photo of the page.";
    case "refused": return "Claude declined to read this.";
    case "no_claude": return "Claude isn't reachable here. Open this page on claude.ai while signed in.";
    default: return "The connection to Claude broke off. What was read is kept; continue when you're ready.";
  }
}
/** At most two requests at a time (Claude lets a page run a couple at once); a clicked word goes first. */
const queue = { running: 0, waiting: [] };
function inTurn(job, first = false) {
  return new Promise((ok, no) => {
    const run = async () => { queue.running++; try { ok(await job()); } catch (e) { no(e); } finally { queue.running--; queue.waiting.shift()?.(); } };
    if (queue.running < 2) run(); else if (first) queue.waiting.unshift(run); else queue.waiting.push(run);
  });
}
let sampleReady = null, tierNote = "";
async function claudeSample() {
  sampleReady ||= (async () => {
    const sample = await window.claude?.use("sample").catch(() => null);
    if (!sample) return null;
    const lim = await sample.limits().catch(() => null);
    return { sample, pictures: lim?.images?.maxCount || 0 };
  })();
  const got = await sampleReady;
  if (!got) { sampleReady = null; throw { code: "no_claude" }; }
  if (!got.pictures) { sampleReady = null; throw { code: "images_unavailable" }; }
  return got;
}
async function ask(prompt, canvases, { onText, signal } = {}) {
  const { sample } = await claudeSample();
  const images = await Promise.all(canvases.map((c) => jpeg(c)));
  const r = await sample(prompt, { images, modelTier: "complex", cache: false, signal, onText });
  if (r.modelTierApplied && r.modelTierApplied !== "complex") tierNote = "Your plan answered with a lighter Claude model, so expect a few more mistakes.";
  return r;
}

/**
 * Read lines of a page. items: [{n, box}] (or null: Claude finds the lines). onLine gets each line as
 * soon as it is written: {n, dir, words, top?, bottom?}. Resolves when all requests are done; rejects
 * with the first failure, after everything that did arrive was handed over.
 */
async function readLines(page, items, { lang, writer, kept, whole, onLine, signal, halt }) {
  const { pictures } = await claudeSample();
  const fixes = recentFixes(writer?.fixes, 40), learned = pictures > 1 && writer?.samples?.length ? await learnedSheet(writer.samples) : null;
  const overview = pictures > 1 + !!learned ? toPixels(page) : null;
  const calls = [];
  if (!items) calls.push({ items: [{ n: 1 }], ruler: true });
  else {
    const per = items.length <= LINES_A_CALL + 4 ? items.length : Math.ceil(items.length / Math.ceil(items.length / LINES_A_CALL));
    // `first`, `last`: this request also looks above and below its lines for any that were missed.
    for (let i = 0; i < items.length; i += per) calls.push({ items: items.slice(i, i + per), first: whole && !i, last: whole && i + per >= items.length });
  }
  const results = await Promise.allSettled(calls.map((call) => inTurn(async () => {
    if (signal?.aborted || halt?.aborted) throw { code: "cancelled" };
    const sheets = call.ruler ? [ruledPage(page)] : lineSheets(page, call.items, Math.max(1, pictures - !!learned - !!overview));
    const seen = call.ruler ? null : overview;
    const prompt = linesPrompt({ lang, items: call.items, sheets: call.ruler ? 0 : sheets.length, ruler: call.ruler, overview: !!seen, learned: !!learned, fixes, kept, first: call.first, last: call.last, whole });
    const wanted = new Set(call.items.map((i) => i.n)); let given = 0;
    const mine = (r) => call.ruler || (r.after ? whole && (wanted.has(r.n) || (call.first && !r.n)) : wanted.has(r.n));
    const take = (text, done) => { const rows = parseAnswer(text, done); for (; given < rows.length; given++) if (mine(rows[given])) onLine({ ...rows[given], dir: lang === "he" ? "R" : rows[given].dir || mainWay(rows[given].words.map((w) => w.t).join(" ")) }); };
    try {
      const r = await ask(prompt, [...(seen ? [seen] : []), ...sheets, ...(learned ? [learned] : [])], { signal, onText: ({ text }) => take(text, false) });
      take(r.text, !r.truncated);
    } catch (e) { if (e?.text) take(e.text, false); throw e; }
  })));
  const bad = results.find((r) => r.status === "rejected" && r.reason?.code !== "cancelled") || results.find((r) => r.status === "rejected");
  if (bad) throw bad.reason;
}
/** Other readings of one word: its enlarged picture, and its line with the word framed. */
async function readWord(page, line, i, box, { lang, writer, signal }) {
  const { pictures } = await claudeSample();
  const word = cleanPicture(cropLine(page, { top: line.box.top, bottom: line.box.bottom, left: Math.max(0, box.left - 4), right: Math.min(1000, box.right + 4) }));
  const k = Math.min(5, 320 / word.height, 1400 / word.width), big = document.createElement("canvas");
  big.width = Math.round(word.width * k); big.height = Math.round(word.height * k);
  const g = big.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(word, 0, 0, big.width, big.height);
  const pics = [big];
  const strip = cleanPicture(cropLine(page, line.box)), W = page.width, h = ((line.box.bottom - line.box.top) / 1000) * page.height, x0 = Math.max(0, (line.box.left / 1000) * W - h * 0.05);
  const s = strip.getContext("2d"); s.strokeStyle = "#0a58ff"; s.lineWidth = Math.max(3, strip.height * 0.04);
  s.strokeRect((box.left / 1000) * W - x0, s.lineWidth / 2, ((box.right - box.left) / 1000) * W, strip.height - s.lineWidth);
  if (pictures > 1) pics.push(toPixels(strip));
  const learned = pictures > 2 && writer?.samples?.length ? await learnedSheet(writer.samples) : null;
  if (learned) pics.push(learned);
  const words = line.words.map((w) => w.t);
  const r = await inTurn(() => { if (signal?.aborted) throw { code: "cancelled" }; return ask(wordPrompt({ lang, words, i, now: words[i], learned: !!learned, fixes: recentFixes(writer?.fixes, 20) }), pics, { signal }); }, true);
  return parseReadings(r.text);
}

// ---------- Where a word is on the page ----------
/** The box (thousandths of the page) of word number `s` of the line as it was read (`line.ai`), or null. */
const boxCache = new WeakMap();
function wordBox(page, line, s) {
  if (!line.box || !line.ai?.length) return null;
  const words = line.ai, order = placeOrder(words, line.dir).filter((i) => !onlyMarks(words[i]) || words.length === 1);
  let at = order.indexOf(s);
  for (let d = 1; at < 0 && d < words.length; d++) at = Math.max(order.indexOf(s - d), order.indexOf(s + d)); // a mark by itself: the word beside it
  if (at < 0) return null;
  let c = boxCache.get(line.box);
  const key = line.dir + words.join(" ");
  if (!c || c.page !== page || c.key !== key) { c = { page, key, boxes: null }; try { c.boxes = placeWords(page, line.box, order.map((i) => words[i])); } catch (e) { console.warn(e); } boxCache.set(line.box, c); }
  return c.boxes?.[at] || null;
}
