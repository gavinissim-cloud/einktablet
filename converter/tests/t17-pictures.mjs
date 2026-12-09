// The pictures sent to Gemini: by default cleaned (grey, ink dark, paper white) and smaller (lines
// medium quality, words low); Settings can send them as they are, at full quality.
import { start, checker } from "./harness.mjs";
const [S, FILE] = process.argv.slice(2);
const { browser, page, errors } = await start(FILE);
const { check, done } = checker();
await page.evaluate(() => localStorage.clear());
await page.reload();
const sent = (kind) => page.evaluate(async (kind) => {
  const c = document.createElement("canvas"); c.width = 300; c.height = 120; const g = c.getContext("2d");
  g.fillStyle = "#d8d0b8"; g.fillRect(0, 0, 300, 120); g.fillStyle = "#3040a0"; g.font = "60px sans-serif"; g.fillText("שלום", 60, 85);
  const part = await cropPart(c, kind);
  const img = await createImageBitmap(await (await fetch("data:image/jpeg;base64," + part.inlineData.data)).blob());
  const k = document.createElement("canvas"); k.width = img.width; k.height = img.height; const kg = k.getContext("2d"); kg.drawImage(img, 0, 0);
  const [r, gr, b] = kg.getImageData(5, 5, 1, 1).data;
  return { level: part.mediaResolution?.level || null, paper: [r, gr, b] };
}, kind);
let w = await sent("word"), l = await sent("line");
check("by default a word's picture is sent smaller (low quality)", w.level === "MEDIA_RESOLUTION_LOW", JSON.stringify(w));
check("…and a line's at medium quality", l.level === "MEDIA_RESOLUTION_MEDIUM", JSON.stringify(l));
check("…cleaned: the paper white and grey", w.paper.every((v) => v > 235) && Math.max(...w.paper) - Math.min(...w.paper) < 8, JSON.stringify(w.paper));
// Settings: as they are
await page.fill("#keyInput", "AQ.k"); await page.click("#keySave");
await page.click("#settingsBtn");
const box = page.locator("#bestPictures");
check("Settings: full-quality pictures, off by default", (await box.count()) === 1 && !(await box.isChecked()));
await box.check(); await page.click(".dialog button[type=submit]");
w = await sent("word");
check("…when on, the pictures are sent as they are", w.level === null && w.paper[0] > 200 && w.paper[2] < 200, JSON.stringify(w));
check("no page errors", errors.length === 0, errors.join("\n"));
await browser.close();
process.exit(done() ? 0 : 1);
