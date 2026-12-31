/**
 * Nạp đơn Đài Loan từ ảnh, PDF, Word, Excel và tin dán. Cách đọc từng đơn là của server/parser.js, giống hệt lúc quét nhóm Zalo.
 * Phần nhận tệp, đọc chữ, giữ tệp dùng chung với bên Châu Âu ở server/file-intake.js.
 */
const { FileIntake, NOT_JOB, PAPER, nothing, known } = require("./file-intake");
const { personalPaper } = require("./europe/parser");
const { splitOrders, parseOrder, orderSignals, normalizeVi } = require("./parser");
const { FIELDS, INTS } = require("./orders");
const { healthOf } = require("./health");

const MAX_ORDERS = 40;
const HEADS = [/cong ty|nha may|chu su dung|\bcsd\b/, /cong viec|noi dung|nganh/, /so luong|\bsl\b|can tuyen/, /luong/, /tuoi/, /dia diem|dia chi|khu vuc|noi lam/, /gioi tinh/, /tang ca/, /phi\b/, /ma don|ma so|\bms\b/, /ghi chu|yeu cau/, /an o|ky tuc/];
const isHead = cells => cells.filter(c => c.length < 40 && HEADS.some(r => r.test(normalizeVi(c)))).length >= 3;
const label = s => s.replace(/\s*[:：]\s*$/, "");

/**
 * Chữ lấy từ tệp giữ bảng bằng dấu tab. Bảng hai cột "Tên mục | nội dung" thành "Tên mục: nội dung"; bảng nhiều cột mỗi hàng một đơn thì mỗi hàng thành một tin riêng.
 * Trả về { text, rows }: phần chữ còn lại và các đơn lấy từ bảng.
 */
function unfold(raw) {
  const out = [], rows = [];
  for (const page of String(raw || "").split("\f")) {
    let head = null;
    for (const l of page.split("\n")) {
      const cells = l.split("\t").map(c => c.trim()), full = cells.filter(Boolean);
      if (cells.length < 2 || full.length < 2) { out.push(full.join(" ")); continue; }
      if (cells.length >= 3 && isHead(cells)) { head = cells.map(label); continue; }
      if (head && full.length >= 3) { rows.push(cells.map((c, i) => (c && !/^(?:stt|tt|#)$/i.test(head[i] || "") ? `${head[i] ? `${head[i]}: ` : ""}${c}` : "")).filter(Boolean).join("\n")); continue; }
      const pair = /^\d{1,2}[.)]?$/.test(full[0]) && full.length > 2 ? full.slice(1) : full; out.push(`${label(pair[0])}: ${pair.slice(1).join(", ")}`);
    }
    out.push("");
  }
  return { text: out.join("\n").trim(), rows };
}

class OrderIntake extends FileIntake {
  constructor(deps) { super({ ...deps, side: "dai_loan" }); }

  _split(raw) { const { text, rows } = unfold(raw), good = rows.filter(r => orderSignals(r) >= 2); return good.length ? good : splitOrders(text); }
  parts(text, { refTs }) { return this._split(String(text || "").slice(0, 200000)).map(raw => ({ raw, values: known({ ...parseOrder(raw, { refTs }), health_text: this.orders.more ? healthOf(raw) : "" }, FIELDS, INTS) })); }
  /** ocr: chữ lấy từ ảnh, đơn nào cũng nhắc so lại số. */
  read(actor, text, from, { ocr = false } = {}) {
    const raw = String(text || "").slice(0, 200000); if (personalPaper(raw)) return { ...nothing(PAPER), final: true };
    const parts = this._split(raw); if (!parts.length) return nothing(NOT_JOB);
    const items = [], together = []; // các đơn cùng một tệp hay giống nhau, đừng báo chúng nghi trùng lẫn nhau
    for (const p of parts.slice(0, MAX_ORDERS)) { const r = this.orders.createRead(actor, p, from, { ocr, together }); if (r.result === "pending") together.push(r.order_id); items.push(r); }
    return { status: "done", note: parts.length > MAX_ORDERS ? `Có ${parts.length} đơn, mới tạo ${MAX_ORDERS} đơn đầu. Hãy tách tệp ra để nạp phần còn lại.` : "", items };
  }
}

module.exports = { OrderIntake, unfold };
