// The whole width of a line: the picture shown, and sent, never stops in the middle of the writing; and English sentences that begin with a Hebrew word.
import { open, drawn, upload, answers, settled, chosen, texts, check, done } from "./rig.mjs";
const errs = [], lines = ["the shor is running in the street and it broke the big jug that was standing there", "כלי and not that we look at it as broken from the time that it was thrown down", "so we say that this one has to pay for all of it as he was the one that threw it", "and that is what the second one says when he is asked about it on the next day"], rows = lines.map((t, i) => [i === 1 ? "R" : "L", t]);
{ // the finder
  const { page, errors } = await open(); errs.push(errors);
  const got = await page.evaluate(() => {
    const t = "one can write here what he learned today and then go on with the next thing that was said about it".split(" "), real = writingArea, out = {};
    const draw = (table) => { const W = 1948, H = 2600, c = document.createElement("canvas"); c.width = W; c.height = H; const g = c.getContext("2d"), m = table ? 180 : 0; let seed = 5; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      g.fillStyle = table ? "#6b4a2b" : "#fff"; g.fillRect(0, 0, W, H); if (table) for (let i = 0; i < 40000; i++) { g.fillStyle = `rgba(${rnd() > 0.5 ? "0,0,0" : "255,255,255"},${rnd() * 0.2})`; g.fillRect(rnd() * W, rnd() * H, 30, 3); }
      g.fillStyle = "#fff"; g.fillRect(m, m, W - 2 * m, H - 2 * m); g.fillStyle = "#111"; g.font = "44px Arial"; for (let i = 0; i < 24; i++) { let s = "", k = i * 3; while (g.measureText(s + t[k % t.length]).width < W - 2 * m - 160) s += t[k++ % t.length] + " "; g.fillText(s, m + 60, m + 110 + i * 82); } return c; };
    const sides = (l) => l && [l.length, Math.min(...l.map((x) => x.left)), Math.max(...l.map((x) => x.right)), Math.max(...l.map((x) => x.left)), Math.min(...l.map((x) => x.right))].map(Math.round);
    for (const table of [false, true]) { const c = draw(table), k = table ? "photo" : "clean"; writingArea = () => ({ x: 200, y: 150, w: 800, h: 2250 }); out[k] = sides(findLinesInWriting(c)); writingArea = () => ({ x: 900, y: 150, w: 900, h: 2250 }); out[k + "Left"] = sides(findLinesInWriting(c));
      if (table) { writingArea = () => ({ x: 185, y: 185, w: 1578, h: 2230 }); out.edge = sides(findLinesInWriting(c)); } writingArea = real; }
    return out; });
  check(got.clean[0] === 24 && got.clean[4] > 850, "the right side of a clean page is never cut off", JSON.stringify(got)); check(got.cleanLeft[0] === 24 && got.cleanLeft[3] < 60, "nor the left side", JSON.stringify(got));
  check(got.photo[0] >= 23 && got.photo[4] > 780, "nor that of a photo", JSON.stringify(got)); check(got.photoLeft[0] >= 23 && got.photoLeft[3] < 160, "on the left too", JSON.stringify(got)); check(got.edge[2] <= 906 && got.edge[1] >= 90, "but a table beside the page stays out", JSON.stringify(got.edge)); await page.close();
}
/** A page as it was kept while its right half was cut off. */
const old = async (change) => {
  const { page, errors } = await open(); errs.push(errors); await page.click("#langMix + span"); await answers(page, rows); await upload(page, await drawn(page, lines, { w: 1900, ltr: true })); await settled(page); await chosen(page);
  const full = await page.evaluate(() => docPages(state.doc)[0].lines.map((l) => l.box.right)); await page.evaluate(change || (() => {}));
  await page.evaluate(() => { const p = docPages(state.doc)[0]; delete p.wide; for (const l of p.lines) { l.box = { ...l.box, right: l.box.left + (l.box.right - l.box.left) * 0.45 }; delete l.cut; } const l = p.lines[1]; if (l.words.length) { l.words = splitMarks(joinMarks(l.words, l.dir), "R"); l.dir = "R"; } store.save(p); });
  await page.click("#homeBtn"); await page.click("#docs button"); await page.waitForFunction(() => docPages(state.doc)[0].wide); await page.waitForTimeout(100); return { page, full };
};
const boxes = (page) => page.evaluate(() => docPages(state.doc)[0].lines.map((l) => l.box.right)), same = (a, b) => a.every((x, i) => Math.abs(x - b[i]) < 20);
{ // read right away
  const { page, errors } = await open(); errs.push(errors); await page.click("#langMix + span"); await answers(page, rows); await upload(page, await drawn(page, lines, { w: 1900, ltr: true })); await settled(page);
  check((await texts(page)).join() === lines.join() && await page.evaluate(() => docPages(state.doc)[0].lines.every((l) => l.dir === "L")), "an English sentence that begins with a Hebrew word is shown from left to right, whatever was said");
  const x = await page.evaluate(() => { const w = [...document.querySelectorAll(".line")][1].querySelectorAll(".w"); return [w[0], w[1], w[2]].map((e) => e.getBoundingClientRect().left); }); check(x[0] < x[1] && x[1] < x[2], "its Hebrew word first, at the left", x.join()); check(await page.locator(".part").count() === 0, "and there is nothing to read again"); await page.close();
}
{ // opened again: whole pictures, the right way round, and one press to read those lines again
  const { page, full } = await old(() => { const w = docPages(state.doc)[0].lines[2].words[1]; w.ok = 1; w.c = 1; w.t = "WE"; });
  check(same(await boxes(page), full), "the whole line is shown again", JSON.stringify([await boxes(page), full])); check(await page.evaluate(() => docPages(state.doc)[0].lines[1].dir === "L"), "and turned the right way");
  await page.waitForTimeout(400); const drawnOf = await page.evaluate(() => { const l = docPages(state.doc)[0].lines, p = docPages(state.doc)[0]; return [...document.querySelectorAll(".strip canvas")].map((c, i) => [c.width / c.height, ((l[i].box.right - l[i].box.left) * p.w) / ((l[i].box.bottom - l[i].box.top) * p.h), c.width]); });
  check(drawnOf.every(([a, b, w]) => w > 100 && Math.abs(a / b - 0.81) < 0.1), "and that is the picture on the screen", JSON.stringify(drawnOf));
  check(/^3 lines were read while/.test(await page.textContent(".part")), "it says which were read from a cut picture", await page.textContent(".part"));
  const n = await page.evaluate(() => T.calls.length); await answers(page, rows.map(([d, t]) => [d, t + " again"])); await page.click(".part .main"); await page.waitForFunction(() => !document.querySelector(".part") && docPages(state.doc)[0].status === "done"); await chosen(page);
  check(await page.evaluate((n) => T.calls.slice(n).filter((c) => T.kind(c.prompt) === "read").every((c) => /nothing else: lines 1 to 2, 4\./.test(c.prompt)), n), "only those are asked for");
  const t = await texts(page); check(t[0].endsWith("again") && t[1].endsWith("again") && t[3].endsWith("again") && t[2] === lines[2].replace("we", "WE"), "a line with a correction in it stays as it is", t.join(" | "));
  await page.click("#undo"); check((await texts(page))[0] === lines[0], "undo"); await page.close();
}
{ // a line whose other half was never read isn't turned round for it
  const { page } = await old(() => { const l = docPages(state.doc)[0].lines[3]; l.words = l.words.slice(0, 7); l.words[6].t = "הוא"; l.ai = l.words.map((w) => w.t); }); check(await page.evaluate(() => docPages(state.doc)[0].lines.every((l) => l.dir === "L")), "a line that lacks words keeps its way"); await page.close();
}
{ // or leave them
  const { page } = await old(); await page.locator(".part button", { hasText: "Leave" }).click(); check(await page.locator(".part").count() === 0 && await page.evaluate(() => docPages(state.doc)[0].lines.every((l) => !l.cut)), "or they are left as they are");
  await page.click("#homeBtn"); await page.click("#docs button"); await page.waitForTimeout(150); check(await page.locator(".part").count() === 0, "for good"); await page.close();
}
{ // lines that weren't read yet get their whole picture first
  const { page, full } = await old(() => { const p = docPages(state.doc)[0]; p.status = "paused"; for (const l of p.lines) { l.words = []; l.st = "wait"; delete l.ai; } });
  check(same(await boxes(page), full) && await page.locator(".part").count() === 0, "lines still to be read are whole before they are sent"); await page.locator("#notice button", { hasText: "Continue" }).click(); await settled(page); check((await texts(page)).join() === lines.join(), "and are then read"); await page.close();
}
await done("sides", errs.flat());
