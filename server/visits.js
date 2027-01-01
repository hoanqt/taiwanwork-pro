/**
 * Đếm lượt xem, lượt bấm của khách, chỉ có ở web hai tab (lần 7, chủ dự án duyệt lúc 01:22 ngày 01/01/2027).
 * Chỉ cộng con số theo ngày. Không nhận, không ghi địa chỉ mạng, máy, tài khoản, câu khách gõ hay số điện thoại; vì vậy không biết ai đã xem gì.
 * Trang khách gom các lượt bấm rồi gửi một lần (dem() trong public-hai-ben/tim-hop.js). Tên con số nào không có trong KEYS, LOC, OF_ORDER thì bỏ.
 */
const { MARKETS } = require("./permissions");

const DAY = 86400e3, KEEP_DAYS = 400, vnDate = t => new Date(t + 7 * 3600e3).toISOString().slice(0, 10);
/** Con số chung của cả trang. */
const KEYS = { form_mo: "Mở form Đăng ký tư vấn", form_ten: "Đã điền tên", form_so: "Đã điền số điện thoại", form_ok: "Đã tích ô đồng ý", noi: "Tìm bằng giọng nói", so_sanh: "So sánh đơn", tim: "Lượt tìm", tim_0: "Tìm không ra đơn nào", chup: "Chụp tờ rơi", phan_anh: "Mở khung phản ánh" };
/** Con số của từng đơn. lien_he, form_gui do máy chủ tự đếm lúc trả số hay nhận khách, trang khách không gửi được. */
const OF_ORDER = { xem: "Xem đơn", zalo: "Bấm Nhắn Zalo" }, OF_SERVER = { lien_he: "Bấm Liên hệ", form_gui: "Gửi Đăng ký tư vấn" };
/** Bộ lọc: tên trong S, NEEDS của trang khách và tên dễ hiểu. Chữ L đứng đầu là nút lọc nhanh trên danh sách (LENS). */
const LOC = {
  region: "Khu vực", county: "Huyện, thành phố", country: "Nước", city: "Thành phố", industry: "Ngành nghề", base: "Mức lương", fee: "Chi phí", edu: "Học vấn", soon: "Lịch thi tuyển", fly: "Dự kiến bay", closed: "Đơn đã ngừng tuyển",
  home: "Miễn phí chỗ ở", extend: "Được gia hạn hợp đồng", fastFlight: "Bay nhanh", couple: "Nhận vợ chồng", tattoo: "Nhận hình xăm", noExp: "Không cần kinh nghiệm", returnee: "Nhận người đi về rồi", lowFee: "Phí thấp", short: "Nhận thấp bé",
  Lfit: "Hợp với tôi", Lnew: "Mới đăng", Lurgent: "Tuyển gấp", Lfly: "Bay nhanh", Lsoon: "Sắp thi tuyển", Lopen: "Còn hạn", Lnoexp: "Không cần kinh nghiệm"
};

/** Chỗ bấm bị lỗi, chỉ đếm theo nơi. Không nhận câu báo lỗi, địa chỉ trang hay loại máy. */
const LOI = { tim: "danh sách, tìm kiếm", don: "trang đơn", form: "form đăng ký", tro: "khung trợ lý" };

class VisitCounter {
  /** see: { dai_loan: id => có đang hiện với khách không, chau_au: ... }; title: tên đơn theo bên. */
  constructor({ db, services, now = Date.now }) { Object.assign(this, { db, services, now }); }
  add(side, key, n = 1) { this.db.run("INSERT INTO guest_counts (day,side,key,n) VALUES (?,?,?,?) ON CONFLICT(day,side,key) DO UPDATE SET n=n+excluded.n", vnDate(this.now()), side, key, n); }
  /** Một lần gửi của trang khách: { "xem:12": 1, tim: 2, "loc:region": 1 }. Mỗi con số cộng nhiều nhất 20, tối đa 60 loại; đơn không còn hiện với khách thì bỏ. */
  take(side, n) {
    if (!n || typeof n !== "object" || Array.isArray(n)) return 0; let done = 0;
    this.db.tx(() => {
      for (const [k, v] of Object.entries(n).slice(0, 60)) {
        const c = Math.min(20, Math.floor(Number(v))); if (!(c > 0)) continue; const m = /^([a-z_]{2,12}):([A-Za-z0-9]{1,12})$/.exec(k);
        const ok = m ? (m[1] === "loc" ? Object.hasOwn(LOC, m[2]) : m[1] === "loi" ? Object.hasOwn(LOI, m[2]) : Object.hasOwn(OF_ORDER, m[1]) && /^\d{1,9}$/.test(m[2]) && this._shown(side, Number(m[2]))) : Object.hasOwn(KEYS, k);
        if (ok) { this.add(side, k, c); done++; }
      }
    });
    return done;
  }
  _shown(side, id) { const o = this.services[side].byId(id); return !!o && ["published", "closed"].includes(o.status); }
  purge() { this.db.run("DELETE FROM guest_counts WHERE day<?", vnDate(this.now() - KEEP_DAYS * DAY)); }

  /** Số liệu của từng bên trong 1, 7 hay 30 ngày gần nhất. */
  report(sides, days = 7) {
    days = [1, 7, 30].includes(days) ? days : 7; const from = vnDate(this.now() - (days - 1) * DAY);
    return { days, from, sides: sides.map(side => {
      const rows = this.db.all("SELECT key, SUM(n) AS n FROM guest_counts WHERE side=? AND day>=? GROUP BY key", side, from), of = k => (rows.find(r => r.key === k) || { n: 0 }).n, each = p => rows.filter(r => r.key.startsWith(`${p}:`)).map(r => [r.key.slice(p.length + 1), r.n]), sum = p => each(p).reduce((a, [, n]) => a + n, of(p));
      const orders = new Map(); for (const p of [...Object.keys(OF_ORDER), ...Object.keys(OF_SERVER)]) for (const [id, n] of each(p)) orders.set(id, { ...(orders.get(id) || {}), [p]: n });
      const list = [...orders].map(([id, x]) => { const o = this.services[side].byId(Number(id)); return o && { id: o.id, title: o.title, code: o.code, live: o.status === "published", xem: x.xem || 0, zalo: x.zalo || 0, lien_he: x.lien_he || 0, form_gui: x.form_gui || 0 }; }).filter(Boolean).sort((a, b) => b.xem - a.xem || b.id - a.id);
      const loc = new Map(Object.values(LOC).map(name => [name, 0])); for (const [k, n] of each("loc")) if (LOC[k]) loc.set(LOC[k], loc.get(LOC[k]) + n);
      return { id: side, name: MARKETS[side], total: { xem: sum("xem"), zalo: sum("zalo"), lien_he: sum("lien_he"), form_mo: of("form_mo"), form_ten: of("form_ten"), form_so: of("form_so"), form_ok: of("form_ok"), form_gui: sum("form_gui"), tim: of("tim"), tim_0: of("tim_0"), noi: of("noi"), so_sanh: of("so_sanh"), chup: of("chup") },
        orders: list.slice(0, 10), quiet: list.filter(o => o.live && o.xem >= 10 && !o.zalo && !o.lien_he && !o.form_gui).slice(0, 5), filters: [...loc].map(([name, n]) => ({ name, n })).filter(f => f.n).sort((a, b) => b.n - a.n) };
    }) };
  }
}

module.exports = { VisitCounter, KEYS, LOC, LOI, OF_ORDER };
