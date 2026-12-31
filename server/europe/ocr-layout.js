/**
 * Xếp các chữ đọc được trong ảnh thành dòng, theo vị trí của từng chữ.
 * Thông báo tuyển dụng thường là bảng hai cột chụp hơi nghiêng: máy đọc hay trả tên mục và nội dung thành hai dòng rời nhau.
 * Ở đây kéo thẳng lại theo độ nghiêng, ghép tên mục với nội dung cùng hàng, và nối phần nội dung bị xuống dòng về đúng mục của nó. Hai cột cách nhau bằng dấu tab.
 */
const { openTables, looksWide, glued, unglue, fixHeads, nameColumns } = require("./ocr-columns");
const mid = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };
const letters = t => (String(t).match(/[\p{L}\p{N}]/gu) || []).length;

/** Lấy từng chữ kèm khung, bỏ vết bẩn và nét kẻ bảng bị đọc nhầm thành chữ. */
function wordsOf(blocks) {
  const words = [], slopes = [];
  for (const b of blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) {
    const bl = l.baseline, wide = bl ? bl.x1 - bl.x0 : 0; if (wide > 250 && l.confidence > 60) slopes.push((bl.y1 - bl.y0) / wide);
    const sure = mid((l.words || []).map(w => w.confidence)) >= 80;
    for (const w of l.words || []) {
      const dash = /^[—–]$/.test(w.text) && w.confidence >= 35; // "từ 20 — 45 tuổi"
      const t = dash ? "-" : String(w.text || "").replace(/^[|¦\[\]{}“”"'`_—¬]+|[|¦\[\]{}“”"`_—¬]+$/gu, "").trim(), n = letters(t);
      if (!t || (!n && !/^[-–•+*]$/.test(t)) || (w.confidence < 25 && n < 3 && !(sure && /^\d{1,2}$/.test(t)))) continue; // "- 2 năm": số đứng lẻ giữa dòng rõ thì giữ
      words.push({ t, c: w.confidence, x0: w.bbox.x0, x1: w.bbox.x1, y0: w.bbox.y0, y1: w.bbox.y1 });
    }
  }
  return { words, slope: Math.abs(mid(slopes)) < 0.2 ? mid(slopes) : 0 };
}

const overlap = (a, b) => { const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0); return w > 0 && h > 0 ? (w * h) / Math.min((a.x1 - a.x0) * (a.y1 - a.y0), (b.x1 - b.x0) * (b.y1 - b.y0)) : 0; };
/** Lượt đọc thứ hai thấy thêm chữ màu trên nền đậm. Chỉ thêm chữ rõ, ở chỗ lượt đầu bỏ trống. */
function addMissed(base, more) {
  const free = more.filter(w => w.c >= 35 && letters(w.t) && !base.some(b => overlap(b, w) > 0.25));
  const near = (a, b) => a !== b && Math.abs((a.y0 + a.y1) - (b.y0 + b.y1)) < Math.max(a.y1 - a.y0, b.y1 - b.y0) && Math.max(a.x0 - b.x1, b.x0 - a.x1) < Math.max(a.y1 - a.y0, b.y1 - b.y0) * 1.6;
  // Chữ đứng một mình thường là vết bẩn; tiêu đề, dòng sót thì có vài chữ liền nhau, trong đó có chữ rõ.
  const keep = new Set(free.filter(w => w.c >= 70 && free.some(o => near(o, w) && letters(o.t) + letters(w.t) >= 4)));
  for (let grew = true; grew;) { grew = false; for (const w of free) if (!keep.has(w) && [...keep].some(k => near(k, w))) { keep.add(w); grew = true; } }
  return [...base, ...keep];
}

function rowsOf(words, slope) {
  const tall = mid(words.map(w => w.y1 - w.y0)) || 20, items = words.map(w => ({ ...w, h: w.y1 - w.y0, y: (w.y0 + w.y1) / 2 - slope * ((w.x0 + w.x1) / 2) })).sort((a, b) => a.y - b.y), rows = [];
  for (const w of items) {
    // Cùng hàng khi tâm lệch chưa tới nửa chiều cao chữ và không đè lên chữ đã có trong hàng.
const size = r => Math.max(tall, Math.min(w.h, r.h)), beside = r => !r.words.some(o => Math.min(o.x1, w.x1) - Math.max(o.x0, w.x0) > Math.min(o.x1 - o.x0, w.x1 - w.x0) * 0.5);
    const r = [...rows].reverse().slice(0, 4).find(r => { const off = Math.abs(r.y - w.y); return off < size(r) * 0.3 || (off < size(r) * 0.55 && beside(r)); });
    if (r) { r.words.push(w); r.y = r.words.reduce((s, x) => s + x.y, 0) / r.words.length; } else rows.push({ y: w.y, h: w.h, words: [w] });
  }
  rows.sort((a, b) => a.y - b.y);
  for (const r of rows) {
    r.words.sort((a, b) => a.x0 - b.x0); r.segs = []; let last = null; const h = mid(r.words.map(w => w.h)) || tall;
    for (const w of r.words) { if (last && w.x0 - last.x1 < h * 1.5) { last.t += ` ${w.t}`; last.x1 = w.x1; } else { last = { t: w.t, x0: w.x0, x1: w.x1 }; r.segs.push(last); } }
  }
  return { rows, tall };
}

/** Cột nội dung: nơi nhiều hàng cùng bắt đầu, và bên trái còn có tên mục. */
function contentColumn(rows, tall) {
  const starts = rows.flatMap(r => r.segs.slice(1).map(s => s.x0)); let best = null;
  for (const x of starts) { const n = rows.filter(r => r.segs.slice(1).some(s => Math.abs(s.x0 - x) < tall * 1.4) && r.segs.some(s => s.x0 < x - tall * 3 && letters(s.t) >= 3)).length; if (n >= 4 && (!best || n > best.n)) best = { x, n }; }
  return best ? best.x - tall * 1.6 : null;
}

/** Nối các dòng của một ô. Dòng có gạch đầu dòng là một ý mới. */
const joined = parts => parts.reduce((s, p) => (!s ? p : `${s}${/^[-–•+*]\s*\p{L}/u.test(p) ? "; " : " "}${p}`), "");
function layout(words, slope) {
  if (!words.length) return "";
  const { rows, tall } = rowsOf(words, slope), col = contentColumn(rows, tall), join = s => s.map(x => x.t).join(" ").trim();
  if (col === null) return rows.map(r => join(r.segs)).filter(Boolean).join("\n");
  const list = rows.map(r => ({ y: r.y, left: join(r.segs.filter(s => s.x0 < col)), right: join(r.segs.filter(s => s.x0 >= col)), wide: r.segs.some(s => s.x0 < col && s.x1 > col + tall * 4) }));
  const named = r => letters(r.left.replace(/^\W*\d{0,2}\W*/u, "")) >= 3, first = list.findIndex(r => named(r) && r.right && !r.wide), last = list.length - 1 - [...list].reverse().findIndex(r => named(r) && r.right && !r.wide);
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const r = list[i]; if (i < first || i > last + 1 || r.wide) { out.push([r.left, r.right].filter(Boolean).join(" ")); continue; }
    if (i > last && !(r.right && !named(r))) { out.push([r.left, r.right].filter(Boolean).join(" ")); continue; }
    if (named(r)) { r.row = { left: r.left, parts: r.right ? [r.right] : [] }; out.push(r.row); continue; }
    if (!r.right) continue; // chỉ có số thứ tự hoặc vết bẩn
    // Các dòng nội dung nằm giữa hai tên mục: khoảng cách lớn nhất là chỗ sang mục khác.
    const prev = out.length && typeof out[out.length - 1] === "object" ? list.lastIndexOf(list.slice(0, i).reverse().find(x => x.right || named(x))) : -1; let end = i; while (end + 1 < list.length && end + 1 <= last && !named(list[end + 1]) && !list[end + 1].wide) end++;
    const run = list.slice(i, end + 1).filter(x => x.right), next = end + 1 <= last ? list[end + 1] : null, points = [prev >= 0 ? list[prev].y : -1e9, ...run.map(x => x.y), next ? next.y : 1e9];
    let cut = 0; for (let k = 1; k < points.length - 1; k++) if (points[k + 1] - points[k] > points[cut + 1] - points[cut]) cut = k;
    // Cách xa hơn một dòng chữ thì đó là hàng khác mà máy không đọc được tên mục: để riêng, không nối nhầm vào mục bên cạnh.
    let head = 0, tail = run.length; while (head < cut && prev >= 0 && points[head + 1] - points[head] < tall * 1.65) head++; while (tail > cut && next && points[tail + 1] - points[tail] < tall * 1.65) tail--;
    if (head) out[out.length - 1].parts.push(...run.slice(0, head).map(x => x.right)); out.push(...run.slice(head, tail).map(x => x.right));
    if (next && named(next) && !next.wide) { next.row = { left: next.left, parts: [...run.slice(tail).map(x => x.right), ...(next.right ? [next.right] : [])] }; out.push(next.row); i = end + 1; } else { out.push(...run.slice(tail).map(x => x.right)); i = end; }
  }
  return out.map(o => (typeof o === "string" ? o : `${o.left}\t${joined(o.parts)}`.trim())).filter(Boolean).join("\n");
}

// ---------- Bảng có kẻ ô ----------
const inBox = (w, b) => { const x = (w.x0 + w.x1) / 2, y = (w.y0 + w.y1) / 2; return x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1; };
/** Mọi chữ của một lượt đọc, chưa bỏ gì: trong ô bảng, một nét đứng "|" có khi chính là số 1. */
const rawWords = blocks => (blocks || []).flatMap(b => (b.paragraphs || []).flatMap(p => (p.lines || []).flatMap(l => (l.words || []).map(w => ({ t: String(w.text || "").trim(), c: w.confidence, ...w.bbox }))))).filter(w => w.t);
const ONE = /^[|¦lI!1]{1,2}$/;
/** Chữ trong một ô. Dòng ngắn rồi xuống dòng viết hoa hay có gạch đầu dòng là ý mới, còn lại là câu dài bị gấp dòng. */
function cellText(words, box, slope, wide = false) {
  if (words.length && words.every(w => ONE.test(w.t)) && words.length <= 2) return "1";
  const good = words.map(w => ({ ...w, t: /^[—–]$/.test(w.t) ? "-" : w.t.replace(/^[|¦\[\]{}“”"'`_—¬]+|[|¦\[\]{}“”"`_—¬]+$/gu, "") })).filter(w => (letters(w.t) && !(w.c < 40 && letters(w.t) < 2 && words.length > 1 && !/\d/.test(w.t)) && !(w.c < 25 && letters(w.t) < 3)) || /^[-–•+*&/(),.:~≈]$/.test(w.t)); if (!good.some(w => letters(w.t))) return "";
  const { rows } = rowsOf(good, slope), size = box.x1 - box.x0; let out = "", end = 0;
  if (wide && rows.length > 1 && rows.every(r => r.words.length === 1)) return rows.map(r => r.words[0].t).join(" "); // cột hẹp gấp từng chữ: "Đài" xuống dòng "Nam"
  for (const r of rows) {
    const t = r.segs.map(s => s.t).join(" ").trim(); if (!letters(t)) continue; const last = r.segs[r.segs.length - 1];
    if (!out) out = t; else out += (/^[-–•+*]\s*\p{L}/u.test(t) || (/^[\p{Lu}\d]/u.test(t) && end < 0.72 && !/^\p{Lu}{2,}/u.test(t))) && !/[-–/,(:]$/.test(out) ? `; ${t}` : ` ${t}`;
    end = (last.x1 - box.x0) / size;
  }
  return out.replace(/^[=~≈^z]\s?(?=\d)/, "").trim();
}
/** Đọc rõ tới đâu, từ 0 tới 100, tính theo số chữ cái. */
const clear = words => { let n = 0, s = 0; for (const w of words) { const k = Math.max(1, letters(w.t)); n += k; s += k * w.c; } return n ? s / n : 0; };

/**
 * Các ô của bảng, mỗi ô lấy lượt đọc rõ hơn. Ô nào vẫn mờ thì gọi again(ô) để đọc riêng.
 * Trả về các hàng, mỗi hàng là mảng chữ. Ô gộp nhiều hàng thì lặp lại ở từng hàng, vì "5,3 euro/giờ" ghi một lần là áp cho cả ba nghề.
 */
async function gridOf(table, passes, slope, again, wide = false) {
  const rows = Array.from({ length: table.R }, () => Array(table.C).fill(""));
  for (const c of table.cells) {
    const reads = passes.map(p => p.filter(w => inBox(w, c))).map(ws => ({ ws, score: clear(ws), n: ws.reduce((s, w) => s + letters(w.t), 0) }));
    let best = reads.reduce((a, b) => (!a.n || (b.n && b.score > a.score + 2 && b.n >= a.n * 0.7) ? b : a));
    const stuck = wide && best.n && glued(cellText(best.ws, best.box || c, slope, wide)); // chữ dính liền thì đọc riêng ô đó, dù máy thấy rõ
    if (again && (stuck || best.score < 72 || best.ws.some(w => w.c < 45 && letters(w.t) > 1) || (!best.n && !table.open))) { const ws = await again(c); if (ws && ws.length) { const n = ws.reduce((s, w) => s + letters(w.t), 0), score = clear(ws); if (n && (score > best.score + 3 || !best.n || (stuck && score > 60 && ws.length > best.ws.length)) && n >= best.n * 0.5) best = { ws, score, n }; } }
    const said = best.n && best.score < 22 ? "" : cellText(best.ws, best.box || c, slope, wide), text = wide ? unglue(said) : said; for (let r = c.r; r < c.r + c.rows; r++) rows[r][c.c] = text;
  }
  const kept = rows.filter(r => r.some(Boolean)); return wide ? nameColumns(kept.map((r, i) => (i < 3 ? fixHeads(r) : r))) : kept;
}

/** wide: ảnh trông như có bảng nhiều cột; tilt: độ nghiêng của bảng đó, 0 khi thẳng. Bảng nghiêng thì chữ hàng này lẫn sang hàng kia, phải kéo thẳng ảnh rồi mới đọc. */
function shapeOf(blocks) { const { words, slope } = wordsOf(blocks), wide = words.length >= 12 && looksWide(rowsOf(words, slope)); return { wide, tilt: wide && Math.abs(slope) > 0.006 ? slope : 0 }; }

/** passes: kết quả blocks của từng lượt đọc, lượt đầu là chính. tables: khung các bảng tìm thấy trong ảnh, cùng tỉ lệ với chữ. wide: đọc cả bảng nhiều cột không kẻ ô (ocr-columns.js), chỉ web hai tab. sparse: lượt đọc từng cụm chữ rời, có khi ảnh trông như bảng nhiều cột. */
async function textFromBlocks(passes, tables = [], again = null, { wide = false, sparse = null } = {}) {
  const [a, ...rest] = passes.map(wordsOf); let words = a.words; for (const r of rest) words = addMissed(words, r.words);
  const slope = a.words.length >= 10 ? a.slope : (rest[0] || a).slope, good = words.filter(w => letters(w.t) >= 2), out = []; let left = words.filter(w => !tables.some(t => inBox(w, t)));
  const raw = tables.length || sparse ? passes.map(rawWords) : []; let sharp = raw;
  if (sparse) {
    const loose = addMissed(wordsOf(sparse).words, words).filter(w => !tables.some(t => inBox(w, t))).map((w, id) => ({ ...w, id })), found = openTables(rowsOf(loose, slope), slope), line = w => (w.y0 + w.y1) / 2 - slope * ((w.x0 + w.x1) / 2);
    left = left.filter(w => !found.some(t => line(w) > t.top && line(w) < t.low)); tables = [...tables, ...found].sort((x, y) => x.y0 - y.y0); sharp = [rawWords(sparse), ...raw];
  }
  for (const t of tables) {
    const y = (t.y0 + t.y1) / 2, above = left.filter(w => (w.y0 + w.y1) / 2 < y); left = left.filter(w => !above.includes(w)); out.push(layout(above, slope));
    out.push((await gridOf(t, t.open ? sharp : raw, slope, again, !!wide)).map(r => (r.filter(Boolean).length === 1 && t.C > 2 ? r.find(Boolean) : r.join("\t"))).join("\n"));
  }
  out.push(layout(left, slope));
  return { text: out.filter(Boolean).join("\n"), words: good.length, confidence: good.length ? Math.round(good.reduce((s, w) => s + w.c, 0) / good.length) : 0 };
}

module.exports = { textFromBlocks, rawWords, shapeOf };
