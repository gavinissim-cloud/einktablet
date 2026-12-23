// What may be changed in somebody's notes, and what may not: node converter/claude/tests/notes.test.mjs
import { readFileSync } from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";
const dir = new URL("..", import.meta.url).pathname, ctx = vm.createContext({ console, setTimeout, clearTimeout });
const names = "parseEdits guard putIn numberEdits editedParas editPieces textWords quotedWords findWords wordPlaces changePlace parseCompare settleLooks parseHabits editParts editPrompt comparePrompt habitPrompt isIn bracketed isSource turns askEdits".split(" ");
vm.runInContext(["ink", "word", "text", "read", "notes"].map((f) => readFileSync(dir + f + ".js", "utf8").replace('"use strict";', "")).join("\n") + `;globalThis.T={${names}};globalThis.setAsk=(f)=>{ask=f}`, ctx);
const T = ctx.T, j = (x) => JSON.parse(JSON.stringify(x)); let n = 0; const eq = (a, b, m) => { assert.deepEqual(j(a), b, m); n++; }, ok = (x, m) => { assert.ok(x, m); n++; };
/** The changes that rows make in some paragraphs, and the text after them. */
const run = (paras, rows, dir = "R") => { const w = paras.map((t) => T.textWords(t)), list = []; for (const r of T.parseEdits(rows, true)) T.putIn(list, T.guard(w, r)); T.numberEdits(list); return { list: j(list), text: T.editedParas(paras.map((text) => ({ text, dir })), list).map((p) => p.text), all: (say) => T.editedParas(paras.map((text) => ({ text, dir })), list.map((c) => ({ ...c, say }))).map((p) => p.text) }; };
const one = (text, from, to, kind = "fix", at = 1, dir) => run([text], `1 | ${at} | ${from} | ${to} | ${kind} | why`, dir);

// rows
eq(T.parseEdits("1 | 3 | א ב | א ג | fix | spelling\n2 | 4 | ד | | ask | Which one?\nnone\nsome words\n3 | 5 | ה | ה,", false), [{ p: 1, at: 3, from: "א ב", to: "א ג", kind: "fix", why: "spelling" }, { p: 2, at: 4, from: "ד", to: null, kind: "ask", why: "Which one?" }], "whole rows only, while it is being written");
eq(T.parseEdits("- `#1 | @3 | א | - | fix | not needed`", true)[0]?.to, "", "a dash takes the word out");
// only what differs is changed
let r = one("אמר רבא דשומר חנם פטר מן האונס", "דשומר חנם פטר מן", "דשומר חנם פטור מן"); eq(r.list.map((c) => [c.a, c.b, c.to, c.kind, c.n]), [[4, 5, "פטור", "fix", 1]]); eq(r.text, ["אמר רבא דשומר חנם פטור מן האונס"]); eq(r.all(0), ["אמר רבא דשומר חנם פטר מן האונס"], "no puts the writer's word back");
r = one("זה כלל הגדל בכל התורא כולה", "כלל הגדל בכל התורא", "כלל הגדול בכל התורה"); eq(r.list.map((c) => c.to), ["הגדול", "התורה"], "two mistakes in one row are two changes");
eq(one("אמר רבא", "אמר רב", "אמר רבה").list, [], "words that aren't there: nothing"); eq(one("אמר רבא", "אמר רבא", "אמר רבא").list, [], "the same again: nothing"); eq(run(["א"], "4 | 1 | א | ב | fix | x").list, []);
eq(one("כתב הרב כי הרב אמר", "הרב", "הרבה", "fix", 4).list[0].a, 3, "the place nearest to the number"); eq(one('כתב רש״י שם', 'כתב רש"י שם', 'כתב רש"י, שם').list[0].kind, "mark", "typed with other quote marks");
// added words
r = one("הלך הבית ואמר", "הלך הבית", "הלך אל הבית", "add"); eq(r.text, ["הלך [אל] הבית ואמר"], "an added word stands in brackets"); eq(r.all(1), ["הלך אל הבית ואמר"], "until the writer says yes"); eq(r.all(0), ["הלך הבית ואמר"]); eq([r.list[0].a, r.list[0].b, r.list[0].new], [1, 1, [0]]);
eq(one("הלך הבית", "הלך הבית", "הלך הוא אל הבית,", "add").text, ["הלך [הוא אל] הבית,"], "one pair of brackets, the comma outside"); eq(one("הלך הבית", "הלך הבית", "הלך משם ובא מהר אל הבית", "add").list[0].kind, "ask", "a whole phrase isn't added: a question");
for (const t of ['רמב"ם', "גמ'", "דף", "סימן", "12", 'כ"ז', "בסעיף"]) eq(one("כן כתב להדיא", "כן כתב", `כן כתב ${t}`, "add").list[0].kind, "ask", "a source is never added: " + t);
eq(one("כן כתב להדיא", "כן כתב", 'כן כתב הרמב"ם', "add").text, ["כן כתב להדיא"], "nor put in until it is answered"); eq(one("כן כתב להדיא", "כן כתב", 'כן כתב הרמב"ם', "add").list[0].to, null, "and isn't suggested either");
eq(one("he goes home", "he goes", "he's goes", "fix", 1, "L").list[0].kind, "fix"); ok(!T.isSource("doesn't") && !T.isSource("אבל") && T.isSource("page") && T.isSource("הרמב\"ם"));
eq(one("עיין בסי' קלב' שם", "קלב'", 'קל"ב', "fix", 3).text, ['עיין בסי\' קל"ב שם'], "the same number written rightly is no new source"); eq(one("עיין בסי' קלב שם", "קלב", 'קל"ב סעיף ב\'', "fix", 3).list[0].kind, "ask");
// meaning, other words, taking out
eq(one("ולכן הוא אסור לכולם", "הוא אסור", "הוא מותר").list[0].kind, "ask", "the ruling isn't turned around"); eq(one("ולכן הוא אסור", "הוא אסור", "אינו אסור").list[0].kind, "ask"); eq(one("he is not liable", "is not liable", "is liable", "fix", 1, "L").list[0].kind, "ask"); eq(one("זה דלא כרבא", "דלא כרבא", "שלא כרבא").list[0].kind, "fix", "another form of no is still no");
r = one("והוא דבר יפה מאד", "דבר יפה", "דבר משובח"); eq([r.list[0].kind, r.list[0].to, r.text[0]], ["ask", "משובח", "והוא דבר יפה מאד"], "a nicer word is only asked about"); eq(one("ומה דהק' שם", "דהק'", "שהקשה").list[0].kind, "fix", "a word written short may be written out");
eq(one("א בית גדול ויפה מאד ונאה פה", "בית גדול ויפה מאד ונאה פה", "בית פה").list[0].kind, "ask", "a sentence isn't cut"); eq(one("זה הוי הוי מותר", "הוי הוי", "הוי").text, ["זה הוי מותר"], "a word written twice is");
// quotations and stars
const q = T.textWords('כתב בזה וז"ל אסור לאכל אף דרך תשלום עכ"ל ומה שכתב "לאכל" פירושו לאכל ממש'); eq(q.filter((_, i) => T.quotedWords(q)[i]), ["אסור", "לאכל", "אף", "דרך", "תשלום", '"לאכל"']);
r = one(q.join(" "), "לאכל", "לאכול", "fix", 5); eq([r.list[0].kind, r.list[0].to, r.text[0] === q.join(" ")], ["ask", "לאכול", true], "a word of a quotation isn't changed"); eq(one(q.join(" "), "לאכל ממש", "לאכול ממש", "fix", 14).list[0].kind, "fix", "outside of it, yes"); eq(one('רש"י כתב כן ותוס\' כתב לא', "כתב כן", "כתב, כן", "fix", 2).list[0].kind, "mark", 'רש"י opens no quotation');
eq(T.quotedWords(T.textWords('הרב ז"ל אמר כן')).some(Boolean), false, "of blessed memory opens none either"); eq(one("כתב **** שם", "כתב **** שם", "כתב הרב שם").list, [], "stars stay"); eq(one("כתב **** שם", "****", "", "fix", 2).list, []); eq(one("כתבו **** שם", "כתבו **** שם", "כתב **** שם").text, ["כתב **** שם"], "what stands beside them may change");
// marks; a place is changed once
r = run(["אמר רבא שומר פטר ולכן"], "1 | 2 | רבא שומר | רבא, שומר | fix | comma\n1 | 4 | פטר | פטור | fix | x\n1 | 4 | פטר ולכן | פטור, ולכן | fix | x\n1 | 3 | שומר | שמר | ask | who?"); eq(r.list.map((c) => [c.kind, c.to, c.n ?? 0]), [["mark", "רבא,", 0], ["ask", null, 1], ["fix", "פטור", 2]], "in the order of the text; commas have no number"); eq(r.text, ["אמר רבא, שומר פטור ולכן"]);
eq(run(["אמר רבא"], "1 | 2 | רבא | רבא : | fix | x").text, ["אמר רבא:"], "a stop stands on its word");
// a word that may have been read wrong
r = one("היבן מצינו כן", "היבן", "היכן", "page"); eq([r.list[0].kind, r.list[0].look, r.text[0]], ["ask", 1, "היבן מצינו כן"]); { const l = r.list.map((c) => ({ ...c, page: "new" })); T.settleLooks(l); eq([l[0].kind, T.isIn(l[0])], ["fix", true], "the page says so: changed"); } { const l = r.list.map((c) => ({ ...c, page: "?" })); T.settleLooks(l); eq([l[0].kind, T.isIn(l[0])], ["ask", false], "it can't be told: a question"); }
eq([...T.parseCompare("1 A!\n2 -\n3: B\n`4 b`\nrow 5 A")], [[1, "A!"], [2, "-"], [3, "B"]]);
// English with Hebrew: the marks stay where they belong
r = run(["He say that שומר חנם is פטור. so it dont matter"], "1 | 2 | say that | says that | fix | x\n1 | 9 | dont | doesn't | fix | x", "L"); eq(r.text.map((t) => t.replace(/[\u200e\u200f]/g, "")), ["He says that שומר חנם is פטור. so it doesn't matter"]); ok(/פטור\u200e?\.?/.test(r.text[0]));
// where a changed word stands in the handwriting
{ const line = (t) => ({ words: t.split(" ").map((x) => ({ t: x })) }), L = [line("אמר רבא שומר חנם"), line("פטר מן האונס ולא"), line("מן הגניבה כלל")].map((l) => ({ page: 1, line: l })), w = [T.textWords("אמר רבא שומר שכר פטר מן האונס"), T.textWords("ולא מן הגניבה כלל")], at = T.wordPlaces(w, L);
  const p = T.changePlace({ p: 0, a: 4, b: 5 }, at, 7); eq([L.findIndex((x) => x.line === p.line), p.from, p.to, p.whole], [1, 0, 1, true]); eq(at(0, 3)?.i, 3, "a word changed since, in its place"); const g = T.changePlace({ p: 1, a: 1, b: 1 }, at, 4); eq([g.from, g.whole], [3, false], "an added word: the word before it"); eq(L.findIndex((x) => x.line === T.changePlace({ p: 1, a: 1, b: 3 }, at, 4).line), 2); }
// habits: the numbers are counted here
eq(T.parseHabits("twice | once | 1, 2, 9, 2\nother | x | 2, 3\nthird | y | 3, 4\nnone", [1, 2, 3, 4].map((x) => ({ n: x }))), [{ t: "twice", better: "once", ns: [1, 2] }, { t: "third", better: "y", ns: [3, 4] }], "only real numbers, each once, two at least");
// long notes: shared out, and a paragraph that was cut off is asked for again
eq(T.editParts([["א".repeat(1000)], ["ב".repeat(900)], ["ג"], ["ד".repeat(4000)]], [0, 1, 2, 3]), [[0], [1, 2], [3]]);
{ const asked = [], got = []; ctx.setAsk(async (p, im, o) => { asked.push(p); eq(im, []); const again = asked.length > 1; const text = again ? "2 | 1 | גד | גדי | fix | x\n" : "1 | 1 | אב | אבא | fix | x\n2 | 1 | גד | גדי | fix | x\n2 | 2 | הו"; o.onText({ text: text.slice(0, 20) }); return { text, truncated: !again }; }); const parts = [];
  await T.askEdits([["אב", "כן"], ["גד", "הוא"]], [0, 1], { lang: "he", onRows: (l) => got.push(...l), onPart: (l) => parts.push(...j(l)) }); eq([asked.length, parts], [2, [0, 1]]); ok(!/^#1 /m.test(asked[1].split("The paragraphs to go over")[1]) && /^#2 /m.test(asked[1].split("The paragraphs to go over")[1])); eq(got.map((x) => x.p), [1, 2, 2]); }
{ const p = T.editPrompt({ lang: "he", todo: [{ n: 1, words: "א ב ג ד ה ו ז ח ט י כ ל".split(" ") }], rest: "" }); ok(/י ⟦11⟧ כ ל/.test(p) && /Never add a source/.test(p) && /ask/.test(p)); ok(/yeshivish English/.test(T.editPrompt({ lang: "mix", todo: [{ n: 1, words: ["a"] }], rest: "" }))); }
console.log(`notes: ${n} checks passed`);
