// Finds the lines on pictures of pages: node lines.mjs pages/p1.jpg …   (run in the piece's folder)
// Writes lines/p1.boxes.json ([top, bottom, left, right] in thousandths of the page) and lines/p1.boxes.png to look at.
// Boxes can be put right by hand: line_by_line.py wants exactly one for each line of handwriting, in order.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs"; import { basename } from "node:path"; import { open, close } from "../claude/tests/rig.mjs";
mkdirSync("lines", { recursive: true }); const { page } = await open();
for (const f of process.argv.slice(2)) {
  const [boxes, png] = await page.evaluate(async (u) => {
    const c = toCanvas(await createImageBitmap(await (await fetch(u)).blob()), 2600), L = findLines(c), k = document.createElement("canvas"); k.width = 1000; k.height = Math.round(1000 * c.height / c.width);
    const g = k.getContext("2d"); g.drawImage(c, 0, 0, k.width, k.height); g.lineWidth = 2; g.strokeStyle = g.fillStyle = "red"; g.font = "bold 20px Arial";
    L.forEach((l, i) => { g.strokeRect(l.left / 1000 * k.width, l.top / 1000 * k.height, (l.right - l.left) / 1000 * k.width, (l.bottom - l.top) / 1000 * k.height); g.fillText(i + 1, 2, (l.top + l.bottom) / 2000 * k.height + 7); });
    return [L.map((l) => [l.top, l.bottom, l.left, l.right]), k.toDataURL()];
  }, `data:image/${/png$/i.test(f) ? "png" : "jpeg"};base64,` + readFileSync(f).toString("base64"));
  const n = "lines/" + basename(f).replace(/\.\w+$/, ".boxes"); writeFileSync(n + ".json", JSON.stringify(boxes)); writeFileSync(n + ".png", Buffer.from(png.split(",")[1], "base64")); console.log(f, boxes.length, "lines");
}
await close();
