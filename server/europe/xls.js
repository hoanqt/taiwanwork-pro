/**
 * Đọc tệp Excel đời cũ .xls (Excel 97 đến 2003). Tự viết để không phải thêm thư viện: chỉ lấy chữ, số, ngày trong các ô, không chạy công thức hay macro.
 * sheetsOf(buf) trả về [{ name, rows: [[ô]] }], ô là chữ, số, true/false, Date hoặc null, cùng dạng với phần đọc .xlsx.
 * Tệp hỏng hay tệp lạ thì báo lỗi chứ không đọc tới vô tận: mọi vòng lặp đều có giới hạn.
 */
const MAX_ROW = 5000, MAX_COL = 100, MAX_CELLS = 200e3, FREE = 0xfffffffa;
const fail = (m, code) => { throw Object.assign(new Error(m), { code }); };

/** Tệp .xls là một "ổ đĩa" nhỏ chia thành các khúc. Lấy ra tệp con tên Workbook. */
function streamOf(buf) {
  if (buf.length < 1536 || buf.readUInt32BE(0) !== 0xd0cf11e0) fail("không phải tệp .xls");
  const big = buf.readUInt16LE(30), small = buf.readUInt16LE(32); if (big < 7 || big > 12 || small < 4 || small > big) fail("tệp hỏng");
  const size = 1 << big, tiny = 1 << small, most = Math.ceil(buf.length / size) + 1, sector = id => { const at = (id + 1) * size; if (id >= FREE || at >= buf.length) fail("tệp hỏng"); return buf.subarray(at, at + size); };
  const ids = []; for (let i = 0; i < 109; i++) { const id = buf.readUInt32LE(76 + i * 4); if (id < FREE) ids.push(id); }
  for (let id = buf.readUInt32LE(68), n = 0; id < FREE; n++) { if (n > most) fail("tệp hỏng"); const s = sector(id); for (let i = 0; i + 8 <= s.length; i += 4) { const x = s.readUInt32LE(i); if (x < FREE) ids.push(x); } id = s.length >= size ? s.readUInt32LE(size - 4) : FREE; }
  const table = list => { const s = Buffer.concat(list), out = new Uint32Array(s.length >> 2); for (let i = 0; i < out.length; i++) out[i] = s.readUInt32LE(i * 4); return out; }, fat = table(ids.slice(0, most).map(sector));
  const chain = (start, next, get, max) => { const out = []; for (let id = start; id < FREE; id = next[id] ?? FREE) { if (out.length > max) fail("tệp hỏng"); out.push(get(id)); } return out; }, whole = start => chain(start, fat, sector, most);
  const list = Buffer.concat(whole(buf.readUInt32LE(48))), files = []; for (let i = 0; i + 128 <= list.length; i += 128) { const e = list.subarray(i, i + 128), n = Math.min(64, e.readUInt16LE(64)); if (e[66]) files.push({ type: e[66], name: e.subarray(0, Math.max(0, n - 2)).toString("utf16le"), start: e.readUInt32LE(116), size: e.readUInt32LE(120) }); }
  const at = files.find(f => f.type === 2 && f.name === "Workbook"); if (!at) { if (files.some(f => f.type === 2 && f.name === "Book")) fail("Excel 5.0", "OLD_XLS"); if (files.some(f => /encrypt/i.test(f.name))) fail("encrypted"); fail("không có bảng tính"); }
  if (at.size >= buf.readUInt32LE(56)) return Buffer.concat(whole(at.start)).subarray(0, at.size);
  const root = files.find(f => f.type === 5), mini = root ? Buffer.concat(whole(root.start)) : fail("tệp hỏng"), next = table(whole(buf.readUInt32LE(60))); return Buffer.concat(chain(at.start, next, id => mini.subarray(id * tiny, (id + 1) * tiny), Math.ceil(mini.length / tiny) + 1)).subarray(0, at.size);
}

/** Các bản ghi từ vị trí from tới hết phần đó. Bản ghi dài bị cắt thành nhiều khúc thì để nguyên trong parts. */
function* recordsOf(s, from = 0) {
  let cur = null;
  for (let i = from; i + 4 <= s.length;) { const type = s.readUInt16LE(i), n = s.readUInt16LE(i + 2), data = s.subarray(i + 4, i + 4 + n); i += 4 + n; if (type === 0x3c && cur) { cur.parts.push(data); continue; } if (cur) yield cur; if (type === 0x0a) return; cur = { type, data, parts: [data] }; }
  if (cur) yield cur;
}
/** Chữ: độ dài, cờ, rồi các chữ cái một byte hoặc hai byte. */
const textAt = (d, at, wide = 2) => { const n = wide === 2 ? d.readUInt16LE(at) : d[at], two = d[at + wide] & 1, from = at + wide + 1; return d.subarray(from, from + n * (two ? 2 : 1)).toString(two ? "utf16le" : "latin1"); };
/** Kho chữ dùng chung của cả tệp. Một chữ có thể nằm vắt qua hai khúc, khúc sau mở đầu bằng một cờ mới. */
function sharedText(parts) {
  let p = 0, i = 8; const out = [], total = parts[0].readUInt32LE(4), left = () => parts[p].length - i, turn = () => { p++; i = 0; return p < parts.length; };
  const skip = n => { while (n > 0) { if (left() <= 0 && !turn()) return; const k = Math.min(n, left()); i += k; n -= k; } }, num = k => { if (left() < k && !turn()) return -1; const v = k === 4 ? parts[p].readUInt32LE(i) : k === 2 ? parts[p].readUInt16LE(i) : parts[p][i]; i += k; return v; };
  while (out.length < total && p < parts.length) {
    if (left() < 3 && !turn()) break; const n = num(2), flag = num(1); if (n < 0 || flag < 0) break; const runs = flag & 8 ? num(2) : 0, ext = flag & 4 ? num(4) : 0; let two = flag & 1, need = n, s = "";
    while (need > 0) { if (left() <= 0) { if (!turn()) break; two = parts[p][i++] & 1; } const k = Math.min(need, Math.floor(left() / (two ? 2 : 1))); if (k <= 0) { i = parts[p].length; continue; } s += parts[p].subarray(i, i + k * (two ? 2 : 1)).toString(two ? "utf16le" : "latin1"); i += k * (two ? 2 : 1); need -= k; }
    skip(runs * 4 + ext); out.push(s);
  }
  return out;
}

const rk = v => { const n = v & 2 ? v >> 2 : (() => { const b = Buffer.alloc(8); b.writeUInt32LE((v & 0xfffffffc) >>> 0, 4); return b.readDoubleLE(0); })(); return v & 1 ? n / 100 : n; };
const isDate = (id, form) => (id >= 14 && id <= 22) || (id >= 27 && id <= 36) || (id >= 45 && id <= 47) || (id >= 50 && id <= 58) || (form !== undefined && /[dyhs]/i.test(form.split(";")[0].replace(/"[^"]*"|\\.|\[[^\]]*\]|_./g, "")));
const two = n => String(n).padStart(2, "0");

function sheetsOf(buf) {
  const s = streamOf(buf), sheets = [], forms = new Map(), styles = []; let words = [], from1904 = false, first = true;
  for (const r of recordsOf(s)) {
    const d = r.data;
    if (first) { first = false; if (r.type !== 0x809 || d.length < 4) fail("tệp hỏng"); if (d.readUInt16LE(0) !== 0x600) fail("Excel 5.0", "OLD_XLS"); }
    if (r.type === 0x2f) fail("encrypted"); else if (r.type === 0x22) from1904 = d.readUInt16LE(0) === 1; else if (r.type === 0x85 && d[5] === 0) sheets.push({ at: d.readUInt32LE(0), seen: (d[4] & 3) === 0, name: textAt(d, 6, 1) });
    else if (r.type === 0x41e) forms.set(d.readUInt16LE(0), textAt(d, 2)); else if (r.type === 0xe0) styles.push(d.readUInt16LE(2)); else if (r.type === 0xfc) words = sharedText(r.parts);
  }
  const number = (v, xf) => {
    const id = styles[xf]; if (!Number.isFinite(v)) return null; if (id === undefined || !isDate(id, forms.get(id)) || v < 0 || v > 2958465) return Number(v.toPrecision(15));
    const min = Math.round((v % 1) * 1440); if (v < 1) return `${two(Math.floor(min / 60))}:${two(min % 60)}`; return new Date(Date.UTC(from1904 ? 1904 : 1899, from1904 ? 0 : 11, from1904 ? 1 : 30) + Math.floor(v) * 864e5);
  };
  const shown = sheets.some(x => x.seen) ? sheets.filter(x => x.seen) : sheets; let left = MAX_CELLS; // trang tính đang ẩn thì người gửi không thấy, nên không đọc
  return shown.map(({ at, name }) => {
    const rows = [], merged = []; let wait = null, kind = null;
    const put = (r, c, v) => { if (v === null || v === "" || r >= MAX_ROW || c >= MAX_COL || left-- <= 0) return; (rows[r] = rows[r] || [])[c] = v; };
    for (const { type, data: d } of at < s.length ? recordsOf(s, at) : []) {
      if (type === 0x809) { if (kind === null) kind = d.readUInt16LE(2); continue; } if (kind !== 0x10) break;
      if (type === 0x207) { if (wait) put(...wait, textAt(d, 0)); wait = null; continue; }
      if (type === 0xe5) { for (let i = 0, n = d.readUInt16LE(0); i < n && 2 + i * 8 + 8 <= d.length; i++) merged.push([0, 2, 4, 6].map(k => d.readUInt16LE(2 + i * 8 + k))); continue; }
      if (![0xfd, 0x204, 0xd6, 0x203, 0x27e, 0xbd, 0x06, 0x205].includes(type) || d.length < 6) continue; const r = d.readUInt16LE(0), c = d.readUInt16LE(2), xf = d.readUInt16LE(4);
      if (type === 0xfd) put(r, c, words[d.readUInt32LE(6)] ?? null); else if (type === 0x204 || type === 0xd6) put(r, c, textAt(d, 6)); else if (type === 0x203) put(r, c, number(d.readDoubleLE(6), xf)); else if (type === 0x27e) put(r, c, number(rk(d.readInt32LE(6)), xf));
      else if (type === 0xbd) for (let i = 4, k = c; i + 8 <= d.length; i += 6, k++) put(r, k, number(rk(d.readInt32LE(i + 2)), d.readUInt16LE(i))); else if (type === 0x205) put(r, c, d[7] ? null : Boolean(d[6]));
      else if (d.length >= 14) { if (d.readUInt16LE(12) !== 0xffff) put(r, c, number(d.readDoubleLE(6), xf)); else if (d[6] === 0) wait = [r, c]; else if (d[6] === 1) put(r, c, Boolean(d[8])); }
    }
    const wide = rows.reduce((n, r) => Math.max(n, r ? r.length : 0), 0), out = Array.from({ length: rows.length }, (_, i) => Array.from({ length: wide }, (__, k) => (rows[i] && rows[i][k] !== undefined ? rows[i][k] : null)));
    // Bảng mỗi hàng một đơn mà một ô gộp nhiều hàng ("Hy Lạp" ghi một lần cho ba nghề) thì lặp lại ở từng hàng, như tệp Word.
    const head = out.findIndex(r => r.filter(v => v !== null).length >= 3); if (wide >= 3 && head >= 0) for (const [r0, r1, c0, c1] of merged) if (r0 > head && c0 === c1 && r1 > r0 && out[r0] && r1 < MAX_ROW) for (let r = r0 + 1; r <= r1 && out[r]; r++) if (out[r][c0] === null) out[r][c0] = out[r0][c0];
    return { name, rows: out };
  });
}

module.exports = { sheetsOf };
