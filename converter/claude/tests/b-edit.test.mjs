// Checking and correcting: the round of unsure words, choices, corrections, mixed lines, the document.
import { inflateRawSync } from "node:zlib";
import { open, drawn, upload, answers, settled, chosen, texts, check, done } from "./rig.mjs";
const errs = [];
const word = (page, t, n = 0) => page.locator(".w", { hasText: new RegExp(`^${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`) }).nth(n);
const standing = (page, n) => page.evaluate((n) => [...document.querySelectorAll(".words")[n].querySelectorAll(".w")].map((w) => [w.getBoundingClientRect().left, w.textContent]).sort((a, b) => a[0] - b[0]).map((x) => x[1]).join(" "), n);
{ // Hebrew
  const lines = ["אמר רבא בר רב הונא", "לא שנו אלא בשומן", "אבל שומן אחר מותר", "כך אמר שומן גדול"];
  const { page, errors } = await open(); errs.push(errors);
  await answers(page, [["R", "אמר ⟦רבא|רבה|רבי⟧ בר רב ⟦הונא|הוני⟧"], ["R", "לא שנו אלא ⟦בשומן|בשומו⟧"], ["R", "אבל שומן אחר מותר"], ["R", "כך אמר שומן גדול"]], "שומן\nשומר\nגמ'\nשומן׳\nזומן");
  await page.evaluate(() => { const f = T.five; T.five = (w) => (w === "שומן" ? ["שומר"] : f(w)); });
  await page.evaluate(() => { const plain = T.five; T.five = (w) => ({ "רבא": ["רבא", "רבי", "דבא", "רכא", "רנא", "רכז"], "הונא": ["הוני", "הונא", "הוכא", "חונא", "הינא", "הזנא"] }[w] || plain(w)); });
  await upload(page, await drawn(page, lines)); await settled(page); await chosen(page);
  check(await page.evaluate(() => T.of("five").length === 1 && docPages(state.doc)[0].lines.flatMap((l) => l.words).every((w) => w.t === "שומן" ? w.a.length === 1 : w.a.length >= 5 && !w.a.includes(w.t) && new Set(w.a).size === w.a.length)), "every word has five other readings ready");
  await word(page, "מותר").click(); check(await page.locator(".opts button").count() === 5 && await page.evaluate(() => T.of("word").length) === 0, "a clicked word shows them at once"); await page.waitForTimeout(400); check(await page.evaluate(() => T.of("word").length) === 0, "without asking again"); await page.keyboard.press("Escape");
  check(await page.locator("#next").textContent() === "Check 3 words" && await page.locator(".w.u").count() === 3, "three unsure words");
  await page.click("#next");
  check(await page.inputValue("#say") === "רבא" && (await page.locator(".opts button").allTextContents()).join().startsWith("רבי,דבא,רבה,") && await page.locator(".opts button").count() === 5, "the first word: what its ink was read as by itself comes first, then what Claude doubted when it read the line");
  check(await page.evaluate(() => document.activeElement.id === "say" && document.querySelectorAll(".strip i").length) === 1, "framed in the handwriting, ready to type");
  await page.keyboard.press("Enter");
  check(await page.inputValue("#say") === "הונא" && (await texts(page))[0] === lines[0], "Enter keeps the word and goes on");
  await page.keyboard.press("ArrowDown"); check(await page.inputValue("#say") === "הוני", "the arrow picks a choice"); await page.keyboard.press("Enter");
  check((await texts(page))[0] === "אמר רבא בר רב הוני" && await page.inputValue("#say") === "בשומן", "the choice is taken");
  await page.keyboard.press("Tab"); check(await page.locator("#panel").isHidden() && (await page.locator("#toast").textContent()).includes("1 still to check") && await page.locator("#next").textContent() === "Check 1 word", "Tab skips; the end is told");
  await page.click("#next"); await page.keyboard.press("Escape"); check(await page.locator("#panel").isHidden() && await page.locator(".w.u").count() === 1, "Esc stops");
  check(await page.evaluate(() => T.calls.length) === 2, "the round asks Claude nothing more");
  // clicking a word that is not highlighted
  await word(page, "שומן").click(); check(await page.locator(".opts button").count() === 1, "a word with fewer than five"); await page.waitForFunction(() => document.querySelectorAll(".opts button").length > 3);
  check((await page.locator(".opts button").allTextContents()).join() === "שומר,גמ',שומן',זומן", "a clicked word gets real readings", (await page.locator(".opts button").allTextContents()).join());
  const ask = await page.evaluate(() => ({ p: T.of("word")[0].prompt, n: T.of("word")[0].images.length })); check(ask.n === 2 && !/שומן|אחר מותר|אבל/.test(ask.p), "asked by its picture alone, with words that show the hand; Claude is told neither the reading nor the sentence", ask.n + ask.p);
  await page.locator(".opts button", { hasText: "גמ'" }).click(); await page.waitForTimeout(150);
  check((await texts(page))[2] === "אבל גמ' אחר מותר" && (await texts(page))[3] === "כך אמר שומן גדול", "only that word changes");
  check(await page.locator(".w.u").count() === 1 && await page.locator("#next").textContent() === "Check 1 word", "nothing else gets highlighted");
  await word(page, "שומן").click(); check((await page.locator(".opts button").allTextContents()).slice(0, 2).includes("גמ'your correction"), "the correction is offered near the top at the same reading", await page.locator(".opts").textContent());
  await page.waitForFunction(() => T.of("word").length === 2); await page.waitForTimeout(100); const five = await page.locator(".opts button").count(); check(five <= 5 && five >= 3, "never more than five choices"); await page.keyboard.press("Escape");
  await word(page, "גמ'").click(); check((await page.locator(".opts button").first().textContent()) === "שומן", "the first reading can be taken back"); await page.keyboard.press("Escape");
  // typing: several words, nothing, a mark
  await word(page, "גדול").click(); await page.fill("#say", "גדול מאד."); await page.keyboard.press("Enter"); check((await texts(page))[3] === "כך אמר שומן גדול מאד.", "one word typed as two");
  await word(page, "מאד.").click(); await page.locator("#panel button", { hasText: "Delete word" }).click(); check((await texts(page))[3] === "כך אמר שומן גדול", "a word deleted");
  await page.click("#undo"); await page.click("#undo"); check((await texts(page))[3] === "כך אמר שומן גדול", "undo, twice");
  await page.click("#undo"); check((await texts(page))[2] === "אבל שומן אחר מותר" && await page.evaluate(() => !Object.keys(currentWriter().fixes).includes("שומן") && !currentWriter().samples.some((s) => s.from === "שומן")), "undo also forgets the correction");
  await word(page, "שומן").click(); await page.fill("#say", "גמ'"); await page.keyboard.press("Enter"); await page.waitForTimeout(150);
  // a whole line
  await page.locator(".dots").nth(1).click(); await page.locator("#panel button", { hasText: "Type this line" }).click(); await page.fill(".edit", "לא שנו אלא בשומן בהמה"); await page.keyboard.press("Enter"); check((await texts(page))[1] === "לא שנו אלא בשומן בהמה" && await page.locator(".w.u").count() === 1, "a line typed over keeps its other words", (await texts(page)).join("|") + (await page.locator(".w.u").allTextContents()));
  await page.locator(".dots").nth(1).click(); await page.locator("#panel button", { hasText: "Type this line" }).click(); await page.fill(".edit", "xx"); await page.keyboard.press("Escape"); check((await texts(page))[1] === "לא שנו אלא בשומן בהמה", "Esc leaves the line");
  await page.locator(".dots").nth(3).click(); await page.locator("#panel button", { hasText: "Add a line" }).click(); await page.keyboard.type("סוף"); await page.keyboard.press("Enter"); check((await texts(page))[4] === "סוף", "a line added");
  await page.locator(".dots").nth(4).click(); await page.locator("#panel button", { hasText: "Delete this line" }).click(); check((await texts(page)).length === 4, "a line deleted");
  // read one line again: what was confirmed is told, and stays confirmed
  await page.evaluate(() => { T.rows[0] = ["R", "אמר ⟦רבא|רבה⟧ בר רב הוני"]; }); await page.locator(".dots").nth(0).click(); await page.locator("#panel button", { hasText: "Read this line again" }).click(); await settled(page);
  check(await page.evaluate(() => T.of("read").at(-1).prompt.includes("confirmed these words in it: רבא , הוני")) && await page.locator(".line").nth(0).locator(".u").count() === 0 && (await texts(page))[0] === "אמר רבא בר רב הוני", "one line read again");
  // the next page learns from the corrections
  await page.evaluate(() => { T.rows = [["R", "אבל שומן אחר"], ["R", "שלום"]]; }); await page.evaluate(() => { addTo = state.doc; }); await upload(page, await drawn(page, ["אבל שומן אחר", "שלום"])); await settled(page, 2);
  const last = await page.evaluate(() => ({ p: T.of("read").at(-1).prompt, n: T.of("read").at(-1).images.length })); check(last.p.includes("שומן → גמ'") && last.p.includes("words by this same writer") && last.p.includes("whole lines by this same writer") && last.n === 4, "Claude is shown the corrections", last.n);
  check((await texts(page))[4] === "אבל שומן אחר" && await page.locator(".w.u").count() === 1, "and nothing is changed or highlighted by itself");

  // the document
  await page.click("#tabText"); const para = page.locator("#page p"); check(await page.inputValue("#flow") === "flow", "a new document has its lines joined"); await page.selectOption("#flow", "lines"); check(await para.count() === 6 && await para.first().getAttribute("dir") === "rtl", "or line by line");
  await page.selectOption("#flow", "flow"); check(await para.count() < 6, "joined into paragraphs"); await page.selectOption("#flow", "lines");
  await para.nth(3).click(); await page.keyboard.press("Home"); await page.keyboard.type("ובכן "); await page.waitForTimeout(500);
  check(await page.evaluate(() => state.doc.final.paras[3].text) === "ובכן כך אמר שומן גדול", "typed into the document", await page.evaluate(() => JSON.stringify(state.doc.final.paras)));
  await page.keyboard.press("End"); await page.keyboard.press("Enter"); await page.keyboard.type("פסקה חדשה"); await page.waitForTimeout(500); check(await page.evaluate(() => state.doc.final.paras.length === 7 && state.doc.final.paras[4].dir === "R"), "a new paragraph");
  await page.click("#tabCheck"); await word(page, "גדול").click(); await page.fill("#say", "גדולה"); await page.keyboard.press("Enter"); await page.click("#tabText");
  check(await para.nth(3).textContent() === "ובכן כך אמר שומן גדולה", "a word fixed under Check goes into the edited document"); check(await page.locator("#behind").isHidden(), "nothing is missing from it");
  await para.nth(1).click(); await page.keyboard.press("Home"); await page.keyboard.press("Delete"); await page.waitForTimeout(500); await page.click("#tabCheck"); await word(page, "שנו").click(); await page.fill("#say", "שנינו"); await page.keyboard.press("Enter"); await page.click("#tabText");
  check(await page.locator("#behind").isVisible(), "says so when a change can't be carried over"); await page.click("#behind button"); await page.click("#boxOk"); await page.waitForFunction(() => !state.doc.final && document.querySelectorAll("#page p").length === 6, null, { timeout: 5000 }).catch(() => {}); check(await para.count() === 6 && (await para.nth(1).textContent()).startsWith("לא שנינו"), "and can be made again");
  { // the document is closed while that question is open
    await para.nth(1).click(); await page.keyboard.press("End"); await page.keyboard.type(" עוד"); await page.waitForTimeout(500); const id = await page.evaluate(() => state.doc.id);
    for (const how of ["again", "flow"]) { await page.evaluate((how) => { if (how === "again") startOver(); else { $("flow").value = "flow"; $("flow").onchange(); } }, how); await page.waitForSelector("#box[open]"); await page.evaluate(() => { const d = state.doc; state.doc = null; window.held = d; }); await page.keyboard.press("Escape"); await page.waitForTimeout(150); await page.evaluate(() => { state.doc = window.held; renderText(); }); }
    check(await page.evaluate((id) => docs.get(id).final.paras[1].text.endsWith("עוד") && !docs.get(id).flow, id), "closed while it asks: nothing breaks or is lost");
    await page.evaluate(async () => { delete state.doc.final; store.save(state.doc); renderText(); });
  }
  // files
  await page.click("#word"); await page.click("#plain"); await page.waitForFunction(() => T.saved.length === 2); const [w, t] = await page.evaluate(() => T.saved);
  check(w.filename === "notes.docx" && t.filename === "notes.txt" && t.data.startsWith("\ufeffאמר רבא בר רב הוני\nלא שנינו"), "a Word file and a text file", t.data);
  const b = Buffer.from(w.data); check(b.subarray(0, 2).toString() === "PK" && b.includes("<w:bidi/>") && b.includes("גדולה"), "the Word file has the text, right to left");
  await page.close();
}
{ // English with Hebrew
  const { page, errors } = await open(); errs.push(errors); await page.click("#langMix + span");
  const lines = ["He asks ממה נפשך if so", "in ברכות דף ו: it says", "אמר רבא see page 12 שם", "the end of it all now"];
  await answers(page, [["L", "He asks ממה ⟦נפשך|נפשו⟧ if so"], ["L", "in ברכות דף ו: it says"], ["R", "אמר רבא see page 12 שם"], ["L", "in ברכות : it ⟦says|said⟧"]], "ממה\nמנה");
  await upload(page, await drawn(page, lines)); await settled(page); await chosen(page);
  check(await page.evaluate(() => { const w = docPages(state.doc)[0].lines.flatMap((l) => l.words).filter((x) => !onlyMarks(x.t)); return w.every((x) => hasHebrew(x.t) || x.u ? x.a?.length >= 5 : !x.a); }), "Hebrew and doubtful words have five; plain English ones wait for a click");
  await word(page, "asks").click(); await page.waitForFunction(() => T.of("word").length === 1); await page.waitForTimeout(150); check(await page.evaluate(() => docPages(state.doc)[0].lines[0].words[1].k === INK_CLOSE && !T.of("word")[0].prompt.includes("asks")), "and get theirs then"); await page.keyboard.press("Escape");
  check(await page.evaluate(() => /mixes English and Hebrew/.test(T.calls[0].prompt)), "asked as a mixed page");
  check(await standing(page, 0) === "He asks נפשך ממה if so", "a Hebrew phrase stands as written", await standing(page, 0));
  check(await standing(page, 1) === "in ו: דף ברכות it says", "דף ו: too", await standing(page, 1));
  check(await standing(page, 2) === "שם see page 12 רבא אמר", "an English phrase in a Hebrew line", await standing(page, 2));
  check(await standing(page, 3) === "in ברכות : it says", "a colon on the English side", await standing(page, 3));
  const dots = await page.evaluate(() => { const w = [...document.querySelectorAll(".w")].find((x) => x.textContent === "ו:"), r = document.createRange(); r.setStart(w.firstChild, 0); r.setEnd(w.firstChild, 1); const a = r.getBoundingClientRect().left; r.setStart(w.firstChild, 1); r.setEnd(w.firstChild, 2); return r.getBoundingClientRect().left < a; }); check(dots, "the two dots stand left of the ו");
  // the same in the document and for other programs (plain text, no help from the page's own markup)
  await page.click("#tabText"); await page.selectOption("#flow", "lines"); const seen = await page.evaluate(() => [...document.querySelectorAll("#page p")].map((p) => { const n = p.firstChild, out = []; for (let i = 0; i < n.length; i++) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1); const b = r.getBoundingClientRect(); if (b.width > 0.5) out.push([b.left, n.data[i]]); } return out.sort((a, b) => a[0] - b[0]).map((x) => x[1]).join("").replace(/\s+/g, " ").trim(); }));
  const rev = (s) => [...s].reverse().join("");
  check(seen[0] === `He asks ${rev("ממה נפשך")} if so` && seen[1] === `in ${rev("ברכות דף ו:")} it says` && seen[2] === `${rev("שם")} see page 12 ${rev("אמר רבא")}` && seen[3] === `in ${rev("ברכות")}: it says`, "letter by letter in the document", JSON.stringify(seen));
  await page.click("#tabCheck");
  // the word under the click is the word framed: its frame lies over its ink
  for (const [t, at] of [["asks", 1], ["ממה", 2], ["נפשך", 3], ["if", 4]]) {
    await word(page, t).click(); await page.waitForSelector(".strip i"); await page.waitForTimeout(60);
    const ok = await page.evaluate(({ at }) => { const f = document.querySelector(".strip i"), s = f.closest(".strip").getBoundingClientRect(), r = f.getBoundingClientRect(), g = document.createElement("canvas").getContext("2d"); g.font = "40px 'DejaVu Sans',Arial,sans-serif"; const c = 110 * 0 + (r.left + r.width / 2 - s.left) / s.width; window.mid ||= []; window.mid[at] = c; return c > 0 && c < 1; }, { at }); check(ok, "framed: " + t); await page.keyboard.press("Escape");
  }
  const mid = await page.evaluate(() => window.mid); check(mid[1] < mid[3] && mid[3] < mid[2] && mid[2] < mid[4], "frames stand in the order on the page: asks, נפשך, ממה, if", String(mid));
  await word(page, "ממה").click(); check(await page.evaluate(() => document.getElementById("say").dir) === "rtl", "a Hebrew word is typed right to left"); await page.fill("#say", "then"); check(await page.evaluate(() => document.getElementById("say").dir) === "ltr", "an English one left to right"); await page.keyboard.press("Escape");
  await word(page, "ממה").click(); await page.locator("#panel button", { hasText: "Swap" }).click(); check(await standing(page, 0) === "He asks ממה נפשך if so", "swapped"); await page.click("#undo");
  await page.locator(".dots").nth(3).click(); await page.locator("#panel button", { hasText: "right to left" }).click(); check(await page.evaluate(() => document.querySelectorAll(".words")[3].dir) === "rtl", "a line's way turned", await page.evaluate(() => JSON.stringify([docPages(state.doc)[0].lines.map((l) => l.dir), [...document.querySelectorAll(".words")].map((w) => w.dir)]))); await page.click("#undo");
  await word(page, "so").click(); await page.fill("#say", "so,"); await page.keyboard.press("Enter"); check(await standing(page, 0) === "He asks נפשך ממה if so,", "a comma typed on an English word");
  await page.close();
}
await done("editing", errs.flat());
