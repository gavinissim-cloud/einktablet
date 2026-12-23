// The handwriting side: tapping it, choices that arrive while words are changed, what is learned for each person, older pages.
import { open, drawn, upload, answers, settled, chosen, texts, check, done } from "./rig.mjs";
const errs = [], word = (page, t, n = 0) => page.locator(".w", { hasText: new RegExp(`^${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`) }).nth(n);
/** The letters of a paragraph from left to right, as the browser shows them. */
const seenIn = (page, sel) => page.evaluate((sel) => [...document.querySelectorAll(sel)].map((p) => { const out = [], walk = document.createTreeWalker(p, 4); for (let n; (n = walk.nextNode()); ) for (let i = 0; i < n.length; i++) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1); const b = r.getBoundingClientRect(); if (b.width > 0.5) out.push([b.left, n.data[i]]); } return out.sort((a, b) => a[0] - b[0]).map((x) => x[1]).join("").replace(/\s+/g, ""); }), sel);
const saved = (page) => page.waitForFunction(() => document.getElementById("saved").textContent === "Saved" && !store.dirty.size && !store.busy.size);
{ // tapping a word of the handwriting shows it in the typed text
  const { page, errors } = await open(); errs.push(errors); await page.click("#langMix + span");
  const lines = ["He asks ממה נפשך if so and ends", "אמר רבא see the last page שם", "The word שלום. then more of it"];
  await answers(page, [["L", lines[0]], ["R", lines[1]], ["L", lines[2]]]); await upload(page, await drawn(page, lines)); await settled(page); await chosen(page);
  for (const [n, ws] of [[0, ["He", "asks", "נפשך", "ממה", "if", "so", "and", "ends"]], [1, ["אמר", "רבא", "page", "see", "שם"]], [2, ["The", "word", "שלום", "then", "it"]]]) for (const w of ws) {
    const [l, r, t, b] = await page.evaluate(({ n, w }) => { const p = docPages(state.doc)[0], line = p.lines[n], s = document.querySelectorAll(".strip")[n]; s.scrollIntoView({ block: "center" }); const q = s.getBoundingClientRect(); return [q.left, q.right, q.top, q.bottom]; }, { n, w });
    const at = await page.evaluate(async ({ n, w }) => { const p = docPages(state.doc)[0], line = p.lines[n], c = await pageCanvas(p), b = wordBox(c, line, line.words.find((x) => x.t === w).s), [x0, x1] = stripSides(c, line); return (((b.left + b.right) / 2000) * c.width - x0) / (x1 - x0); }, { n, w });
    await page.mouse.click(l + at * (r - l), (t + b) / 2); await page.waitForSelector(".w.sel"); check(await page.locator(".w.sel").textContent() === w && await page.locator(".w.sel").count() === 1, "tapped: " + w, await page.locator(".w.sel").textContent()); await page.keyboard.press("Escape");
  }
  // the frame really lies on that word's ink: a tap where the drawing program put "asks"
  check(await page.evaluate(async () => { const p = docPages(state.doc)[0], c = await pageCanvas(p), g = document.createElement("canvas").getContext("2d"); g.font = "40px 'DejaVu Sans',Arial,sans-serif"; const k = c.width / 1500, x = 110 + g.measureText("He ").width + g.measureText("asks").width / 2; return p.lines[0].words[wordAt(c, p.lines[0], ((x * k) / c.width) * 1000)].t; }) === "asks", "the place agrees with the ink");
  await page.close();
}
{ // words changed while their choices are on the way; a second look that disagrees; undo
  const { page, errors } = await open(); errs.push(errors); const lines = ["אמר רבא בר רב הונא", "לא שנו אלא בשומן", "אבל שומן אחר מותר"];
  await answers(page, lines.map((t) => ["R", t])); await page.evaluate(() => { T.wrong = ["אחר", "שנו"]; const ok = T.answer; T.answer = async (p, i, n) => { if (T.kind(p) === "five") await new Promise((r) => { T.go = r; }); return ok(p, i, n); }; });
  await upload(page, await drawn(page, lines)); await settled(page); await page.waitForFunction(() => T.go);
  check(/getting word choices/.test(await page.locator(".pg header").textContent()), "says that it is getting choices");
  await word(page, "רבא").click(); await page.fill("#say", "רבה"); await page.keyboard.press("Enter");
  await page.locator(".dots").nth(1).click(); await page.locator("#panel button", { hasText: "Delete this line" }).click();
  await word(page, "מותר").click(); check(await page.locator(".opts button:not(:has(small))").count() === 0, "none yet"); await page.evaluate(() => T.go()); await page.waitForFunction(() => document.querySelectorAll(".opts button").length === 5); check(true, "an open word gets them as they come"); await page.keyboard.press("Escape"); await chosen(page);
  const w = await page.evaluate(() => docPages(state.doc)[0].lines.map((l) => l.words.map((w) => [w.t, w.a?.length || 0, w.u || 0]))); check(w.length === 2 && w[0][1][0] === "רבה" && w[0][1][1] === 1 && w[1][2].slice(0, 2).join() === "אחר,5" && w[1][2][2] > 0, "a changed word keeps only its own; the doubted one is to be checked", JSON.stringify(w));
  check((await texts(page)).join("|") === "אמר רבה בר רב הונא|אבל שומן אחר מותר" && await page.locator("#next").textContent() === "Check 1 word", "nothing is changed by itself");
  await page.click("#undo"); await page.click("#undo"); check((await texts(page)).join("|") === lines.join("|") && await page.evaluate(() => docPages(state.doc)[0].lines[2].words.every((w) => w.a?.length === 5)), "undo keeps the choices that came meanwhile", JSON.stringify(await page.evaluate(() => docPages(state.doc)[0].lines.map((l) => l.words.map((w) => w.a?.length)))));
  await page.close();
}
{ // everything corrected or confirmed is kept for that person only, and shown before their next page
  const { page, errors } = await open(); errs.push(errors); const lines = ["אמר רבא בר רב הונא", "לא שנו אלא בשומן", "אבל דבר אחר מותר"];
  await answers(page, [["R", "אמר ⟦רבא|רבה⟧ בר רב הונא"], ["R", lines[1]], ["R", "אבל רבר אחר מותר"]]); const pic = await drawn(page, lines); await upload(page, pic); await settled(page); await chosen(page);
  await page.click("#next"); await page.keyboard.press("Enter"); await word(page, "רבר").click(); await page.fill("#say", "דבר"); await page.keyboard.press("Enter"); await page.waitForTimeout(300);
  const m = await page.evaluate(() => ({ s: currentWriter().samples.map((x) => [x.from, x.t]), l: inkOf(currentWriter()).lines.map((x) => x.t), right: state.doc.right })); check(JSON.stringify(m) === JSON.stringify({ s: [["רבר", "דבר"], ["רבא", "רבא"]], l: ["אבל דבר אחר מותר", lines[0]], right: 92 }), "the misread word, the doubtful one, both lines, and how much was right", JSON.stringify(m));
  await page.evaluate(() => { addTo = state.doc; }); await upload(page, pic); await settled(page, 2); const p = await page.evaluate(() => { const c = T.of("read").at(-1); return [c.images.length, /misread or hard to read before/.test(c.prompt), /whole lines by this same writer/.test(c.prompt), c.prompt.includes("רבר → דבר")].join(); }); check(p === "4,true,true,true", "the next page is read with them", p);
  await page.click("#homeBtn"); check((await page.locator("#sofar").textContent()).startsWith("1 correction so far for your handwriting"), "told on the start page");
  await page.selectOption("#writer", "+"); await page.fill("#boxInput", "Moshe"); await page.click("#boxOk"); await page.waitForFunction(() => currentWriter().name === "Moshe"); await page.evaluate(() => { addTo = null; }); await upload(page, pic); await settled(page); check(await page.evaluate(() => { const c = T.of("read").at(-1); return c.images.length === 2 && !c.prompt.includes("רבר"); }), "another person's page is read without them");
  await page.close();
}
{ // English corrections aren't shown when a Hebrew page is read
  const { page, errors } = await open(); errs.push(errors);
  const r = await page.evaluate(async () => { const c = document.createElement("canvas"); c.width = c.height = 40; const img = c.toDataURL(), w = { fixes: {}, samples: [{ t: "then", from: "than", img }, { t: "דבר", from: "רבר", img }] }; learnFix(w.fixes, "than", "then", 1); learnFix(w.fixes, "רבר", "דבר", 2); const a = await lessons(w, null, 2, { lang: "he" }), b = await lessons(w, null, 2, { lang: "mix" }); return [a.text.includes("than"), a.text.includes("רבר"), a.words.width, b.text.includes("than"), b.words.width].join(); }); check(r === "false,true,200,true,400", "Hebrew pages learn from Hebrew only", r); await page.close();
}
{ // a page saved by the earlier version, with an English line shown from right to left
  const old = (t, dir, k = 0) => ({ id: "l" + Math.random().toString(36).slice(2), dir, st: "done", box: { top: 100, bottom: 130, left: 50, right: 950 }, words: t.split(" ").map((t, s) => ({ t, s, ...(k ? { k: 1 } : {}) })), ai: t.split(" ") });
  const account = { "data/users/u_1/d1": { id: "d1", kind: "doc", title: "Old", lang: "mix", writer: "w-me", pages: ["p1"], created: 1, updated: 5 }, "data/users/u_1/d1/pages/p1": { id: "p1", kind: "page", doc: "d1", status: "done", updated: 5, lines: [old("The משנה on דף ט: writes אבא אמר", "R"), old("he is פטור. [so it is", "L", 1), old("and more of it here", "L")] } };
  const { page, errors } = await open({ account }); errs.push(errors); await page.locator("#docs button").click(); await page.waitForSelector(".words");
  const seen = await page.evaluate(() => [...document.querySelectorAll(".words")].map((p) => p.dir + ":" + [...p.querySelectorAll(".w")].map((w) => [w.getBoundingClientRect().left, w.textContent]).sort((a, b) => a[0] - b[0]).map((x) => x[1]).join(" "))); check(seen.join("|") === "ltr:The משנה on ט: דף writes אמר אבא|ltr:he is פטור . [so it is|ltr:and more of it here", "an older page is put right", seen.join("|"));
  await page.waitForTimeout(900); check(await page.evaluate(() => T.calls.length) === 0, "opening it asks Claude nothing"); await page.close();
}
{ // Check, the document and other programs show the same order
  const { page, errors } = await open({ size: { width: 1400, height: 900 } }); errs.push(errors); await page.click("#langMix + span");
  const lines = ['more טפח - ע"ש. The rest of it', 'case [עיין תוס\' שם דף ו.]. we could', 'is אבג דהו. - ע"ש.', 'he is פטור. [so it says] "אבג דהו". And', "אמר רבא see the page. שם", 'only "but" חייב (ברכות ב.) here'];
  await answers(page, lines.map((t, i) => [i === 4 ? "R" : "L", t])); await upload(page, await drawn(page, lines)); await settled(page); const a = await seenIn(page, ".words"); await page.click("#tabText"); await page.selectOption("#flow", "lines"); const b = await seenIn(page, "#page p");
  const r = (s) => [...s].reverse().join(""), want = [`more${r("טפח")}-${r('ע"ש')}.Therestofit`, `case[.${r("ו")}${r("דף")}${r("שם")}'${r("תוס")}${r("עיין")}].wecould`, `is${r("אבגדהו")}.-${r('ע"ש')}.`, `heis${r("פטור")}.[soitsays]"${r("אבגדהו")}".And`, `${r("שם")}.seethepage${r("אמררבא")}`];
  check(a.slice(0, 5).join("|") === want.join("|"), "as on the page, under Check", a.join("|")); check(a.join("|") === b.join("|"), "and the same in the document", b.join("|")); await page.close();
}
{ // on a phone the handwriting is big enough to tap, and slides to the word
  const { page, errors } = await open({ size: { width: 390, height: 780 }, touch: true }); errs.push(errors); const lines = ["אמר רבא בר רב הונא לא שנו אלא בשומן", "אבל שומן אחר מותר לכל דבר שבעולם", "so"]; await answers(page, lines.slice(0, 2).map((t) => ["R", t])); await upload(page, await drawn(page, lines.slice(0, 2).concat("שורה שלישית כאן"))); await settled(page); await chosen(page); await page.waitForTimeout(200);
  const at = await page.evaluate(() => { const s = document.querySelector(".strip"), a = s.getBoundingClientRect(), i = s.firstChild.getBoundingClientRect(); return [i.width > 600, Math.abs(i.right - a.right) < 2, document.documentElement.scrollWidth <= 390].join(); }); check(at === "true,true,true", "starts at the line's beginning, the page itself doesn't slide", at);
  await word(page, "בשומן").tap(); await page.waitForSelector(".strip i"); await page.waitForTimeout(100); check(await page.evaluate(() => { const s = document.querySelector(".strip").getBoundingClientRect(), f = document.querySelector(".strip i").getBoundingClientRect(); return f.left >= s.left - 1 && f.right <= s.right + 1; }), "the framed word is in view"); await page.close();
}
{ // the account answers late, while a line is being typed: what is typed stays
  const a = await open(); errs.push(a.errors); const lines = ["אמר רבא בר רב הונא", "לא שנו אלא בשומן", "אבל שומן אחר מותר"]; await answers(a.page, lines.map((t) => ["R", t])); await upload(a.page, await drawn(a.page, lines)); await settled(a.page); await chosen(a.page); await saved(a.page); await a.page.waitForTimeout(100);
  const account = await a.page.evaluate(() => T.account); await a.page.close(); const b = await open({ account, context: a.ctx }), page = b.page; errs.push(b.errors); await page.waitForSelector(".words");
  await page.locator(".dots").nth(1).click(); await page.locator("#panel button", { hasText: "Type this line" }).click(); await page.keyboard.type(" חדש"); await page.evaluate(() => { const k = Object.keys(T.account).find((x) => x.includes("/pages/")); T.account[k].updated += 1e6; T.account[k].lines[0].words[0].t = "אחר"; return loadPages(state.doc); });
  check(await page.locator(".edit").count() === 1 && (await page.inputValue(".edit")).endsWith("חדש"), "a line being typed isn't lost"); await page.keyboard.press("Enter"); check((await texts(page))[1] === "לא שנו אלא בשומן חדש", "and is kept");
  await page.evaluate(() => { const k = Object.keys(T.account).find((x) => x.includes("/pages/")); T.account[k] = { ...T.account[k], updated: Date.now() + 2e6 }; T.account[k].lines[0].words[0].t = "אחר"; return loadPages(state.doc); }); check((await texts(page))[0].startsWith("אחר") && (await page.locator(".words").first().textContent()).startsWith("אחר"), "another device's newer copy is shown"); await page.close();
}
{ // the account's storage fails for a while: tried again, and nothing hangs
  const { page, errors } = await open(); errs.push(errors); const lines = ["אמר רבא בר רב הונא", "לא שנו אלא בשומן", "אבל שומן אחר מותר"]; await answers(page, lines.map((t) => ["R", t])); await page.evaluate(() => { store.wait = 200; T.failWrites = true; });
  await upload(page, await drawn(page, lines)); await settled(page); await chosen(page); await page.waitForFunction(() => document.getElementById("saved").textContent === "Saved on this device", null, { timeout: 15000 }); await page.evaluate(() => { T.failWrites = false; }); await page.waitForFunction(() => Object.keys(T.account).filter((k) => k.includes("/pages/")).length === 1 && document.getElementById("saved").textContent === "Saved", null, { timeout: 15000 }); check(true, "saved to the account when it answers again"); await page.close();
}
await done("handwriting", errs.flat());
