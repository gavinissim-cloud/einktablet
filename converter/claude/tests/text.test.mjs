// The text logic on its own: node converter/claude/tests/text.test.mjs
import { readFileSync } from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";
const dir = new URL("..", import.meta.url).pathname, ctx = vm.createContext({ atob, TextEncoder, Blob, console });
const names = "wordWays wayRuns placeOrder lineString stringWords answerWords parseAnswer parseReadings pastFixes learnFix recentFixes retype paragraphs wordFile seferFile isGlued splitMarks joinMarks parseChoices tidyChoices confusions findPara keepMarks isBullet evenLines columnGaps".split(" ");
vm.runInContext(readFileSync(dir + "word.js", "utf8").replace('"use strict";', "") + readFileSync(dir + "text.js", "utf8").replace('"use strict";', "") + `;globalThis.T={${names}}`, ctx);
const T = Object.fromEntries(Object.entries(ctx.T)), j = (x) => JSON.parse(JSON.stringify(x));
let n = 0; const eq = (a, b, m) => { assert.deepEqual(j(a), b, m); n++; };

// Where the words stand on the page, from right to left
eq(T.placeOrder(["אמר", "רבא", "לא"], "R"), [0, 1, 2]);
eq(T.placeOrder(["He", "asks", "why"], "L"), [2, 1, 0]);
eq(T.placeOrder(["He", "asks", "ממה", "נפשך", "then"], "L"), [4, 2, 3, 1, 0], "a Hebrew phrase in an English line runs right to left");
eq(T.placeOrder(["אמר", "see", "page", "12", "כאן"], "R"), [0, 3, 2, 1, 4], "an English phrase in a Hebrew line runs left to right");
eq(T.placeOrder(["in", "ברכות", ":", "He"], "L"), [3, 2, 1, 0], "a mark on the English side stands to the right of the Hebrew word");
eq(T.placeOrder(["דף", "ו:", "says"], "L"), [2, 0, 1]);

// Marks at a line's two ends, and marks standing loose
const said = (t) => T.parseAnswer("#1 R " + t, true)[0].words.map((w) => w.t).join("|");
for (const [t, want] of [["• דבר אחד", "•|דבר|אחד"], [": דבר אחד", ":|דבר|אחד"], [". דבר", ".|דבר"], ["- דבר", "-|דבר"], ["(דבר אחד)", "(דבר|אחד)"], ["( דבר אחד )", "(דבר|אחד)"], ["[ דבר ] אחד", "[דבר]|אחד"], ["דבר ( אחד", "דבר|(אחד"], ["{דבר}", "{דבר}"],
  ['" דבר אחד " שם', '"דבר|אחד"|שם'], ['"דבר אחד "', '"דבר|אחד"'], ['דבר אחד "', 'דבר|אחד"'], ['“דבר” ״אחד״', '"דבר"|"אחד"'], ['אמר " רש"י כאן " שם', 'אמר|"רש"י|כאן"|שם'], ["דבר , אחד !", "דבר,|אחד!"], ["דבר - אחד", "דבר|-|אחד"], ["(א) 1. דבר", "(א)|1.|דבר"], ["דבר (", "דבר|("], ["[ ⟦דבר|דבק⟧ ] אחד", "[דבר]|אחד"]]) eq(said(t), want, t);
eq(T.parseAnswer("#1 R [ ⟦דבר|דבק⟧ ]", true)[0].words[0].a, ["[דבק]"], "the other readings carry the marks too");
eq(T.parseAnswer("#1 R • דבר\n#2: R (שם)\n#3 | R | כן\n#4 R: לא\n#5@10-20 R : שם", true).map((r) => [r.n, r.words.map((w) => w.t).join(" ")]), [[1, "• דבר"], [2, "(שם)"], [3, "כן"], [4, "לא"], [5, ": שם"]], "the row's own signs are not writing");
for (const [was, typed, want] of [["סוף,", "תחלה,", "תחלה,"], ["סוף,", "תחלה,,", "תחלה,"], ["סוף,", "תחלה.,", "תחלה."], ["[סוף", "[תחלה", "[תחלה"], ["[סוף", "[[תחלה", "[תחלה"], ['"סוף"', '"רש"י"', '"רש"י"'], ["סוף", "תחלה", "תחלה"], ["סוף,", "תחלה", "תחלה"], ["סוף!", "סוף!!", "סוף!!"], ["סוף,", "", ""], ["סוף,", ",", ","], ["(סוף),", "(תחלה),", "(תחלה),"], ["סוף,", "ראש תחלה,", "ראש תחלה,"], ["•", "•", "•"]]) eq(T.keepMarks(was, typed), want, `${was} ${typed}`);

// The lines of a page into paragraphs: a crossed-out line in between (no words) is no clear space; a real space is
const row = (t, top, more = {}) => ({ words: t ? t.split(" ").map((t, s) => ({ t, s })) : [], dir: "R", box: { top, bottom: top + 30, left: 150, right: 820 }, ...more }), joined = (l) => T.paragraphs([l], true).map((p) => p.text);
eq(joined([row("אחד שנים", 100), row("שלש ארבע", 133), row("", 166), row("חמש שש", 199), row("שבע שמנה", 232)]), ["אחד שנים שלש ארבע חמש שש שבע שמנה"]);
eq(joined([row("אחד שנים", 100), row("שלש ארבע", 133), row("חמש שש", 199), row("שבע שמנה", 232)]), ["אחד שנים שלש ארבע", "חמש שש שבע שמנה"]);
eq(joined([row("אחד שנים", 100), row("שלש ארבע", 133), row("", 166, { box: { top: 166, bottom: 190, left: 2, right: 50 } }), row("חמש שש", 199), row("שבע שמנה", 232)]), ["אחד שנים שלש ארבע", "חמש שש שבע שמנה"], "a punched hole beside the page is no line");
eq(joined([row("אחד שנים", 100), row("שלש ארבע", 133), row("• חמש שש", 166)]), ["אחד שנים שלש ארבע", "• חמש שש"]);
const many = { "סם": [{ to: "שם", n: 3, at: 1 }], "דף": [{ to: "רף", n: 1, at: 9 }], "כל": [{ to: "בל", n: 1, at: 5 }] }; eq([T.recentFixes(many, 2, true), T.recentFixes(many, 2)], [[["סם", "שם"], ["דף", "רף"]], [["דף", "רף"], ["כל", "בל"]]], "what was corrected again and again is told first");

// Plain text for other programs, checked against the Unicode rules by hand
eq(T.lineString(["asks", "ו:", "then"], "L"), "asks ו:\u200f then", "a mark that belongs to the Hebrew stays on its left");
eq(T.lineString(["in", "ברכות", ":", "He"], "L"), "in ברכות\u200e: He");
eq(T.lineString(["אמר", "(see", "it)", "כאן"], "R"), "אמר \u200e(see it)\u200e כאן");
for (const [w, d] of [[["asks", "ו:", "then"], "L"], [["in", "ברכות", ":", "He"], "L"], [["אמר", "(see", "it)", "כאן"], "R"], [['רש"י', "ד\"ה", "(א)"], "R"]]) eq(T.stringWords(T.lineString(w, d), d), w, "back to the same words");

// Claude's answer
eq(T.parseAnswer('#1 R אמר ⟦רבא|רבה|רבי⟧, בשם רש"י\n#2 L He asks ⟦ממה|מהו⟧ נפשך\n#3 -\n#4 R חצי', false), [
  { n: 1, dir: "R", words: [{ t: "אמר", s: 0 }, { t: "רבא,", u: 1, a: ["רבה,", "רבי,"], s: 1 }, { t: "בשם", s: 2 }, { t: 'רש"י', s: 3 }] },
  { n: 2, dir: "L", words: [{ t: "He", s: 0 }, { t: "asks", s: 1 }, { t: "ממה", u: 1, a: ["מהו"], s: 2 }, { t: "נפשך", s: 3 }] },
  { n: 3, dir: null, words: [] }], "the last line isn't finished yet");
eq(T.parseAnswer("#4 R חצי", true).length, 1);
eq(T.parseAnswer("Here are the lines:\n12 people came\n\n#7 L 12 people came", true), [{ n: 7, dir: "L", words: [{ t: "12", s: 0 }, { t: "people", s: 1 }, { t: "came", s: 2 }] }], "talk around the answer is not a line");
eq(T.parseAnswer("#3@120-168 R שלום", true), [{ n: 3, dir: "R", words: [{ t: "שלום", s: 0 }], top: 120, bottom: 168 }]);
eq(T.parseAnswer("#12+ R שורה\n#0+ L top\n#4+ -", true).map((r) => [r.n, r.after, r.dir, r.words.length]), [[12, true, "R", 1], [0, true, "L", 1]], "lines the line finder missed");
eq(T.parseAnswer("#5 R - כן", true)[0].words.length, 2, "a dash with words after it is writing");
eq(T.answerWords('גמ׳ ⟦הי׳|הו׳⟧ ״כן״').map((w) => w.t), ["גמ'", "הי'", '"כן"']);
eq(T.answerWords("א ⟦לא היה|לאהיה⟧ ב").map((w) => [w.t, w.u || 0]), [["א", 0], ["לא", 1], ["היה", 1], ["ב", 0]]);
eq(T.answerWords("א ⟦נשבר").map((w) => w.t), ["א", "נשבר"], "a bracket never closed is just a word");
eq(T.answerWords("מ⟦ח|ה⟧ר"), [{ t: "מחר", u: 1, a: ["מהר"], s: 0 }]);
eq(T.parseReadings("1. ממה\n- מהו\n`ממה`\nI think this could also be read in a few other ways\nמנה"), ["ממה", "מהו", "מנה"]);

// Corrections: offered, not applied; changing back undoes them
const f = {};
eq(T.learnFix(f, "שומן,", "גמ',", 1), { from: "שומן", to: "גמ'" });
T.learnFix(f, "שומן", "גמ'", 2); T.learnFix(f, "שומן", "שומר", 3);
eq(T.pastFixes(f, "(שומן)"), ["(גמ')", "(שומר)"]);
eq(T.pastFixes(f, "constructor"), []);
T.learnFix(f, "גמ'", "שומן", 4);
eq(T.pastFixes(f, "שומן"), ["שומר"]);
eq(T.learnFix(f, "אב", "א ב", 5), null);
eq(T.recentFixes(f, 5), [["גמ'", "שומן"], ["שומן", "שומר"]]);

// Stars where a word couldn't be read are never learned or offered, also those saved before
const st = {}; eq([T.learnFix(st, "דמהי", "דמהי****", 1), T.learnFix(st, "סם", "*****", 1), T.learnFix(st, "סם", "??", 1), Object.keys(st).length], [null, null, null, 0]);
const old = { "סם": [{ to: "שם***", n: 3, at: 9 }, { to: "שם", n: 1, at: 1 }] }; eq([T.pastFixes(old, "סם"), T.recentFixes(old, 9), T.confusions(old)], [["שם"], [["סם", "שם"]], [["ס", "ש", 1]]]);

// Typing over a whole line keeps the words that didn't change
const W = T.answerWords("אמר ⟦רבא|רבה⟧ בשם רב"), r = T.retype(W, "אמר רבה בשם רב הונא");
eq(r.words.map((w) => [w.t, w.s, w.ok || 0]), [["אמר", 0, 0], ["רבה", 1, 1], ["בשם", 2, 0], ["רב", 3, 0], ["הונא", 3, 1]]);
eq(r.pairs, [["רבא", "רבה", 1]]);
eq(T.retype(W, "").words, []);

// Paragraphs
const ln = (t, top, left = 100, right = 900, d = "R") => ({ dir: d, box: { top, bottom: top + 30, left, right }, words: T.answerWords(t) });
const pg = [ln("אחת שתים", 100), ln("שלוש", 140, 600), ln("ארבע", 180), ln("חמש", 220, 100, 800), ln("שש", 260), ln("", 300)];
const par = (...pages) => T.paragraphs(pages, true).map((p) => p.text);
eq(T.paragraphs([pg], false).length, 5);
eq(par(pg), ["אחת שתים שלוש", "ארבע", "חמש שש"]);
// by where the writing stands (m), not by the line's box; and where a wide gap was left inside a line
const wr = (t, top, l, r, b = []) => ({ ...ln(t, top, 0, 1000), m: { l, r, b } });
eq(par([wr("כותרת כאן", 60, 400, 650), wr("אמר רבא שלום", 100, 160, 740), wr("ועוד דבר אחד", 140, 162, 835), wr("סוף ענין הרי הוא", 180, 158, 830, [2]), wr("בא לומר", 220, 160, 836), wr("ויש לדון", 260, 161, 700)]), ["כותרת כאן", "אמר רבא שלום ועוד דבר אחד סוף ענין", "הרי הוא בא לומר", "ויש לדון"]);
eq(par([wr("אחת שתים", 100, 160, 835), wr("שלוש ארבע", 140, 160, 835)], [wr("חמש שש", 90, 150, 820), wr("שבע שמנה", 130, 150, 820)]), ["אחת שתים שלוש ארבע חמש שש שבע שמנה"], "a paragraph goes on over the page");
eq(par([wr("אחת שתים", 100, 160, 835), wr("שלוש", 140, 600, 835)], [wr("חמש שש", 90, 150, 820)]).length, 2);
// a word that has two marks beside it, or was deleted, at the gap
eq(par([{ ...wr("אמר לו. כך", 100, 160, 835, [1]), words: T.splitMarks(T.answerWords("אמר (לו). כך"), "R") }]).join("|"), "אמר|(לו). כך");
eq(par([{ ...wr("אמר לו", 100, 160, 835, [7]) }]), ["אמר לו"]);

// The Word file: a Hebrew phrase in an English line is one right-to-left run
const xml = await T.wordFile("Notes", [{ text: T.lineString(["asks", "ממה", "נפשך:", "then"], "L"), dir: "L" }, { text: 'אמר רש"י', dir: "R" }]).text();
assert(/<w:rtl\/><\/w:rPr><w:t xml:space="preserve">ממה נפשך<\/w:t>/.test(xml)); assert(xml.includes("<w:bidi/>")); assert(xml.includes("רש&quot;י")); n += 3;

// Set like a sefer: the same words in the same order, the first words bold, the last line in the middle, unread places marked
const ruler = (t, { size }) => t.length * size * 4.6; // every letter as wide as the next
const long = "אמר רבא כל מי שיש לו חצר ולא בא בה אדם מעולם אינו צריך לומר דבר לחבירו כלל וכן הדין", sf = [{ text: "ענין החצר", dir: "R" }, { text: long, dir: "R" }, { text: "אבל קצר **** כאן", dir: "R" }, { text: 'Now the word ממה נפשך: comes in a line of English that is long enough "so" <b>', dir: "L" }];
for (const rashi of [false, true]) {
  const z = Buffer.from(await T.seferFile(sf, { square: "AAECAwQF".repeat(20), bold: "AAECAwQF".repeat(20), rashi: "AAECAwQF".repeat(20) }, ruler, { rashi }).arrayBuffer()).toString("utf8"), body = z.slice(z.indexOf("<w:body>"), z.indexOf("</w:body>"));
  const said = body.match(/<w:p>.*?<\/w:p>/gs).map((p) => [...p.matchAll(/<w:t(?: [^>]*)?>([^<]*)<|<w:(?:br|tab)\/>/g)].map((m) => m[1] ?? " ").join("")).join(" ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').split(/\s+/).filter(Boolean).join(" ");
  eq(said, sf.map((p) => p.text).join(" ")); eq([body.includes("framePr"), (body.match(/w:rStyle w:val="Opening"/g) || []).length], [false, 3]); eq((body.match(/w:highlight/g) || []).length, 1);
  assert(body.includes('<w:cols w:num="2"')); assert(z.includes("Noto Rashi Hebrew") === rashi); n += 2;
  const first = body.match(/<w:p>.*?<\/w:p>/gs).find((p) => p.includes("Opening")), lines = first.split("<w:br/>"); assert(lines.length > 2 && lines.every((l) => /<w:t/.test(l)) && /^<\/w:r><w:r><w:tab\/>/.test(lines[1]) && lines.at(-1).includes("<w:tab/>")); n++; // the second line is set in, the last begins in the middle
}
assert(!(await T.seferFile([{ text: long, dir: "R" }], null, ruler).text()).includes("embedRegular")); n++; // no letters at hand, no heading: still a file

// Lines shared out: each fits, the first two are shorter, and the evenest way is taken
const cut = T.evenLines(Array(20).fill(100), 20, (k) => (k < 2 ? 500 : 720)); eq(cut, [0, 4, 8, 14]); eq(T.evenLines([100, 900], 20, () => 700), null, "a word wider than the column"); eq(T.evenLines([100], 20, () => 700), [0]);
// Columns: a full page's gaps fill it to the foot, the last page keeps the plain gap, and no line stands alone
const tall = { lines: 10, line: 100, gap: 30 }; eq(T.columnGaps([4, 5, 4, 5, 4, 5], tall), { gaps: [92, 30, 92, 30, 30, 30], last: 4 }); eq(T.columnGaps([3], tall), { gaps: [30], last: 0 });
eq(T.columnGaps([3, 3, 3, 3, 3, 3], tall, 3), { gaps: [92, 30, 92, 30, 30, 30], last: 4 }, "a title makes the first page's columns shorter"); eq(T.columnGaps([25], tall).last, -1, "one long paragraph over both pages");

// The top of the page: half of the name on each side of the daf, the page's number at the end; the title where the piece begins
const partOf = async (o, ps = sf) => { const z = Buffer.from(await T.seferFile(ps, null, ruler, o).arrayBuffer()).toString("utf8"), cut = (a, b) => z.slice(z.indexOf(a), z.indexOf(b)); return { top: [...cut("<w:hdr ", "</w:hdr>").matchAll(/<w:t(?: [^>]*)?>([^<]*)<|<w:tab\/>/g)].map((m) => m[1] ?? "|").join(""), size: +(cut("<w:hdr ", "</w:hdr>").match(/<w:b\/><w:bCs\/><w:sz w:val="(\d+)"/) || [])[1], body: cut("<w:body>", "</w:body>") }; };
const a1 = await partOf({ name: "בית <אברהם>", daf: 'דף ב ע"א', title: "ענין אחר" }); eq(a1.top, "|בית|דף ב ע&quot;א|&lt;אברהם&gt;|א"); eq(a1.size, 34); assert(a1.body.includes(">ענין אחר<") && !a1.body.includes("ענין החצר") && a1.body.includes('w:fmt="hebrew1" w:start="1"')); n++;
const a2 = await partOf({ name: "ברכה", title: "", first: 14 }); eq(a2.top, "|ברכה|||א"); assert(!a2.body.includes('w:val="Title"') && /ענין/.test(a2.body) && a2.body.includes('w:start="14"')); n++; // the middle of a piece: no title, and no word of the text is left out
const a3 = await partOf({ name: "שם ארוך מאד של ספר גדול שאין לו סוף ואינו נכנס", daf: "פרק ראשון דף קכז עמוד שני ועוד הרבה" }); assert(a3.size >= 8 && a3.size < 34); n++;
const a4 = await partOf({ name: "Book of Notes", daf: "2a" }, [sf[3], sf[3]]); eq(a4.top, "|Book of|2a|Notes|1"); assert(a4.body.includes('w:fmt="decimal"') && !/<\/w:cols><w:bidi\/>|w:space="400"\/><w:bidi\/>/.test(a4.body)); n++;
eq((await partOf({}, [])).top, "||||א", "nothing filled in, nothing written: still a file");

// Marks beside a phrase in the other language stand where the writer puts them
const split = (t, d = "L") => T.splitMarks(T.answerWords(t), d).map((w) => w.t).join("|");
eq(split("he is פטור. [so"), "he|is|פטור|.|[so");
eq(split("The גמ' on דף י. asks"), "The|גמ'|on|דף|י.|asks", "the dot of a page number is part of it");
eq(split("see ברכות ב: there"), "see|ברכות|ב:|there");
eq(split("case [עיין תוס' דף ו.]. we"), "case|[|עיין|תוס'|דף|ו.|].|we");
eq(split('writes "אבג דהו" and'), 'writes|"אבג|דהו"|and', "quotes look the same either way");
eq(split('writes "אבג דהו". So'), 'writes|"|אבג|דהו|".|So');
eq(split('writes "אבג דהו'), 'writes|"אבג|דהו', "a quote that goes on in the next line");
eq(split('it is רש"י.'), 'it|is|רש"י|.');
eq(split("says (see תוס' שם) so"), "says|(see|תוס'|שם|)|so");
eq(split("like רש\"י (שם) says"), 'like|רש"י|(שם)|says', "a bracket inside the phrase stays whole");
eq(split("אמר etc. שם the word. שם", "R"), "אמר|etc.|שם|the|word|.|שם");
eq(split("אמר רבא. לא שנו", "R"), "אמר|רבא.|לא|שנו", "Hebrew in a Hebrew line is left alone");
const w1 = T.splitMarks(T.answerWords("is ⟦חייב.|חיוב.⟧ The"), "L"); eq(w1.map((w) => [w.t, w.s, w.a || 0]), [["is", 0, 0], ["חייב", 1, ["חיוב"]], [".", 1, 0], ["The", 2, 0]]);
eq(T.joinMarks(w1, "L").map((w) => [w.t, w.a || 0]), [["is", 0], ["חייב.", ["חיוב."]], ["The", 0]]);
eq(T.joinMarks(T.splitMarks(T.answerWords("case [עיין תוס'] we"), "L"), "L").map((w) => w.t).join(" "), "case [עיין תוס'] we");
// Two Hebrew phrases with a dash between them in an English sentence stand in English order
const seenAs = (t, d = "L") => { const w = T.splitMarks(T.answerWords(t), d).map((x) => x.t); return T.placeOrder(w, d).reverse().map((i) => w[i]).join(" "); };
eq(seenAs('more טפח - ע"ש. The'), 'more טפח - ע"ש . The');
eq(seenAs('is אבג דהו. - ע"ש.'), 'is דהו אבג . - ע"ש .');
eq(seenAs('says "אבג - דהו" so'), 'says דהו" - "אבג so', "but not inside a quote");
eq(seenAs("אמר one - two שם", "R"), "שם one - two אמר");
for (const t of ['he is פטור. [so', 'case [עיין תוס\' דף ו.]. we', 'more טפח - ע"ש. The', 'writes "אבג דהו". So']) { const w = T.splitMarks(T.answerWords(t), "L").map((x) => x.t); eq(T.stringWords(T.lineString(w, "L"), "L"), j(w), "the text keeps its words: " + t); eq(T.lineString(w, "L").replace(/[\u200e\u200f]/g, ""), t); }
assert(T.lineString(["more", "טפח", "-", 'ע"ש', ".", "The"], "L").includes("\u200e-\u200e")); n++;

// Choices for many words
eq(T.parseChoices("3 אחר|אחד|אחז\n4! דף | רב\nnothing\n#5: a|b\n6. -\n7 ש", false), [{ n: 3, sure: false, list: ["אחר", "אחד", "אחז"] }, { n: 4, sure: true, list: ["דף", "רב"] }, { n: 5, sure: false, list: ["a", "b"] }, { n: 6, sure: false, list: [] }]);
eq([T.tidyChoices("לא", ["האיסור"]), T.tidyChoices("לא,", ["האיסור", "לא"], true)], [[], ["האיסור,"]], "read from the ink alone: a word of another length may be the right one");
eq(T.tidyChoices('"אחר,', ["אחד", '"אחד"', "אחר", "אחז.", "", "משהו אחר לגמרי וארוך", "'"]).slice(0, 1), ['"אחד,']);
eq(T.tidyChoices("אחר", ["אחר.", "אחד", "אחד", "אחז", "."]), ["אחד", "אחז"]);
eq(T.tidyChoices(".", ["אחד"]), []);
// What gets mixed up in a hand
const g = {}; for (const [a, b, k] of [["דף", "רף", 1], ["דבר", "רבר", 2], ['ח"ב', "חייב", 3], ["אבג", "קרשתצ", 4]]) T.learnFix(g, a, b, k);
eq(T.confusions(g)[0], ["ד", "ר", 2]); assert(!T.confusions(g).some(([a]) => a === "ג")); n++;
// The paragraph a line belongs to
const ps = [{ text: "אמר רבא" }, { text: "so אמר רבא said" }, { text: "אמר רבא" }];
eq([T.findPara(ps, "אמר רבא", 0), T.findPara(ps, "אמר רבא", 1), T.findPara(ps, "רבא said", 0), T.findPara(ps, "רב", 0), T.findPara(ps, "", 0)], [0, 2, 1, -1, -1]);
console.log(`text: ${n} checks passed`);
