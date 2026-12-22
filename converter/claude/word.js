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
/**
 * The same text as pages of a sefer: a sefer's page with a line around it, the heading in a frame, two columns
 * with a line between them, each paragraph's first word large in a box, the heading again at the top of every
 * later page, the pages counted א ב ג. The words stay as they are; what couldn't be read (***) is marked yellow.
 * fonts: {square, bold, rashi}, base64, put into the file. rashi: the text in Rashi letters; the heading and the
 * first words stay square, as in print.
 */
function seferFile(paras, fonts, { rashi = false } = {}) {
  paras = paras.filter((p) => p.text.trim()).map((p) => ({ ...p, text: p.text.trim() }));
  const head = isHeading(paras) ? paras[0] : null, rest = head ? paras.slice(1) : paras, KEYS = ["{6B1C2F0A-93D4-4E57-A1B8-2C7D90E4F135}", "{D27A48E1-05BC-4F96-8E3A-71F2B6C9054D}", "{3E9F6B70-C81D-4A25-9D47-E05A1B8C62F3}"];
  const size = (n) => `<w:sz w:val="${n}"/><w:szCs w:val="${n}"/>`, letters = (f, cs = f) => `<w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:eastAsia="${f}" w:cs="${cs}"/>`, LINE = 320; // twentieths of a point
  const space = (dir) => `<w:r><w:rPr>${dir === "R" ? "<w:rtl/>" : ""}</w:rPr><w:t xml:space="preserve"> </w:t></w:r>`;
  /** Text with its unread places marked. style: a character style, or "". */
  const runs = (text, dir, style = "") => text.split(/([*\uff0a\u2605\u2606\u2731]+)/).filter(Boolean).map((t) => (/^[*\uff0a\u2605\u2606\u2731]+$/.test(t) ? `<w:r><w:rPr><w:highlight w:val="yellow"/>${dir === "R" ? "<w:rtl/>" : ""}</w:rPr><w:t>${t}</w:t></w:r>` : (/^\s/.test(t) ? space(dir) : "") + wordRuns(t.trim(), dir, () => style && `<w:rStyle w:val="${style}"/>`) + (/\S\s+$/.test(t) ? space(dir) : ""))).join("");
  const para = (style, dir, inner, more = "") => `<w:p><w:pPr><w:pStyle w:val="${style}"/>${more.startsWith("<w:framePr") ? more : ""}${dir === "R" ? "" : '<w:bidi w:val="0"/>'}${more.startsWith("<w:framePr") ? "" : more}</w:pPr>${inner}</w:p>`;
  const page = '<w:pgSz w:w="9638" w:h="13606"/><w:pgMar w:top="1340" w:right="1000" w:bottom="1240" w:left="1000" w:header="720" w:footer="680" w:gutter="0"/>'
    + `<w:pgBorders w:offsetFrom="page">${["top", "left", "bottom", "right"].map((s) => `<w:${s} w:val="double" w:sz="6" w:space="24" w:color="auto"/>`).join("")}</w:pgBorders><w:pgNumType w:fmt="hebrew1"/>`;
  const section = (cols, { first = false, start = "continuous" } = {}) => `<w:sectPr>${head ? '<w:headerReference w:type="default" r:id="rId4"/>' : ""}<w:headerReference w:type="first" r:id="rId6"/><w:footerReference w:type="default" r:id="rId5"/><w:footerReference w:type="first" r:id="rId5"/><w:type w:val="${start}"/>${page}${cols === 2 ? '<w:cols w:num="2" w:sep="1" w:space="420"/>' : '<w:cols w:space="420"/>'}${first ? "<w:titlePg/>" : ""}<w:bidi/></w:sectPr>`;
  const top = (head ? para("Title", head.dir, runs(head.text, head.dir)) : "") + para("Gap", "R", "", section(1, { first: true, start: "nextPage" }));
  const body = rest.map(({ text, dir }, i) => {
    const at = text.search(/\s/), first = at < 0 ? text : text.slice(0, at), after = at < 0 ? "" : text.slice(at), end = i === rest.length - 1 ? section(2) : "";
    if (isStarred(first) || onlyMarks(first)) return para("Body", dir, runs(text, dir), end);
    // A box takes two lines: for less text than that, a large first word in the line does it.
    if (after.length < 50 || first.length > 9) return para("Body", dir, runs(first, dir, "Opening") + runs(after, dir), end);
    return para("Window", dir, wordRuns(first, dir, () => '<w:bdr w:val="single" w:sz="6" w:space="0" w:color="auto"/>'), '<w:framePr w:dropCap="drop" w:lines="2" w:hSpace="110" w:wrap="around" w:vAnchor="text" w:hAnchor="text"/>') + para("Body", dir, runs(after.trim(), dir), end);
  }).join("");
  const style = (id, name, ppr, rpr, more = ' w:customStyle="1"') => `<w:style w:type="paragraph" w:styleId="${id}"${more}><w:name w:val="${name}"/>${id === "Normal" ? "" : '<w:basedOn w:val="Normal"/>'}<w:qFormat/><w:pPr>${ppr}</w:pPr><w:rPr>${rpr}</w:rPr></w:style>`;
  const frame = (val, sz, sp) => `<w:pBdr>${["top", "left", "bottom", "right"].map((s) => `<w:${s} w:val="${val}" w:sz="${sz}" w:space="${sp}" w:color="auto"/>`).join("")}</w:pBdr>`;
  const styles = `${XML}<w:styles ${WORDML}><w:docDefaults><w:rPrDefault><w:rPr>${letters(SQUARE)}${size(24)}<w:lang w:val="en-US" w:bidi="he-IL"/></w:rPr></w:rPrDefault><w:pPrDefault/></w:docDefaults>`
    + style("Normal", "Normal", "<w:bidi/>", "", ' w:default="1"')
    + style("Body", "Sefer text", `<w:widowControl/><w:spacing w:after="${LINE / 2}" w:line="${LINE}" w:lineRule="exact"/><w:jc w:val="both"/>`, rashi ? letters(SQUARE, RASHI) + size(23) : "")
    + style("Window", "Sefer first word", `<w:keepNext/><w:spacing w:line="${LINE * 2 - 60}" w:lineRule="exact"/><w:textAlignment w:val="baseline"/>`, `<w:b/><w:bCs/>${size(40)}`)
    + style("Title", "Title", `<w:keepNext/>${frame("double", 6, 7)}<w:spacing w:before="120" w:after="260"/><w:ind w:left="900" w:right="900"/><w:jc w:val="center"/>`, `<w:b/><w:bCs/>${size(42)}`, "")
    + style("Gap", "Sefer gap", '<w:spacing w:line="120" w:lineRule="exact"/>', size(8))
    + style("Header", "header", `<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="3" w:color="auto"/></w:pBdr><w:jc w:val="center"/>`, `<w:b/><w:bCs/>${size(21)}`, "")
    + style("Footer", "footer", '<w:jc w:val="center"/>', size(21), "")
    + `<w:style w:type="character" w:customStyle="1" w:styleId="Opening"><w:name w:val="Sefer opening word"/><w:qFormat/><w:rPr>${letters(SQUARE)}<w:b/><w:bCs/>${size(30)}</w:rPr></w:style></w:styles>`;
  const part = (tag, inner) => `${XML}<w:${tag} ${WORDML}>${inner}</w:${tag}>`;
  const given = fonts ? [[SQUARE, "Regular", fonts.square], [SQUARE, "Bold", fonts.bold], ...(rashi ? [[RASHI, "Regular", fonts.rashi]] : [])] : [];
  const fontEntry = (name, alt) => `<w:font w:name="${name}"><w:altName w:val="${alt}"/><w:charset w:val="B1"/><w:family w:val="roman"/><w:pitch w:val="variable"/>${given.map(([n, kind], i) => (n === name ? `<w:embed${kind} r:id="rId${i + 1}" w:fontKey="${KEYS[i]}"/>` : "")).join("")}</w:font>`;
  const files = [
    ["[Content_Types].xml", `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="odttf" ContentType="application/vnd.openxmlformats-officedocument.obfuscatedFont"/>${[["document", "document.main"], ["styles", "styles"], ["settings", "settings"], ["fontTable", "fontTable"], ["header1", "header"], ["header2", "header"], ["footer1", "footer"]].map(([f, t]) => `<Override PartName="/word/${f}.xml" ContentType="${PART}${t}+xml"/>`).join("")}</Types>`],
    ROOT_RELS,
    ["word/_rels/document.xml.rels", `${XML}<Relationships ${RELS}>${[["styles"], ["settings"], ["fontTable"], ["header", 1], ["footer", 1], ["header", 2]].map(([t, n = ""], i) => `<Relationship Id="rId${i + 1}" Type="${OFFICE}/${t}" Target="${t}${n}.xml"/>`).join("")}</Relationships>`],
    ["word/document.xml", `${XML}<w:document ${WORDML} xmlns:r="${OFFICE}"><w:body>${top}${body}${para("Gap", "R", "")}${section(1)}</w:body></w:document>`],
    ["word/styles.xml", styles],
    ["word/settings.xml", part("settings", `${fonts ? "<w:embedTrueTypeFonts/>" : ""}<w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat>`)],
    ["word/fontTable.xml", `${XML}<w:fonts ${WORDML} xmlns:r="${OFFICE}">${fontEntry(SQUARE, "FrankRuehl")}${rashi ? fontEntry(RASHI, "Guttman Rashi") : ""}</w:fonts>`],
    ["word/header1.xml", part("hdr", para("Header", head?.dir || "R", head ? wordRuns(head.text, head.dir, () => "") : ""))],
    ["word/header2.xml", part("hdr", "<w:p/>")], // the first page: its heading is on the page itself
    ["word/footer1.xml", part("ftr", para("Footer", "R", ['<w:fldChar w:fldCharType="begin"/>', '<w:instrText xml:space="preserve"> PAGE </w:instrText>', '<w:fldChar w:fldCharType="separate"/>', "<w:t>א</w:t>", '<w:fldChar w:fldCharType="end"/>'].map((x) => `<w:r><w:rPr><w:rtl/></w:rPr>${x}</w:r>`).join("")))],
  ];
  if (given.length) files.push(["word/_rels/fontTable.xml.rels", `${XML}<Relationships ${RELS}>${given.map((g, i) => `<Relationship Id="rId${i + 1}" Type="${OFFICE}/font" Target="fonts/font${i + 1}.odttf"/>`).join("")}</Relationships>`], ...given.map(([, , data], i) => [`word/fonts/font${i + 1}.odttf`, wordFont(data, KEYS[i])]));
  return zip(files);
}
