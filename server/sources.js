const { normalizeVi } = require("./parser");
const { NO_LOCK } = require("./source-lock");

const key = s => normalizeVi(String(s || "")).replace(/\s+/g, " ").trim();
const AUTO = "Tự động quét";
/** Bên nào đọc bảng của bên đó. Tên bảng chỉ lấy từ đây, không bao giờ từ bên ngoài. */
const TABLES = { dai_loan: { groups: "zalo_groups", orders: "orders" }, chau_au: { groups: "eu_groups", orders: "eu_orders" } };
const UNNAMED = { manual: "Nhập tay, chưa ghi nguồn", paste: "Tin dán, chưa ghi nguồn", file: "Tệp tải lên, chưa ghi nguồn" };
/** Ba cách xem: đơn đến từ nhóm nào, ai đăng tin, ai lấy về web. */
const VIEWS = ["group", "poster", "importer"];

/**
 * Nguồn của từng đơn, chỉ dành cho cán bộ đã đăng nhập. Mỗi đơn có: nhóm Zalo (hoặc nguồn nhập tay), người đăng tin, người lấy về web
 * (người bấm quét, hoặc người dán, nhập tay), người thêm nhóm vào web, và những nơi khác cũng đăng lại đúng tin đó.
 */
class SourceService {
  constructor({ db, side = "dai_loan", lock = NO_LOCK }) { this.db = db; this.side = side; this.lock = lock; this.T = TABLES[side]; }

  /** Đọc một lần cho cả danh sách: thông tin nhóm và các lần đăng lại. id: chỉ cần của một đơn. */
  index(id = null) {
    const groups = new Map(this.db.all(`SELECT * FROM ${this.T.groups}`).map(g => [g.id, g])), again = new Map(), names = new Map([...groups.values()].filter(g => g.status !== "removed").map(g => [key(g.name), g.id])); if (this.side !== "dai_loan") return { groups, again, names };
    const rows = this.db.all(`SELECT i.duplicate_of AS id, i.group_id, i.sender_name, MAX(i.msg_ts) AS ts, COUNT(DISTINCT i.msg_id || '|' || i.item_index) AS n FROM scan_items i JOIN orders o ON o.id=i.duplicate_of
      WHERE i.result='duplicate' AND (o.group_id IS NOT i.group_id OR o.msg_id IS NOT i.msg_id) AND (? IS NULL OR i.duplicate_of=?) GROUP BY i.duplicate_of, i.group_id, i.sender_name ORDER BY ts DESC`, id, id);
    // Đơn của mình mà nhóm của cán bộ khác cũng đăng: không nói tên nhóm đó.
    for (const r of rows) { if (!this.lock.seesGroup(groups.get(r.group_id))) continue; if (!again.has(r.id)) again.set(r.id, []); again.get(r.id).push({ group_id: r.group_id, group_name: groups.get(r.group_id)?.name || "Nhóm đã gỡ", poster: r.sender_name, at: r.ts ? new Date(r.ts).toISOString() : null, times: r.n }); }
    return { groups, again, names };
  }

  /** Đơn do ai đưa lên web: người bấm quét, người tải tệp, dán tin hay nhập tay. */
  _importer(o) { return this.side === "dai_loan" ? o.imported_by || (o.source === "manual" ? o.created_by : "") || "" : o.created_by === "Quét Zalo" ? AUTO : o.created_by || ""; }
  of(o, idx) {
    const way = o.source === "zalo" ? "" : o.intake || o.source || "manual", posted = o.msg_ts ? new Date(o.msg_ts).toISOString() : (this.side === "chau_au" && o.posted_at) || null, g = o.group_id ? idx.groups.get(o.group_id) : null;
    // Cán bộ sửa tên nguồn khác tên nhóm thì theo tên cán bộ ghi; chưa sửa thì theo nhóm, để nhóm đổi tên vẫn là một nguồn.
    const own = o.source_name && o.source_name !== o.group_name, name = own ? o.source_name : g ? g.name : o.group_name || o.source_name || (way ? UNNAMED[way] : "Chưa rõ nguồn");
    // Đơn nhập tay, chép lại mà ghi đúng tên một nhóm đang có thì tính chung vào nhóm đó.
    const group_id = own || !o.group_id ? idx.names.get(key(name)) : o.group_id;
    const poster = o.source_officer || o.sender_name || "", importer = this._importer(o);
    return {
      source_key: group_id ? `g:${group_id}` : `n:${key(name)}`, source_name: name, poster_key: key(poster) || "?", poster, importer_key: key(importer) || "?", importer,
      how: way || (importer === AUTO ? "auto" : "scan"), posted_at: posted, imported_at: o.created_at, group_added_by: g ? g.added_by || "" : "", group_added_at: g ? g.added_at : null, again: idx.again.get(o.id) || []
    };
  }

  /** Lọc theo nguồn, người đăng, người lấy về, nhóm: chỉ tìm trong những đơn người đang xem được thấy nguồn, để không dò ra được nguồn của người khác. */
  visible(o, f) { return !(f.source || f.poster || f.importer || f.group) || this.lock.sees(this.side, o); }
  match(s, f) { return (!f.source || s.source_key === f.source) && (!f.poster || s.poster_key === f.poster) && (!f.importer || s.importer_key === f.importer); }

  /** Gợi ý khi nhập nguồn: các nguồn đã dùng gần đây, để cả công ty ghi thống nhất một tên. */
  hints() {
    if (!this.lock.all()) { const seen = this.db.all(`SELECT * FROM ${this.T.orders} WHERE source_name<>'' OR source_officer<>'' ORDER BY id DESC`).filter(o => this.lock.sees(this.side, o)), pick = k => [...new Set(seen.map(o => o[k]).filter(Boolean))].slice(0, 60); return { names: pick("source_name"), officers: pick("source_officer") }; }
    const recent = col => this.db.all(`SELECT ${col} AS v FROM ${this.T.orders} WHERE ${col}<>'' GROUP BY ${col} ORDER BY MAX(id) DESC LIMIT 60`).map(r => r.v);
    return { names: recent("source_name"), officers: recent("source_officer") };
  }

  /** Bảng nguồn đơn. Nhóm Zalo đang dùng mà chưa có đơn nào vẫn hiện, để biết ai đã thêm. */
  list({ by = "group", q = "" } = {}) {
    if (!VIEWS.includes(by)) by = "group";
    const idx = this.index(), rows = new Map(), nq = key(q).split(" ").filter(Boolean);
    const F = { group: ["source_key", "source_name"], poster: ["poster_key", "poster"], importer: ["importer_key", "importer"] }, side = { group: ["poster", "importer"], poster: ["group", "importer"], importer: ["group", "poster"] }[by];
    const row = (k, name) => { if (!rows.has(k)) rows.set(k, { key: k, name, total: 0, published: 0, pending: 0, closed: 0, archived: 0, last_at: "", tally: { group: new Map(), poster: new Map(), importer: new Map() } }); return rows.get(k); };
    let hidden = 0; const facet = { group: new Map(), poster: new Map(), importer: new Map() }, bump = (m, k, name) => { const x = m.get(k) || { key: k, name, n: 0 }; x.n++; m.set(k, x); };
    if (by === "group") for (const g of idx.groups.values()) if (g.status !== "removed" && this.lock.seesGroup(g)) row(`g:${g.id}`, g.name);
    for (const o of this.db.all(`SELECT * FROM ${this.T.orders} ORDER BY id DESC`)) {
      if (!this.lock.sees(this.side, o)) { hidden++; continue; } const s = this.of(o, idx), r = row(s[F[by][0]], s[F[by][1]]), at = s.posted_at || s.imported_at;
      r.total++; r[o.status]++; if (at > r.last_at) r.last_at = at;
      for (const v of VIEWS) { bump(facet[v], s[F[v][0]], s[F[v][1]]); if (v !== by) bump(r.tally[v], s[F[v][0]], s[F[v][1]]); }
    }
    const last = x => (x.key === "?" ? 1 : 0), sorted = m => [...m.values()].sort((a, b) => last(a) - last(b) || b.n - a.n || a.name.localeCompare(b.name, "vi"));
    let out = [...rows.values()].map(({ tally, ...r }) => {
      const g = by === "group" && r.key.startsWith("g:") ? idx.groups.get(r.key.slice(2)) : null, sides = Object.fromEntries(side.map(v => [v, sorted(tally[v])]));
      return { ...r, last_at: r.last_at || null, sides, ...(g ? { zalo: true, status: g.status, added_by: g.added_by || "", added_at: g.added_at, last_scan_at: g.last_scan_at, officer_id: g.officer_id, supplier: g.supplier } : {}) };
    });
    if (nq.length) out = out.filter(r => { const text = key([r.name, r.added_by, ...Object.values(r.sides).flat().map(x => x.name)].join(" ")); return nq.every(w => text.includes(w)); });
    out.sort((a, b) => last(a) - last(b) || b.total - a.total || a.name.localeCompare(b.name, "vi"));
    return { by, rows: out, ...(hidden ? { hidden } : {}), facets: Object.fromEntries(VIEWS.map(v => [v, sorted(facet[v])])) };
  }
}

module.exports = { SourceService, AUTO, words: q => key(q).split(" ").filter(Boolean), searchText: s => `${s.source_name} ${s.poster} ${s.importer} ${s.group_added_by} ${s.again.map(a => `${a.group_name} ${a.poster}`).join(" ")}` };
