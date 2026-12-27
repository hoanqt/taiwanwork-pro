/** Tạo tệp Word, PDF, ảnh giả ngay trong bộ nhớ để thử phần nạp đơn. Không kèm tệp mẫu nào trong kho. */
const crcOf = b => { let c = ~0; for (const x of b) { c ^= x; for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
/** Tệp zip không nén, đủ cho Word. */
function zip(files) {
  const body = [], dir = []; let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const n = Buffer.from(name), d = Buffer.from(text), h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt32LE(crcOf(d), 14); h.writeUInt32LE(d.length, 18); h.writeUInt32LE(d.length, 22); h.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); h.copy(c, 16, 14, 28); c.writeUInt32LE(at, 42); body.push(h, n, d); dir.push(c, n); at += 30 + n.length + d.length;
  }
  const cd = Buffer.concat(dir), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(dir.length / 2, 8); end.writeUInt16LE(dir.length / 2, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(at, 16); return Buffer.concat([...body, cd, end]);
}
const esc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;"), P = s => `<w:p><w:r><w:t xml:space="preserve">${esc(s)}</w:t></w:r></w:p>`;
/** Mỗi dòng là một đoạn; dòng có tab thành một hàng của bảng. Ô ghi "^" là ô gộp với ô ngay trên. */
function docx(text) {
  const rows = l => `<w:tbl>${l.map((r, i) => `<w:tr>${r.split("\t").map((c, k) => { const under = (l[i + 1] || "").split("\t")[k] === "^"; return `<w:tc>${c === "^" ? "<w:tcPr><w:vMerge/></w:tcPr>" : under ? '<w:tcPr><w:vMerge w:val="restart"/></w:tcPr>' : ""}${(c === "^" ? "" : c).split("\n").map(P).join("")}</w:tc>`; }).join("")}</w:tr>`).join("")}</w:tbl>`, out = []; let t = [];
  for (const l of text.split("\n")) { if (l.includes("\t")) { t.push(l); continue; } if (t.length) out.push(rows(t.splice(0))); out.push(P(l)); } if (t.length) out.push(rows(t));
  return zip({ "[Content_Types].xml": '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    "_rels/.rels": '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    "word/document.xml": `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${out.join("")}</w:body></w:document>` });
}
/** PDF có bảng kẻ khung: mỗi hàng là [tên mục, nội dung], nội dung có \n thì xuống dòng trong cùng một ô. */
function pdfBang(rows, x = [50, 180, 540]) {
  let y = 780; const at = (l, X, Y) => `BT /F1 11 Tf ${X} ${Y} Td (${l.replace(/[()\\]/g, "\\$&")}) Tj ET`, out = [];
  const line = () => out.push(`${x[0]} ${y} m ${x[2]} ${y} l S`); line();
  for (const r of rows) { const h = 8 + 15 * Math.max(...r.map(c => c.split("\n").length)); r.forEach((c, k) => c.split("\n").forEach((l, i) => out.push(at(l, x[k] + 5, y - 14 - i * 15)))); for (const X of x) out.push(`${X} ${y} m ${X} ${y - h} l S`); y -= h; line(); }
  return pdf(null, 12, out.join("\n"));
}
/** PDF một trang, chữ không dấu vì phông chuẩn của PDF không có chữ Việt. */
function pdf(lines, size = 12, draw = "") {
  const s = draw || `BT /F1 ${size} Tf ${size * 1.6} TL 50 780 Td ${lines.map(l => `(${l.replace(/[()\\]/g, "\\$&")}) Tj T*`).join(" ")} ET`, obj = ["<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[3 0 R]/Count 1>>", "<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>", `<</Length ${s.length}>>\nstream\n${s}\nendstream`, "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"];
  let out = "%PDF-1.4\n"; const at = obj.map((o, i) => { const p = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return p; }), x = out.length;
  return Buffer.from(`${out}xref\n0 ${obj.length + 1}\n0000000000 65535 f \n${at.map(p => `${String(p).padStart(10, "0")} 00000 n \n`).join("")}trailer<</Size ${obj.length + 1}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`, "latin1");
}
/** Ảnh giả: phần đầu là PNG thật cỡ 16x16, phần sau là chữ mà bộ đọc ảnh giả sẽ trả ra. */
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000100000001008000000003a98a0bd0000000f4944415478da636840030c235b0000050c8001e333598a0000000049454e44ae426082", "hex"), anh = text => Buffer.concat([PNG, Buffer.from(text)]);
const ocr = async buf => ({ text: buf.subarray(PNG.length).toString(), confidence: 80 });

module.exports = { docx, pdf, pdfBang, anh, ocr, PNG };
