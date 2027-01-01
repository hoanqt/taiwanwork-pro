const writeXlsx = require("write-excel-file/node");
const write = writeXlsx.default || writeXlsx;

const STATUS = { running: "Đang quét", done: "Hoàn tất", cancelled: "Đã hủy", error: "Lỗi", interrupted: "Bị ngắt", partial: "Thiếu một phần", skipped: "Bỏ qua", waiting: "Chờ" };
const vn = iso => (iso ? new Date(Date.parse(iso) + 7 * 3600e3).toISOString().slice(0, 16).replace("T", " ") : "");

async function scansToXlsx(scans) {
  const head = ["Lần quét", "Bắt đầu", "Kết thúc", "Người quét", "Nhóm", "Trạng thái", "Tin đã đọc", "Đơn quét được", "Đã đăng", "Trùng", "Chờ duyệt", "Hết hạn", "Lỗi", "Ghi chú"];
  const rows = [head.map(value => ({ value, fontWeight: "bold" }))];
  const line = (s, name, status, g, note) => [s.id, vn(s.started_at), vn(s.finished_at), s.user_name, name, STATUS[status] || status, g.messages, g.found, g.published, g.duplicate, g.pending, g.expired, g.error, note]
    .map(value => (typeof value === "number" ? { value, type: Number } : { value: String(value || ""), type: String }));
  for (const s of scans) { for (const g of s.groups) rows.push(line(s, g.name, g.status, g, g.note)); rows.push(line(s, "TỔNG", s.status, s.total, s.message).map(c => ({ ...c, fontWeight: "bold" }))); }
  const out = await write(rows, { columns: [9, 17, 17, 20, 32, 14, 11, 14, 9, 8, 11, 9, 7, 45].map(width => ({ width })), stickyRowsCount: 1, sheet: "Lịch sử quét" });
  return toBuffer(out);
}
const toBuffer = out => (Buffer.isBuffer(out) ? out : out.toBuffer ? out.toBuffer() : new Promise((res, rej) => { const b = []; out.on("data", c => b.push(c)); out.on("end", () => res(Buffer.concat(b))); out.on("error", rej); }));

/** Danh sách khách. Mọi ô đều ghi kiểu chữ nên tên khách không thể thành công thức. */
async function leadsToXlsx(list) {
  const head = ["Số", "Ngày để lại số", "Họ tên", "Điện thoại", "Bước", "Cán bộ", "Đơn quan tâm", "Muốn được gọi", "Hạn gọi", "Gọi lần đầu", "Nguồn", "Nhận tin đơn mới", "Đồng ý lúc"], dates = new Set([1, 8, 9, 12]);
  const rows = [head.map(value => ({ value, fontWeight: "bold" })), ...list.map(r => r.map((v, i) => ({ value: dates.has(i) ? vn(v) : String(v ?? ""), type: String })))];
  return toBuffer(await write(rows, { columns: [7, 17, 26, 15, 14, 22, 44, 26, 17, 17, 18, 16, 17].map(width => ({ width })), stickyRowsCount: 1, sheet: "Khách hàng" }));
}

/** Một bảng bất kỳ của trang Số liệu. Số giữ kiểu số để cộng được, còn lại ghi kiểu chữ nên không ô nào thành công thức. */
async function toXlsx(head, rows, sheet) {
  const size = head.map((h, i) => Math.min(48, Math.max(9, String(h).length + 2, ...rows.slice(0, 200).map(r => String(r[i] ?? "").length + 2)))), cells = [head.map(value => ({ value, fontWeight: "bold" })), ...rows.map(r => r.map(v => (typeof v === "number" ? { value: v, type: Number } : { value: String(v ?? ""), type: String })))];
  return toBuffer(await write(cells, { columns: size.map(width => ({ width })), stickyRowsCount: 1, sheet }));
}
/** CSV có dấu đầu tệp để Excel đọc đúng tiếng Việt. Ô chữ bắt đầu bằng dấu của công thức thì thêm dấu nháy, tránh Excel tự tính. */
const toCsv = rows => Buffer.from("\ufeff" + rows.map(r => r.map(v => { const t = typeof v === "number" ? String(v) : String(v ?? "").replace(/^(?=[=+\-@\t\r])/, "'"); return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; }).join(",")).join("\r\n"), "utf8");

module.exports = { scansToXlsx, leadsToXlsx, toXlsx, toCsv };
