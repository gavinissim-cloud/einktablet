// Paragraphs found from how the writing stands, look-alike words as choices, and the page set like a sefer.
import { createRequire } from "node:module";
import { open, upload, answers, settled, chosen, check, done } from "./rig.mjs";
const errs = [], { page, errors } = await open(); errs.push(errors);
/** A written page: rows of [indent, words]; "~" leaves a wide gap, "x:…" is a word crossed out. */
const written = async (rows) => Buffer.from((await page.evaluate((rows) => {
  const W = 1500, c = document.createElement("canvas"); c.width = W; c.height = 160 + rows.length * 80; const g = c.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, 0, W, c.height); g.fillStyle = g.strokeStyle = "#15151c"; g.font = "38px 'DejaVu Sans',Arial,sans-serif"; g.textAlign = "right"; g.direction = "rtl"; g.lineWidth = 4;
  rows.forEach(([indent, words], i) => { let x = W - 120 - indent; const y = 120 + i * 80;
    for (const t of words) { if (t === "~") { x -= 130; continue; } const out = t.startsWith("x:"), s = out ? t.slice(2) : t, w = g.measureText(s).width; g.fillText(s, x, y); if (out) for (const d of [-8, -13, -18]) { g.beginPath(); g.moveTo(x + 3, y + d); g.lineTo(x - w - 3, y + d + 2); g.stroke(); } x -= w + 18; } });
  return c.toDataURL("image/png"); }, rows)).split(",")[1], "base64");
const rows = [
  [420, "בענין שומר חנם".split(" ")],
  [0, "אמר רבא השומר הזה פטור מן האונס במקום פסידא של בעלים".split(" ")],
  [0, 'ועיין ברמב"ם שכתב x:ללמוד לענין פסידא דרבים שאין לו דין שומר'.split(" ")],
  [0, "ולפי זה נראה הטעם שכתב ~ והנה יש לחלק בין פסידא מועט".split(" ")],
  [0, "לפסידא מרובה שלא אמרו כן אלא בשומר שכר ולא בחנם כלל".split(" ")],
  [170, "ויש לעיין עוד בדברי הראשונים שלא הזכירו פסידא בענין".split(" ")],
  [0, "זה כלל וצריך טעם גדול לדבר הזה".split(" ")],
];
const said = rows.map(([, w]) => w.filter((t) => t !== "~" && !t.startsWith("x:")).join(" ")), misread = said.map((t, i) => (i === 3 ? t.replace("פסידא", "הפסידן") : t));
await answers(page, misread.map((t) => ["R", t])); await upload(page, await written(rows), "ענין.png"); await settled(page); await chosen(page);

// the choices: a word that looks just like another on the page
const word = (t) => page.locator(".w", { hasText: new RegExp(`^${t}$`) }).first();
await word("הפסידן").click(); await page.waitForSelector("#panel .opts button"); await page.waitForFunction(() => [...document.querySelectorAll("#panel .opts small")].some((s) => /looks like/.test(s.textContent)), null, { timeout: 8000 }).catch(() => {});
const opts = await page.evaluate(() => [...document.querySelectorAll("#panel .opts button")].map((b) => [b.dataset.t, b.querySelector("small")?.textContent || ""]));
check(opts.some(([t, s]) => t === "פסידא" && s === "looks like one on this page"), "a misread word is offered what the same strokes say elsewhere", JSON.stringify(opts)); check(opts.length === 5 && opts.filter(([, s]) => s).length <= 2, "still five choices, most of them Claude's", opts.length);
check(await page.evaluate(() => docPages(state.doc)[0].lines.flatMap((l) => l.words).filter((w) => w.t === "הפסידן").length === 1 && !document.querySelector(".w.u")), "nothing is changed or marked by itself");
await page.locator('#panel .opts button[data-t="פסידא"]').click(); check(await page.locator(".w", { hasText: /^הפסידן$/ }).count() === 0, "taken with one click");

// stars for a word that can't be read
await word("מועט").click(); await page.fill("#say", "****"); await page.keyboard.press("Enter"); await page.waitForTimeout(200);
check(await page.evaluate(() => { const w = writerOf(state.doc); return !JSON.stringify([w.fixes, w.samples.map((s) => [s.t, s.from]), inkOf(w)?.lines.map((l) => l.t) || []]).includes("*"); }), "stars are not learned");
check(await page.evaluate(() => Object.keys(writerOf(state.doc).fixes).length) === 1, "the real correction is");

// the document: joined, with the writer's own paragraphs
await page.click("#tabText"); const paras = () => page.evaluate(() => [...document.querySelectorAll("#page p")].map((p) => p.textContent)), want = [said[0], said[1] + " " + said[2] + " ולפי זה נראה הטעם שכתב", "והנה יש לחלק בין פסידא **** " + said[4], said[5] + " " + said[6]];
await page.waitForFunction((n) => document.querySelectorAll("#page p").length === n, want.length, { timeout: 8000 }).catch(() => {});
check(JSON.stringify(await paras()) === JSON.stringify(want), "lines flow, a paragraph for each indent and each wide gap; a crossed-out word is no gap", JSON.stringify(await paras(), null, 1));
await page.selectOption("#flow", "lines"); check((await paras()).length === rows.length, "or line by line");

// set like a sefer, in both kinds of letters
const fs = createRequire(import.meta.url)("node:fs");
for (const kind of ["square", "rashi"]) {
  const n = await page.evaluate(() => T.saved.length); await page.click("#sefer"); await page.selectOption("#letters", kind);
  check(await page.inputValue("#seferTitle") === said[0] && await page.inputValue("#seferName") === (kind === "rashi" ? "בית אברהם" : ""), `${kind}: the text's heading is there to begin with, and what was filled in before`);
  if (kind === "square") { await page.fill("#seferName", "בית אברהם"); await page.fill("#seferDaf", 'דף ב ע"א'); } await page.keyboard.press("Enter"); await page.waitForFunction((n) => T.saved.length > n, n, { timeout: 15000 });
  const f = await page.evaluate(() => T.saved.at(-1)), z = Buffer.from(f.data).toString("utf8"), body = z.slice(z.indexOf("<w:body>"), z.indexOf("</w:body>")); if (process.env.KEEP) fs.writeFileSync(`${process.env.KEEP}/${kind}.docx`, Buffer.from(f.data));
  const text = body.match(/<w:p>.*?<\/w:p>/gs).map((p) => [...p.matchAll(/<w:t(?: [^>]*)?>([^<]*)<|<w:(?:br|tab)\/>/g)].map((m) => m[1] ?? " ").join("")).join(" ").replace(/&quot;/g, '"').split(/\s+/).filter(Boolean).join(" ");
  check(f.filename === "ענין.docx" && text === want.join(" "), `${kind}: every word, in order, in paragraphs`, text); check((body.match(/w:rStyle w:val="Opening"/g) || []).length === 3 && !/framePr|w:drawing/.test(body) && body.includes('w:pStyle w:val="Title"') && /w:highlight w:val="yellow"/.test(body), `${kind}: heading, bold first words in the line itself, the unread place marked`);
  check(body.match(/<w:p>.*?<\/w:p>/gs).filter((p) => p.includes("Opening")).every((p) => { const l = p.split("<w:br/>"); return l.length < 3 || (l[1].includes("<w:tab/>") && l.at(-1).includes("<w:tab/>") && l.slice(2, -1).every((x) => !x.includes("<w:tab/>"))); }), `${kind}: the second line is set in and the last stands in the middle`);
  const top = z.slice(z.indexOf("<w:hdr "), z.indexOf("</w:hdr>")).replace(/&quot;/g, '"'); check(["בית", 'דף ב ע"א', "אברהם", "PAGE"].map((t) => top.indexOf(t)).every((x, i, all) => x > 0 && (!i || x > all[i - 1])), `${kind}: the sefer's name with the daf in the middle of it and the page's number, on every page`);
  check(z.includes("embedRegular") && f.data.length > 120000 && z.includes("Noto Rashi Hebrew") === (kind === "rashi"), `${kind}: the letters are in the file`, f.data.length);
}
// the middle of a piece; and nothing is made after Cancel
const made = () => page.evaluate(() => T.saved.length), before = await made(); await page.click("#sefer"); await page.fill("#seferDaf", "דף ג"); await page.locator("#seferBox button", { hasText: "Cancel" }).click(); await page.waitForTimeout(300); check(await made() === before && await page.evaluate(() => state.doc.sefer.daf) === 'דף ב ע"א', "Cancel changes nothing");
await page.click("#sefer"); await page.check("#seferMiddle"); check(await page.isDisabled("#seferTitle"), "no title in the middle of a piece"); await page.fill("#seferFrom", "16"); await page.locator("#seferBox .main").click(); await page.waitForFunction((n) => T.saved.length > n, before, { timeout: 15000 });
check(await page.evaluate(() => { const z = new TextDecoder().decode(new Uint8Array(T.saved.at(-1).data)), b = z.slice(z.indexOf("<w:body>"), z.indexOf("</w:body>")); return !b.includes('"Title"') && b.includes('w:start="16"') && b.includes("בענין"); }), "then there is only the top line, the number goes on, and the first line stays in the text");
await page.waitForTimeout(900); await page.reload(); await page.waitForFunction(() => typeof docs !== "undefined" && docs.size); check(await page.inputValue("#letters") === "rashi", "the letters chosen are remembered"); check(await page.evaluate(() => { const s = [...docs.values()].find((d) => d.sefer)?.sefer; return JSON.stringify([s?.name, s?.daf, s?.middle, s?.from]); }) === JSON.stringify(["בית אברהם", 'דף ב ע"א', true, 16]), "what stands on top is kept with the document");

// a page read before this version: looked at when the document is opened as text
await page.evaluate(async () => { const d = [...docs.values()].find((d) => d.kind === "doc"); await openDoc(d); d.flow = true; for (const p of docPages(d)) for (const l of p.lines) delete l.m; showView("text"); });
await page.waitForFunction((n) => document.querySelectorAll("#page p").length === n && docPages(state.doc)[0].lines.every((l) => l.m || !l.words.length), want.length, { timeout: 8000 }).catch(() => {}); check((await paras()).length === want.length, "an older page gets its paragraphs too", (await paras()).length);
// typing at once isn't disturbed by that look
await page.evaluate(() => { for (const p of docPages(state.doc)) for (const l of p.lines) delete l.m; unseen.delete(docPages(state.doc)[0]); renderText(); }); await page.locator("#page p").first().click(); await page.keyboard.press("End"); await page.keyboard.type(" חדש"); await page.waitForTimeout(1500);
check((await paras()).some((t) => t.includes("חדש")) && await page.evaluate(() => state.doc.final.paras.some((p) => p.text.includes("חדש"))), "what is typed stays", JSON.stringify(await paras()));
await page.close(); await done("f-sefer", errs.flat());
