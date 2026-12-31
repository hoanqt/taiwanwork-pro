/**
 * Nối Zalo khi chỉ có một điện thoại. Zalo không nhận mã QR quét trên cùng một máy (lỗi 18020), nhưng bản web của Zalo vẫn cho
 * đăng nhập bằng số điện thoại và mật khẩu. Người dùng tự đăng nhập trên đúng trang chat.zalo.me trong Firefox của mình, làm đủ các
 * bước xác minh Zalo hỏi, rồi chép phiên đăng nhập đó (cookie) sang đây. Web này không hỏi, không thấy và không giữ mật khẩu.
 *
 * Phiên là chìa khóa vào nick: không in ra nhật ký, không đưa vào câu báo lỗi, không trả lại cho trình duyệt.
 */
const crypto = require("crypto");
const { AppError } = require("../errors");

/** Firefox trên Android ở chế độ trang cho máy tính tự giới thiệu như thế này; phiên sinh ra ở đó nên dùng tiếp đúng kiểu đó. */
const AGENT = "Mozilla/5.0 (X11; Linux x86_64; rv:146.0) Gecko/20100101 Firefox/146.0";
const LOGGED_IN = ["zpw_sek", "zpsid"], MAX = 100, bare = d => String(d || "").trim().replace(/^\./, "").toLowerCase();
const ours = d => d === "zalo.me" || d.endsWith(".zalo.me");

/** Cookie-Editor xuất được ba kiểu: JSON, Netscape (mỗi dòng một cookie, cách bằng dấu tab), Header String (tên=giá trị; ...). */
function list(text) {
  if (/^[[{]/.test(text)) { try { const j = JSON.parse(text), a = Array.isArray(j) ? j : j.cookies; return Array.isArray(a) ? a.filter(c => c && typeof c === "object").map(c => ({ ...c, name: c.name || c.key })) : []; } catch { return []; } }
  const rows = text.split(/\r?\n/).map(l => l.replace(/^#HttpOnly_/, "").split("\t")).filter(c => c.length === 7);
  if (rows.length) return rows.map(([domain, , path, secure, , name, value]) => ({ domain, path, secure: secure === "TRUE", name, value }));
  return text.split(";").map(p => p.trim().match(/^([\w.-]+)=(\S*)$/)).filter(Boolean).map(([, name, value]) => ({ domain: "zalo.me", name, value }));
}

/** Đoạn dán vào thành thông tin để nối Zalo. Chỉ giữ cookie của zalo.me, bỏ hết phần của trang khác. */
function readPasted(text) {
  const all = list(String(text || "").trim()), cookie = all.map(c => ({ name: String(c.name || ""), value: String(c.value ?? ""), domain: bare(c.domain) || "chat.zalo.me", path: String(c.path || "/"), secure: c.secure !== false, httpOnly: !!c.httpOnly }))
    .filter(c => ours(c.domain) && /^[\w.-]{1,80}$/.test(c.name) && c.value.length <= 4096 && !/[\s;]/.test(c.value)).slice(0, MAX);
  if (!cookie.length) throw new AppError(400, all.length ? "Đoạn vừa dán là của trang khác, không phải của Zalo. Mở thẻ chat.zalo.me trong Firefox rồi chép lại." : "Đoạn vừa dán không phải phiên đăng nhập Zalo. Trong Cookie-Editor bấm Export, chọn JSON, rồi quay lại dán.", "NOT_A_SESSION");
  if (!cookie.some(c => c.value && LOGGED_IN.includes(c.name))) throw new AppError(400, "Zalo trong Firefox chưa đăng nhập xong. Đăng nhập tới khi thấy danh sách trò chuyện rồi chép lại.", "NOT_LOGGED_IN");
  return { cookie, userAgent: AGENT, imei: `${crypto.randomUUID()}-${crypto.createHash("md5").update(AGENT).digest("hex")}` };
}

module.exports = { readPasted };
