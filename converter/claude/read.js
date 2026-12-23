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
/** Words cut out one by one, each in its own numbered cell: items [{n, line: the line's box, box: the word's}].
 *  What stands beside a word is made pale, so it is clear which ink is meant. */
function wordSheets(page, items, max = 4) {
  const H = 104, LABEL = 26, PAD = 10, W = 1500, cells = items.map(({ n, line, box }) => {
    const c = wordCut(page, line, box);
    const k = Math.min(H / c.height, (W / 2) / c.width); return { n, c, w: Math.round(c.width * k), h: Math.round(c.height * k) };
  });
  const rows = [[]]; let x = 0;
  for (const c of cells) { const w = Math.max(56, c.w) + PAD * 2; if (x + w > W && rows.at(-1).length) { rows.push([]); x = 0; } rows.at(-1).push({ ...c, x, cell: w }); x += w; }
  const each = Math.min(rows.length, Math.max(1, Math.ceil(rows.length / max), Math.min(12, Math.floor(PIXELS / W / (H + LABEL + 8))))), sheets = [];
  for (let i = 0; i < rows.length; i += each) {
    const part = rows.slice(i, i + each), R = H + LABEL + 8, s = document.createElement("canvas"); s.width = W; s.height = R * part.length;
    const g = s.getContext("2d"); g.imageSmoothingQuality = "high"; g.fillStyle = "#fff"; g.fillRect(0, 0, W, s.height); g.strokeStyle = "#c4c4c4"; g.font = "bold 21px Arial, sans-serif"; g.textAlign = "left"; g.textBaseline = "middle";
    part.forEach((row, k) => row.forEach((c) => { g.drawImage(c.c, c.x + (c.cell - c.w) / 2, k * R + LABEL + (H - c.h) / 2, c.w, c.h); g.strokeRect(c.x + 0.5, k * R + 0.5, c.cell - 1, R - 1); g.fillStyle = "#0a58ff"; g.fillText(String(c.n), c.x + 6, k * R + 14); }));
    sheets.push(s);
  }
  return sheets;
}
/** A page whose lines weren't found: the whole page with a ruler (thousandths of its height) beside it. */
function ruledPage(page) {
  const M = Math.round(page.width * 0.07), c = document.createElement("canvas"); c.width = page.width + M; c.height = page.height;
  const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(page, M, 0);
  g.fillStyle = "#0a58ff"; g.textBaseline = "middle"; g.font = `bold ${Math.round(M * 0.36)}px Arial, sans-serif`;
  for (let v = 0; v <= 1000; v += 20) { const y = (v / 1000) * page.height, big = v % 100 === 0; g.fillRect(M - (big ? M * 0.25 : M * 0.12), y - 1, big ? M * 0.25 : M * 0.12, 3); if (v % 100 === 0) g.fillText(String(v), 2, Math.min(page.height - M * 0.2, Math.max(M * 0.2, y))); }
  return toPixels(c);
}
/** Words of this writer that were misread or unsure before, each picture with what it says printed under it. */
async function learnedSheet(samples) {
  const cells = [];
  for (const s of (samples || []).slice(0, 48)) { try { let im = s.im; if (!im) { im = new Image(); im.src = s.img; await im.decode(); } cells.push({ im, t: s.t }); } catch {} }
  if (!cells.length) return null;
  const CW = 200, CH = 104, cols = Math.min(8, cells.length), c = document.createElement("canvas");
  c.width = CW * cols; c.height = CH * Math.ceil(cells.length / cols);
  const g = c.getContext("2d"); g.imageSmoothingQuality = "high"; g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.textAlign = "center"; g.strokeStyle = "#ccc";
  cells.forEach(({ im, t }, i) => {
    const x = (i % cols) * CW, y = Math.floor(i / cols) * CH, k = Math.min((CW - 12) / im.width, 64 / im.height, 1.6);
    g.drawImage(im, x + (CW - im.width * k) / 2, y + 3 + (64 - im.height * k) / 2, im.width * k, im.height * k);
    g.fillStyle = "#0a58ff"; g.font = "24px Arial, sans-serif"; g.direction = hasHebrew(t) ? "rtl" : "ltr"; g.fillText(t, x + CW / 2, y + 93, CW - 8);
    g.strokeRect(x + 0.5, y + 0.5, CW - 1, CH - 1);
  });
  return c;
}
/** Whole lines this writer has checked, each with what it says printed under it. */
async function checkedSheet(lines) {
  const rows = [];
  for (const l of (lines || []).slice(0, 10)) { try { const im = new Image(); im.src = l.img; await im.decode(); rows.push({ im, t: l.t, dir: l.dir }); } catch {} }
  if (!rows.length) return null;
  const W = 1150, H = 66, ROW = 104, c = document.createElement("canvas"); c.width = W; c.height = ROW * rows.length;
  const g = c.getContext("2d"); g.imageSmoothingQuality = "high"; g.fillStyle = "#fff"; g.fillRect(0, 0, W, c.height); g.strokeStyle = "#ccc"; g.textAlign = "center"; g.font = "24px Arial, sans-serif";
  rows.forEach(({ im, t, dir }, i) => {
    const y = i * ROW, k = Math.min((W - 16) / im.width, H / im.height);
    g.drawImage(im, (W - im.width * k) / 2, y + 3 + (H - im.height * k) / 2, im.width * k, im.height * k);
    g.fillStyle = "#0a58ff"; g.direction = way(dir); g.fillText(t, W / 2, y + 93, W - 16); g.strokeRect(0.5, y + 0.5, W - 1, ROW - 1);
  });
  return c;
}
/** What Claude is shown of a writer's earlier corrections: {words, lines: pictures (or null), text}. */
async function lessons(writer, ink, room, { lang, max = 80 } = {}) {
  const fits = (t) => !isStarred(t) && (lang !== "he" || !hasLatin(t)); // Hebrew pages learn from Hebrew only
  const words = room > 0 ? await learnedSheet(writer?.samples?.filter((s) => fits(s.t) && !isStarred(s.from))) : null, lines = room > (words ? 1 : 0) ? await checkedSheet(ink?.lines?.filter((l) => fits(l.t))) : null;
  const fixes = recentFixes(writer?.fixes, 400, true).filter(([a, b]) => fits(a + b)).slice(0, max), mixed = confusions(writer?.fixes).filter(([a, b, n]) => n > 1 && fits(a + b));
  const one = ([a, b, n]) => (!a ? `${b} was missed` : !b ? `${a} was read where there is none` : `${a} was read for ${b}`) + ` (${n} times)`;
  const text = (fixes.length ? `\nReadings of this writer that were wrong before, and what the word really was: ${fixes.map(([a, b]) => `${a} → ${b}`).join(" ; ")}\n` : "")
    + (mixed.length ? `Letters mistaken in this hand so far: ${mixed.map(one).join(" ; ")}. Look twice at these letters.\n` : "")
    + (fixes.length ? "This shows which letters get confused in this hand. The same reading can well be right elsewhere: go by the strokes each time, and never write a word because it is in this list.\n" : "");
  return { words, lines, text, pictures: [words, lines].filter(Boolean) };
}
/** How this writer makes letters, for reading single words: {picture, mixed}. When the
 *  writer hasn't corrected much yet, plain words of this page show the hand. lines: [{box, words, s, sure}]. */
async function handOf(page, lines, writer, lang) {
  const fits = (t) => !isStarred(t) && (lang !== "he" || !hasLatin(t)), mine = (writer?.samples || []).filter((s) => fits(s.t) && !isStarred(s.from)), more = [], seen = new Set(mine.map((s) => s.t));
  if (page && mine.length < 24) for (const l of lines) l.words.forEach((t, i) => {
    if (more.length + mine.length >= 40 || !l.sure?.[i] || onlyMarks(t) || !fits(t) || [...wordParts(t).core].length < 3 || seen.has(t)) return;
    const b = wordBox(page, { box: l.box, ai: l.ai, dir: l.dir }, l.s[i]); if (b) { seen.add(t); more.push({ im: cleanPicture(cropLine(page, b)), t }); }
  });
  const mixed = confusions(writer?.fixes).filter(([a, b, n]) => n > 1 && fits(a + b)).map(([a, b, n]) => (!a ? `${b} was missed` : !b ? `${a} was read where there is none` : `${a} was read for ${b}`) + ` (${n} times)`);
  return { picture: await learnedSheet([...mine, ...more]), mixed: mixed.length ? `Letters mistaken in this hand before: ${mixed.join(" ; ")}. Look twice at these.` : "" };
}
const LESSON_PICTURES = {
  words: "words by this same writer that were misread or hard to read before, each with what it really says in blue under it. Learn this writer's letter shapes from them",
  lines: "whole lines by this same writer that they have checked, each with what it says in blue under it. Compare the letters and the marks with them",
};

// ---------- What Claude is asked ----------
const RULES = {
  exact: `Write exactly what the pen wrote, letter by letter, in the writer's own spelling, grammar and shorthand. Do not correct, complete, expand, translate or smooth anything, and never put in a word because the sentence seems to call for it. If the strokes give a word that is odd or misspelled, write that.
Use the rest of the writing to learn how this writer forms each letter, and to tell apart letters that look alike in this hand; where the strokes and the sense disagree, the strokes win.
Never guess. Don't write the word you expect there, the wording you remember of a text that is quoted or discussed (Gemara, Rashi, Tosafos, a verse), or the rest of a familiar phrase. Check every word against the ink before you write it down: does it have as many letters as are there, a tall letter (ל) just where a stroke rises, a long one (ן ך ף ץ ק) just where a stroke goes below the line? Does the line have as many words as you give it? A word with letters the ink doesn't show is wrong, however well it suits the sentence.
The sense can't tell you which of two opposite words was written: חייב or פטור, אסור or מותר, יחיד or רבים, רבה or רבא, גוף or כח fit the same sentence equally well, and these notes often say the one you don't expect, or raise it only to ask about it. Read each of them by its letters, and leave a sentence that seems to say the wrong thing exactly as it is.
Knowing the subject, and that most words are real ones, only helps to choose between readings that fit the strokes equally well. Where you are not sure, give the reading that fits the strokes best and mark it as unsure (below). An honest doubt is useful to the writer; a made-up word is not.`,
  marks: `Copy every mark that was written, where it was written: " ' ( ) [ ] { } . , : ; ! ? • - – = + and numbers. Add none that wasn't. They are small and easily missed, so when you have a line's words, look along the line once more just for its marks, first of all at its two ends:
- A dot, dash or number that stands before the first word comes first in the row, by itself. Write a thick dot as •
- A bracket drawn by hand can look like a Z, a Σ, a hook or a curl standing beside a word. It is a bracket, not a letter, and not something to leave out.
- Quotation marks around a quotation are two short ticks or dots, often high up, before its first word and after its last, which can be the end of the line or on a later line.
- A comma or dot often hangs below the line. A stroke with a dot under it at the end of a word is !, not ו or ן.
Write brackets and quotation marks against their word, with no space between: (שם) "כיצד" [עיין שם]. If only one of a pair was written, write only that one.
Abbreviations are very common (רש"י, ת"ר, ד"ה, וז"ל, עכ"ל, כו"ע, קמ"ל, צ"ע, וא"כ, ע"ש, גמ', תוס', המח', וכו', ר' and thousands more). A short group of letters with a small stroke or two near its end is usually one: write it as written, with ' or ", never spelled out.`,
  unsure: `When the strokes of a word can honestly be read in more than one way, write it as ⟦best|second|third⟧: your best reading first, then up to four others, likeliest first. Every reading must fit those same strokes; not a synonym, not a guess from the sense. One word in each bracket. Do this for every word you would not bet on, and leave the words you are sure of plain.
If a word can hardly be read at all, still give your best readings of its strokes this way.`,
  letters: `Take care with these in cursive Hebrew:
- י is only a short tick, often raised; ו is a stroke as tall as the other letters. So דף י. is not דף ו.
- Two yuds (יי) are two short ticks side by side and look just like ". They are יי where that makes the word (חייב, עיין, דיין, חיים, שייך), and " where the letters are an abbreviation (ע"ש, ד"ה, וז"ל, עכ"ל).
- Easily taken for each other: ב כ פ ; ד ר ך, and a ד with a curl for ק ; ה ח ת ; נ ג ; ז ו ן ; ס ם ט ; ע צ ש ; א and מ or לא ; ל and a tall mark. A small first letter (ש, ל, מ, ד, ה, ב) is easily overlooked.`,
  extras: `Leave out words the writer crossed out. Put a word written above the line where it belongs in the line.`,
};
/** "line 4", "lines 1 to 13", "lines 1 to 3, 7, 23 to 32". */
function linesNamed(nums) {
  const runs = []; for (const n of nums) if (runs.length && n === runs.at(-1)[1] + 1) runs.at(-1)[1] = n; else runs.push([n, n]);
  return (nums.length > 1 ? "lines " : "line ") + runs.map(([a, b]) => (a === b ? a : `${a} to ${b}`)).join(", ");
}
/** The request for lines `items` ([{n}]) of a page. `lang` is "he" (Hebrew only) or "mix". */
function linesPrompt({ lang, items, sheets, overview, learned, ruler, kept, first, last, whole }) {
  const nums = items.map((i) => i.n), pics = [];
  if (overview) pics.push("the whole page, so you can see the hand, the subject and how the lines run");
  if (sheets) pics.push(`${sheets > 1 ? `(${sheets} pictures) ` : ""}${overview ? "the same page's" : "a handwritten page's"} lines cut out one under the other. The blue number at the left of each line is ours, not the writer's`);
  if (ruler) pics.push("the page, with a blue ruler we added at its left: 0 is the top of the page, 1000 the bottom");
  if (learned?.words) pics.push(LESSON_PICTURES.words);
  if (learned?.lines) pics.push(LESSON_PICTURES.lines);
  const letters = lang === "he"
    ? `The page is in Hebrew handwriting, usually cursive (ktav), often Torah study notes: Hebrew, Aramaic, or Yiddish. Use only Hebrew letters, numbers and marks, unless a word is plainly written in English letters. Every line is written right to left: R. Read each from its right edge, also when its first word stands alone there with a wide gap after it (often the end of the sentence above, like עכ"ל): that word comes first.`
    : `The page mixes English and Hebrew handwriting (Hebrew usually cursive), often Torah study notes: English sentences with Hebrew or Aramaic words and phrases in them. Use only English letters, Hebrew letters, numbers and marks. Write each word in the alphabet it is written in; never translate or transliterate. A word in the middle of an English line that makes no English word is very likely Hebrew.
For each line say which way it was written: L for a line written left to right, R for one written right to left. An English sentence that quotes Hebrew is L, even when most of its words are Hebrew: a line that starts at the left with an English word is L. R is for a line that begins at the right edge with Hebrew.
Write the words in the order they are read. In an L line, a Hebrew phrase of several words is read from its right end: write its rightmost word first. In an R line, an English phrase is read from its left end, and a word that stands alone at the right edge, before a wide gap, comes first.
Read every Hebrew word on its own, letter by letter from its right end, as if the English around it weren't there. The English tells you nothing about which Hebrew word it is.
Attach each mark to the word it belongs to: דף ו: and "כיצד" and [עיין תוס'].`;
  return `Read this handwriting for the person who wrote it. They need to know what the page says, not what it should say.

The pictures, in order:
${pics.map((p) => `- ${p}.`).join("\n")}

${letters}

${RULES.exact}

${RULES.letters}

${RULES.marks}

${RULES.unsure}

${RULES.extras}
${ruler ? "" : "A cut-out line may show bits of the lines above and below it at its edges: leave those out.\n"}${learned?.text || ""}${kept?.length ? `\nThe writer has confirmed these words in it: ${kept.join(" , ")}\n` : ""}
${ruler ? `Answer with one row for each written line, top to bottom, and nothing else:
#number@top-bottom ${lang === "he" ? "R" : "R or L"} the line's words
where top and bottom are where the line's writing begins and ends on the blue ruler. For example:
#1@112-158 R הלך ⟦אצל|אצלו⟧ וכו' שם` : `Answer with one row for each numbered line, in order, and nothing else: ${linesNamed(nums)}.
#number ${lang === "he" ? "R" : "R or L"} the line's words
For example:
#${nums[0]} ${lang === "he" ? `R הלך ⟦אצל|אצלו⟧ וכו' שם` : `L They went to ⟦אצל|אצלו⟧ וכו' and ⟦then|there⟧ left`}
For a cut-out with no writing in it, or only crossed-out writing: #number -
If one cut-out clearly holds two full lines of writing, give two rows with the same number, the upper line first. If it holds parts of two separate columns (a drawn divider, or a gap that goes on down the page between them), give each column's part its own row with that number, ${lang === "he" ? "the right column first" : "in the order they are read"}.${overview && (first || last || whole) ? `
The lines were cut out by a simple program that can miss some. When you have read them, look over the whole page ${first && last ? "" : first ? `from its top to line ${nums.at(-1)} ` : last ? `from line ${nums[0]} to its bottom ` : `between line ${nums[0]} and line ${nums.at(-1)} `}for lines of writing that are in none of the cut-outs. Give each its own row at the end, with the number of the line it stands under and a plus sign: #${nums[0]}+ ${lang === "he" ? "R" : "R or L"} the line's words. ${first ? "(#0+ for one above line 1.) " : ""}Usually there are none.` : ""}`}`;
}
const LETTERS = {
  he: `Letters that often look alike in cursive Hebrew: ו ז י ן ; יי and " ; נ ג ; ד ר ך ק ; ה ח ת ; כ ב פ ; ס ם ט ; ע צ ש ; מ א ; ל on its own or joined; a ' or " taken for a letter, a small first letter missed.`,
  mix: `Letters that often look alike: in cursive Hebrew ו ז י ן ; יי and " ; נ ג ; ד ר ך ק ; ה ח ת ; כ ב פ ; ס ם ט ; ע צ ש ; מ א ; in English a o u ; n u r v ; e c l i ; m w ; h b k ; t f. A ' or " can be taken for a letter, a small first letter missed.`,
};
/** What a word's other readings must be. They are read from the ink alone: with the sentence beside it, Claude
 *  offers words that suit the sentence, or spellings of what was read before, and not what the pen wrote. */
const CHOICE_RULES = (lang) => `- Go letter by letter ${lang === "he" ? "from right to left" : "along the word"}: how many letters there are, which rise above the others (ל${lang === "he" ? "" : ", b d f h k l t"}), which go below the line (ן ך ף ץ ק${lang === "he" ? "" : ", g j p q y"}), which are open, closed or joined, and how this writer makes that letter in other words. ${LETTERS[lang]}
- Each reading is a real word, name, number or abbreviation (${lang === "he" ? "Hebrew, Aramaic or Yiddish" : "English, Hebrew, Aramaic or Yiddish"}) that has the letters the ink shows and about as many of them. A letter that is clear stays the same in all of them; they differ in the letters that are hard to tell. If the letters make no real word, give the letters just as they stand first.
- Leave out commas, stops, brackets and quotation marks around the word. Keep the ' and " inside an abbreviation (רש"י, וז"ל, גמ', כו').`;
const HAND = `words by this same writer, each with what it says in blue under it. Learn from them how this writer makes each letter. A few may be cut out badly or say something else: go by those that clearly fit`;
/** The request for one word's other readings. */
function wordPrompt({ lang, hand, mixed }) {
  return `One handwritten word needs a closer look. The picture${hand ? "s, in order" : ""}:
- the word, cut out and enlarged. Read the black ink; anything pale beside it belongs to its neighbours.${hand ? `\n- ${HAND}.` : ""}

It is cut out on purpose, so that it is read by its ink alone and not by what would suit the sentence.${mixed ? "\n" + mixed : ""}
Give the six readings that these strokes, written by this hand, fit best, closest first.
${CHOICE_RULES(lang)}
Answer with the six readings only, one on each row, nothing else.`;
}
/** The request for six readings (one is usually what the page says already) of each of `count` words, cut out one by one and mixed up. */
function choicesPrompt({ lang, count, sheets, hand, mixed }) {
  return `The numbered words are single words cut out of one writer's handwritten notes and mixed up on purpose. The pictures, in order:
- ${sheets > 1 ? `(${sheets} pictures) ` : ""}the words, each in its own cell with our blue number in the corner. Read the black ink in the cell; anything pale beside it belongs to other words.${hand ? `\n- ${HAND}.` : ""}

Cells beside each other have nothing to do with each other. There is no sentence and no subject to go by, so never think about what would suit: only the ink counts.${mixed ? "\n" + mixed : ""}
For each cell give the six words whose letters, written by this hand, would look most like this ink, closest first.
${CHOICE_RULES(lang)}
- All six different.
- If your first one is beyond doubt, with every letter clear in the ink, put ! right after the number. Only then.
- If a cell holds only crossed-out writing, or nothing that can be a word, write - after its number.

Answer with one row for each of the ${count} cells, in order, and nothing else: its number, then the six words with | between them. For example:
1 ${lang === "he" ? "אחר|אחד|אחז|אתר|אמר|אחת" : "then|than|them|thin|when|this"}
2! ${lang === "he" ? "כתב|כתבו|כתר|כתוב|כתם|כתבי" : "אמר|אחר|אמד|אמרו|אסר|אומר"}`;
}

/** Words that take each other's place in a sentence without anyone noticing. */
const OPPOSITES = [["חייב", "פטור"], ["חיוב", "פטור"], ["חייבים", "פטורים"], ["אסור", "מותר"], ["איסור", "היתר"], ["כשר", "פסול"], ["טמא", "טהור"], ["יחיד", "רבים"], ["רבה", "רבא"], ["גוף", "כח"], ["גופו", "כחו"], ["תם", "מועד"], ["מזיק", "ניזק"], ["רש\"י", "תוס'"], ["קולא", "חומרא"], ["לקולא", "לחומרא"], ["זכות", "חובה"], ["שוגג", "מזיד"], ["לכתחילה", "בדיעבד"], ["דאורייתא", "דרבנן"]];
/** The opposite of a word, also with one small letter before it (היחיד, ופטור). */
function oppositesOf(t) {
  const of = (x) => OPPOSITES.flatMap(([a, b]) => (a === x ? [b] : b === x ? [a] : []));
  return [...of(t), ...(/^[ובדהכלמש]/.test(t) ? of(t.slice(1)).map((x) => t[0] + x) : [])];
}
const letterOf = (i) => "ABCDEF"[i];
/** Which of a few words each cell shows. cells: [{n, opts: [text]}]. */
function inkPrompt({ lang, cells, sheets, hand, mixed }) {
  return `Which word is in the ink? The numbered cells are single words cut out of one writer's handwritten notes and mixed up on purpose. The pictures, in order:
- ${sheets > 1 ? `(${sheets} pictures) ` : ""}the words, each in its own cell with our blue number in the corner. Read the black ink; anything pale beside it belongs to other words.${hand ? `\n- ${HAND}.` : ""}

For each cell a few words are given below, A, B and so on. Say which of them is written there. Go letter by letter from the right: how many letters there are, which rise above the others (ל), which go below the line (ן ך ף ץ ק), which are open, closed or joined, and how this writer makes that letter in other words. Only the ink counts. The words given for a cell are often opposites, or would suit the same sentence, so don't think about which is the likelier or the better word.
${LETTERS[lang]}${mixed ? "\n" + mixed : ""}

${cells.map((c) => `${c.n} ${c.opts.map((t, i) => `${letterOf(i)}: ${t}`).join("   ")}`).join("\n")}

Answer with one row for each of the ${cells.length} cells and nothing else: its number, then the letter of the word whose letters are in the ink. Put ! after the letter only when every letter of that word is plainly there. If none of the words has the letters the ink shows, or it can't be told, write - instead. For example:
1 B!
2 -
3 A`;
}
/** The rows of that answer: Map(n -> {i: which word, from 0, or -1 for none, sure}). */
function parseInk(text) {
  const out = new Map();
  for (const row of text.split("\n")) { const m = row.replace(INVISIBLE, "").match(/^[\s*`>#]*(\d{1,3})\s*[:.)]?\s*(?:([A-F])(?![A-Za-z])|[-–—])\s*(!?)/); if (m) out.set(+m[1], { i: m[2] ? "ABCDEF".indexOf(m[2]) : -1, sure: !!m[2] && !!m[3] }); }
  return out;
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
/** At most two requests at a time (Claude lets a page run a couple at once). rank 0: a clicked word,
 *  1: reading, 2: choices for words that nobody asked for yet, one at a time so a clicked word needn't wait. */
const queue = { running: 0, quiet: 0, waiting: [] };
function inTurn(job, rank = 1) {
  return new Promise((ok, no) => { queue.waiting.push({ job, rank, ok, no }); nextTurn(); });
}
function nextTurn() {
  while (queue.running < 2) {
    const can = queue.waiting.filter((x) => x.rank < 2 || !queue.quiet).sort((a, b) => a.rank - b.rank)[0]; if (!can) return;
    queue.waiting.splice(queue.waiting.indexOf(can), 1);
    queue.running++; if (can.rank === 2) queue.quiet++;
    (async () => can.job())().then(can.ok, can.no).finally(() => { queue.running--; if (can.rank === 2) queue.quiet--; nextTurn(); });
  }
}
let sampleReady = null, tierNote = "";
/** words: a request without pictures. */
async function claudeSample(words = false) {
  sampleReady ||= (async () => {
    const sample = await window.claude?.use("sample").catch(() => null);
    if (!sample) return null;
    const lim = await sample.limits().catch(() => null);
    return { sample, pictures: lim?.images?.maxCount || 0 };
  })();
  const got = await sampleReady;
  if (!got) { sampleReady = null; throw { code: "no_claude" }; }
  if (!got.pictures && !words) { sampleReady = null; throw { code: "images_unavailable" }; }
  return got;
}
async function ask(prompt, canvases, { onText, signal, words = false } = {}) {
  const { sample } = await claudeSample(words);
  const images = await Promise.all(canvases.map((c) => jpeg(c)));
  const r = await sample(prompt, { ...(images.length ? { images } : {}), modelTier: "complex", cache: false, signal, onText });
  if (r.modelTierApplied && r.modelTierApplied !== "complex") tierNote = "Your plan answered with a lighter Claude model, so expect a few more mistakes.";
  return r;
}

/**
 * Read lines of a page. items: [{n, box}] (or null: Claude finds the lines). onLine gets each line as
 * soon as it is written: {n, dir, words, top?, bottom?}. Resolves when all requests are done; rejects
 * with the first failure, after everything that did arrive was handed over.
 */
async function readLines(page, items, { lang, writer, ink, kept, whole, onLine, signal, halt }) {
  const { pictures } = await claudeSample();
  const learned = await lessons(writer, ink, Math.min(2, pictures - 2), { lang }), extra = learned.pictures.length;
  const overview = pictures > 1 + extra ? toPixels(page) : null;
  const calls = [];
  if (!items) calls.push({ items: [{ n: 1 }], ruler: true });
  else {
    const per = items.length <= LINES_A_CALL + 4 ? items.length : Math.ceil(items.length / Math.ceil(items.length / LINES_A_CALL));
    // `first`, `last`: this request also looks above and below its lines for any that were missed.
    for (let i = 0; i < items.length; i += per) calls.push({ items: items.slice(i, i + per), first: whole && !i, last: whole && i + per >= items.length });
  }
  const results = await Promise.allSettled(calls.map((call) => inTurn(async () => {
    if (signal?.aborted || halt?.aborted) throw { code: "cancelled" };
    const sheets = call.ruler ? [ruledPage(page)] : lineSheets(page, call.items, Math.max(1, pictures - extra - !!overview));
    const seen = call.ruler ? null : overview;
    const prompt = linesPrompt({ lang, items: call.items, sheets: call.ruler ? 0 : sheets.length, ruler: call.ruler, overview: !!seen, learned, kept, first: call.first, last: call.last, whole });
    const wanted = new Set(call.items.map((i) => i.n)); let given = 0;
    const mine = (r) => call.ruler || (r.after ? whole && (wanted.has(r.n) || (call.first && !r.n)) : wanted.has(r.n));
    const take = (text, done) => { const rows = parseAnswer(text, done); for (; given < rows.length; given++) if (mine(rows[given])) onLine({ ...rows[given], dir: lang === "he" ? "R" : rows[given].dir || mainWay(rows[given].words.map((w) => w.t).join(" ")) }); };
    try {
      const r = await ask(prompt, [...(seen ? [seen] : []), ...sheets, ...learned.pictures], { signal, onText: ({ text }) => take(text, false) });
      take(r.text, !r.truncated);
    } catch (e) { if (e?.text) take(e.text, false); throw e; }
  })));
  const bad = results.find((r) => r.status === "rejected" && r.reason?.code !== "cancelled") || results.find((r) => r.status === "rejected");
  if (bad) throw bad.reason;
}
/** A word cut out of its line, with what stands beside it made pale. line, box: thousandths of the page. */
function wordCut(page, line, box) {
  const wide = ((box.bottom - box.top) * page.height) / page.width, side = Math.min(14, wide * 0.3), l = Math.max(0, box.left - side), r = Math.min(1000, box.right + side);
  const c = cleanPicture(cropLine(page, { top: line.top, bottom: line.bottom, left: l, right: r })), g = c.getContext("2d"), at = (x) => Math.round(((x - l) / (r - l)) * c.width);
  g.fillStyle = "rgba(255,255,255,.78)"; g.fillRect(0, 0, at(box.left - 1), c.height); g.fillRect(at(box.right + 1), 0, c.width, c.height);
  return c;
}
/** Other readings of one word, from its enlarged picture alone. lines: the page's, to show the hand. */
async function readWord(page, line, box, { lang, writer, lines, signal }) {
  const { pictures } = await claudeSample(), word = wordCut(page, line.box, box);
  const k = Math.min(5, 320 / word.height, 1400 / word.width), big = document.createElement("canvas");
  big.width = Math.round(word.width * k); big.height = Math.round(word.height * k);
  const g = big.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(word, 0, 0, big.width, big.height);
  const hand = pictures > 1 ? await handOf(page, lines, writer, lang) : {};
  const r = await inTurn(() => { if (signal?.aborted) throw { code: "cancelled" }; return ask(wordPrompt({ lang, hand: !!hand.picture, mixed: hand.mixed }), [big, hand.picture].filter(Boolean), { signal }); }, 0);
  return parseReadings(r.text);
}
/**
 * Six readings for many words of lines that were read, each from its ink alone: the words are cut out and mixed up.
 * lines: [{n, box, ai, dir, words: [text], s: [place in ai], ask: [bool], sure: [bool]}].
 * onWord gets each as soon as it is written: {n, i (from 0), list, sure}. About ninety words go at a time.
 */
async function readChoices(page, lines, { lang, writer, onWord, onPart = () => {}, signal }) {
  const { pictures } = await claudeSample(), parts = [];
  for (const l of lines) {
    const cells = l.words.flatMap((t, i) => { const box = l.ask[i] && wordBox(page, l, l.s[i]); return box ? [{ line: l.box, box, l: l.n, i, t }] : []; });
    if (parts.length && parts.at(-1).length + cells.length <= 90) parts.at(-1).push(...cells); else if (cells.length) parts.push(cells);
  }
  const hand = pictures > 1 ? await handOf(page, lines, writer, lang) : {};
  for (const part of parts) await inTurn(async () => {
    if (signal?.aborted) throw { code: "cancelled" };
    let seed = part.length; const dice = () => (seed = (seed * 1103515245 + 12345) % 2147483648); // mixed the same way each time
    const cells = part.map((c) => [dice(), c]).sort((a, b) => a[0] - b[0]).map(([, c], k) => ({ ...c, n: k + 1 }));
    const sheets = wordSheets(page, cells, Math.max(1, Math.min(3, pictures - !!hand.picture))); let given = 0;
    const take = (text, done) => { const rows = parseChoices(text, done); for (; given < rows.length; given++) { const r = rows[given], c = cells[r.n - 1]; if (c) onWord({ n: c.l, i: c.i, list: r.list, sure: r.sure }); } };
    try {
      const r = await ask(choicesPrompt({ lang, count: cells.length, sheets: sheets.length, hand: !!hand.picture, mixed: hand.mixed }), [...sheets, hand.picture].filter(Boolean), { signal, onText: ({ text }) => take(text, false) });
      take(r.text, !r.truncated); onPart();
    } catch (e) { if (e?.text) take(e.text, false); throw e; }
  }, 2);
}
/** Words that say one thing in their sentence and another by their ink alone: which is it? Each is shown again by itself,
 *  with the few words it can be. items: [{line, box, opts: [text], ...}]. onWord(item, {t: the word, or null for none of them, sure}). */
async function readInk(page, items, { lang, writer, lines, onWord, signal }) {
  const { pictures } = await claudeSample(), hand = pictures > 1 && items.length ? await handOf(page, lines, writer, lang) : {};
  for (let k = 0; k < items.length; k += 70) await inTurn(async () => {
    if (signal?.aborted) throw { code: "cancelled" };
    let seed = items.length + k; const dice = () => (seed = (seed * 1103515245 + 12345) % 2147483648), mix = (a) => a.map((x) => [dice(), x]).sort((x, y) => x[0] - y[0]).map(([, x]) => x);
    const cells = mix(items.slice(k, k + 70)).map((x, i) => ({ item: x, line: x.line, box: x.box, t: x.opts[0], opts: mix(x.opts), n: i + 1 }));
    const sheets = wordSheets(page, cells, Math.max(1, Math.min(3, pictures - !!hand.picture)));
    const r = await ask(inkPrompt({ lang, cells, sheets: sheets.length, hand: !!hand.picture, mixed: hand.mixed }), [...sheets, hand.picture].filter(Boolean), { signal }), said = parseInk(r.text);
    for (const c of cells) { const s = said.get(c.n); if (s && s.i < c.opts.length) onWord(c.item, { t: c.opts[s.i] ?? null, sure: s.sure }); }
  }, 2);
}

// ---------- Where a word is on the page ----------
/** An English sentence with Hebrew words in it, also when a Hebrew word begins it. */
const mostlyEnglish = (t) => { const en = t.filter(hasLatin).length; return en >= 4 && en >= t.filter(hasHebrew).length * 2; };
/** Which way a line of an English and Hebrew page runs: by where its words stand in the ink when it has
 *  both languages (what Claude says about that is sometimes wrong, and then the whole line shows flipped). */
function lineWay(page, box, words, said) {
  const t = words.map((w) => w.t), first = t.find((x) => hasHebrew(x) || hasLatin(x));
  if (!t.some(hasHebrew)) return t.some(hasLatin) ? "L" : said || "L";
  if (!t.some(hasLatin)) return said || "R";
  if (said === "L" && hasLatin(first) && mostlyEnglish(t)) return "L"; // nothing speaks against it (the ink alone can't tell when words are missing)
  const fit = (dir) => placeWords(page, box, placeOrder(t, dir).filter((i) => !onlyMarks(t[i])).map((i) => t[i]))?.cost;
  try { const l = box && fit("L"), r = box && fit("R"); if (l != null && r != null && Math.abs(l - r) > 0.06) return l < r ? "L" : "R"; } catch (e) { console.warn(e); }
  return hasLatin(first) || mostlyEnglish(t) ? "L" : said || mainWay(t.join(" "));
}
/** Is the last word of a Hebrew line really its first? A word alone at the right edge with a wide gap
 *  after it (the end of the sentence above) is sometimes read last. The ink shows where it stands. */
function lastIsFirst(page, box, t, dir) {
  if (!box || dir !== "R" || t.length < 6 || t.some(hasLatin) || onlyMarks(t.at(-1))) return false;
  const fit = (t) => placeWords(page, box, t.filter((x) => !onlyMarks(x)))?.cost ?? 9;
  try { const turned = fit([t.at(-1), ...t.slice(0, -1)]); return turned < -0.15 && fit(t) - turned > 0.2; } catch (e) { console.warn(e); return false; }
}
/** The number of the line's word that stands at `x` (thousandths of the page), or -1. */
function wordAt(page, line, x) {
  let best = -1, near = 1e9;
  line.words.forEach((w, i) => {
    if (onlyMarks(w.t) && line.words.length > 1) return;
    const b = wordBox(page, line, w.s), d = b ? Math.max(0, b.left - x, x - b.right) + Math.abs((b.left + b.right) / 2 - x) / 1e4 : 1e9;
    if (d < near) { near = d; best = i; }
  });
  return best;
}
/** Each line's words with where they stand: [[s, box]] in reading order. */
const boxesOf = (page, line) => placeOrder(line.ai, line.dir).filter((s) => !onlyMarks(line.ai[s])).map((s) => [s, wordBox(page, line, s)]).filter(([, b]) => b);
const lookCache = new WeakMap(); // by a line's box: {key, looks: Map(s -> look)}
/** Look at a page's writing, a line at a time so that nothing waits for it. Gives every line its `m`: {l, r: where
 *  its writing begins and ends, b: the words that stand after a wide gap}. Returns whether anything changed. */
async function studyPage(page, lines, goOn = () => true) {
  const known = lines.filter((l) => l.box && l.ai?.length && l.words.length), tall = (median(known.map((l) => l.box.bottom - l.box.top)) / 1000) * page.height, shapes = new Map();
  for (const l of known) {
    await new Promise((r) => setTimeout(r)); if (!goOn()) return false;
    try {
      const boxes = boxesOf(page, l), shape = lineShape(page, l, boxes), key = l.dir + l.ai.join(" "); if (shape) shapes.set(l, shape);
      if (lookCache.get(l.box)?.key !== key) lookCache.set(l.box, { key, looks: new Map(boxes.map(([s, b]) => [s, wordLook(page, l, b, tall)])) });
    } catch (e) { console.warn(e); }
  }
  const usual = median([...shapes.values()].flatMap((s) => s.gaps.map((g) => g[0]))); let changed = false;
  for (const [l, s] of shapes) { const m = { l: s.l, r: s.r, b: s.gaps.filter(([g]) => g > Math.max(20, usual * 4)).map((g) => g[1]) }; if (JSON.stringify(m) !== JSON.stringify(l.m)) { l.m = m; changed = true; } }
  return changed;
}
const lookOf = (line, s) => { const c = lookCache.get(line.box); return c?.key === line.dir + line.ai?.join(" ") ? c.looks.get(s) : null; };
/** How much of two words is the same letters in the same order: 0 to 1. */
function sameLetters(a, b) {
  a = [...a.replace(/[^\p{L}]/gu, "")]; b = [...b.replace(/[^\p{L}]/gu, "")]; let p = new Array(b.length + 1).fill(0);
  for (const x of a) { const q = [0]; b.forEach((y, j) => q.push(x === y ? p[j] + 1 : Math.max(p[j + 1], q[j]))); p = q; }
  return (2 * p.at(-1)) / (a.length + b.length || 1);
}
/** The words elsewhere on the page that say something else but whose ink looks like this one's, and which share
 *  letters with it (ink alone finds words of about the same shape that have nothing to do with it), nearest first. */
function lookAlikes(lines, line, w, most = 2) {
  const mine = line.box && lookOf(line, w.s), own = wordParts(w.t), said = [own.core, ...(w.a || []).slice(0, 3).map((x) => wordParts(x).core)]; if (!mine || onlyMarks(w.t) || [...own.core].length < 2) return [];
  const best = new Map();
  for (const l of lines) for (const x of l.words) {
    if (!l.box || x === w || isUnsure(x) || onlyMarks(x.t) || isStarred(x.t) || hasHebrew(x.t) !== hasHebrew(w.t) || l.words.some((y) => y !== x && y.s === x.s && !onlyMarks(y.t))) continue;
    const t = wordParts(x.t).core, look = t !== own.core && [...t].length > 1 && said.some((o) => sameLetters(t, o) >= (Math.min([...t].length, [...o].length) < 5 ? 0.6 : 0.5)) && lookOf(l, x.s); if (!look) continue;
    const d = lookApart(mine, look); if (d < 0.34 && d < (best.get(t) ?? 9)) best.set(t, d);
  }
  return [...best].sort((a, b) => a[1] - b[1]).slice(0, most).map(([t]) => own.pre + t + own.post);
}
/** The box (thousandths of the page) of word number `s` of the line as it was read (`line.ai`), or null. */
const boxCache = new WeakMap();
function wordBox(page, line, s) {
  if (!line.box || !line.ai?.length) return null;
  const words = line.ai, order = placeOrder(words, line.dir).filter((i) => !onlyMarks(words[i]) || words.length === 1);
  let c = boxCache.get(line.box);
  const key = line.dir + words.join(" ");
  if (!c || c.page !== page || c.key !== key) { c = { page, key, boxes: null, turned: lastIsFirst(page, line.box, words, line.dir) }; boxCache.set(line.box, c); }
  if (c.turned) order.unshift(order.pop());
  let at = order.indexOf(s);
  for (let d = 1; at < 0 && d < words.length; d++) at = Math.max(order.indexOf(s - d), order.indexOf(s + d)); // a mark by itself: the word beside it
  if (at < 0) return null;
  if (!c.boxes) { try { c.boxes = placeWords(page, line.box, order.map((i) => words[i])) || []; } catch (e) { console.warn(e); c.boxes = []; } }
  return c.boxes[at] || null;
}
