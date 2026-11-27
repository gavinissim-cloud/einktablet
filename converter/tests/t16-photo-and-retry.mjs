// 1. A photo of a page on a cloth or table: lines are found only on the paper, where the writing is.
// 2. A word the word check's answer leaves out is asked again on its own, not with its whole batch.
import { start, makePage, tagCrops, installFake, allReady, checker, TRUTH } from "./harness.mjs";
const [S, FILE] = process.argv.slice(2);
const { browser, page, errors } = await start(FILE);
const { check, done } = checker();
const photo = await page.evaluate((lines) => {
  const W = 1500, H = 2000, c = document.createElement("canvas"); c.width = W; c.height = H;
  const x = c.getContext("2d");
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let y = 0; y < H; y += 3) for (let xx = 0; xx < W; xx += 3) { const v = 100 + rnd() * 60; x.fillStyle = `rgb(${v},${v - 10},${v - 25})`; x.fillRect(xx, y, 3, 3); } // cloth
  x.fillStyle = "#e9e9e6"; x.fillRect(150, 160, 1200, 1700); // the page
  x.strokeStyle = "#9aa3c8"; x.lineWidth = 2; for (let y = 330; y < 1840; y += 90) { x.beginPath(); x.moveTo(150, y); x.lineTo(1350, y); x.stroke(); } // printed lines
  x.fillStyle = "#123"; x.font = "52px DejaVu Sans"; x.direction = "rtl"; x.textAlign = "right";
  lines.forEach((t, i) => x.fillText(t, 1300, 400 + i * 90));
  return c.toDataURL("image/jpeg", 0.9).split(",")[1];
}, TRUTH);
const found = await page.evaluate(async (b64) => {
  const bmp = await createImageBitmap(await (await fetch("data:image/jpeg;base64," + b64)).blob());
  return (findLinesInWriting(bmp) || []).map((l) => [l.top, l.bottom, l.left, l.right].map(Math.round));
}, photo);
check("a photo: one line found per line of writing", found.length === TRUTH.length, `${found.length} lines: ${JSON.stringify(found)}`);
check("…all on the paper, none on the cloth", found.every(([t, b, l, r]) => t >= 70 && b <= 935 && l >= 90 && r <= 910), JSON.stringify(found));
// 2.
const truth = await makePage(page, `${S}/e2e/retry.png`);
await tagCrops(page);
const stats = await installFake(page, truth, { emptyWord: "נלמד" }); // one word answered with nothing: asked again
await page.fill("#keyInput", "AQ.k"); await page.click("#keySave");
await page.setInputFiles("#fileInput", `${S}/e2e/retry.png`);
await page.waitForSelector(".dialog input"); await page.fill(".dialog input", "T"); await page.click(".dialog button[type=submit]");
await allReady(page, stats);
const words = truth.reduce((n, l) => n + l.words.length, 0);
check("a word left out is asked again on its own, not with its whole batch", stats.wordImages <= words + 3, `${stats.wordImages} word pictures for ${words} words`);
check("the page shows its cost", /cost about/.test(await page.locator(".page-head .state").first().textContent()));
check("no page errors", errors.length === 0, errors.join("\n"));
await browser.close();
process.exit(done() ? 0 : 1);
