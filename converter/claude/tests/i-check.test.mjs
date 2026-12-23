// The ink decides: Hebrew words on an English and Hebrew page that were read by their sentence, and lines that were passed over.
import { open, drawn, upload, answers, settled, chosen, texts, check, done } from "./rig.mjs";
const errs = [], lines = ["the shor is חייב when it runs in the street", "and the מוכר can take it back from the לוקח today", "so we say that this one is אסור for him"], rows = lines.map((t) => ["L", t]);
const words = (page) => page.evaluate(() => docPages(state.doc)[0].lines.flatMap((l) => l.words).filter((w) => hasHebrew(w.t)).map((w) => ({ t: w.t, u: +!!w.u, a: w.a || [], f: w.f, q: w.q })));
/** A page of English and Hebrew. five: what each word looks like by itself; ink: which one its ink is said to show. */
const start = async (five, ink, { before = () => {}, mode = "#langMix + span", list = rows, text = lines } = {}) => {
  const o = await open(); errs.push(o.errors); if (mode) await o.page.click(mode); await answers(o.page, list);
  await o.page.evaluate(({ five, ink }) => { const f = T.five; T.five = (w) => five[w] || [w, ...f(w)]; T.ink = (c) => ink[c.t] ?? c.t + "!"; }, { five, ink }); await before(o.page);
  await upload(o.page, await drawn(o.page, text)); await settled(o.page); return o.page;
};
{ // the sentence said one thing, the ink another
  const page = await start({ "חייב": ["פטור", "פטר"], "מוכר": ["מוכד", "מוכר"], "אסור": ["אסוד", "אטור"] }, { "חייב": "פטור!", "אסור": "-" }); await chosen(page);
  const w = await words(page), p = await page.evaluate(() => T.of("ink").map((c) => ({ p: c.prompt, n: c.images.length, tier: c.tier })));
  check(w.map((x) => x.t).join() === "פטור,מוכר,לוקח,אסור", "what the ink says is written, and nothing else is changed", JSON.stringify(w));
  check(w[0].u && w[0].a[0] === "חייב" && w[0].f === "חייב", "it is left to be checked, with what was read at first beside it", JSON.stringify(w[0]));
  check(!w[1].u && !w[2].u, "a word its ink bears out isn't marked"); check(w[3].u === 1, "a word that is none of them is marked", JSON.stringify(w[3]));
  check(p.length === 1 && p[0].n >= 1 && p[0].tier === "complex" && !p[0].p.includes("לוקח") && !/runs in the street|the shor/.test(p[0].p), "only the doubtful words are asked about, without their sentence", p[0]?.p);
  const row = p[0].p.split("\n").find((r) => r.includes("חייב") && /^\d+ A:/.test(r)); check(/פטור/.test(row) && p[0].p.split("\n").some((r) => /^\d+ A:/.test(r) && /אסור/.test(r) && /מותר/.test(r)), "the opposite is always one of the words to choose from", row);
  check(w.every((x) => !x.q) && await page.evaluate(() => !docPages(state.doc)[0].ask), "and then it is settled");
  await page.locator(".w", { hasText: "פטור" }).click(); const first = page.locator(".opts button").first(); check(/חייב/.test(await first.textContent()) && /read at first/.test(await first.textContent()), "the panel says what was read at first", await page.textContent(".opts"));
  await first.click(); check((await texts(page))[0] === lines[0], "and one tap puts it back");
  await page.click("#undo"); check((await words(page))[0].t === "פטור", "undo"); await page.close();
}
{ // the page says that it is still checking; it can be read, and edited, meanwhile
  const page = await start({ "חייב": ["פטור"], "אסור": ["מותר"], "לוקח": ["לוקט"] }, { "חייב": "פטור!", "אסור": "מותר!", "לוקח": "לוקט" }, { before: (p) => p.evaluate(() => { const ok = T.answer; T.answer = async (q, i, n) => { if (T.kind(q) === "ink") await new Promise((r) => { T.go = r; }); return ok(q, i, n); }; }) });
  await page.waitForFunction(() => T.go); check(/still change/.test(await page.textContent("#notice")) && /letter by letter/.test(await page.textContent(".pg header")), "says that words may still change", await page.textContent("#notice"));
  check((await texts(page)).join() === lines.join(), "the text is there already");
  await page.locator(".w", { hasText: "חייב" }).click(); await page.fill("#say", "חייב"); await page.keyboard.press("Enter"); // the person says it is right
  await page.click("#tabText").catch(() => {}); await page.evaluate(() => { showView("text"); const d = state.doc; d.final = { paras: d.final?.paras || paragraphs(docPages(d).map((p) => p.lines), d.flow), pages: [...d.pages] }; showView("check"); });
  const settledBefore = await page.evaluate(() => docPages(state.doc)[0].lines[0].words.find((w) => w.t === "חייב")?.ok);
  await page.locator(".w", { hasText: "אסור" }).click(); await page.evaluate(() => T.go()); await chosen(page); const w = await words(page);
  check(w[0].t === "חייב" && settledBefore === 1, "a word the person settled is never changed", JSON.stringify([w[0], settledBefore]));
  check(w[3].t === "אסור" && w[3].u && w[3].a[0] === "מותר", "nor one they are looking at: it is offered", JSON.stringify(w[3])); check((await page.locator(".opts button").first().textContent()).startsWith("מותר"), "at once");
  check(w[2].t === "לוקח" && w[2].u && w[2].a[0] === "לוקט", "a reading that isn't plain is only offered", JSON.stringify(w[2])); check(!/still change/.test(await page.textContent("#notice")), "and the notice goes"); await page.close();
}
{ // the same word stands elsewhere in ink that looks alike, and there it was sure: a less clear one is not made into another word
  const two = ["then the לוקח can go to the street today", "and one more time the לוקח goes back to him"];
  const page = await start({}, { "לוקח": "לוקט!" }, { list: two.map((t) => ["L", t]), text: two, before: (p) => p.evaluate(() => { let n = 0; const f = T.five; T.five = (w) => (w === "לוקח" && !n++ ? ["לוקט", "לוקס"] : f(w)); }) }); await chosen(page);
  const w = await words(page); check(await page.evaluate(() => T.of("ink").length) === 1 && w.every((x) => x.t === "לוקח") && w.filter((x) => x.u && x.a[0] === "לוקט").length === 1, "a word that looks like the same word elsewhere is kept, and only marked", JSON.stringify(w)); await page.close();
}
{ // a word changed by its ink changes in the document too
  const page = await start({ "חייב": ["פטור"] }, { "חייב": "פטור!" }, { before: (p) => p.evaluate(() => { const ok = T.answer; T.answer = async (q, i, n) => { if (T.kind(q) === "ink") await new Promise((r) => { T.go = r; }); return ok(q, i, n); }; }) });
  await page.waitForFunction(() => T.go); await page.evaluate(() => { const d = state.doc; d.final = { paras: paragraphs(docPages(d).map((p) => p.lines), d.flow), pages: [...d.pages] }; T.go(); }); await chosen(page);
  const f = await page.evaluate(() => state.doc.final.paras.map((p) => p.text).join(" ")); check(f.includes("is פטור when") && !f.includes("חייב"), "the document says it too", f); await page.close();
}
{ // cut short by the plan's limit: nothing by itself, and it goes on when the document is opened again
  const page = await start({ "חייב": ["פטור"] }, { "חייב": "פטור!" }, { before: (p) => p.evaluate(() => { const ok = T.answer; T.answer = async (q, i, n) => { if (T.kind(q) === "ink" && !T.reset) throw { code: "rate_limited", reason: "usage_limit" }; return ok(q, i, n); }; }) });
  await chosen(page); await page.waitForTimeout(150); check((await words(page))[0].t === "חייב" && await page.evaluate(() => T.of("ink").length === 1 && docPages(state.doc)[0].ask === 1), "the text stays as it was, and is asked about once");
  await page.waitForFunction(() => document.getElementById("saved").textContent === "Saved"); await page.evaluate(() => { T.reset = true; choicesOff = false; }); await page.click("#homeBtn"); await page.click("#docs button"); await page.waitForFunction(() => T.of("ink").length === 2); await chosen(page);
  check((await words(page))[0].t === "פטור" && await page.evaluate(() => T.of("five").length === 1), "opened again, only what was left is asked"); await page.close();
}
{ // a Hebrew page is read as before
  const he = ["אמר רבא חייב לשלם לו", "ולא אמר לו כלום על זה"], page = await start({ "חייב": ["פטור"] }, { "חייב": "פטור!" }, { mode: null, list: he.map((t) => ["R", t]), text: he }); await chosen(page);
  check((await texts(page)).join() === he.join() && await page.evaluate(() => T.of("ink").length === 0), "a Hebrew page isn't changed"); await page.close();
}
{ // every line of close writing on ruled paper is found
  const { page, errors } = await open(); errs.push(errors); const got = await page.evaluate(() => {
    const W = 1948, H = 2600, STEP = 72, c = document.createElement("canvas"); c.width = W; c.height = H; const g = c.getContext("2d"), out = [];
    const t = "one can write here what he learned today and then go on with the next thing that was said about it by all of them that day in there".split(" ");
    for (const [size, wide, gap] of [[50, 6, 1.2], [40, 0, 1.2], [40, 6, 1.2], [50, 6, 0.35]]) {
      g.fillStyle = "#fbfbf8"; g.fillRect(0, 0, W, H); g.strokeStyle = "#bbb"; g.lineWidth = 2; for (let y = STEP; y < H; y += STEP) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
      g.fillStyle = "#111"; g.font = `${size}px 'DejaVu Sans',Arial,sans-serif`; g.letterSpacing = wide + "px"; let n = 0;
      for (let i = 1; i < 35; i++) { if (i === 6 || i === 17) continue; n++; let x = 40; for (let k = i * 3; ; k++) { const w = t[k % t.length], m = g.measureText(w).width; if (x + m > W - 20) break; g.fillText(w, x, STEP * (i + 1) - 14); x += m + size * (i === 4 || (i > 24 && i < 28) ? 0.1 : gap); } }
      out.push([n, findLinesInWriting(c).length]);
    }
    return out; });
  check(got.every(([n, f]) => n === f), "all the lines of a ruled page", JSON.stringify(got)); await page.close();
}
{ // lines that an earlier version passed over: said so, and only they are read
  const many = Array.from({ length: 12 }, (_, i) => `line ${"abcdefghijkl"[i]} says that אמר רבא and goes on from there`), { page, errors, ctx } = await open(); errs.push(errors); await page.click("#langMix + span"); await answers(page, many.map((t) => ["L", t]));
  await upload(page, await drawn(page, many)); await settled(page); await chosen(page); check(await page.locator(".more").count() === 0, "nothing is said about a page that was read whole");
  await page.locator(".w", { hasText: "says" }).nth(4).click(); await page.fill("#say", "sayd"); await page.keyboard.press("Enter");
  await page.evaluate(() => { const p = docPages(state.doc)[0]; p.lines = p.lines.filter((_, i) => i > 2 && i < 8); delete p.all; const d = state.doc; d.final = { paras: paragraphs([p.lines], d.flow), pages: [...d.pages] }; store.save(p); store.save(d); });
  await page.waitForTimeout(100); await page.click("#homeBtn"); await page.click("#docs button"); await page.waitForSelector(".more"); check(/^7 lines of this page were never read/.test(await page.textContent(".more")), "says how many lines are missing", await page.textContent(".more"));
  const n = await page.evaluate(() => T.calls.length); check(await page.evaluate(() => T.of("read").length) === 1, "nothing is asked before the button"); await page.click(".more button"); await page.waitForFunction(() => !document.querySelector(".more") && docPages(state.doc)[0].status === "done"); await chosen(page);
  const t = await texts(page); check(t.length === 12 && t.every((x, i) => x === (i === 4 ? many[i].replace("says", "sayd") : many[i])), "the missing lines stand in their places, and the correction is kept", JSON.stringify(t));
  const p = await page.evaluate((n) => T.calls.slice(n).filter((c) => T.kind(c.prompt) === "read").map((c) => c.images.length), n); check(await page.evaluate((n) => T.calls.slice(n).filter((c) => T.kind(c.prompt) === "read").every((c) => c.prompt.includes("nothing else: lines 1 to 3, 9 to 12.")), n), "and nothing else is asked for"); check(p.length === 1 && await page.evaluate(() => state.doc.final.behind === true), "the document says that it is behind", JSON.stringify(p));
  await page.click("#homeBtn"); await page.click("#docs button"); await page.waitForTimeout(300); check(await page.locator(".more").count() === 0, "not again");
  // it fails: nothing half done stays
  await page.evaluate(() => { const p = docPages(state.doc)[0]; p.lines = p.lines.filter((_, i) => i !== 6); delete p.all; T.answer = async () => { throw { code: "upstream_error" }; }; findStrays(p); }); await page.waitForSelector(".more"); check(/^One line/.test(await page.textContent(".more")), "one line"); await page.click(".more button");
  await page.waitForFunction(() => /broke off/.test(document.getElementById("toast").textContent)); await page.waitForSelector(".more button"); check((await texts(page)).length === 11, "a failure leaves the page as it was, with the button", String((await texts(page)).length)); await page.close();
}
await done("ink decides", errs.flat());
