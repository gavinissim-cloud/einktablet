// Word files (.docx: a zip of XML files): a plain one, and one set like a sefer.
"use strict";
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function zip(files) {
  const enc = new TextEncoder(), parts = [], central = []; let offset = 0;
  for (const [name, text] of files) {
    const data = typeof text === "string" ? enc.encode(text) : text, n = enc.encode(name), crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(12, 0x0021, true); // 1 Jan 1980
    h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, n.length, true);
    parts.push(h, n, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(14, 0x0021, true);
    c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, n.length, true); c.setUint32(42, offset, true);
    central.push(c, n);
    offset += 30 + n.length + data.length;
  }
  const size = central.reduce((s, x) => s + x.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, size, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
}

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', WORDML = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"', RELS = 'xmlns="http://schemas.openxmlformats.org/package/2006/relationships"', OFFICE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships", PART = "application/vnd.openxmlformats-officedocument.wordprocessingml.";
const ROOT_RELS = ["_rels/.rels", `${XML}<Relationships ${RELS}><Relationship Id="rId1" Type="${OFFICE}/officeDocument" Target="word/document.xml"/></Relationships>`];
const xmlText = (s) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
/** A paragraph's text in runs of one way each. look(way, text): what stands in a run's properties before its way. */
function wordRuns(text, dir, look) {
  const run = (t, way) => `<w:r><w:rPr>${look(way, t)}${way === "R" ? "<w:rtl/>" : ""}</w:rPr><w:t xml:space="preserve">${xmlText(t)}</w:t></w:r>`;
  const words = splitMarks(stringWords(text, dir).map((t) => ({ t })), dir).map((w) => w.t), ways = wordWays(words, dir);
  return wayRuns(words, dir).map((r) => (isSpaced(words, ways, r.from) ? run(" ", dir) : "") + run(words.slice(r.from, r.to).join(" "), r.way)).join("");
}
/** A Word file of [{text, dir}] under a title. */
function wordFile(title, paras) {
  const para = (text, dir, bold) => `<w:p><w:pPr>${dir === "R" ? "<w:bidi/>" : ""}<w:spacing w:after="120"/></w:pPr>${wordRuns(text, dir, () => `<w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/>${bold ? "<w:b/><w:bCs/>" : ""}<w:sz w:val="${bold ? 32 : 26}"/><w:szCs w:val="${bold ? 32 : 26}"/>`)}</w:p>`;
  const body = (title ? para(title, mainWay(title), true) : "") + paras.map((p) => para(p.text, p.dir, false)).join("");
  return zip([
    ["[Content_Types].xml", `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="${PART}document.main+xml"/></Types>`],
    ROOT_RELS,
    ["word/document.xml", `${XML}<w:document ${WORDML}><w:body>${body}<w:sectPr/></w:body></w:document>`],
  ]);
}

// ---------- Set like a sefer ----------
const SQUARE = "Frank Ruhl Libre", RASHI = "Noto Rashi Hebrew";
/** A font as Word keeps it inside a file: its first 32 bytes mixed with a key. */
function wordFont(base64, key) {
  const b = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)), k = key.replace(/[^0-9A-F]/g, "").match(/../g).map((h) => parseInt(h, 16)).reverse();
  for (let i = 0; i < 32; i++) b[i] ^= k[i % 16];
  return b;
}
/** Is the first paragraph the piece's heading? A few words, no full stop, with longer text after it. */
const isHeading = (paras) => paras.length > 1 && paras[0].text.trim().split(/\s+/).length <= 9 && !/[.,;]$/.test(paras[0].text.trim()) && paras.slice(1).some((p) => p.text.length > paras[0].text.length * 2);
// The page (17 by 24 cm) in twentieths of a point, and the sizes of the letters in half points.
const SEFER = { wide: 9638, high: 13606, side: 1000, header: 760, top: 1500, gutter: 400, line: 312, lines: 35, gap: 130, text: 24, rashi: 23, opening: 29, source: 19, title: 46, titleLine: 560, name: 34, daf: 26 };
SEFER.full = SEFER.wide - 2 * SEFER.side;
SEFER.col = (SEFER.full - SEFER.gutter) / 2;
/** Measures text as it will be set: (text, {size, bold, rashi}) -> its width in twentieths of a point. */
async function seferRuler(fonts) {
  const face = async (name, data, weight) => { const f = new FontFace(name, Uint8Array.from(atob(data), (c) => c.charCodeAt(0)), { weight }); await f.load(); document.fonts.add(f); };
  if (fonts) await Promise.all([face("SeferSquare", fonts.square, "400"), face("SeferSquare", fonts.bold, "700"), face("SeferRashi", fonts.rashi, "400")]);
  const g = document.createElement("canvas").getContext("2d");
  return (t, { size, bold, rashi }) => { g.font = `${bold ? 700 : 400} 100px ${rashi ? "SeferRashi, " : ""}SeferSquare, serif`; let w = 0; for (const k of ["none", "normal"]) { g.fontKerning = k; w = Math.max(w, g.measureText(t).width); } return (w / 100) * size * 10; };
}
/**
 * A paragraph's words shared out over its lines, as evenly as can be. widths: of the words; space: between two;
 * room(k): how much of line k (from 0) is free. Returns where each line begins, or null when a word is too wide.
 * The last line only has to fit. loath(i): what it costs to begin a line with word i.
 */
function evenLines(widths, space, room, loath = () => 0) {
  const n = widths.length, best = [], sum = [0]; for (const w of widths) sum.push(sum.at(-1) + w);
  // best[k][i]: the first k lines hold the first i words; from line 3 on all lines are alike, but counting them is simpler
  best.push(new Map([[0, { cost: 0, from: -1 }]]));
  let end = null;
  for (let k = 0; k < n && best[k].size; k++) {
    const next = new Map(), R = room(k), whole = room(Infinity);
    for (const [i, { cost }] of best[k]) for (let j = i + 1; j <= n; j++) {
      const wide = sum[j] - sum[i] + space * (j - i - 1);
      if (j === n) { if (wide <= whole) { const c = cost + (n > 6 && wide < whole * 0.12 ? 0.6 : 0); if (!end || c < end.cost) end = { cost: c, k: k + 1, from: i }; } }
      if (wide > R * 0.996) break; // a little less than all of it: another program may measure slightly wider
      if (j === n) break;
      const loose = (R - wide) / Math.max(1, j - i - 1) / space, c = cost + (j - i < 2 ? 40 : 0) + loose * loose + loath(j);
      if (c < (next.get(j)?.cost ?? 1e9)) next.set(j, { cost: c, from: i });
    }
    best.push(next);
  }
  if (!end) return null;
  const starts = [end.from]; for (let k = end.k - 1, i = end.from; k > 0; k--) { i = best[k].get(i).from; starts.unshift(i); }
  return starts;
}
/** The space after each paragraph, so that the columns of every full page end at its foot. counts: lines in each;
 *  taken: how many lines the title takes from the first page's columns. last: the first paragraph that begins on the
 *  last page. */
function columnGaps(counts, { lines, line, gap }, taken = 0) {
  const out = counts.map(() => gap), more = [], from = [], room = () => lines - (more.length < 2 ? taken : 0); let used = 0, here = []; // here: the paragraphs that end in this column
  const turn = (goesOn) => { // the column is full, in the middle of a paragraph or after one
    const inner = goesOn ? here : here.slice(0, -1), over = room() * line - used + (goesOn ? 0 : gap) - 8;
    more.push(over > 0 ? inner.map((i) => [i, Math.min(Math.round(line * 0.95), gap + Math.floor(over / inner.length))]) : []); used = 0; here = [];
  };
  counts.forEach((n, i) => { for (let left = n; left > 0;) {
    let k = Math.min(left, Math.floor((room() * line - used) / line)); if (k < left && left - k < 2) k = left - 2; if (k < left && k < 2) k = 0; // no line stands alone
    if (k <= 0) { if (used) { turn(false); continue; } k = Math.min(left, room()); }
    from[i] ??= more.length; used += k * line; left -= k; if (left) turn(true); else { here.push(i); used += gap; }
  } });
  const full = more.length - (more.length % 2); for (const col of more.slice(0, full)) for (const [i, g] of col) out[i] = g; // the last page isn't full: its two columns are made even
  return { gaps: out, last: from.findIndex((c) => c >= full) };
}
/**
 * The same text as pages of a sefer, as they are printed today. On every page: the sefer's name at the top, half of it
 * on each side, the daf between them, the page's number in the corner. Where the piece begins: its title, large, over
 * both columns. Then two columns, each paragraph's first word bold with the second line set in under it, all lines
 * equally wide and the last one in the middle. The words stay as they are; what couldn't be read (***) is marked yellow. Lines are broken here and not
 * left to the program that opens the file: only so can the last line stand in the middle and the page look the same
 * everywhere. ruler: see seferRuler. fonts: {square, bold, rashi}, base64, put into the file. rashi: the text in
 * Rashi letters; the rest stays square, as in print. title: without one, the text's own heading; "": none, the text goes
 * on from an earlier piece. first: the first page's number.
 */
function seferFile(paras, fonts, ruler, { rashi = false, name = "", daf = "", title, first = 1 } = {}) {
  paras = paras.filter((p) => p.text.trim()).map((p) => ({ ...p, text: p.text.trim() }));
  name = name.trim(); daf = daf.trim();
  const own = title !== "" && isHeading(paras) ? paras[0].text : "", rest = own ? paras.slice(1) : paras, head = title?.trim() || own, KEYS = ["{6B1C2F0A-93D4-4E57-A1B8-2C7D90E4F135}", "{D27A48E1-05BC-4F96-8E3A-71F2B6C9054D}", "{3E9F6B70-C81D-4A25-9D47-E05A1B8C62F3}"];
  const S = SEFER, size = (n) => `<w:sz w:val="${n}"/><w:szCs w:val="${n}"/>`, letters = (f, cs = f) => `<w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:eastAsia="${f}" w:cs="${cs}"/>`, STAR = /([*\uff0a\u2605\u2606\u2731]+)/;
  const letterCount = (d) => paras.reduce((a, p) => a + (p.dir === d ? p.text.length : 0), 0), MAIN = letterCount("L") > letterCount("R") ? "L" : "R"; // the way the columns and the top run
  const LOOKS = { "": { size: rashi ? S.rashi : S.text, rashi }, Opening: { size: S.opening, bold: true }, Source: { size: S.source, rashi }, Title: { size: S.title, bold: true } };
  const wide = (t, look = "") => t.split(STAR).filter(Boolean).reduce((a, x) => a + ruler(x, LOOKS[isStarred(x) ? "" : look]), 0), space = ruler("\u05d0 \u05d0", LOOKS[""]) - ruler("\u05d0\u05d0", LOOKS[""]);
  const gapRun = (dir) => `<w:r><w:rPr>${dir === "R" ? "<w:rtl/>" : ""}</w:rPr><w:t xml:space="preserve"> </w:t></w:r>`, TAB = "<w:r><w:tab/></w:r>", BREAK = "<w:r><w:br/></w:r>";
  /** Text with its unread places marked. style: a character style, or "". */
  const runs = (text, dir, style = "") => text.split(STAR).filter(Boolean).map((t) => (STAR.test(t) ? `<w:r><w:rPr><w:highlight w:val="yellow"/>${dir === "R" ? "<w:rtl/>" : ""}</w:rPr><w:t>${t}</w:t></w:r>` : (/^\s/.test(t) ? gapRun(dir) : "") + wordRuns(t.trim(), dir, () => style && `<w:rStyle w:val="${style}"/>`) + (/\S\s+$/.test(t) ? gapRun(dir) : ""))).join("");
  const para = (style, dir, inner, more = "", last = "") => `<w:p><w:pPr><w:pStyle w:val="${style}"/>${dir === "R" ? more : more.includes("<w:spacing") ? more.replace("<w:spacing", '<w:bidi w:val="0"/>$&') : more + '<w:bidi w:val="0"/>'}${last}</w:pPr>${inner}</w:p>`;
  const page = `<w:pgSz w:w="${S.wide}" w:h="${S.high}"/><w:pgMar w:top="${S.top}" w:right="${S.side}" w:bottom="${S.high - S.top - S.lines * S.line - 12}" w:left="${S.side}" w:header="${S.header}" w:footer="600" w:gutter="0"/>`;
  const section = (cols, start) => `<w:sectPr><w:headerReference w:type="default" r:id="rId4"/><w:type w:val="${start ? "nextPage" : "continuous"}"/>${page}<w:pgNumType w:fmt="${MAIN === "R" ? "hebrew1" : "decimal"}"${start ? ` w:start="${start}"` : ""}/><w:cols${cols === 2 ? ' w:num="2"' : ""} w:space="${S.gutter}"/>${MAIN === "R" ? "<w:bidi/>" : ""}</w:sectPr>`;
  /** One paragraph's lines: {words: [[text, look]], starts, set: how far line 2 is set in}. */
  const lay = ({ text, dir }) => {
    const all = text.split(/\s+/), cut = isBullet(all[0]) && all.length > 1 ? 2 : 1, open = all.slice(0, cut).join(" "), tail = all.slice(cut); let inside = false;
    const words = tail.map((t, i) => { // a source in round brackets is set small
      if (t.startsWith("(")) { const k = tail.slice(i).findIndex((x) => /\)[.,:;]*$/.test(x)); inside = k >= 0 && tail.slice(i, i + k + 1).join(" ").length <= 40; }
      const look = inside ? "Source" : ""; if (/\)[.,:;]*$/.test(t)) inside = false; return [t, look]; });
    const bold = open.split(STAR)[0], starred = bold !== open, first = wide(open, "Opening"), set = Math.round((starred ? wide(bold, "Opening") : first) + space * 1.35), // after a word that couldn't be read whole, line 1 just goes on
       tucked = set < S.col * 0.5, widths = words.map(([t, look]) => wide(t, look));
    const starts = words.length ? evenLines(widths, space, (k) => (k === 0 ? S.col - (starred ? first + space : set) : k === 1 && tucked ? S.col - set : S.col), (i) => (/^[-\u2013\u2014]$/.test(words[i][0]) ? 1.5 : 0)) : [0];
    return { open, words, widths, starts, set, tucked, first, starred, dir };
  };
  const laid = rest.map(lay), HEAD = head ? evenLines(head.split(/\s+/).map((t) => wide(t, "Title")), space * 2, () => S.full * 0.92) || [0] : [], way = mainWay(head || "");
  const taken = head ? Math.ceil((S.line * 3.2 + HEAD.length * S.titleLine) / S.line) : 0, { gaps, last: lastPage } = columnGaps(laid.map((l) => (l.starts ? l.starts.length : 4)), S, taken); // the title and the clear space around it: whole lines
  const text = (l, a, b) => { const parts = []; for (const [t, look] of l.words.slice(a, b)) { if (parts.at(-1)?.look === look) parts.at(-1).t.push(t); else parts.push({ look, t: [t] }); } return parts.map((p) => runs(p.t.join(" "), l.dir, p.look)).join(gapRun(l.dir)); };
  const body = laid.map((l, i) => {
    // On the last page a paragraph may be parted at any line, or the two columns can't be made even.
    const parted = lastPage >= 0 && i >= lastPage ? '<w:widowControl w:val="0"/>' : "", after = `<w:spacing w:after="${i === laid.length - 1 ? 0 : gaps[i]}"/>`, end = i === laid.length - 1 ? section(2, head ? 0 : first) : "", n = l.starts?.length;
    if (!n) return para("Body", l.dir, runs(l.open, l.dir, "Opening") + gapRun(l.dir) + text(l, 0), parted + after, end); // a word wider than a column: left to flow
    if (!l.words.length) return para("Body", l.dir, runs(l.open, l.dir, "Opening"), parted + after, end);
    // The last line begins where it has to for standing in the middle; stops too near each other are made one.
    const last = l.widths.slice(l.starts.at(-1)).reduce((a, w) => a + w + space, -space); let mid = Math.round((S.col - last) / 2); if (n < 2 || mid < 40) mid = 0; else if (mid > (l.starred ? l.set : l.first) - 60 && mid < l.set + 60) mid = l.set;
    const stops = [...new Set([l.set, mid])].filter(Boolean).sort((a, b) => a - b), to = (at, from = 0) => TAB.repeat(stops.filter((x) => x > from && x <= at).length);
    const inner = l.starts.map((a, k) => (k ? BREAK : runs(l.open, l.dir, "Opening") + (l.starred ? gapRun(l.dir) : to(l.set, l.first))) + (k && k === n - 1 ? to(mid) : k === 1 && l.tucked ? to(l.set) : "") + text(l, a, l.starts[k + 1])).join("");
    return para("Body", l.dir, inner, `${parted}<w:tabs>${stops.map((x) => `<w:tab w:val="left" w:pos="${x}"/>`).join("")}</w:tabs>${after}`, end);
  }).join("");
  const clear = (n, last = "") => para("Gap", "R", '<w:r><w:t xml:space="preserve">\u00a0</w:t></w:r>', `<w:spacing w:line="${n}" w:lineRule="exact"/>`, last);
  const opening = head ? clear(S.line) + para("Title", way, HEAD.map((a, k) => (k ? BREAK : "") + runs(head.split(/\s+/).slice(a, HEAD[k + 1]).join(" "), way)).join("")) + clear(taken * S.line - S.line - HEAD.length * S.titleLine, section(1, first)) : "";
  // The top of every page. A long name is set smaller, so that it stays clear of the daf.
  const half = name.split(/\s+/), cut = Math.ceil(half.length / 2), sides = [half.slice(0, cut).join(" "), half.slice(cut).join(" ")], AT = 0.234, plain = daf ? ruler(daf, { size: S.daf }) : 0, small = Math.floor(S.daf * Math.min(1, (0.36 * S.full) / Math.max(1, plain))), room = 2 * S.full * Math.min(AT, 0.5 - AT - 0.02 - (plain * small) / S.daf / S.full / 2);
  const big = Math.floor(S.name * Math.min(1, room / Math.max(1, ...sides.map((t) => (t ? ruler(t, { size: S.name, bold: true }) : 0))))), said = (t, look) => (t ? wordRuns(t, MAIN, () => look) : "");
  const PAGE = ['<w:fldChar w:fldCharType="begin"/>', '<w:instrText xml:space="preserve"> PAGE </w:instrText>', '<w:fldChar w:fldCharType="separate"/>', `<w:t>${MAIN === "R" ? "\u05d0" : "1"}</w:t>`, '<w:fldChar w:fldCharType="end"/>'].map((x) => `<w:r><w:rPr>${size(S.daf)}${MAIN === "R" ? "<w:rtl/>" : ""}</w:rPr>${x}</w:r>`).join("");
  const header = para("Header", MAIN, TAB + said(sides[0], `<w:b/><w:bCs/>${size(big)}`) + TAB + said(daf, size(small)) + TAB + said(sides[1], `<w:b/><w:bCs/>${size(big)}`) + TAB + PAGE);
  const style = (id, name, ppr, rpr, more = ' w:customStyle="1"') => `<w:style w:type="paragraph" w:styleId="${id}"${more}><w:name w:val="${name}"/>${id === "Normal" ? "" : '<w:basedOn w:val="Normal"/>'}<w:qFormat/><w:pPr>${ppr}</w:pPr><w:rPr>${rpr}</w:rPr></w:style>`;
  const kind = (id, name, rpr) => `<w:style w:type="character" w:customStyle="1" w:styleId="${id}"><w:name w:val="${name}"/><w:qFormat/><w:rPr>${rpr}</w:rPr></w:style>`, exact = `w:line="${S.line}" w:lineRule="exact"`;
  const styles = `${XML}<w:styles ${WORDML}><w:docDefaults><w:rPrDefault><w:rPr>${letters(SQUARE)}${size(S.text)}<w:lang w:val="en-US" w:bidi="he-IL"/></w:rPr></w:rPrDefault><w:pPrDefault/></w:docDefaults>`
    + style("Normal", "Normal", "<w:bidi/>", "", ' w:default="1"')
    + style("Body", "Sefer text", `<w:widowControl/><w:spacing w:after="${S.gap}" ${exact}/><w:jc w:val="both"/>`, rashi ? letters(SQUARE, RASHI) + size(S.rashi) : "")
    + style("Title", "Title", `<w:keepNext/><w:spacing w:line="${S.titleLine}" w:lineRule="exact"/><w:jc w:val="center"/>`, `<w:b/><w:bCs/>${size(S.title)}`, "")
    + style("Header", "header", `<w:tabs>${[["center", 0.234], ["center", 0.5], ["center", 0.766], ["right", 1]].map(([k, x]) => `<w:tab w:val="${k}" w:pos="${Math.round(S.full * x)}"/>`).join("")}</w:tabs><w:spacing w:line="420" w:lineRule="exact"/>`, "", "")
    + style("Gap", "Sefer end", '<w:spacing w:line="20" w:lineRule="exact"/>', size(2))
    + kind("Opening", "Sefer opening word", `${letters(SQUARE)}<w:b/><w:bCs/>${size(S.opening)}`) + kind("Source", "Sefer source", size(S.source)) + "</w:styles>";
  const part = (tag, inner) => `${XML}<w:${tag} ${WORDML}>${inner}</w:${tag}>`;
  const given = fonts ? [[SQUARE, "Regular", fonts.square], [SQUARE, "Bold", fonts.bold], ...(rashi ? [[RASHI, "Regular", fonts.rashi]] : [])] : [];
  const fontEntry = (name, alt) => `<w:font w:name="${name}"><w:altName w:val="${alt}"/><w:charset w:val="B1"/><w:family w:val="roman"/><w:pitch w:val="variable"/>${given.map(([n, kind], i) => (n === name ? `<w:embed${kind} r:id="rId${i + 1}" w:fontKey="${KEYS[i]}"/>` : "")).join("")}</w:font>`;
  const files = [
    ["[Content_Types].xml", `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="odttf" ContentType="application/vnd.openxmlformats-officedocument.obfuscatedFont"/>${[["document", "document.main"], ["styles", "styles"], ["settings", "settings"], ["fontTable", "fontTable"], ["header1", "header"]].map(([f, t]) => `<Override PartName="/word/${f}.xml" ContentType="${PART}${t}+xml"/>`).join("")}</Types>`],
    ROOT_RELS,
    ["word/_rels/document.xml.rels", `${XML}<Relationships ${RELS}>${[["styles"], ["settings"], ["fontTable"], ["header", 1]].map(([t, n = ""], i) => `<Relationship Id="rId${i + 1}" Type="${OFFICE}/${t}" Target="${t}${n}.xml"/>`).join("")}</Relationships>`],
    ["word/document.xml", `${XML}<w:document ${WORDML} xmlns:r="${OFFICE}"><w:body>${opening}${body}${para("Gap", "R", "")}${section(1)}</w:body></w:document>`],
    ["word/styles.xml", styles],
    ["word/settings.xml", part("settings", `${fonts ? "<w:embedTrueTypeFonts/>" : ""}<w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat>`)],
    ["word/header1.xml", part("hdr", header)],
    ["word/fontTable.xml", `${XML}<w:fonts ${WORDML} xmlns:r="${OFFICE}">${fontEntry(SQUARE, "FrankRuehl")}${rashi ? fontEntry(RASHI, "Guttman Rashi") : ""}</w:fonts>`],
  ];
  if (given.length) files.push(["word/_rels/fontTable.xml.rels", `${XML}<Relationships ${RELS}>${given.map((g, i) => `<Relationship Id="rId${i + 1}" Type="${OFFICE}/font" Target="fonts/font${i + 1}.odttf"/>`).join("")}</Relationships>`], ...given.map(([, , data], i) => [`word/fonts/font${i + 1}.odttf`, wordFont(data, KEYS[i])]));
  return zip(files);
}
