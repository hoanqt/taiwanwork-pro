/**
 * Xếp các chữ đọc được trong ảnh thành dòng, theo vị trí của từng chữ.
 * Thông báo tuyển dụng thường là bảng hai cột chụp hơi nghiêng: máy đọc hay trả tên mục và nội dung thành hai dòng rời nhau.
 * Ở đây kéo thẳng lại theo độ nghiêng, ghép tên mục với nội dung cùng hàng, và nối phần nội dung bị xuống dòng về đúng mục của nó. Hai cột cách nhau bằng dấu tab.
 */
const mid = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };
const letters = t => (String(t).match(/[\p{L}\p{N}]/gu) || []).length;

/** Lấy từng chữ kèm khung, bỏ vết bẩn và nét kẻ bảng bị đọc nhầm thành chữ. */
function wordsOf(blocks) {
  const words = [], slopes = [];
  for (const b of blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) {
    const bl = l.baseline, wide = bl ? bl.x1 - bl.x0 : 0; if (wide > 250 && l.confidence > 60) slopes.push((bl.y1 - bl.y0) / wide);
    for (const w of l.words || []) {
      const t = String(w.text || "").replace(/^[|¦\[\]{}“”"'`_—¬]+|[|¦\[\]{}“”"`_—¬]+$/gu, "").trim(), n = letters(t);
      if (!t || (!n && !/^[-–•+*]$/.test(t)) || (w.confidence < 25 && n < 3)) continue;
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
  return out.map(o => (typeof o === "string" ? o : `${o.left}\t${o.parts.join(" ")}`.trim())).filter(Boolean).join("\n");
}

/** passes: kết quả blocks của từng lượt đọc, lượt đầu là chính. */
function textFromBlocks(passes) {
  const [a, ...rest] = passes.map(wordsOf); let words = a.words; for (const r of rest) words = addMissed(words, r.words);
  const slope = a.words.length >= 10 ? a.slope : (rest[0] || a).slope, good = words.filter(w => letters(w.t) >= 2);
  return { text: layout(words, slope), words: good.length, confidence: good.length ? Math.round(good.reduce((s, w) => s + w.c, 0) / good.length) : 0 };
}

module.exports = { textFromBlocks };
