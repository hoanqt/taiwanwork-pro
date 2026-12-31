/**
 * Trang Nguồn đơn, dùng chung cho hai bên: nhóm Zalo nào, ai đăng tin, ai lấy về web. Chọn cán bộ phụ trách và đơn vị tuyển của nhóm ngay trên hàng.
 * Chỉ cán bộ đã đăng nhập thấy, khách không thấy. Thêm nhóm, cài đặt nhóm dùng chung với trang Lấy đơn (nhom-zalo.js). Nạp sau nhom-zalo.js, trước admin.js.
 */
window.TWNguonDon = T => {
  const { $, esc, nf, when, may, opt, api, toast, act, st, go, DON, NZ } = T;
  const TAB = { group: "Nhóm Zalo và nguồn khác", poster: "Người đăng tin", importer: "Người lấy về" }, FIL = { group: "source", poster: "poster", importer: "importer" }, NAME = { group: "Nguồn", poster: "Người đăng", importer: "Lấy về" };
  let state = { by: "group", q: "" };

  return async function page(m, arg, ok) {
    if (arg) state = { ...state, ...arg }; const c = DON.SIDES[T.side()], base = `${c.api}/groups`, can = may("groups.manage"), lock = T.meta().lock, all = !lock || lock.open; let r = null, g = { groups: [], zalo: {} };
    m.innerHTML = `<div class="head"><h1>Nguồn đơn</h1>${can && all ? '<button class="btn btn-brand" data-act="add">Thêm nhóm Zalo</button>' : ""}</div><div id="sw"></div><div class="tabs" role="tablist">${Object.entries(TAB).map(([k, l]) => `<button role="tab" aria-selected="${k === state.by}" data-act="tab" data-s="${k}">${l}</button>`).join("")}</div>
      <input class="input" id="sq" type="search" placeholder="Tìm tên nhóm hoặc tên người..." value="${esc(state.q)}" aria-label="Tìm nguồn"><div class="panel ng" id="sl"><p class="muted">Đang tải...</p></div>`;
    const load = async () => { const got = await Promise.all([api("GET", `${c.api}/sources?${new URLSearchParams(state)}`), may("scan.view") ? api("GET", base).catch(() => g) : g]); if (!ok()) return; [r, g] = got; draw(); };
    const group = x => g.groups.find(y => `g:${y.id}` === x.key), byId = id => g.groups.find(x => x.id === id);
    const nums = (x, i) => `<div class="ng-n"><button class="link" data-act="see" data-r="${i}" data-s="published">${nf(x.published)} đang đăng</button><button class="link" data-act="see" data-r="${i}" data-s="pending">${nf(x.pending)} chờ duyệt</button><button class="link nhat" data-act="see" data-r="${i}" data-s="all">tất cả ${nf(x.total)}</button></div>`;
    const people = (x, i) => Object.entries(x.sides).filter(([, list]) => list.length).map(([v, list]) => `<div class="src">${NAME[v]}: ${list.slice(0, 4).map(p => `<button class="link" data-act="both" data-r="${i}" data-k="${FIL[v]}" data-v="${esc(p.key)}">${esc(p.name || "Chưa rõ tên")}</button> (${nf(p.n)})`).join(", ")}${list.length > 4 ? ` và ${list.length - 4} ${v === "group" ? "nguồn" : "người"} khác` : ""}</div>`).join("");
    const row = (x, i) => {
      const z = group(x), pick = (k, l, first, list, cur) => `<label class="ng-s"><span>${l}</span>${can ? `<select class="select${cur ? "" : " trong"}" data-set="${k}" data-id="${esc(z.id)}">${opt("", first, cur)}${list.map(([v, t]) => opt(v, t, cur)).join("")}</select>` : `<b>${esc((list.find(y => y[0] === cur) || [0, first])[1])}</b>`}</label>`;
      return `<div class="ng-r"><div class="ng-t"><div><strong>${esc(x.name || "Chưa rõ tên")}</strong> ${z ? st(z.status) : ""}</div>${z ? `<div class="muted">${esc(z.state_text)} ${esc(z.added_by || "Chưa rõ ai")} thêm nhóm.</div>` : x.last_at ? `<div class="muted">Tin mới nhất ${when(x.last_at)}</div>` : ""}${people(x, i)}</div>${nums(x, i)}
        ${z ? `<div class="ng-c">${pick("officer_id", "Cán bộ phụ trách", "Chưa giao ai", T.officers().map(u => [u.id, u.name]), z.officer_id || "")}${pick("supplier", "Đơn do ai tuyển", "Chưa chọn", NZ.SUP.slice(1), z.supplier || "")}${can ? `<div class="row"><button class="btn btn-outline btn-sm" data-act="set" data-id="${esc(z.id)}">Cài đặt nhóm</button></div>` : ""}</div>` : ""}</div>`;
    };
    const draw = () => {
      const on = g.zalo.state === "connected", none = g.groups.filter(x => !x.supplier).length, b = $('[data-act="add"]', m); if (b) b.disabled = !on;
      $("#sw").innerHTML = `${can && !on ? `<div class="warn bad"><span>${esc(g.zalo.message || "Chưa kết nối Zalo nên chưa thêm được nhóm.")}</span><button class="btn btn-outline btn-sm" data-act="link">Xem kết nối Zalo</button></div>` : ""}${can && none ? `<div class="warn"><span>${none} nhóm chưa chọn đơn do ai tuyển. Khách đang thấy "Đang cập nhật" ở các đơn của nhóm đó.</span></div>` : ""}`;
      const kin = all ? "" : `<p class="muted">Chỉ hiện nguồn của đơn anh/chị phụ trách.${r.hidden ? ` ${nf(r.hidden)} đơn khác thuộc cán bộ khác hoặc chưa giao cho ai.` : ""}</p>`;
      $("#sl").innerHTML = kin + (r.rows.map(row).join("") || `<p class="muted" style="margin:0;">${state.q ? "Không tìm thấy nguồn nào." : all ? "Chưa có nguồn nào. Bấm Thêm nhóm Zalo để chọn nhóm có đơn hàng." : "Chưa có đơn nào."}</p>`);
    };
    const see = f => go(c.page, { ...DON.NO_FILTER, status: "all", ...f }), patch = async (id, body, say) => { await NZ.patch(id, body); toast(say); await load(); };
    act(m, {
      tab: d => go(T.sourcesPage(), { by: d.s }), link: () => go(c.intake, { tab: "zalo" }), see: d => see({ [FIL[r.by]]: r.rows[d.r].key, status: d.s }), both: d => see({ [FIL[r.by]]: r.rows[d.r].key, [d.k]: d.v }),
      set: d => NZ.settings(byId(d.id), load), add: () => NZ.addGroups(load)
    });
    const SAY = { supplier: c.side === "dai_loan" ? "Đã lưu. Khách thấy ngay trong các đơn của nhóm." : "Đã lưu. Đơn lấy về từ giờ theo lựa chọn này.", officer_id: "Đã lưu. Đơn lấy về từ giờ sẽ giao cho người này." };
    m.onchange = async e => {
      const { set: k, id } = e.target.dataset, v = e.target.value; if (!k) return;
      try { await patch(id, { [k]: v || (k === "officer_id" ? null : "") }, k === "officer_id" && !v ? "Đã lưu. Đơn lấy về từ giờ chưa giao ai." : SAY[k]); if (k === "officer_id" && v) await NZ.handOver(id, v, load); } catch (err) { toast(err.message); load(); }
    };
    let deb; $("#sq").oninput = e => { clearTimeout(deb); deb = setTimeout(() => { state.q = e.target.value; load().catch(err => toast(err.message)); }, 350); }; await load();
  };
};
