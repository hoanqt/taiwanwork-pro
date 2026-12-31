/**
 * Bảng nhiều cột KHÔNG kẻ ô trong ảnh: ảnh chụp màn hình Excel, bảng chỉ có vạch ngang, mỗi hàng một đơn.
 * Không có đường kẻ để dò nên tìm các dải trắng chạy dọc qua mọi hàng: chỗ nào hàng nào cũng trống thì đó là chỗ ngăn hai cột.
 * Chỉ nhận khi có từ bốn cột, ba hàng trở lên và phần lớn ô có chữ, để thông báo hai cột "tên mục, nội dung" và đoạn văn thường vẫn đọc như cũ. Chỉ web hai tab dùng.
 */
const mid = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };
const INDEX = /^\W*\d{1,3}\W*$/;

/** Các khối hàng liền nhau, trong đó có từ ba hàng gồm bốn cụm chữ trở lên. */
function blocksOf(rows, tall) {
  const out = []; let cur = null, last = 0;
  for (const r of rows) {
    const many = r.segs.length >= 4; if (cur && r.y - last > tall * 7) { out.push(cur); cur = null; } if (many) last = r.y; if (!cur && !many) continue; (cur = cur || []).push(r);
  }
  if (cur) out.push(cur);
  return out.map(b => { while (b.length && b[b.length - 1].segs.length < 3 && b[b.length - 1].segs.some(s => s.x1 - s.x0 > tall * 14)) b.pop(); return b; }).filter(b => b.filter(r => r.segs.length >= 4).length >= 3);
}
/** Mép trái, mép phải của từng cột. Cụm chữ dính liền có thể bắc qua hai cột ("CNC_5") nên không dùng để tìm chỗ ngăn, tìm xong mới xếp vào cột. */
function columnsOf(rows, tall, turn) {
  const all = rows.flatMap(r => r.words.map(w => ({ a: w.x0 + turn(w), b: w.x1 + turn(w), odd: glued(w.t) || /[_|]/.test(w.t) || !/[\p{L}\p{N}]/u.test(w.t) || w.c < 40 }))).sort((x, y) => x.a - y.a), cols = [];
  for (const w of all.filter(x => !x.odd)) { const c = cols[cols.length - 1]; if (c && w.a - c.b < tall * 0.8) c.b = Math.max(c.b, w.b); else cols.push({ a: w.a, b: w.b }); }
  for (const w of all.filter(x => x.odd)) { const hit = cols.filter(c => w.a < c.b && w.b > c.a), c = hit.length === 1 && hit[0]; if (c && !cols.some(o => o !== c && w.a - tall * 0.5 < o.b && w.b + tall * 0.5 > o.a)) { c.a = Math.min(c.a, w.a); c.b = Math.max(c.b, w.b); } } return cols;
}

/** Gom các dòng của cùng một hàng: ô một dòng nằm giữa ô hai dòng thì ba dòng đó chồng mép lên nhau, còn hai hàng của bảng luôn cách nhau một khoảng trắng. */
function bandsOf(rows, tall) {
  const out = []; let end = -Infinity;
  for (const r of [...rows].sort((x, y) => x.y - y.y)) { if (r.y - end < tall * 0.8) out[out.length - 1].push(r); else out.push([r]); end = r.y; }
  return out.map(b => ({ y: (b[0].y + b[b.length - 1].y) / 2, words: b.flatMap(r => r.words) }));
}

/** Trong ảnh có vẻ có bảng nhiều cột không: từ ba hàng gồm bốn cụm chữ trở lên. */
const looksWide = ({ rows, tall }) => blocksOf(rows, tall).length > 0;

/** rows, tall: từ rowsOf() của ocr-layout.js. Trả về các bảng cùng dạng với tablesOf() ở picture.js, kèm mép trên, mép dưới tính theo dòng chữ đã kéo thẳng (top, low). */
function openTables({ rows, tall }, slope) {
  const turn = w => slope * ((w.y0 + w.y1) / 2), out = [];
  for (const block of blocksOf(rows, tall)) {
    const wide = r => r.segs.length <= 2 && r.segs.some(s => s.x1 - s.x0 > tall * 16), list = block.filter(r => !wide(r)), cols = columnsOf(list, tall, turn), C = cols.length; if (C < 4) continue;
    const at = w => { const x = (w.x0 + w.x1) / 2 + turn(w); let k = 0, best = Infinity; cols.forEach((c, i) => { const d = Math.max(c.a - x, x - c.b, 0); if (d < best) { best = d; k = i; } }); return k; }, info = bandsOf(list, tall).map(r => { const cells = new Set(r.words.map(at)); return { r, n: cells.size, index: INDEX.test(r.words.filter(w => at(w) === 0).map(w => w.t).join(" ")), first: cells.has(0) }; });
    // Hàng của đơn là hàng có số thứ tự; bảng không đánh số thì là hàng có chữ ở phần lớn các cột. Dòng còn lại là chữ bị gấp xuống trong ô của hàng gần nhất.
    const numbered = info.filter(x => x.index).length, head = info.findIndex(x => x.n >= C * 0.6 && !x.index), by = numbered >= 2 && numbered >= info.filter(x => x.n >= C * 0.6).length - 2, alone = x => !info.some(o => o !== x && o.index && Math.abs(o.r.y - x.r.y) < tall * 1.7), main = info.filter((x, i) => (by ? x.index || i === head || (x.n >= C * 0.6 && alone(x)) : x.n >= C * 0.5 && (x.first || x.n >= C * 0.75)));
    if (main.length < 3 || main.reduce((s, x) => s + x.n, 0) < main.length * C * 0.6) continue;
    const groups = main.map(x => ({ y: x.r.y, words: [...x.r.words] })); for (const x of info) if (!main.includes(x)) { const g = groups.reduce((a, b) => (Math.abs(b.y - x.r.y) < Math.abs(a.y - x.r.y) ? b : a)); if (Math.abs(g.y - x.r.y) < tall * 4) g.words.push(...x.r.words); }
    const flat = w => ({ lo: w.y0 - slope * ((w.x0 + w.x1) / 2), hi: w.y1 - slope * ((w.x0 + w.x1) / 2) }), top = g => Math.min(...g.words.map(w => flat(w).lo)), low = g => Math.max(...g.words.map(w => flat(w).hi)), R = groups.length;
    const ys = [top(groups[0]) - tall * 0.4, ...groups.slice(1).map((g, i) => (low(groups[i]) + top(g)) / 2), low(groups[R - 1]) + tall * 0.4], xs = [cols[0].a - tall * 0.4, ...cols.slice(1).map((c, i) => (cols[i].b + c.a) / 2), cols[C - 1].b + tall * 0.4], cells = [];
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) { const x = (xs[c] + xs[c + 1]) / 2, lean = slope * x, y = (ys[r] + ys[r + 1]) / 2, back = slope * y; cells.push({ r, c, rows: 1, cols: 1, x0: xs[c] - back, x1: xs[c + 1] - back, y0: ys[r] + lean, y1: ys[r + 1] + lean }); }
    out.push({ open: true, R, C, cells, top: ys[0], low: ys[R], y0: ys[0] + slope * mid(xs), y1: ys[R] + slope * mid(xs) });
  }
  return out;
}

/** Chữ trong ô bị dính liền: "ĐàiTrung", "máyCNC", "30namnữ". Tiếng Việt không có âm tiết nào dài quá 7 chữ cái, nên cụm dài hơn là dấu hiệu đọc dính. */
const glued = t => /\p{L}{8,}|\p{Ll}\p{Lu}|\d(?:nam|nữ|người)/u.test(t);
const unglue = t => String(t).replace(/(\p{Ll})(?=\p{Lu})/gu, "$1 ").replace(/(\d)(?=(?:nam|nữ|người|tuổi|tháng|năm)(?:nữ|\P{L}|$))/gu, "$1 ").replace(/(?<!\p{L})nam(?=nữ(?!\p{L}))/gu, "nam ").replace(/(?<=\d) ?(nam nữ|nam|nữ)\.$/u, " $1");

/** Tên cột hay gặp. Ảnh đọc dính hoặc sót một chữ ("Độtuổ", "Sốliượng") thì viết lại cho đúng, để cả cột vào đúng ô. */
const HEADS = ["Số thứ tự", "Mã đơn", "Mã số", "Nhà máy", "Công ty", "Chủ sử dụng", "Nước", "Quốc gia", "Công việc", "Nội dung công việc", "Ngành nghề", "Ngành", "Tên đơn hàng", "Đơn hàng", "Số lượng", "Giới tính", "Độ tuổi", "Tuổi", "Chiều cao", "Cân nặng", "Lương cơ bản", "Lương", "Mức lương", "Thu nhập", "Tăng ca", "Địa điểm", "Khu vực", "Nơi làm việc", "Thành phố", "Hợp đồng", "Chỗ ở", "Ăn ở", "Chi phí", "Yêu cầu", "Sức khỏe", "Thị lực", "Ghi chú", "Hạn nộp", "Hạn nộp hồ sơ", "Hạn hồ sơ", "Ngày thi", "Lịch thi", "Ngày phỏng vấn", "Phỏng vấn", "Giờ làm", "Kinh nghiệm"];
const bare = t => String(t).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/[^a-z0-9]/g, ""), HEAD_KEYS = HEADS.map(h => [bare(h), h]);
/** Khác nhau không quá một chữ cái: thêm, bớt hoặc thay. */
function oneOff(a, b) { if (Math.abs(a.length - b.length) > 1) return false; let i = 0; while (i < a.length && a[i] === b[i]) i++; let x = a.length, y = b.length; while (x > i && y > i && a[x - 1] === b[y - 1]) { x--; y--; } return Math.max(x - i, y - i) <= 1; }
const headOf = t => { const k = bare(t); if (k.length < 4) return null; const hit = HEAD_KEYS.find(([h]) => h === k) || (k.length >= 5 && HEAD_KEYS.find(([h]) => h.length >= 5 && oneOff(h, k))); return hit ? hit[1] : null; };
/** Hàng tên cột: từ ba ô trở lên là tên cột đã biết thì viết lại các ô đó. */
const fixHeads = row => { const said = row.map(headOf); return said.filter(Boolean).length >= 3 ? row.map((c, i) => said[i] || c) : row; };
/** Cột nào tên đọc không ra nhưng cả cột đều là "18-40" hay "1m55" thì chỉ có thể là độ tuổi, chiều cao. Cột khác thì để nguyên, không đoán. */
const PLAIN = [["Độ tuổi", t => { const m = /^(\d\d) ?[-–] ?(\d\d)$/.exec(t); return m && +m[1] >= 16 && +m[1] < +m[2] && +m[2] <= 60; }], ["Chiều cao", t => /^1m[4-9]\d?$/i.test(t)]];
function nameColumns(rows) {
  const at = rows.slice(0, 3).findIndex(r => r.filter(headOf).length >= 3); if (at < 0) return rows; const head = [...rows[at]], body = rows.slice(at + 1);
  for (const [name, is] of PLAIN) { if (head.some(h => headOf(h) === name || (name === "Độ tuổi" && headOf(h) === "Tuổi"))) continue; const c = head.findIndex((h, i) => { const said = body.map(r => String(r[i] || "").trim()).filter(Boolean); return !headOf(h) && said.length >= 2 && said.length >= body.length * 0.6 && said.every(is); }); if (c >= 0) head[c] = name; }
  return rows.map((r, i) => (i === at ? head : r));
}

module.exports = { openTables, looksWide, glued, unglue, fixHeads, nameColumns };
