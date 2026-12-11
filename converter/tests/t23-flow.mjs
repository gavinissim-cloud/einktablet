// Export line by line, or as flowing text: a paragraph's lines joined; a new paragraph after a line
// that ends short, at an indented line, and after a bigger empty space; crossed-out lines left out.
import { start, tagCrops, installFake, allReady, checker } from "./harness.mjs";
import fs from "node:fs";
const [S, FILE] = process.argv.slice(2);
const { browser, page, errors } = await start(FILE);
const { check, done } = checker();
const W = ["שלום", "לכולם", "היום", "נלמד", "על", "ההיסטוריה", "של", "העיר", "הגדולה", "והיפה"];
const LINES = [
  // [text, start (right edge), y]
  [W.join(" "), 1900, 150], [W.slice().reverse().join(" "), 1900, 260], [W.slice(0, 3).join(" "), 1900, 370], // ends short
  [W.slice(1, 9).join(" "), 1720, 480], [W.join(" "), 1900, 590], // indented
  [W.slice().reverse().join(" "), 1900, 880], // after a bigger empty space
  ["xx " + W.slice(0, 8).join(" "), 1900, 990], // crossed out (read as nothing)
  [W.join(" "), 1900, 1100],
];
const truth = await page.evaluate((lines) => {
  const Wd = 2000, H = 1300, c = document.createElement("canvas"); c.width = Wd; c.height = H;
  const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, Wd, H); x.fillStyle = "#123"; x.font = "52px DejaVu Sans"; x.direction = "rtl"; x.textAlign = "right";
  const out = [];
  for (const [text, right0, base] of lines) {
    let right = right0; const words = [];
    for (const w of text.replace(/^xx /, "").split(" ")) { const width = x.measureText(w).width; x.fillText(w, right, base); words.push({ text: w, left: (right - width) / Wd * 1000, right: right / Wd * 1000 }); right -= width + 50; }
    if (text.startsWith("xx")) { x.fillRect(right + 40, base - 22, right0 - right - 40, 6); }
    out.push({ text: text.startsWith("xx") ? "" : text, top: (base - 62) / H * 1000, bottom: (base + 20) / H * 1000, left: (right + 30) / Wd * 1000, right: (right0 + 30) / Wd * 1000, words });
  }
  window.__png = c.toDataURL("image/png");
  return out;
}, LINES);
fs.writeFileSync(`${S}/e2e/flow.png`, Buffer.from((await page.evaluate(() => window.__png)).split(",")[1], "base64"));
await tagCrops(page);
const stats = await installFake(page, truth, { lineText: (t) => t, wordText: (t) => t });
await page.fill("#keyInput", "AQ.k"); await page.click("#keySave");
await page.setInputFiles("#fileInput", `${S}/e2e/flow.png`);
await page.waitForSelector(".dialog input"); await page.fill(".dialog input", "T"); await page.click(".dialog button[type=submit]");
await allReady(page, stats);
// the crossed-out line: read as nothing (as Gemini does for writing crossed out)
await page.evaluate(() => { const ls = [...state.doc.pages[0].lines].sort((a, b) => a.top - b.top); Object.assign(ls[6], { text: "", unclear: [] }); });
const txt = async () => { const [d] = await Promise.all([page.waitForEvent("download"), page.click("#exportTxt")]); return fs.readFileSync(await d.path(), "utf8"); };
const linesTxt = await txt();
const want = truth.map((l) => l.text).filter(Boolean);
check("line by line (the default): one line for each handwritten line", linesTxt.split("\n").filter(Boolean).length === want.length, JSON.stringify(linesTxt.split("\n")));
await page.selectOption("#exportFlow", "flow");
const flow = (await txt()).split("\n");
const expect = [want.slice(0, 3).join(" "), want.slice(3, 5).join(" "), want.slice(5).join(" ")];
check("flowing text: three paragraphs", flow.length === 3, JSON.stringify(flow));
check("…after the short line, at the indented line, after the bigger space", flow[0] === expect[0] && flow[1] === expect[1], JSON.stringify(flow));
check("…the crossed-out line left out, the lines around it joined", flow[2] === expect[2], JSON.stringify(flow[2]));
check("the choice is remembered", await page.evaluate(() => localStorage.getItem("export_flow") === "flow"));
const [d] = await Promise.all([page.waitForEvent("download"), page.click("#exportWord")]);
check("Word export works with flowing text", (await d.suggestedFilename()).endsWith(".docx"));
check("no page errors", errors.length === 0, errors.join("\n"));
await browser.close();
process.exit(done() ? 0 : 1);
