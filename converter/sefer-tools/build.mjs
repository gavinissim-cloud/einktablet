// The piece as a sefer (Word). Run in the piece's folder: node build.mjs [text.txt] [out.docx]
// piece.json: {"name": the sefer's name on top, "daf": "דף … ע\"א", "title": "בענין …"}; text.txt: one paragraph on a line.
import { readFileSync, writeFileSync } from "node:fs"; import { open, close } from "../claude/tests/rig.mjs";
const [from = "text.txt", to = "out.docx"] = process.argv.slice(2), top = JSON.parse(readFileSync("piece.json", "utf8"));
const list = readFileSync(from, "utf8").trim().split("\n").map((text) => ({ text, dir: "R" })), { page, errors } = await open();
const out = await page.evaluate(async ([list, top]) => { const f = await import("/sefer-font.js"), fonts = { square: f.square, bold: f.bold, rashi: f.rashi }; return [...new Uint8Array(await seferFile(list, fonts, await seferRuler(fonts), top).arrayBuffer())]; }, [list, top]);
writeFileSync(to, Buffer.from(out)); await close();
if (errors.length) { console.error(errors); process.exit(1); } console.log(to, list.length, "paragraphs");
