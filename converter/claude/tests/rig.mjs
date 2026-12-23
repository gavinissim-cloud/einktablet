// Test rig: serves the page and stands in for claude.ai (window.claude). Nothing leaves this computer.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const root = new URL("..", import.meta.url).pathname;
const blobs = new Map(); // uploaded pictures
const types = { html: "text/html", js: "text/javascript", css: "text/css" };

/** The stand-in, run in the page. window.T: {answer(prompt, images, n) -> text or throws, calls, saved, account} */
function standIn({ account, images, files, absent }) {
  const T = (window.T = { calls: [], saved: [], account, files, answer: null, slow: 4, writes: 0, failWrites: false, now: 0, most: 0 });
  const snap = (path) => ({ id: path.split("/").at(-1), exists: path in T.account, data: () => T.account[path] && Object.freeze(structuredClone(T.account[path])), metadata: { fromCache: false } });
  const good = (path, even) => { const s = path.split("/"); if ((s.length % 2 === 0) !== even || s.some((x) => !/^[\w\-.~:@+]+$/.test(x))) throw new TypeError("bad path " + path); };
  const writing = new Set();
  const db = {
    doc: (path) => { good(path, true); return {
      get: async () => snap(path),
      set: async (d) => { if (T.failWrites) throw { code: "unavailable" }; if (writing.has(path)) T.overlap = path; writing.add(path); await new Promise((r) => setTimeout(r, 15)); writing.delete(path); const s = JSON.stringify(d); if (s.length > 262144) throw { code: "invalid_argument" }; T.account[path] = JSON.parse(s); T.writes++; },
      delete: async () => { delete T.account[path]; } }; },
    collection: (path) => { good(path, false); return { get: async () => { const docs = Object.keys(T.account).filter((k) => k.startsWith(path + "/") && k.split("/").length === path.split("/").length + 1).map(snap); return { docs, size: docs.length, metadata: { fromCache: false } }; } }; },
  };
  const sample = async (prompt, o = {}) => {
    if (typeof prompt !== "string" || (o.images !== undefined && (!Array.isArray(o.images) || !o.images.length || o.images.some((b) => !(b instanceof Blob)) || o.images.length > images))) throw { code: "invalid_request" };
    const n = T.calls.length, call = { prompt, images: o.images || [], tier: o.modelTier }; T.calls.push(call);
    T.now++; T.most = Math.max(T.most, T.now);
    try {
      const text = await T.answer(prompt, o.images || [], n);
      const end = (code) => { if (o.signal?.aborted) throw { code }; };
      for (let i = 0; i < text.length; i += 37) { await new Promise((r) => setTimeout(r, T.slow)); end("cancelled"); o.onText?.({ text: text.slice(0, i + 37), delta: text.slice(i, i + 37) }); }
      if (T.breakAfter === n) throw { code: "upstream_error", text };
      return { text, truncated: false, modelTierApplied: T.tier || "complex" };
    } finally { T.now--; }
  };
  sample.limits = async () => ({ maxPromptBytes: 262144, images: images ? { maxCount: images, maxInputBytes: 2e7, mediaTypes: ["image/jpeg"] } : undefined });
  const caps = {
    sample, db, user: { id: async () => "u_1" },
    assets: { upload: async (b) => { const id = "a" + Math.random().toString(36).slice(2); await fetch("/_blob/" + id, { method: "PUT", body: b }); T.files[id] = b.size; return { id, url: "/_blob/" + id }; }, delete: async (id) => { delete T.files[id]; return { deleted: true }; } },
    downloads: { save: async ({ filename, data }) => { T.saved.push({ filename, data: typeof data === "string" ? data : [...new Uint8Array(await data.arrayBuffer())] }); return { status: "saved" }; } },
  };
  window.claude = { use: async (n) => (absent.includes(n) ? null : caps[n] ?? null) };
}
let server, browser, serving, starting;
export async function open({ account = {}, images = 8, files = {}, absent = [], context, size = { width: 1280, height: 900 }, scale = 1, touch = false, fonts = false } = {}) {
  server = await (serving ||= new Promise((ok) => { const s = createServer(async (q, r) => { const f = decodeURIComponent(q.url.split("?")[0]);
    if (q.method === "PUT") { const parts = []; for await (const c of q) parts.push(c); blobs.set(f, Buffer.concat(parts)); return r.end(); }
    if (f.startsWith("/_blob/")) { if (!blobs.has(f)) r.statusCode = 404; r.setHeader("content-type", "image/jpeg"); return r.end(blobs.get(f)); }
    try { r.setHeader("content-type", types[f.split(".").at(-1)] || "text/html"); r.end(await readFile(root + (f === "/" ? "index.html" : f.slice(1)))); } catch { r.statusCode = 404; r.end(); } }).listen(0, "127.0.0.1", () => ok(s)); }));
  browser = await (starting ||= chromium.launch());
  const ctx = context || (await browser.newContext({ viewport: size, deviceScaleFactor: scale, hasTouch: touch, isMobile: touch }));
  const page = await ctx.newPage(), errors = [], here = `http://127.0.0.1:${server.address().port}`;
  // Only this computer; the fonts when a picture is taken for a person.
  await page.route("**/*", (r) => { const u = r.request().url(); return u.startsWith(here) || u.startsWith("blob:") || u.startsWith("data:") || (fonts && /fonts\.(googleapis|gstatic)\.com/.test(u)) ? r.continue() : r.abort(); });
  page.on("pageerror", (e) => errors.push(String(e.stack || e)));
  page.on("console", (m) => { if (m.type() === "error" && !/ERR_FAILED/.test(m.text())) errors.push(m.text()); });
  await page.addInitScript(standIn, { account, images, files, absent });
  await page.goto(here + "/");
  return { page, ctx, errors };
}
export async function close() { await browser?.close(); server?.close(); }

/** A picture of lines of text (printed, but laid out like a page): a PNG buffer. */
export async function drawn(page, lines, { w = 1500, h = 0, step = 78, x = 110, ltr = false } = {}) {
  const u = await page.evaluate(({ lines, w, h, step, x, ltr }) => {
    const c = document.createElement("canvas"); c.width = w; c.height = h || 160 + lines.length * step; const g = c.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.fillStyle = "#111"; g.font = "40px 'DejaVu Sans',Arial,sans-serif";
    lines.forEach((t, i) => { const he = !ltr && /^[^A-Za-z]*[\u05d0-\u05ea]/.test(t); g.direction = he ? "rtl" : "ltr"; g.textAlign = he ? "right" : "left"; g.fillText(t, he ? w - x : x, 120 + i * step); });
    return c.toDataURL("image/png");
  }, { lines, w, h, step, x, ltr });
  return Buffer.from(u.split(",")[1], "base64");
}
export const upload = (page, buffer, name = "notes.png", mimeType = "image/png") => page.setInputFiles("#files", { name, mimeType, buffer });
/** Makes the stand-in answer with these rows ([dir, text]) for whatever lines it is asked. */
export const answers = (page, rows, word = "") => page.evaluate(({ rows, word }) => {
  T.rows = rows;
  T.five ||= (w) => [..."אבגדהו"].map((x) => [...w.replace(/[^\p{L}]/gu, "")].slice(0, -1).join("") + x).filter((x) => x !== w).slice(0, 5);
  // The words are asked about by picture only: what is on the sheet is noted here as it is made.
  if (!T.cells) { T.cells = []; const make = wordSheets; wordSheets = (page, cells, max) => { T.cells = cells; const s = make(page, cells, max); T.sheets = s.length; return s; }; }
  T.kind = (p) => (p.startsWith("One handwritten word") ? "word" : p.startsWith("The numbered words") ? "five" : p.startsWith("Which word is in the ink") ? "ink" : "read");
  T.ink ||= (c) => c.t + "!"; // which of its words a cell shows, with ! when plain, or -
  T.of = (k) => T.calls.filter((c) => T.kind(c.prompt) === k);
  T.answer = async (p) => { if (T.kind(p) === "word") return word;
    if (T.kind(p) === "ink") return T.cells.map((c) => { const s = T.ink(c), i = c.opts.indexOf(s.replace(/!$/, "")); return `${c.n} ${i < 0 ? "-" : "ABCDEF"[i] + (s.endsWith("!") ? "!" : "")}`; }).join("\n");
    if (T.kind(p) === "five") return T.cells.map((c) => `${c.n}${T.wrong?.includes(c.t) ? "!" : ""} ${T.five(c.t).join("|")}`).join("\n") + "\n"; const m = p.match(/nothing else: lines? ([\d to,]+)\./)[1].split(", ").map((x) => x.split(" to ").map(Number)); let o = ""; for (const [a, b = a] of m) for (let i = a; i <= b; i++) if (T.rows[i - 1]) o += `#${i} ${T.rows[i - 1][0]} ${T.rows[i - 1][1]}\n`; return o; };
}, { rows, word });
export const settled = (page, n = 1) => page.waitForFunction((n) => typeof docs !== "undefined" && state.doc && state.doc.pages.length >= n && !state.reading && docPages(state.doc).every((p) => p.status === "done"), n, { timeout: 30000 });
/** The page's quiet round of choices is over too. */
export const chosen = (page) => page.waitForFunction(() => !state.reading && !choiceRun && !queue.running, null, { timeout: 30000 });
export const texts = (page) => page.evaluate(() => docPages(state.doc).flatMap((p) => p.lines.map((l) => l.words.map((w) => w.t).join(" "))));
let passed = 0;
export function check(ok, what, more = "") { if (!ok) { console.error("FAILED: " + what, more); process.exitCode = 1; } else passed++; }
export async function done(name, errors) { check(!errors.length, name + ": no errors in the page", errors.join("\n")); console.log(`${name}: ${passed} checks passed${process.exitCode ? ", SOME FAILED" : ""}`); await close(); }
