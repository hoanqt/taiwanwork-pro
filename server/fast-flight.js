const { parseOrder, normalizeVi } = require("./parser");

/**
 * "Bay nhanh" và "Tuyển gấp" là hai chuyện khác nhau. Trước lần 7, tin chỉ ghi "bay nhanh" cũng bị gắn Tuyển gấp.
 * Chạy một lần ở web hai tab: bỏ nhãn Tuyển gấp của các đơn đó, giữ nhãn Bay nhanh. Đơn có người tự bấm Tuyển gấp, hay tin có chữ "gấp" thì giữ nguyên.
 */
function splitFast({ db, settings, audit, history }) {
  if (settings.getRaw("fast_split")) return;
  const byHand = (id, side) => db.all("SELECT after_json FROM audit_logs WHERE action='Sửa đơn' AND market=? AND target LIKE ?", side, `%(#${id})`).some(r => "urgent" in JSON.parse(r.after_json || "{}"));
  db.tx(() => {
    const tw = db.all("SELECT id, raw_text FROM orders WHERE urgent=1 AND fast_visa=1 AND raw_text<>''").filter(o => parseOrder(o.raw_text).fast_only && !byHand(o.id, "dai_loan"));
    for (const o of tw) db.run("UPDATE orders SET urgent=0 WHERE id=?", o.id);
    const eu = db.all("SELECT id, raw_text, depart_text FROM eu_orders WHERE urgent=1 AND raw_text<>''").filter(o => { const t = normalizeVi(o.raw_text); return /bay (?:ngay|nhanh)/.test(t) && !/(?:tuyen|can|chot|don) gap|gap gap|thi ngay/.test(t) && !byHand(o.id, "chau_au"); });
    for (const o of eu) db.run("UPDATE eu_orders SET urgent=0, depart_text=? WHERE id=?", o.depart_text || "Bay nhanh", o.id);
    for (const [side, l] of [["dai_loan", tw], ["chau_au", eu]]) if (l.length) {
      history.many(side, l.map(o => o.id), "Tách Bay nhanh khỏi Tuyển gấp", { urgent: 1 }, { urgent: 0 });
      audit.write(null, "Tách Bay nhanh khỏi Tuyển gấp", `${l.length} đơn`, { ids: l.map(o => o.id) }, null, side);
    }
    settings.setRaw("fast_split", true);
  });
}

module.exports = { splitFast };
