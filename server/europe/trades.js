/**
 * Bảng nghề trong thông báo tuyển dụng: "Ngành nghề | Số lượng | Lương cơ bản | Thu nhập | Yêu cầu".
 * Một thông báo nhiều nghề vẫn là một đơn (chủ dự án quyết ngày 27/12/2026): các nghề được liệt kê đúng thứ tự từ trên xuống, mỗi nghề một dòng kèm số lượng và lương.
 * Bảng mà mỗi hàng một nước, một chủ thì là nhiều đơn khác nhau, xử lý ở readTable trong parser.js.
 */
const { normalizeVi } = require("../parser");
const say = require("../wording");
const { CUR_VI } = require("./money");
const CURS = new RegExp(`(?:VNĐ|VND|${CUR_VI})\\s*/?\\s*(?:tháng|giờ)?`, "giu"), BARE = new RegExp(`\\d\\s*(?:${CUR_VI})?\\s*$`, "iu"), HEAD_CUR = new RegExp(`(?<!\\p{L})(?:${CUR_VI})(?!\\p{L})`, "iu"), ROW_CUR = new RegExp(`\\d\\s*(${CUR_VI})(?!\\p{L})`, "iu"), LONG = new RegExp(`(?<![\\d.,/])(\\d{1,3})(\\d{3})(?=\\s*(?:[-–]\\s*\\d{4,6}\\s*)?(?:${CUR_VI})(?!\\p{L}))`, "giu");

const letters = t => (String(t).match(/[\p{L}\p{N}]/gu) || []).length;
const HEADS = [["index", /^\W*(?:stt|tt|so tt)\W*$/], ["split", /dia (?:diem|chi)|noi lam|khu vuc|^\W*(?:nuoc|quoc gia|thi truong)|chu su dung|cong ty|nha may|trang trai|hop dong|ho so|giay to/], ["slots", /so luong|^\W*sl\W*$|can tuyen|chi tieu|so nguoi/], ["income", /thu nhap|thuc (?:linh|nhan)/], ["salary", /luong|\blcb\b/], ["trade", /nganh|nghe|vi tri|cong viec|chuc danh|ten don/], ["gender", /gioi tinh|nam ?\/ ?nu/], ["age", /tuoi/], ["require", /yeu cau|dieu kien|tieu chuan/], ["note", /ghi chu|luu y|che do|mo ta/]];
const headOf = c => { const n = normalizeVi(c); if (!c || c.length > 90 || !letters(c)) return null; const h = HEADS.find(([, re]) => re.test(n)); return h ? h[0] : null; };
/** Phần nói thêm ở tên cột lương: "Lương cơ bản (8h/ngày, 26 ngày/tháng)" cho "8h/ngày, 26 ngày/tháng". */
const extraOf = c => say.punct(String(c).replace(/(?:tổng\s+)?(?:mức\s+)?(?:lương|thu nhập)(?:\s+cơ bản)?|dự kiến|\(\s*\)/giu, " ").replace(/[()]/g, " ").replace(CURS, " ").replace(/(\d)\.\s+(?=giờ|ngày)/gu, "$1 ").replace(/(^|\s)\/\s*(?:tháng|giờ)(?!\p{L})/giu, " ").replace(/(giờ|ngày)\/tháng\s*(?=sau|trước)/giu, "$1/tháng, ").replace(/theo\s*giờ/giu, " ")).replace(/^(sau|trước) thuế\s*[,/]?\s*(.+)$/iu, "$2, $1 thuế").toLowerCase();
const TOTAL = /^\W*(?:tong(?: cong| so)?|cong|total)\W*$/;

/** Hàng tiêu đề của bảng nghề. Trả về { at, keys } hoặc null. */
function tradeHead(rows) {
  for (const [at, r] of rows.slice(0, 4).entries()) {
    const keys = r.map(headOf), n = k => keys.filter(x => x === k).length;
    if (n("trade") === 1 && (n("slots") || n("salary")) && !n("split") && keys.filter(Boolean).length >= 2 && keys.filter(Boolean).length >= r.filter(Boolean).length - 1) return { at, keys, heads: r };
  }
  return null;
}
/** Mỗi hàng một nghề: { name, slots, pay: [chữ], income, rest: [chữ] }, đúng thứ tự trong bảng. */
function tradesOf(rows) {
  const head = tradeHead(rows); if (!head) return null; const jobs = [], hourly = c => /giờ/iu.test(c) && !/giờ\s*\/\s*(?:tháng|ngày)|\/\s*tháng/iu.test(c), extras = head.heads.map((c, k) => (head.keys[k] === "salary" ? extraOf(c) : ""));
  for (const r of rows.slice(head.at + 1)) {
    const get = k => r.filter((c, i) => c && head.keys[i] === k), name = get("trade")[0] || ""; if (TOTAL.test(normalizeVi(name)) || !r.some(Boolean)) continue;
    const pay = r.map((c, i) => { if (!c || head.keys[i] !== "salary") return null; const h = head.heads[i], unit = BARE.test(c) ? (hourly(h) ? "/giờ" : /tháng|cơ bản/iu.test(h) ? "/tháng" : "") : ""; const cur = /\d\s*$/.test(c) ? (/eur/iu.exec(h) || HEAD_CUR.exec(h) || [""])[0] : ""; return { text: `${c.replace(/^0(?=\d)/, "")}${cur ? ` ${cur}` : ""}${unit}`, extra: extras[i] }; }).filter(Boolean);
    const job = { name, slots: get("slots").join(" "), pay, income: get("income").join("; "), gender: get("gender").join(" "), age: get("age").join(" "), rest: [...get("require"), ...get("note")] };
    if (!name && jobs.length) { const p = jobs[jobs.length - 1]; for (const k of ["slots", "income", "gender", "age"]) if (job[k] && job[k] !== p[k]) p[k] = [p[k], job[k]].filter(Boolean).join(" "); p.pay.push(...job.pay.filter(x => !p.pay.some(y => y.text === x.text))); p.rest.push(...job.rest); continue; } // hàng nối tiếp của nghề trên
    if (letters(name) >= 3) jobs.push(job);
  }
  return jobs.length ? jobs : null;
}

/** Ảnh cắt lấy một hàng của bảng, không có hàng tiêu đề: "Thợ làm sushi (Litva) | 1100 - 1400 | 2 | Nam | - Có kinh nghiệm...". Đoán cột theo nội dung, chỉ khi đủ nghề, số lượng, lương. */
function headless(rows, isTrade) {
  const list = rows.map(r => r.filter(Boolean)).filter(r => r.length); if (!list.length || !list.every(r => r.length >= 3)) return null; const out = [];
  for (const cells of list) {
    const c = /^\W*\d{1,2}\W*$/.test(cells[0]) ? cells.slice(1) : [...cells], take = f => { const k = c.findIndex(f); return k < 0 ? "" : c.splice(k, 1)[0]; };
    const trade = take(x => x.length < 90 && isTrade(x)), pay = take(x => x.length < 60 && /\d{3,}/.test(x) && !/tuổi|cm|kg/iu.test(x)), slots = take(x => /^\W*\d{1,3}\s*(?:người|nam|nữ|lao động)?\W*$/iu.test(x)); if (!trade || !pay || !slots) return null;
    const gender = take(x => /^\W*(?:nam|nữ)(?:\W+(?:nam|nữ))?\W*$/iu.test(x)), cur = /\d\s*$/.test(pay) ? ((ROW_CUR.exec(cells.join(" ")) || [])[1] || "") : "";
    out.push([`Ngành nghề: ${trade}`, `Số lượng: ${slots} ${gender}`.trim(), `Lương: ${pay}${cur ? ` ${cur}/tháng` : ""}`, ...c.flatMap(x => x.split(/;\s*(?=[-–•+*])|\s+[-–•+*]\s+(?=\p{Lu}|\d+\s+tháng)/u)).map(x => `- ${x.replace(/^\s*[-–•+*]\s*/, "")}`)].join("\n"));
  }
  return out;
}

const thousands = t => String(t).replace(LONG, "$1.$2").replace(/(?<![\d.,/])(\d)(\d{3})(?=-\d\.\d{3})/g, "$1.$2");
const people = t => { const s = say.punct(t); return /^\d{1,3}$/.test(s) ? `${Number(s)} người` : s.replace(/(?<!\d)0(\d)(?!\d)/g, "$1").replace(/(\d)(?=\p{L})/gu, "$1 ").replace(/(nam|nữ)\s+(?=\d)/giu, "$1, ").toLowerCase(); };
/** Tên nghề viết thường, bỏ phần trong ngoặc. */
const shortName = t => say.phrase(String(t).replace(/\([^)]*\)/g, " ")).replace(/^(?:tuyển|cần)\s+/iu, "");
const lower = s => (/^\p{Lu}(?!\p{Lu})/u.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);
/** Dòng của một nghề trong ô "Các nghề tuyển". skip: phần nói thêm giống nhau ở mọi nghề, đã ghi ở ô khác. */
function tradeLine(j, skip = []) {
  const pay = j.pay.map(p => { const x = p.extra.split(/,\s*/).filter(e => e && !skip.includes(e)).join(", "); return `${thousands(say.phrase(p.text))}${x ? ` (${x})` : ""}`; }).map(lower);
  return `${say.phrase(j.name)}: ${[j.slots && people(j.slots), j.gender && !/nam|nữ/iu.test(j.slots) && j.gender.toLowerCase(), j.age && (/tuổi/iu.test(j.age) ? lower(say.phrase(j.age)) : `${j.age} tuổi`), ...pay, j.income && `thu nhập ${lower(thousands(say.phrase(j.income.replace(/^[~≈=^]\s*/, "khoảng ")))).replace(/^thu nhập /u, "")}`, ...j.rest.map(x => lower(say.phrase(x)))].filter(Boolean).join("; ")}`;
}

module.exports = { tradesOf, tradeHead, headless, tradeLine, shortName, thousands, people };
