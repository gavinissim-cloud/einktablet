// A line whose reading looks wrong is read once more on its own: Gemini put the next line's text in it
// (leaving that one empty), or repeated words. Lines that look right are not read again.
import { start, makePage, tagCrops, installFake, allReady, checker, TRUTH } from "./harness.mjs";
const [S, FILE] = process.argv.slice(2);
const { browser, page, errors } = await start(FILE);
const { check, done } = checker();
const truth = await makePage(page, `${S}/e2e/suspect.png`);
await tagCrops(page);
// first round (2 requests of 3 lines): line 3 also gets line 4's text and line 4 nothing; line 5 has
// three words twice. Read again on their own, they are right.
const stats = await installFake(page, truth, { lineText: (t, n) => {
  if (n > 2) return t;
  if (t === TRUTH[2]) return TRUTH[2] + " " + TRUTH[3];
  if (t === TRUTH[3]) return "";
  if (t === TRUTH[4]) return t.replace("דצורת הקנס", "דצורת הקנס היא דצורת הקנס היא");
  return t;
} });
await page.fill("#keyInput", "AQ.k"); await page.click("#keySave");
await page.setInputFiles("#fileInput", `${S}/e2e/suspect.png`);
await page.waitForSelector(".dialog input"); await page.fill(".dialog input", "T"); await page.click(".dialog button[type=submit]");
await allReady(page, stats);
const got = await page.locator(".row .line-edit").evaluateAll((e) => e.map((x) => x.innerText.trim()));
check("the line that took the next line's text is read again: right", got[2] === TRUTH[2], got[2]);
check("…and the line left empty gets its text", got[3] === TRUTH[3], got[3]);
check("the line with repeated words is read again: right", got[4] === TRUTH[4], got[4]);
check("only those lines are read again (3 more requests)", stats.lines === 2 + 3, `line requests: ${stats.lines}`);
check("no page errors", errors.length === 0, errors.join("\n"));
await browser.close();
process.exit(done() ? 0 : 1);
