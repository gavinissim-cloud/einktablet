// node pdf.mjs in.html out.pdf — prints a page that needs nothing from the network; /*FONT*/ in it becomes the sefer's font, "Sefer".
import { createRequire } from "node:module"; import { readFileSync } from "node:fs";
const { chromium } = createRequire(new URL("../claude/tests/rig.mjs", import.meta.url))("playwright"), js = readFileSync(new URL("../claude/sefer-font.js", import.meta.url));
const { square } = await import("data:text/javascript;base64," + js.toString("base64")), b64 = String(square).replace(/^data:[^,]*,/, "");
const html = readFileSync(process.argv[2], "utf8").replace("/*FONT*/", `@font-face{font-family:Sefer;src:url(data:font/ttf;base64,${b64})}`), b = await chromium.launch(), p = await b.newPage();
await p.route("**/*", (r) => (r.request().url().startsWith("data:") ? r.continue() : r.abort())); await p.setContent(html); await p.evaluate(() => document.fonts.ready);
await p.pdf({ path: process.argv[3], preferCSSPageSize: true, printBackground: true }); await b.close();
