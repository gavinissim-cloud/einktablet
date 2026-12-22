// Reading: what is asked, what happens to the answers, and every way it can go wrong.
import { open, drawn, upload, answers, settled, chosen, texts, check, done } from "./rig.mjs";
const errs = [], he = Array.from({ length: 26 }, (_, i) => `שורה מספר ${"אבגדהוזחטיכלמנסעפצקרשת".charAt(i % 22)} אמר רבא בר רב הונא לא שנו`);
const rows = he.map((t) => ["R", t]);
{ // a full page: two requests at once, everything lands on its line
  const { page, errors } = await open(); errs.push(errors);
  const pic = await drawn(page, he); await answers(page, rows); await upload(page, pic); await settled(page);
  const t = await texts(page), c = await page.evaluate(() => ({ n: T.of("read").length, most: T.most, tier: T.calls[0].tier, pics: T.of("read").map((x) => x.images.length), p: T.of("read").map((x) => x.prompt).sort((a, b) => a.includes("lines 14 to") - b.includes("lines 14 to")), blobs: T.calls[0].images.map((b) => b.type) }));
  check(t.length === 26 && t.every((x, i) => x === he[i]), "all 26 lines read", JSON.stringify(t.slice(0, 3)));
  check(c.n === 2 && c.most <= 2 && c.tier === "complex", "two requests, the best model", JSON.stringify(c.n));
  check(c.pics.every((n) => n >= 2 && n <= 8) && c.blobs.every((b) => b === "image/jpeg"), "the page and its line sheets", c.pics.join());
  check(c.p[0].includes("lines 1 to 13") && c.p[1].includes("lines 14 to 26") && !c.p[0].includes("English sentences"), "asked for its own lines, as Hebrew only", c.p.map((x) => x.match(/nothing else.*/)?.[0] + x.match(/look over.*/)?.[0]).join("\n"));
  check(c.p[0].includes("from its top to line 13") && c.p[1].includes("from line 14 to its bottom"), "asked to look for missed lines");
  await chosen(page); const five = await page.evaluate(() => ({ order: T.calls.map((x) => T.kind(x.prompt)).join(), most: T.most, all: docPages(state.doc)[0].lines.flatMap((l) => l.words).every((w) => w.a?.length === 5 && !w.u) }));
  check(/^read,read(,five){2,4}$/.test(five.order) && five.most <= 2 && five.all, "then five choices for every word, after the text", JSON.stringify(five));
  const size = await page.evaluate(async () => (await Promise.all(T.calls.flatMap((x) => x.images).map(async (b) => { const i = await createImageBitmap(b); return i.width * i.height; }))).every((n) => n <= 1.32e6)); check(size, "no picture bigger than Claude looks at");
  // hostile or odd text stays text
  await page.evaluate(() => { T.rows[0] = ["R", '<img src=x onerror="window.bad=1"> <b>שלום</b>']; }); await page.click(".pg header button"); await page.click("#panel button:has-text('Read this page again')"); const n = await page.evaluate(() => T.of("read").length); await page.click("#boxOk"); await page.waitForFunction((n) => T.of("read").length > n, n); await settled(page); await page.waitForSelector(".words");
  check(await page.evaluate(() => !window.bad && !document.querySelector(".words img,.words b") && document.querySelector(".words").textContent.includes("<img")), "an answer is never markup");
  await page.close();
}
{ // the odd answers
  const { page, errors } = await open(); errs.push(errors);
  const pic = await drawn(page, he.slice(0, 6)); await answers(page, rows);
  await page.evaluate(() => { T.answer = async (p, i, n) => T.kind(p) !== "read" ? "" : n === 0 ? "Sure:\n#1 R אחת\n#1 R אחת ב\n#2 R שתים\n#4 -\n#5 R חמש\n#6 R שש\n#2+ R חסרה\n#2+ R חסרה ב\n#99 R זר" : `#${p.match(/else: line (\d+)\./)[1]} R שלוש`; });
  await upload(page, pic); await settled(page);
  check((await texts(page)).join("|") === "אחת|אחת ב|שתים|חסרה|חסרה ב|שלוש||חמש|שש", "two rows for one line, missed lines, an empty line, a line asked again", (await texts(page)).join("|"));
  const p2 = await page.evaluate(() => [T.of("read").length, /else: line \d+\./.test(T.calls[1].prompt), T.calls[1].prompt.includes("plus sign")]);
  check(p2.join() === "2,true,false", "only the line that was left out is asked again, once", p2.join());
  check(await page.locator(".quiet").count() === 1, "the empty line says so");
  await page.locator(".quiet button", { hasText: "Read it again" }).click(); await page.waitForTimeout(400); await settled(page);
  check(await page.evaluate(() => T.of("read").length) >= 3, "an empty line can be read again");
  await page.close();
}
{ // a line never answered: asked twice, then left with a button
  const { page, errors } = await open(); errs.push(errors);
  const pic = await drawn(page, he.slice(0, 4)); await answers(page, []); await page.evaluate(() => { T.answer = async (p) => (T.kind(p) !== "read" ? "sorry" : /lines 1/.test(p) ? "#1 R א\n#2 R ב\n#4 R ד" : "sorry"); }); await upload(page, pic); await settled(page);
  await chosen(page); check(await page.evaluate(() => T.of("read").length === 2 && T.of("five").length === 1) && (await page.locator(".quiet").textContent()).includes("wasn't read"), "never asked in a loop");
  await page.close();
}
{ // the plan's limit in the middle of three pages, then Continue
  const { page, errors } = await open(); errs.push(errors);
  const pic = await drawn(page, he.slice(0, 16)); await answers(page, rows);
  await page.evaluate(() => { const ok = T.answer; T.answer = async (p, i, n) => { if (n >= 2 && !T.reset) throw { code: "rate_limited", reason: "usage_limit", message: "x" }; return ok(p, i, n); }; });
  await page.setInputFiles("#files", [1, 2, 3, 4].map((n) => ({ name: `p${n}.png`, mimeType: "image/png", buffer: pic })));
  await page.waitForFunction(() => /limit/.test(document.getElementById("notice").textContent), null, { timeout: 30000 });
  const n = await page.evaluate(() => T.calls.length), read = (await texts(page)).filter(Boolean).length;
  check(n <= 4 && read === 32, "stops at the limit and keeps what was read", `${n} calls, ${read} lines`);
  await page.evaluate(() => { T.reset = true; }); await page.click("#notice button"); await settled(page, 4);
  check((await texts(page)).filter(Boolean).length === 64 && await page.evaluate((n) => T.of("read").length - n, n) === 2, "Continue reads only the rest", String(await page.evaluate(() => T.calls.length)));
  await page.close();
}
{ // the connection breaks in the middle of an answer
  const { page, errors } = await open(); errs.push(errors);
  const pic = await drawn(page, he.slice(0, 8)); await answers(page, rows);
  await page.evaluate(() => { const ok = T.answer; T.breakAfter = 0; T.answer = async (p, i, n) => (n ? ok(p, i, n) : "#1 R אחת\n#2 R שתים\n#3 R שלו"); });
  await upload(page, pic); await page.waitForSelector("#notice .main");
  check((await texts(page)).filter(Boolean).join("|") === "אחת|שתים", "finished lines are kept, a half one isn't", (await texts(page)).join("|"));
  await page.click("#notice .main"); await settled(page); const t = await texts(page);
  check(t[0] === "אחת" && t[2] === he[2] && t.length === 8, "then the others are read");
  await page.close();
}
for (const [code, word] of [["not_granted", "Allow"], ["session_expired", "Sign in"], ["sampling_disabled", "can't be used"], ["weird_new_code", "broke off"]]) {
  const { page, errors } = await open(); errs.push(errors); const pic = await drawn(page, he.slice(0, 3)); await page.evaluate((code) => { T.answer = async () => { throw { code }; }; }, code); await upload(page, pic);
  await page.waitForSelector("#notice .main"); check((await page.locator("#notice").textContent()).includes(word), `${code} is explained`, await page.locator("#notice").textContent()); check(await page.evaluate(() => T.calls.length) === 1, `${code}: asked once`); await page.close();
}
for (const o of [{ images: 0 }, { absent: ["sample"] }]) { const { page, errors } = await open(o); errs.push(errors); await upload(page, await drawn(page, he.slice(0, 3))); await page.waitForSelector("#notice .main"); check(/claude\.ai/.test(await page.locator("#notice").textContent()), "no Claude here is explained"); await page.close(); }
{ // few pictures allowed in one request
  const { page, errors } = await open({ images: 1 }); errs.push(errors); await answers(page, rows); await upload(page, await drawn(page, he)); await settled(page);
  check((await texts(page)).every((x, i) => x === he[i]) && await page.evaluate(() => T.calls.every((c) => c.images.length === 1 && !c.prompt.includes("the whole page, so"))), "works with one picture a request"); await page.close();
}
{ // Stop; and a page whose lines can't be found
  const { page, errors } = await open(); errs.push(errors); await answers(page, rows); await page.evaluate(() => { T.slow = 120; });
  await upload(page, await drawn(page, he)); await page.waitForFunction(() => /Reading: [1-9]/.test(document.getElementById("notice").textContent)); await page.click("#notice button"); await page.waitForSelector("#notice .main");
  const n = (await texts(page)).filter(Boolean).length; check(n > 0 && n < 26, "Stop stops", String(n)); await page.close();
  const b = await open(); errs.push(b.errors); await b.page.evaluate(() => { findLinesInWriting = () => null; T.answer = async (p) => (p.includes("blue ruler") ? "#1@100-150 R אחת\n#2@180-230 R שתים" : "?"); });
  await upload(b.page, await drawn(b.page, he.slice(0, 3))); await settled(b.page); check((await texts(b.page)).join("|") === "אחת|שתים" && await b.page.locator(".strip").count() === 2, "lines found by Claude when the program can't"); await b.page.close();
}
{ // the limit is reached during the round of choices: the text stays, nothing is asked again by itself
  const { page, errors } = await open(); errs.push(errors); await answers(page, rows);
  await page.evaluate(() => { const ok = T.answer; T.answer = async (p, i, n) => { if (T.kind(p) === "five") throw { code: "rate_limited", reason: "usage_limit" }; return ok(p, i, n); }; });
  await upload(page, await drawn(page, he.slice(0, 5))); await settled(page); await chosen(page); await page.waitForTimeout(300);
  check((await texts(page)).length === 5 && await page.evaluate(() => T.of("five").length === 1 && !/limit/.test(document.getElementById("notice").textContent)), "the round of choices stops quietly at the limit"); await page.close();
}
{ // an English and Hebrew page: which way each line runs is seen in its ink, whatever the answer says
  const { page, errors } = await open(); errs.push(errors); await page.click("#langMix + span");
  const lines = ["The משנה on דף ט: writes אבא אמר רבא בר רב הונא לא שנו", "אמר רבא see the last page of this שם", "all English here for once", "כולו בעברית הפעם"];
  await answers(page, [["R", lines[0]], ["L", lines[1]], ["R", lines[2]], ["R", lines[3]]]); await upload(page, await drawn(page, lines)); await settled(page);
  check(await page.evaluate(() => docPages(state.doc)[0].lines.map((l) => l.dir).join("")) === "LRLR", "a line called right to left by mistake isn't flipped", await page.evaluate(() => docPages(state.doc)[0].lines.map((l) => l.dir).join(""))); await page.close();
}
{ // leaving, opening another document and deleting while pages are being read
  const { page, errors } = await open(); errs.push(errors); await answers(page, rows); await page.evaluate(() => { T.slow = 25; });
  const pic = await drawn(page, he.slice(0, 16)); await upload(page, pic); await page.waitForFunction(() => /Reading: [1-9]/.test(document.getElementById("notice").textContent));
  await page.click("#homeBtn"); const seen = await page.locator(".pg").count(); await page.click("#langMix + span"); await page.evaluate(() => { const ok = T.answer; T.answer = async (p, i, n) => (/mixes English/.test(p) && T.kind(p) === "read" ? "#1 L so it is written here\n#2 R אמר רבא בר רב הונא\n#3 L and then he said more" : ok(p, i, n)); }); await upload(page, await drawn(page, ["so it is written here", "אמר רבא בר רב הונא", "and then he said more"]), "second.png");
  await page.waitForFunction(() => !state.reading && [...pages.values()].length === 2 && [...pages.values()].every((p) => p.status === "done"), null, { timeout: 30000 });
  const two = await page.evaluate(() => [...docs.values()].map((d) => [d.lang, docPages(d)[0].lines.filter((l) => l.words.length).length, docPages(d)[0].lines.every((l) => d.lang === "mix" || l.dir === "R"), d.unsure])); check(seen === 0 && JSON.stringify(two) === '[["he",16,true,0],["mix",3,true,0]]', "a document left while it is read is finished behind the scenes", JSON.stringify([seen, two]));
  check(await page.locator(".pg").count() === 1 && (await texts(page)).length === 3, "and doesn't show up in the other one");
  await page.evaluate(() => { T.slow = 60; }); await page.click("#homeBtn"); await upload(page, pic, "third.png"); await page.waitForFunction(() => /Reading: [1-9]/.test(document.getElementById("notice").textContent)); await page.click("#del"); await page.click("#boxOk"); await page.waitForFunction(() => !state.reading); await page.waitForTimeout(1500);
  check(await page.evaluate(() => docs.size === 2 && pages.size === 2 && !Object.values(T.account).some((i) => i.title === "third")), "deleted while it is read: it stays deleted"); await page.close();
}
await done("reading", errs.flat());
