const crypto = require("crypto");
const { AppError } = require("./errors");
const { isUniqueError } = require("./db");
const { ROLES, MARKETS, permissionsOf, seesAll, inMarket, marketsOf } = require("./permissions");
const { REGIONS } = require("./constants");
const { hashPassword, verifyPassword, assertStrongPassword, newToken, hashToken, RateLimiter } = require("./security");

const SESSION_HOURS = 12;
const REMEMBER_HOURS = 30 * 24; // người dùng tự chọn giữ đăng nhập trên điện thoại của mình
const COLORS = ["#0c414d", "#0f766e", "#b45309", "#9f1239", "#1d4ed8", "#6d28d9"];

function normalizePhone(raw) {
  let d = String(raw || "").replace(/\D/g, "");
  if (d.startsWith("84") && d.length === 11) d = "0" + d.slice(2);
  return d;
}

function requirePhone(raw) {
  const d = normalizePhone(raw);
  if (!/^0\d{8,10}$/.test(d)) throw new AppError(400, "Số điện thoại không hợp lệ (ví dụ 09xxxxxxxx).");
  return d;
}

function requireName(raw) {
  const n = String(raw || "").trim().replace(/\s+/g, " ");
  if (n.length < 2 || n.length > 80) throw new AppError(400, "Họ tên phải từ 2 đến 80 ký tự.");
  return n;
}

function cleanUrl(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  try {
    const u = new URL(s);
    if (u.protocol !== "https:") throw new Error();
    return u.toString().slice(0, 300);
  } catch { throw new AppError(400, "Link Facebook phải bắt đầu bằng https://"); }
}

const cleanRegions = v => (Array.isArray(v) ? v.filter(r => REGIONS[r]) : []);
/** Nhật ký về một tài khoản thuộc bên của tài khoản đó. */
const sideOf = market => (market === "chau_au" ? "chau_au" : "dai_loan");
const roleName = u => (u.role === "manager" && u.market === "all" ? "Quản lý web" : ROLES[u.role]);
const initials = name => name.split(/\s+/).slice(-2).map(w => w[0]).join("").toUpperCase();

class UserService {
  /** markets: những bên có trong web này. Web chính chỉ có Đài Loan, web hai tab có cả hai, xem server/webs.js. */
  constructor({ db, audit, now = Date.now, markets = Object.keys(MARKETS) }) {
    this.db = db; this.audit = audit; this.now = now; this.markets = markets;
    this.loginByPhone = new RateLimiter({ max: 5, windowMs: 15 * 60e3, now });
    this.loginByIp = new RateLimiter({ max: 30, windowMs: 15 * 60e3, now });
    this.loginAnywhere = new RateLimiter({ max: 60, windowMs: 15 * 60e3, now });
  }

  // ---------- Hiển thị ----------
  staffView(u) {
    return {
      id: u.id, phone: u.phone, name: u.name, role: u.role, role_name: roleName(u), market: seesAll(u) ? "all" : u.market, status: u.status,
      must_change_password: !!u.must_change_password, title: u.title, facebook_url: u.facebook_url,
      regions: JSON.parse(u.regions_json), bio: u.bio, working_hours: u.working_hours,
      show_public: !!u.show_public, takes_leads: !!u.takes_leads, ...(this.markets.length > 1 ? { see_sources: !!u.see_sources, see_personal: !!u.see_personal } : {}), last_login_at: u.last_login_at, created_at: u.created_at
    };
  }
  publicView(u) {
    return {
      id: u.id, name: u.name, initials: initials(u.name), title: u.title || "Cán bộ tư vấn",
      facebook_url: u.facebook_url, regions: JSON.parse(u.regions_json), bio: u.bio, working_hours: u.working_hours,
      avatar_color: COLORS[parseInt(crypto.createHash("md5").update(u.id).digest("hex").slice(0, 4), 16) % COLORS.length]
    };
  }
  meView(u) { return { ...this.staffView(u), permissions: permissionsOf(u.role), markets: this.sidesOf(u) }; }
  sidesOf(u) { return marketsOf(u).filter(m => this.markets.includes(m)); }

  byId(id) { return this.db.get("SELECT * FROM users WHERE id=?", id); }
  list() { return this.db.all("SELECT * FROM users ORDER BY status, name").map(u => this.staffView(u)); }
  /** Tài khoản làm được việc của một trong các bên này. */
  listFor(markets) { return this.db.all("SELECT * FROM users ORDER BY status, name").filter(u => markets.some(m => inMarket(u, m))).map(u => this.staffView(u)); }
  listPublic(market = "dai_loan") {
    return this.db.all("SELECT * FROM users WHERE status='active' AND show_public=1 ORDER BY name").filter(u => inMarket(u, market)).map(u => this.publicView(u));
  }
  /** Người phụ trách đơn, kể cả khi không nằm trong danh sách cán bộ trên web. Không kèm số điện thoại: khách bấm Liên hệ mới lấy số qua /public/contact. */
  officersForOrders(market = "dai_loan") {
    return new Map(this.db.all("SELECT * FROM users WHERE status='active'").filter(u => inMarket(u, market)).map(u => [u.id, this.publicView(u)]));
  }
  /** Người được giao đơn, nhóm hay khách của bên nào thì phải làm ở bên đó. */
  assertOfficer(id, market) {
    const u = id ? this.byId(id) : null; if (!id) return null;
    if (!u || u.status !== "active") throw new AppError(400, "Cán bộ phụ trách không tồn tại hoặc đang bị khóa.");
    if (!inMarket(u, market)) throw new AppError(400, `Cán bộ này không làm bên ${MARKETS[market]}.`);
    return u;
  }
  hasAnyAdmin() { return !!this.db.get("SELECT 1 AS x FROM users WHERE role='super_admin' LIMIT 1"); }

  // ---------- Phiên đăng nhập ----------
  createSession(user, { ip = "", userAgent = "", remember = false } = {}) {
    const token = newToken(), hours = remember ? REMEMBER_HOURS : SESSION_HOURS;
    const t = this.now();
    this.db.insert("sessions", {
      token_hash: hashToken(token), user_id: user.id, created_at: new Date(t).toISOString(),
      last_seen_at: new Date(t).toISOString(), expires_at: new Date(t + hours * 3600e3).toISOString(), hours,
      ip, user_agent: String(userAgent).slice(0, 200)
    });
    return token;
  }

  /** Mỗi yêu cầu đều đọc lại vai trò và trạng thái từ database. */
  authenticate(token) {
    if (!token) return null;
    const h = hashToken(token);
    const row = this.db.get("SELECT u.*, s.expires_at AS s_exp, s.last_seen_at AS s_seen, s.hours AS s_hours FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=?", h);
    if (!row) return null;
    const t = this.now();
    if (new Date(row.s_exp).getTime() <= t || row.status !== "active") {
      this.db.run("DELETE FROM sessions WHERE token_hash=?", h);
      return null;
    }
    if (t - new Date(row.s_seen).getTime() > 5 * 60e3) {
      this.db.run("UPDATE sessions SET last_seen_at=?, expires_at=? WHERE token_hash=?",
        new Date(t).toISOString(), new Date(t + row.s_hours * 3600e3).toISOString(), h);
    }
    const { s_exp, s_seen, s_hours, ...user } = row;
    return user;
  }

  async login({ phone, password, remember = false, ip = "", userAgent = "" }) {
    const digits = normalizePhone(phone);
    if (!digits || !password) throw new AppError(400, "Vui lòng nhập số điện thoại và mật khẩu.");
    // Khóa theo cặp số điện thoại + địa chỉ mạng để người lạ không khóa được tài khoản của bạn từ nơi khác.
    const pair = `${digits}|${ip}`;
    const limits = [[this.loginByPhone, pair], [this.loginByIp, ip], [this.loginAnywhere, digits]];
    for (const [lim, key] of limits) {
      if (lim.blocked(key)) {
        throw new AppError(429, `Bạn đã nhập sai nhiều lần. Vui lòng thử lại sau ${lim.retryMinutes(key)} phút.`, "TOO_MANY_ATTEMPTS");
      }
    }
    // Đếm trước khi kiểm tra để nhiều yêu cầu song song không vượt giới hạn.
    for (const [lim, key] of limits) lim.hit(key);
    const user = this.db.get("SELECT * FROM users WHERE phone=?", digits);
    const ok = await verifyPassword(password, user ? user.password_hash : DUMMY_HASH);
    if (!user || !ok) throw new AppError(401, "Số điện thoại hoặc mật khẩu không đúng.", "BAD_LOGIN");
    if (user.status !== "active") throw new AppError(403, "Tài khoản đang bị khóa. Vui lòng liên hệ quản trị viên.", "LOCKED");
    for (const [lim, key] of limits) lim.reset(key);
    if (!this.sidesOf(user).length) throw new AppError(403, "Tài khoản này làm bên Châu Âu. Hãy đăng nhập ở trang quản trị của web hai tab: /hai-ben/admin.html", "OTHER_WEB");
    this.db.run("UPDATE users SET last_login_at=? WHERE id=?", new Date(this.now()).toISOString(), user.id);
    this.audit.write({ ...user, ip }, "Đăng nhập");
    return { token: this.createSession(user, { ip, userAgent, remember }), user: this.meView(this.byId(user.id)) };
  }

  // ---------- Super Admin sang quản trị web kia, khỏi đăng nhập lại ----------
  /**
   * Hai web hai kho tài khoản. Tài khoản có từ lúc tách web thì mã và số điện thoại ở hai nơi giống nhau nên biết chắc là một người.
   * Bên được hỏi tự kiểm lại trong kho của mình: đúng mã, đúng số, đang là Super Admin và không bị khóa thì mới mở phiên.
   */
  serve(wire) {
    wire.on("user.open", v => {
      const u = v && this.byId(String(v.id)); if (!u || u.phone !== v.phone || u.role !== "super_admin" || u.status !== "active" || u.must_change_password) throw new AppError(403, "Web kia chưa nhận ra tài khoản này. Mở trang quản trị của web đó rồi đăng nhập bằng mật khẩu.", "NO_MATCH");
      this.db.run("UPDATE users SET last_login_at=? WHERE id=?", new Date(this.now()).toISOString(), u.id); this.audit.write({ ...u, ip: v.ip }, "Đăng nhập", "từ trang quản trị của web kia"); return { token: this.createSession(u, { ip: v.ip, userAgent: v.userAgent, remember: v.remember === true }) };
    });
  }
  /** user đã qua kiểm quyền users.manage ở web này. Phiên mới giữ lâu như phiên đang dùng. */
  openOther(wire, user, { token, ip = "", userAgent = "" }) {
    const s = this.db.get("SELECT hours FROM sessions WHERE token_hash=?", hashToken(token || "")); return wire.ask("user.open", { id: user.id, phone: user.phone, ip, userAgent: String(userAgent).slice(0, 200), remember: !!s && s.hours > SESSION_HOURS }, { timeout: 8000 });
  }

  logout(token) { this.db.run("DELETE FROM sessions WHERE token_hash=?", hashToken(token)); }
  purgeSessions() { this.db.run("DELETE FROM sessions WHERE expires_at < ?", new Date(this.now()).toISOString()); }

  /** Hỏi lại mật khẩu trước việc quan trọng, kể cả khi đang đăng nhập. */
  async confirmPassword(user, password, wrong = "Mật khẩu không đúng.") {
    const key = "pw:" + user.id;
    if (this.loginByPhone.blocked(key)) throw new AppError(429, `Nhập sai nhiều lần. Thử lại sau ${this.loginByPhone.retryMinutes(key)} phút.`);
    this.loginByPhone.hit(key);
    if (!(await verifyPassword(password, user.password_hash))) throw new AppError(400, wrong);
    this.loginByPhone.reset(key);
  }

  async changePassword(user, { current, next }, keepToken) {
    await this.confirmPassword(user, current, "Mật khẩu hiện tại không đúng.");
    if (current === next) throw new AppError(400, "Mật khẩu mới phải khác mật khẩu hiện tại.");
    assertStrongPassword(next, user.phone);
    const hash = await hashPassword(next);
    this.db.tx(() => {
      this.db.update("users", { password_hash: hash, must_change_password: 0, updated_at: new Date().toISOString() }, "id=?", user.id);
      this.db.run("DELETE FROM sessions WHERE user_id=? AND token_hash<>?", user.id, hashToken(keepToken || ""));
      this.audit.write(user, "Đổi mật khẩu của mình");
    });
  }

  // ---------- Quản lý tài khoản ----------
  /** "all" là Quản lý web: thấy cả hai bên. Chủ dự án quyết ngày 26/12/2026: ngoài Super Admin chỉ một người được quyền này. */
  _checkMarket(market, role, exceptId = "") {
    if (market !== "all" && !this.markets.includes(market)) throw new AppError(400, this.markets.length > 1 ? "Hãy chọn bên làm việc: Đài Loan hoặc Châu Âu." : "Web này chỉ có bên Đài Loan. Cán bộ bên Châu Âu thêm ở trang quản trị của web hai tab.");
    if (market !== "all" || role === "super_admin") return market;
    if (role !== "manager") throw new AppError(400, "Chỉ tài khoản vai trò Quản lý mới được xem cả hai bên.");
    const other = this.db.get("SELECT name FROM users WHERE market='all' AND role='manager' AND status='active' AND id<>?", exceptId);
    if (other) throw new AppError(409, `${other.name} đang là Quản lý web. Chỉ một người được xem cả hai bên, hãy đổi bên của người đó trước.`, "WEB_MANAGER_TAKEN");
    return market;
  }
  async create(actor, data, { firstAdmin = false, passwordHash = null, mustChange = true } = {}) {
    const phone = requirePhone(data.phone);
    const name = requireName(data.name);
    if (!ROLES[data.role]) throw new AppError(400, "Vai trò không hợp lệ.");
    const market = this._checkMarket(data.market === undefined ? "dai_loan" : data.market, data.role);
    if (!passwordHash) { assertStrongPassword(data.password, phone); passwordHash = await hashPassword(data.password); }
    const now = new Date().toISOString();
    const row = {
      id: "u_" + crypto.randomBytes(8).toString("hex"), phone, name, role: data.role, market, status: "active",
      password_hash: passwordHash, must_change_password: mustChange && !firstAdmin ? 1 : 0,
      title: String(data.title || "").trim().slice(0, 100), facebook_url: cleanUrl(data.facebook_url),
      regions_json: JSON.stringify(cleanRegions(data.regions)), bio: String(data.bio || "").trim().slice(0, 500),
      working_hours: String(data.working_hours || "").trim().slice(0, 60), show_public: data.show_public === true, takes_leads: (data.takes_leads === undefined ? data.role === "recruiter" : data.takes_leads === true) ? 1 : 0,
      created_at: now, updated_at: now
    };
    try {
      this.db.tx(() => {
        if (firstAdmin && this.hasAnyAdmin()) throw new AppError(409, "Hệ thống đã được thiết lập trước đó.");
        this.db.insert("users", row);
        this.audit.write(actor || { id: row.id, name }, firstAdmin ? "Thiết lập Super Admin đầu tiên" : "Tạo tài khoản", `${name} (${phone})`, null, { role: row.role, market }, sideOf(market));
      });
    } catch (err) {
      if (isUniqueError(err)) throw new AppError(409, "Số điện thoại này đã có tài khoản.");
      throw err;
    }
    return this.staffView(this.byId(row.id));
  }

  _activeAdmins() { return this.db.get("SELECT COUNT(*) AS n FROM users WHERE role='super_admin' AND status='active'").n; }

  update(actor, id, patch) {
    return this.db.tx(() => {
      const cur = this.byId(id);
      if (!cur) throw new AppError(404, "Không tìm thấy tài khoản.");
      const next = {};
      if (patch.name !== undefined) next.name = requireName(patch.name);
      if (patch.phone !== undefined) next.phone = requirePhone(patch.phone);
      if (patch.title !== undefined) next.title = String(patch.title).trim().slice(0, 100);
      if (patch.facebook_url !== undefined) next.facebook_url = cleanUrl(patch.facebook_url);
      if (patch.regions !== undefined) next.regions_json = JSON.stringify(cleanRegions(patch.regions));
      if (patch.bio !== undefined) next.bio = String(patch.bio).trim().slice(0, 500);
      if (patch.working_hours !== undefined) next.working_hours = String(patch.working_hours).trim().slice(0, 60);
      if (patch.show_public !== undefined) next.show_public = patch.show_public === true ? 1 : 0;
      if (patch.takes_leads !== undefined) next.takes_leads = patch.takes_leads === true ? 1 : 0;
      // Hai quyền riêng của web hai tab (source-lock.js). Đổi vai trò hay đổi bên thì thu lại, muốn giữ phải cấp lại.
      const grants = this.markets.length > 1 ? ["see_sources", "see_personal"] : [], moved = (patch.role !== undefined && patch.role !== cur.role) || (patch.market !== undefined && patch.market !== cur.market);
      for (const k of grants) { const v = patch[k] !== undefined ? (patch[k] === true ? 1 : 0) : moved ? 0 : cur[k]; if (v !== cur[k]) next[k] = v; }
      if (patch.role !== undefined && patch.role !== cur.role) {
        if (!ROLES[patch.role]) throw new AppError(400, "Vai trò không hợp lệ.");
        if (id === actor.id) throw new AppError(403, "Bạn không thể tự đổi vai trò của mình.");
        next.role = patch.role;
      }
      if (patch.status !== undefined && patch.status !== cur.status) {
        if (!["active", "locked"].includes(patch.status)) throw new AppError(400, "Trạng thái không hợp lệ.");
        if (id === actor.id) throw new AppError(403, "Bạn không thể tự khóa tài khoản của mình.");
        next.status = patch.status;
      }
      if (patch.market !== undefined && patch.market !== cur.market) next.market = patch.market;
      const role = next.role || cur.role;
      if (next.market || next.role || next.status === "active") { const m = next.market || cur.market; this._checkMarket(m, role, id); }
      if (!Object.keys(next).length) return this.staffView(cur);
      try {
        this.db.update("users", { ...next, updated_at: new Date().toISOString() }, "id=?", id);
      } catch (err) {
        if (isUniqueError(err)) throw new AppError(409, "Số điện thoại này đã có tài khoản.");
        throw err;
      }
      if (this._activeAdmins() < 1) throw new AppError(409, "Phải còn ít nhất một Super Admin đang hoạt động.", "LAST_ADMIN");
      if (next.status === "locked") this.db.run("DELETE FROM sessions WHERE user_id=?", id);
      const before = {}; for (const k of Object.keys(next)) before[k] = cur[k];
      const action = next.status === "locked" ? "Khóa tài khoản" : next.status === "active" ? "Mở khóa tài khoản" : next.role ? "Đổi vai trò" : next.market ? "Đổi bên làm việc" : next.see_sources !== undefined || next.see_personal !== undefined ? "Đổi quyền xem nguồn, dữ liệu cá nhân của tài khoản" : "Sửa tài khoản";
      this.audit.write(actor, action, `${cur.name} (${cur.phone})`, before, next, sideOf(next.market || cur.market));
      return this.staffView(this.byId(id));
    });
  }

  updateOwnProfile(user, patch) {
    const allowed = {};
    for (const k of ["name", "title", "facebook_url", "regions", "bio", "working_hours"]) if (patch[k] !== undefined) allowed[k] = patch[k];
    this.update(user, user.id, allowed);
    return this.meView(this.byId(user.id));
  }

  async resetPassword(actor, id, password) {
    const u = this.byId(id);
    if (!u) throw new AppError(404, "Không tìm thấy tài khoản.");
    if (id === actor.id) throw new AppError(400, "Hãy dùng mục Đổi mật khẩu cho tài khoản của bạn.");
    assertStrongPassword(password, u.phone);
    const hash = await hashPassword(password);
    this.db.tx(() => {
      this.db.update("users", { password_hash: hash, must_change_password: 1, updated_at: new Date().toISOString() }, "id=?", id);
      this.db.run("DELETE FROM sessions WHERE user_id=?", id);
      this.audit.write(actor, "Đặt lại mật khẩu", `${u.name} (${u.phone})`, null, null, sideOf(u.market));
    });
    this.loginAnywhere.reset(u.phone);
  }

  // ---------- Đăng ký làm cán bộ ----------
  async apply(data) {
    const phone = requirePhone(data.phone);
    const name = requireName(data.name);
    assertStrongPassword(data.password, phone);
    const hash = await hashPassword(data.password);
    // Trả cùng một thông báo dù số đã có tài khoản hay chưa, để người ngoài không dò được danh sách cán bộ.
    if (this.db.get("SELECT 1 AS x FROM users WHERE phone=?", phone)) return;
    try {
      this.db.insert("applications", {
        id: "a_" + crypto.randomBytes(8).toString("hex"), name, phone, regions_json: JSON.stringify(cleanRegions(data.regions)),
        note: String(data.note || "").trim().slice(0, 500), password_hash: hash, created_at: new Date().toISOString()
      });
    } catch (err) { if (!isUniqueError(err)) throw err; }
  }
  listApplications() {
    return this.db.all("SELECT * FROM applications ORDER BY status='pending' DESC, created_at DESC LIMIT 200")
      .map(({ password_hash, regions_json, ...a }) => ({ ...a, regions: JSON.parse(regions_json) }));
  }
  pendingApplications() { return this.db.get("SELECT COUNT(*) AS n FROM applications WHERE status='pending'").n; }

  async approveApplication(actor, id, role, market) {
    const a = this.db.get("SELECT * FROM applications WHERE id=?", id);
    if (!a) throw new AppError(404, "Không tìm thấy hồ sơ đăng ký.");
    if (a.status !== "pending") throw new AppError(409, "Hồ sơ này đã được xử lý.");
    const created = await this.create(actor, { phone: a.phone, name: a.name, role, market, regions: JSON.parse(a.regions_json) }, { passwordHash: a.password_hash, mustChange: false });
    this.db.update("applications", { status: "approved", reviewed_by: actor.name, reviewed_at: new Date().toISOString() }, "id=?", id);
    return created;
  }
  rejectApplication(actor, id, reason) {
    const n = this.db.update("applications", {
      status: "rejected", reject_reason: String(reason || "").trim().slice(0, 300), reviewed_by: actor.name, reviewed_at: new Date().toISOString()
    }, "id=? AND status='pending'", id);
    if (!n) throw new AppError(409, "Hồ sơ không tồn tại hoặc đã được xử lý.");
    this.audit.write(actor, "Từ chối đăng ký cán bộ", id, null, { reason });
  }
}

// Hash giả để thời gian phản hồi giống nhau khi số điện thoại không tồn tại.
const DUMMY_HASH = `scrypt$${"00".repeat(16)}$${"00".repeat(64)}`;

module.exports = { UserService, normalizePhone };
