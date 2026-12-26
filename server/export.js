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

module.exports = { scansToXlsx, leadsToXlsx };
