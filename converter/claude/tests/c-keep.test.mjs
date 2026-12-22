// Keeping: reloads, other devices, deleting, backups; and PDF files, a phone, dark mode.
import { open, drawn, upload, answers, settled, texts, check, done } from "./rig.mjs";
const errs = [], lines = ["אמר רבא בר רב הונא", "לא שנו אלא בשומן", "אבל שומן אחר מותר"], rows = [["R", "אמר ⟦רבא|רבה⟧ בר רב הונא"], ["R", lines[1]], ["R", lines[2]]];
const saved = (page) => page.waitForFunction(() => document.getElementById("saved").textContent === "Saved" && !store.dirty.size && !store.busy.size);
const word = (page, t) => page.locator(".w", { hasText: new RegExp(`^${t}$`) }).first();
{
  const a = await open(), page = a.page; errs.push(a.errors); await answers(page, rows, "שומן"); await upload(page, await drawn(page, lines)); await settled(page);
  await word(page, "שומן").click(); await page.fill("#say", "גמ'"); await page.keyboard.press("Enter"); await page.waitForTimeout(200); await page.fill("#title", "שיעור א"); await page.keyboard.press("Enter"); await saved(page); await page.waitForTimeout(100);
  const account = await page.evaluate(() => T.account), keys = Object.keys(account);
  check(keys.length === 4 && keys.includes("data/users/u_1/ink-w-me") && keys.every((k) => k.startsWith("data/users/u_1/")) && keys.some((k) => /\/pages\/p\w+$/.test(k)) && account["data/users/u_1/w-me"]?.fixes["שומן"][0].to === "גמ'", "saved in the person's own private part", keys.join());
  check(!(await page.evaluate(() => T.overlap)), "one write at a time for each item"); check(!JSON.stringify(account).includes('"sent"'), "no bookkeeping in the account");
  const files = await page.evaluate(() => T.files); check(Object.keys(files).length === 1, "the page's picture is kept once");
  // a reload on this device: everything is there, nothing is asked or written again
  await page.close(); const b = await open({ context: a.ctx, account, files }); errs.push(b.errors); await b.page.waitForSelector(".pg .w"); await b.page.waitForTimeout(900);
  check((await texts(b.page))[2] === "אבל גמ' אחר מותר" && await b.page.inputValue("#title") === "שיעור א", "back where it was after a reload"); check(await b.page.evaluate(() => T.calls.length + T.writes) === 0, "nothing sent or saved again", await b.page.evaluate(() => T.writes));
  check(await b.page.evaluate(() => document.querySelector(".strip canvas").width) > 200, "with the handwriting");
  // changes while the account can't be reached are sent at the next visit
  await b.page.evaluate(() => { T.failWrites = true; }); await word(b.page, "אחר").click(); await b.page.fill("#say", "אחרת"); await b.page.keyboard.press("Enter"); await b.page.waitForFunction(() => /this device/.test(document.getElementById("saved").textContent), null, { timeout: 8000 });
  await b.page.close(); const c = await open({ context: a.ctx, account, files }); errs.push(c.errors); await c.page.waitForFunction(() => Object.values(T.account).some((x) => JSON.stringify(x).includes("אחרת"))); check(true, "sent later");
  const now = await c.page.evaluate(() => T.account); await c.page.close();
  // another device
  const d = await open({ account: now, files }); errs.push(d.errors); await d.page.waitForSelector("#docs button"); check((await d.page.locator("#docs").textContent()).includes("שיעור א1 page, 1 to check"), "listed on another device", await d.page.locator("#docs").textContent());
  await d.page.click("#docs button"); await d.page.waitForSelector(".pg .w"); await d.page.waitForFunction(() => document.querySelector(".strip canvas")?.width > 200); check((await texts(d.page))[2] === "אבל גמ' אחרת מותר", "opens there with its picture");
  check(await d.page.evaluate(() => currentWriter().fixes["שומן"]?.[0].to) === "גמ'", "and what was learned"); await d.page.click("#homeBtn"); await d.page.click("#learnt summary"); check(await d.page.locator("#fixes li").count() === 2, "shown on the start page"); await d.page.locator("#fixes button").first().click(); check(await d.page.locator("#fixes li").count() === 1, "and can be forgotten");
  // backup, then delete, then bring it back
  await d.page.locator("summary", { hasText: "Backup" }).click(); await d.page.click("#backUp"); await d.page.waitForFunction(() => T.saved.length); const file = await d.page.evaluate(() => T.saved[0]); check(/^handwriting-backup-\d{4}-\d\d-\d\d\.json$/.test(file.filename), "a backup file");
  await d.page.click("#docs button"); await d.page.click("#del"); await d.page.click("#boxNo"); check(await d.page.locator(".pg").count() === 1, "Cancel deletes nothing"); await d.page.click("#del"); await d.page.click("#boxOk"); await d.page.waitForFunction(() => !Object.keys(T.files).length && Object.values(T.account).some((x) => x.deleted));
  check(await d.page.locator("#docs li").count() === 0 && await d.page.evaluate(() => !Object.keys(T.account).some((k) => k.includes("/pages/"))), "deleted with its pages and pictures");
  const after = await d.page.evaluate(() => T.account), e = await open({ context: a.ctx, account: after }); errs.push(e.errors); await e.page.waitForFunction(() => document.getElementById("saved").textContent.includes("account")); check(await e.page.locator("#docs li").count() === 0 && await e.page.locator("#docView").isHidden(), "and gone on the first device"); await e.page.close();
  await d.page.close(); const f = await open(); errs.push(f.errors); await f.page.setInputFiles("#backupFile", { name: "b.json", mimeType: "application/json", buffer: Buffer.from(file.data) }); await f.page.waitForSelector("#docs button"); await f.page.click("#docs button"); await f.page.waitForFunction(() => document.querySelector(".strip canvas")?.width > 200); check((await texts(f.page))[2] === "אבל גמ' אחרת מותר", "a backup brought in");
  // the earlier converter's backup
  const pic = "data:image/png;base64," + (await drawn(f.page, ["He asks ממה נפשך", "שלום"])).toString("base64"); await f.page.click("#homeBtn");
  const old = { app: "hebrew-english-converter", version: 1, docs: [{ id: "x1", title: "Old notes", writerId: "w1", createdAt: "2026-01-02T00:00:00Z", pages: [{ id: "q", image: pic, status: "done", lines: [{ text: "He asks ממה נפשך", dir: "ltr", top: 200, bottom: 460, left: 60, right: 500 }, { text: "שלום", top: 470, bottom: 720, left: 500, right: 950 }] }] }], writers: [{ id: "w1", name: "Someone", memory: { fixes: { "שילה": { to: "פרישה", count: 2, at: "2026-01-02T00:00:00Z" } } }, wordExamples: [] }] };
  await f.page.setInputFiles("#backupFile", { name: "old.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(old)) }); await f.page.locator("#docs button", { hasText: "Old notes" }).click(); await f.page.waitForSelector(".pg .w");
  check((await texts(f.page)).join("|") === "He asks ממה נפשך|שלום" && await f.page.evaluate(() => state.doc.lang === "mix" && writerOf(state.doc).fixes["שילה"][0].to === "פרישה" && T.calls.length === 0), "the earlier converter's documents and corrections"); 
  await f.page.click("#homeBtn"); await f.page.setInputFiles("#backupFile", { name: "x.json", mimeType: "application/json", buffer: Buffer.from("[1") }); await f.page.waitForFunction(() => /isn't a backup/.test(document.getElementById("toast").textContent)); check(true, "a wrong file is refused"); await f.page.close();
}
{ // closed in the middle of reading
  const a = await open(); errs.push(a.errors); await answers(a.page, rows); await a.page.evaluate(() => { T.slow = 400; }); await upload(a.page, await drawn(a.page, lines)); await a.page.waitForFunction(() => /Reading: [12]/.test(document.getElementById("notice").textContent)); await a.page.evaluate(() => store.flush()); await a.page.close();
  const b = await open({ context: a.ctx }); errs.push(b.errors); await answers(b.page, rows); await b.page.waitForSelector("#notice .main"); check(await b.page.evaluate(() => T.calls.length) === 0, "a reload doesn't use the plan by itself"); await b.page.click("#notice .main"); await settled(b.page); check((await texts(b.page)).join("|") === lines.join("|"), "Continue finishes the page"); await b.page.close();
}
{ // no account storage, no files: still works on this device
  const a = await open({ absent: ["db", "user", "assets", "downloads"] }); errs.push(a.errors); await answers(a.page, rows); await upload(a.page, await drawn(a.page, lines)); await settled(a.page); await a.page.click("#tabText"); await a.page.click("#word"); await a.page.waitForFunction(() => /can't be saved/.test(document.getElementById("toast").textContent)); await a.page.waitForTimeout(900); check(await a.page.locator("#saved").textContent() === "Saved on this device", "says where it is saved"); await a.page.close();
}
{ // a PDF, and a file that is no picture
  const a = await open(); errs.push(a.errors); await answers(a.page, rows); const maker = await a.ctx.newPage(); await maker.setContent(`<style>p{font:26px 'DejaVu Sans';direction:rtl;margin:26px}section{break-after:page}</style>${`<section>${lines.map((l) => `<p>${l}</p>`).join("")}</section>`.repeat(2)}`); const pdf = await maker.pdf(); await maker.close();
  await a.page.setInputFiles("#files", [{ name: "notes.pdf", mimeType: "application/pdf", buffer: pdf }, { name: "broken.jpg", mimeType: "image/jpeg", buffer: Buffer.from("no") }]); await a.page.waitForFunction(() => /broken\.jpg/.test(document.getElementById("toast").textContent), null, { timeout: 20000 }); await settled(a.page, 2);
  check((await texts(a.page)).filter(Boolean).length === 6, "both pages of a PDF", (await texts(a.page)).length); 
  await a.page.locator(".pg header button").nth(1).click(); await a.page.locator("#panel button", { hasText: "Delete this page" }).click(); await a.page.click("#boxOk"); await a.page.waitForFunction(() => document.querySelectorAll(".pg").length === 1); check(true, "a page deleted"); await a.page.close();
}
{ // a phone
  const a = await open({ size: { width: 375, height: 700 }, touch: true, scale: 2 }); errs.push(a.errors); await a.page.locator("#langMix + span").click(); await answers(a.page, [["L", "He asks ממה ⟦נפשך|נפשו⟧ if so and then he answers that it is not so"], ["L", "in ברכות it says"]], "ממה"); 
  const wide = () => a.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth); check(await wide(), "the start page fits a phone"); await upload(a.page, await drawn(a.page, ["He asks ממה נפשך if so and", "in ברכות it says"])); await settled(a.page); check(await wide(), "a document fits a phone");
  await a.page.tap("#next"); await a.page.waitForTimeout(400); const r = await a.page.evaluate(() => { const p = document.getElementById("panel").getBoundingClientRect(), w = document.querySelector(".w.sel").getBoundingClientRect(); return { in: p.left >= 0 && p.right <= innerWidth && p.bottom <= innerHeight, seen: w.bottom < p.top && w.top > 0, typing: document.activeElement.id }; }); check(r.in && r.seen, "the word can be seen above its choices", JSON.stringify(r)); check(r.typing !== "say", "the keyboard doesn't jump up"); await a.page.tap(".opts button"); check((await texts(a.page))[0].includes("ממה נפשו"), "a choice tapped"); await a.page.tap("#tabText"); check(await wide(), "the document view fits a phone"); await a.page.close();
}
await done("keeping", errs.flat());
