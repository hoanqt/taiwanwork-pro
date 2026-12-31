/**
 * Nhập danh sách cán bộ từ Excel ở web hai tab. Đọc tệp chỉ để xem trước, không lưu gì; bấm tạo thì kiểm tra lại từng dòng rồi mới ghi, một dòng hỏng là không tạo dòng nào.
 * Không tạo Super Admin bằng tệp, không đọc mật khẩu trong tệp: người mới tự đặt mật khẩu bằng link dùng một lần.
 */
const { AppError } = require("./errors");
const { normalizeVi } = require("./parser");
const { MARKETS, ROLES_TWO } = require("./permissions");
const { requirePhone, requireName, UNSET } = require("./users");
const { checkZip } = require("./europe/reader");

const MAX = 200, COLUMNS = { name: ["Họ và tên", 28], phone: ["Số điện thoại", 18], role: ["Vai trò", 24], market: ["Bên làm việc", 16], title: ["Chức danh", 26] };
const HEAD = { name: /^(ho va ten|ho ten|ten|ten can bo|ten nhan vien)\b/, phone: /^(so dien thoai|dien thoai|sdt|so dt|di dong|phone)\b/, role: /^(vai tro|quyen)\b/, market: /^(ben|thi truong|mang)\b/, title: /^(chuc danh|chuc vu)\b/ };
const fold = v => normalizeVi(String(v ?? "")).replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim(), text = v => (v === null || v === undefined ? "" : String(v).replace(/\s+/g, " ").trim());
const ROLE_OF = new Map(Object.entries(ROLES_TWO).map(([k, n]) => [fold(n), k])); for (const [n, k] of [["nhan vien", "recruiter"], ["tuyen dung", "recruiter"], ["can bo tuyen dung", "recruiter"], ["cham soc", "care"], ["bien tap vien", "editor"], ["xem", "viewer"]]) ROLE_OF.set(n, k);
const MARKET_OF = new Map([["dai loan", "dai_loan"], ["chau au", "chau_au"]]);
/** Excel giữ số điện thoại như một con số nên mất số 0 ở đầu. */
const phoneText = v => { const d = String(v ?? "").replace(/\D/g, ""); return /^[1-9]\d{8}$/.test(d) ? "0" + d : d; };

class StaffImport {
  constructor({ db, audit, users, signIn }) { Object.assign(this, { db, audit, users, signIn }); }

  /** Kiểm một dòng. Trả về dòng đã hiểu, kèm error nếu chưa tạo được. seen: số điện thoại đã gặp ở dòng trên -> số dòng. */
  _check(r, line, seen) {
    const out = { line, name: text(r.name).slice(0, 80), phone: phoneText(r.phone), role: "", role_name: "", market: "", market_name: "", title: text(r.title).slice(0, 100), error: "" };
    try {
      out.name = requireName(r.name); if (!out.phone) throw new AppError(400, "Chưa ghi số điện thoại."); out.phone = requirePhone(out.phone);
      const role = Object.hasOwn(ROLES_TWO, r.role) ? r.role : ROLE_OF.get(fold(r.role)); if (!fold(r.role)) throw new AppError(400, "Chưa ghi vai trò."); if (!role) throw new AppError(400, `Không có vai trò "${text(r.role).slice(0, 40)}".`);
      if (role === "super_admin") throw new AppError(400, "Super Admin không tạo bằng tệp, hãy thêm tay ở nút Thêm tài khoản."); out.role = role; out.role_name = ROLES_TWO[role];
      const market = Object.hasOwn(MARKETS, r.market) ? r.market : MARKET_OF.get(fold(r.market)); if (!fold(r.market)) throw new AppError(400, "Chưa ghi bên làm việc."); if (!market) throw new AppError(400, "Bên làm việc ghi Đài Loan hoặc Châu Âu. Người xem cả hai bên thì đặt tay ở trang Tài khoản."); out.market = market; out.market_name = MARKETS[market];
      if (seen.has(out.phone)) throw new AppError(400, `Trùng số điện thoại với dòng ${seen.get(out.phone)}.`); seen.set(out.phone, line);
      const had = this.db.get("SELECT name FROM users WHERE phone=?", out.phone); if (had) throw new AppError(400, `Số này đã có tài khoản: ${had.name}.`);
    } catch (err) { if (!err.status) throw err; out.error = err.message; } return out;
  }

  async read(buf) {
    if (!Buffer.isBuffer(buf) || buf.length < 100 || buf.readUInt32LE(0) !== 0x04034b50) throw new AppError(400, "Hãy chọn tệp Excel đuôi .xlsx. Tệp .xls cũ thì mở bằng Excel rồi lưu lại thành .xlsx.");
    checkZip(buf); let sheets; try { sheets = await require("read-excel-file/node").default(buf); } catch { throw new AppError(400, "Không mở được tệp Excel này. Hãy lưu lại rồi thử lần nữa."); }
    for (const s of sheets) {
      const at = s.data.slice(0, 15).findIndex(r => r.some(c => HEAD.name.test(fold(c))) && r.some(c => HEAD.phone.test(fold(c)))); if (at < 0) continue;
      const cols = Object.fromEntries(Object.entries(HEAD).map(([k, re]) => [k, s.data[at].findIndex(c => re.test(fold(c)))])), seen = new Map();
      const rows = s.data.slice(at + 1).map((r, i) => ({ line: at + 2 + i, ...Object.fromEntries(Object.entries(cols).map(([k, c]) => [k, c < 0 ? "" : r[c]])) })).filter(r => text(r.name) || text(r.phone));
      if (!rows.length) throw new AppError(400, "Tệp có hàng tiêu đề nhưng chưa có người nào ở dưới."); if (rows.length > MAX) throw new AppError(400, `Mỗi lần nhập tối đa ${MAX} người, tệp này có ${rows.length}.`);
      const list = rows.map(r => this._check(r, r.line, seen)); return { rows: list, good: list.filter(r => !r.error).length, bad: list.filter(r => r.error).length };
    }
    throw new AppError(400, "Không tìm thấy hàng tiêu đề có Họ và tên, Số điện thoại. Hãy tải tệp mẫu rồi điền theo.");
  }

  /** Tạo hết hoặc không tạo ai. Trả về link đặt mật khẩu của từng người, chỉ hiện đúng một lần. */
  create(actor, rows) {
    if (!Array.isArray(rows) || !rows.length || rows.length > MAX) throw new AppError(400, `Hãy chọn từ 1 đến ${MAX} người.`);
    return this.db.tx(() => {
      const seen = new Map(), made = [];
      rows.forEach((r, i) => {
        const x = this._check(r && typeof r === "object" ? r : {}, Number(r && r.line) || i + 1, seen); if (x.error) throw new AppError(409, `Dòng ${x.line}, ${x.name || "chưa có tên"}: ${x.error} Chưa tạo tài khoản nào.`);
        const u = this.users.add(actor, { name: x.name, phone: x.phone, role: x.role, market: x.market, title: x.title }, UNSET); made.push({ id: u.id, role_name: u.role_name, ...this.signIn.makeLink(actor, u.id) });
      });
      this.audit.write(actor, "Nhập danh sách cán bộ từ Excel", `${made.length} tài khoản`); return { made };
    });
  }
}

/** Tệp mẫu: trang đầu để điền, trang sau ghi các giá trị được dùng. Không kèm người ví dụ, để không ai lỡ tạo tài khoản giả. */
async function template() {
  const writeXlsx = require("write-excel-file/node"), write = writeXlsx.default || writeXlsx, bold = value => ({ value, type: String, fontWeight: "bold" }), cell = value => ({ value, type: String }), roles = Object.entries(ROLES_TWO).filter(([k]) => k !== "super_admin").map(([, n]) => n);
  const out = await write([
    { sheet: "Danh sách cán bộ", data: [Object.values(COLUMNS).map(([n]) => bold(n))], columns: Object.values(COLUMNS).map(([, width]) => ({ width })), stickyRowsCount: 1 },
    { sheet: "Cách điền", data: [[bold("Cột"), bold("Ghi gì")], ...[["Họ và tên", "Bắt buộc"], ["Số điện thoại", "Bắt buộc, dùng để đăng nhập, mỗi người một số"], ["Vai trò", `Bắt buộc, ghi một trong: ${roles.join(", ")}`], ["Bên làm việc", "Bắt buộc, ghi Đài Loan hoặc Châu Âu"], ["Chức danh", "Không bắt buộc, hiện cho khách nếu người đó hiện trên web"], ["Mật khẩu", "Không ghi vào tệp. Web tạo link để từng người tự đặt"]].map(r => r.map(cell))], columns: [{ width: 18 }, { width: 110 }] }
  ]);
  return Buffer.isBuffer(out) ? out : out.toBuffer();
}
module.exports = { StaffImport, template };
