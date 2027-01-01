/** Phần dùng chung cho danh sách đơn của hai bên trong trang quản trị: lọc, đếm đơn còn thiếu gì, sửa nhiều đơn một lúc. */
const { AppError } = require("./errors");

/** Những chỗ cần bổ sung, để cán bộ lọc ra rồi điền dần. */
const GAPS = { missing: "Thiếu thông tin", officer: "Chưa có người phụ trách", fee: "Chưa ghi phí", supplier: "Chưa rõ đơn vị tuyển", similar: "Nghi trùng" };
/** Các ô sửa được cho nhiều đơn cùng lúc. Chỉ những ô giống nhau giữa các đơn, không có tên đơn hay lương. */
const BULK_FIELDS = ["officer_id", "supplier", "fee_text", "fee_internal", "source_name", "source_officer", "fee_plan_id"];
const MAX_BULK = 100;

/** Người bấm "Đã tuyển xong" thì đơn ở trạng thái closed mà không có closed_reason; tự hết hạn thì có. */
const isFilled = o => o.status === "closed" && !o.closed_reason;

/**
 * rows: [[đơn, nguồn], ...] đã sắp thứ tự. lacks(đơn): các khóa GAPS của đơn đó.
 * names: các khóa lọc được; web hai tab thêm các mục ở INFO_GAPS (server/order-standard.js).
 * split: tách đơn đã tuyển xong ("filled") khỏi đơn hết hạn ("closed"), hiện chỉ bên Châu Âu dùng.
 * mine(đơn): đơn do chính người đang xem phụ trách, kể cả qua nhóm Zalo, dùng khi officer là "mine" (chỉ web hai tab có lối lọc này).
 * found: số đơn theo trạng thái; gaps: số đơn cần bổ sung trong trạng thái đang xem; ids: mọi đơn đang lọc, để màn hình sửa đơn chuyển trước, sau.
 */
function listPage(rows, { status = "all", officer = "", gap = "", page = 1, size = 20 }, lacks, { split = false, names = GAPS, mine = () => false } = {}) {
  const found = { published: 0, pending: 0, ...(split ? { filled: 0 } : {}), closed: 0, archived: 0 }, at = o => (split && isFilled(o) ? "filled" : o.status), gaps = Object.fromEntries(Object.keys(names).map(k => [k, 0]));
  if (officer) rows = rows.filter(([o]) => (officer === "none" ? !o.officer_id : officer === "mine" ? mine(o) : o.officer_id === officer));
  for (const [o] of rows) found[at(o)]++;
  if (status !== "all") rows = rows.filter(([o]) => at(o) === status);
  const need = new Map(rows.map(([o]) => [o.id, o.status === "archived" || at(o) === "filled" ? [] : lacks(o)])); for (const list of need.values()) for (const k of list) gaps[k]++;
  if (names[gap]) rows = rows.filter(([o]) => need.get(o.id).includes(gap));
  return { total: rows.length, page, size, found, gaps, ids: rows.slice(0, 1000).map(([o]) => o.id), rows: rows.slice((page - 1) * size, page * size) };
}

const pickIds = ids => { if (!Array.isArray(ids) || !ids.length || ids.length > MAX_BULK) throw new AppError(400, `Hãy chọn từ 1 đến ${MAX_BULK} đơn.`); return [...new Set(ids)]; };
/** Làm lần lượt từng đơn. Đơn nào không làm được thì báo lý do, các đơn khác vẫn xong. */
function eachOrder(service, ids, run) {
  const ok = [], failed = [];
  for (const id of pickIds(ids)) { try { ok.push(run(id).id); } catch (err) { if (!err.status) throw err; const o = service.byId(id); failed.push({ id, code: o ? o.code : "", reason: err.message }); } }
  return { ok: ok.length, failed };
}
function bulkEdit(service, actor, ids, patch) {
  const next = Object.fromEntries(BULK_FIELDS.filter(k => patch && patch[k] !== undefined).map(k => [k, patch[k]]));
  if (!Object.keys(next).length) throw new AppError(400, "Chưa chọn ô nào để sửa."); return eachOrder(service, ids, id => service.update(actor, id, { ...next }));
}

module.exports = { GAPS, isFilled, listPage, eachOrder, bulkEdit };
