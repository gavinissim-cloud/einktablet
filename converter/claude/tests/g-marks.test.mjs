// Every mark that was written stays: read, edited, joined into paragraphs, and in the Word files.
import { createRequire } from "node:module";
import { open, upload, answers, settled, chosen, check, done } from "./rig.mjs";
const errs = [], { page, errors } = await open(); errs.push(errors);
const picture = async (rows) => Buffer.from((await page.evaluate((rows) => {
  const W = 1500, c = document.createElement("canvas"); c.width = W; c.height = 160 + rows.length * 80; const g = c.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, 0, W, c.height); g.fillStyle = "#15151c"; g.font = "38px 'DejaVu Sans',Arial,sans-serif"; g.textAlign = "right"; g.direction = "rtl";
  rows.forEach((t, i) => g.fillText(t, W - 120, 120 + i * 80)); return c.toDataURL("image/png"); }, rows)).split(",")[1], "base64");
const rows = [
  'אמר רבא השומר הזה פטור מן האונס (עיין שם בדברי הרב) ועוד',
  'ולשון הגמרא " השומר פטור מן האונס ואינו משלם כלל לבעלים "',
  '• ועוד יש לומר בזה טעם אחר [ד"ה השומר] שלא חייבו אותו!',
  ': כך כתוב שם, "וכן הדין בכל מקום" - ואין לחלק בין זה לזה.',
];
const tidy = [rows[0], 'ולשון הגמרא "השומר פטור מן האונס ואינו משלם כלל לבעלים"', rows[2], rows[3]];
await answers(page, rows.map((t) => ["R", t])); await upload(page, await picture(rows), "ענין.png"); await settled(page); await chosen(page);
const lines = () => page.evaluate(() => docPages(state.doc)[0].lines.filter((l) => l.words.length).map((l) => l.words.map((w) => w.t).join(" "))), same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
check(same(await lines(), tidy), "each mark is there, at the line's two ends too", JSON.stringify(await lines(), null, 1));
check(await page.evaluate(() => { const p = T.calls.find((c) => /numbered line/.test(c.prompt)).prompt; return ["( ) [ ]", "its two ends", "Write a thick dot as •", "like a Z", "Quotation marks", "Add none that wasn't"].every((x) => p.includes(x)); }), "Claude is told to look for them");
const shown = () => page.evaluate(() => [...document.querySelectorAll(".w")].map((e) => e.textContent.replace(/[\u200e\u200f\u061c]/g, "")));
check((await shown()).join(" ") === tidy.join(" "), "and shown", (await shown()).join(" "));
// typing another word leaves the marks on it
const word = (t) => page.locator(".w", { hasText: t }).first();
await page.locator(".w").filter({ hasText: /^.?השומר\].?$/ }).first().click(); await page.waitForSelector("#say");
check(await page.evaluate(() => { const s = document.getElementById("say"); return s.value === "השומר]" && s.value.slice(s.selectionStart, s.selectionEnd) === "השומר"; }), "the word is selected, not its bracket");
await page.keyboard.type("השואל"); await page.keyboard.press("Enter"); check((await lines())[2] === tidy[2].replace("השומר]", "השואל]"), "typed over: the bracket stays", (await lines())[2]);
await word("אותו!").click(); await page.keyboard.type("אותם!"); await page.keyboard.press("Enter"); check((await lines())[2].endsWith("חייבו אותם!"), "a mark typed again isn't doubled", (await lines())[2]);
await word("שם,").click(); await page.keyboard.type("כאן."); await page.keyboard.press("Enter"); check((await lines())[3].startsWith(': כך כתוב כאן. "וכן'), "another mark takes its place", (await lines())[3]);
await word("לזה.").click(); await page.keyboard.press("End"); await page.keyboard.press("Backspace"); await page.keyboard.press("Enter"); check((await lines())[3].endsWith("בין זה לזה"), "a mark can be taken away", (await lines())[3]);
await word("•").click(); check(await page.inputValue("#say") === "•" && await page.locator("#panel .opts button").count() === 0, "a dot by itself can be clicked"); await page.keyboard.press("Escape");
await word("פטור").click(); await page.fill("#say", "(פטור"); await page.keyboard.press("Enter"); await word("האונס").click(); await page.fill("#say", "האונס)"); await page.keyboard.press("Enter"); check((await lines())[0].includes("הזה (פטור מן האונס) (עיין"), "brackets can be put in", (await lines())[0]);
// typing over the whole line
await page.evaluate(() => { const p = docPages(state.doc)[0]; typeLine(p, p.lines.find((l) => l.words[0]?.t === "•")); }); const full = await page.inputValue(".edit"); await page.fill(".edit", full.replace("טעם", "דבר")); await page.keyboard.press("Enter");
check((await lines())[2].startsWith("• ועוד יש לומר בזה דבר אחר [ד\"ה השואל]"), "a line typed over keeps them", (await lines())[2]);
// the document and the Word files
const all = await lines(); await page.click("#tabText"); await page.waitForTimeout(500);
const paras = await page.evaluate(() => [...document.querySelectorAll("#page p")].map((p) => p.textContent.replace(/[\u200e\u200f\u061c]/g, "")));
check(same(paras, [all[0] + " " + all[1], all[2] + " " + all[3]]), "a dot before a line begins a new paragraph; every mark is in the document", JSON.stringify(paras, null, 1));
const plain = async (b) => { const fs = createRequire(import.meta.url)("node:fs"), { execFileSync } = await import("node:child_process"), f = `/tmp/g-marks-${process.pid}.docx`; fs.writeFileSync(f, Buffer.from(b)); const x = execFileSync("python3", ["-c", "import sys,zipfile;sys.stdout.buffer.write(zipfile.ZipFile(sys.argv[1]).read('word/document.xml'))", f]).toString(); fs.unlinkSync(f); return x.match(/<w:t[ >][^<]*<\/w:t>/g).map((t) => t.replace(/<[^>]*>/g, "").replaceAll("&quot;", '"').replaceAll("&amp;", "&")).join("").replace(/\s+/g, ""); };
for (const id of ["#word", "#sefer"]) { if (!(await page.locator(id).count())) continue; await page.evaluate(() => { T.saved.length = 0; }); await page.click(id); if (id === "#sefer") await page.keyboard.press("Enter"); await page.waitForFunction(() => T.saved.length, null, { timeout: 15000 }); const got = await plain(await page.evaluate(() => T.saved[0].data)); check(got.includes(paras.join("").replace(/\s+/g, "")), `${id}: every mark is in the file`, got); }
await done("marks", errs.flat());
