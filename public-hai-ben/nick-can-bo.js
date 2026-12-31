/**
 * Nick Zalo của từng cán bộ, chỉ có ở web hai tab (server/zalo/owners.js). Nạp trước admin.js, sau các tệp dùng chung.
 *   line, acts    trong khung Tài khoản Zalo (nhom-zalo.js): Super Admin xem và chọn cán bộ giữ từng nick.
 *   confirmLock   trong trang Tài khoản (tai-khoan.js): trước khi khóa một người thì cho xem người đó đang giữ gì.
 * Phần cán bộ tự nối nick nằm ngay trong nhom-zalo.js vì dùng chung khung và các bước quét mã. Quyền do máy chủ kiểm tra.
 */
window.TWNickCanBo = T => {
  const { esc, nf, api, toast, dialog, confirmBox, val, opt } = T, sideName = s => (T.meta().markets || {})[s] || s;

  /** Dòng nói nick này của ai. Chỉ Super Admin nhận được owner; người khác chỉ biết nick của chính mình. only: cả bảng chỉ có nick của mình thì khỏi nhắc lại. */
  const line = (n, only) => {
    if (!("owner" in n)) return n.mine && !only ? '<p class="nk-chu">Nick của anh/chị</p>' : "";
    return `<p class="nk-chu">${n.owner ? `Cán bộ giữ nick: <strong>${esc(n.owner.name)}</strong>${n.owner.gone ? " (tài khoản đang khóa)" : ""}` : "Chưa giao cho cán bộ nào"} <button type="button" class="link" data-act="zchu" data-id="${esc(n.id)}">${n.owner ? "Đổi" : "Chọn cán bộ"}</button></p>`;
  };
  /** byId: tìm nick trong bảng đang hiện; done: vẽ lại bảng. */
  const acts = (byId, done) => ({
    zchu: d => {
      const n = byId(d.id), all = T.meta().officers, now = n.owner && !n.owner.gone ? n.owner.id : "", box = (label, l) => (l.length ? `<optgroup label="${esc(label)}">${l.map(u => opt(u.id, u.name, now)).join("")}</optgroup>` : ""), sides = Object.keys(T.meta().markets || {});
      dialog({ title: `Ai giữ nick ${n.name}?`, small: true, body: `<p class="muted" style="margin:0;">Ghi lại nick này là của cán bộ nào. Nick vẫn chạy như cũ, không phải quét lại. Người giữ nick mà có quyền Tự nối nick Zalo thì tự khóa, mở, quét lại nick này được.</p><div class="f"><label for="nk-ai">Cán bộ giữ nick</label><select class="select" name="officer_id" id="nk-ai">${opt("", "Chưa giao cho cán bộ nào", now)}${sides.map(s => box(sideName(s), all.filter(u => u.market === s))).join("")}${box("Cả hai bên", all.filter(u => !sides.includes(u.market)))}</select></div>`,
        foot: '<button type="button" class="btn btn-outline" data-close>Thôi</button><button class="btn btn-brand">Lưu</button>',
        onSubmit: async f => {
          const id = val(f, "officer_id"), who = (all.find(u => u.id === id) || {}).name, r = await api("PATCH", `/admin/zalo/nick/${encodeURIComponent(n.id)}`, { officer_id: id }); await done(); toast(id ? `Đã ghi nick ${n.name} là của ${who}.` : `Nick ${n.name} không còn là của ai.`);
          return r.free.length ? (offer(n, id, who, r.free, done), false) : true;
        } });
    }
  });
  /** Nick vừa có chủ đang đọc các nhóm chưa ai phụ trách: hỏi giao luôn, không bấm thì không giao. */
  function offer(n, id, who, free, done) {
    const total = free.reduce((k, x) => k + x.groups.length, 0), many = free.length > 1;
    confirmBox(`Giao luôn ${nf(total)} nhóm cho ${who}?`, `Nick ${n.name} đang đọc ${nf(total)} nhóm chưa ai phụ trách. Giao cho ${who} thì đơn của các nhóm này chưa giao riêng cũng thuộc người đó. Trên trang khách, đơn cũ không đổi.`, "Giao các nhóm này", async () => {
      let k = 0; for (const x of free) k += (await api("POST", "/admin/orphans", { side: x.side, officer_id: id, groups: x.groups.map(g => g.id) })).done; toast(`Đã giao ${nf(k)} nhóm cho ${who}.`); await done();
    }, `<ul class="nk-ds">${free.flatMap(x => x.groups.map(g => `<li>${esc(g.name)}${many ? ` <span class="muted">${esc(sideName(x.side))}</span>` : ""}</li>`)).join("")}</ul>`);
  }

  /** Khóa tài khoản u: hỏi máy chủ người này đang giữ gì, cho xem rồi mới khóa. */
  async function confirmLock(u, run) {
    const h = await api("GET", `/admin/users/${encodeURIComponent(u.id)}/holdings`), on = h.nicks.filter(n => !n.locked), rows = [...(h.nicks.length ? [`<strong>${nf(h.nicks.length)} nick Zalo</strong>: ${esc(h.nicks.map(n => n.name).join(", "))}. ${on.length ? `Khóa theo, cả hai web ngừng đọc tin qua ${on.length > 1 ? "các nick này" : "nick này"}.` : "Đang khóa sẵn."}`] : []), ...h.sides.flatMap(s => [...(s.groups ? [`<strong>${nf(s.groups)} nhóm Zalo</strong> bên ${esc(sideName(s.side))}. Chờ giao cho người khác.`] : []), ...(s.orders ? [`<strong>${nf(s.orders)} đơn</strong> bên ${esc(sideName(s.side))}. Chờ giao cho người khác.`] : [])])];
    confirmBox(`Khóa ${u.name}?`, "Người này bị thoát ngay và không đăng nhập được nữa.", "Khóa", run, rows.length ? `<div class="nk-giu"><p>${esc(u.name)} đang giữ:</p><ul class="nk-ds">${rows.map(r => `<li>${r}</li>`).join("")}</ul><p class="muted">Không xóa gì. Khóa xong, vào mục Giao người phụ trách để giao lại nhóm và đơn.${h.nicks.length ? " Muốn web đọc tiếp thì mở lại nick ở trang Lấy đơn." : ""}</p></div>` : '<p class="muted">Người này không giữ nick Zalo, nhóm hay đơn nào.</p>');
  }
  return { line, acts, confirmLock };
};
