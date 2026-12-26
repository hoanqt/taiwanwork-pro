/**
 * Trang Nguồn đơn, dùng chung cho hai bên: nhóm Zalo nào, ai đăng tin, ai lấy về web. Chọn cán bộ phụ trách và đơn vị tuyển của nhóm ngay trên hàng.
 * Chỉ cán bộ đã đăng nhập thấy, khách không thấy. Nạp sau don-hang.js, trước admin.js.
 */
window.TWNguonDon = T => {
  const { $, $$, esc, nf, when, may, opt, api, toast, dialog, confirmBox, act, st, val, go, DON } = T;
  const TAB = { group: "Nhóm Zalo và nguồn khác", poster: "Người đăng tin", importer: "Người lấy về" }, FIL = { group: "source", poster: "poster", importer: "importer" }, NAME = { group: "Nguồn", poster: "Người đăng", importer: "Lấy về" };
  const SUP = [["", "Chưa chọn"], ["company", "Công ty trực tiếp tuyển"], ["other", "Đơn vị khác tuyển"]];
  let state = { by: "group", q: "" };

  return async function page(m, arg, ok) {
    if (arg) state = { ...state, ...arg }; const c = DON.SIDES[T.side()], base = `${c.api}/groups`, can = may("groups.manage"); let r = null, g = { groups: [], zalo: {} };
    m.innerHTML = `<div class="head"><h1>Nguồn đơn</h1>${can ? '<button class="btn btn-brand" data-act="add">Thêm nhóm Zalo</button>' : ""}</div><div id="sw"></div>${may("scan.view") ? `<div class="panel">${T.zaloGuide({ link: true })}</div>` : ""}<div class="tabs" role="tablist">${Object.entries(TAB).map(([k, l]) => `<button role="tab" aria-selected="${k === state.by}" data-act="tab" data-s="${k}">${l}</button>`).join("")}</div>
      <input class="input" id="sq" type="search" placeholder="Tìm tên nhóm hoặc tên người..." value="${esc(state.q)}" aria-label="Tìm nguồn"><div class="panel ng" id="sl"><p class="muted">Đang tải...</p></div>`;
    const load = async () => { const got = await Promise.all([api("GET", `${c.api}/sources?${new URLSearchParams(state)}`), may("scan.view") ? api("GET", base).catch(() => g) : g]); if (!ok()) return; [r, g] = got; draw(); };
    const group = x => g.groups.find(y => `g:${y.id}` === x.key), byId = id => g.groups.find(x => x.id === id);
    const nums = (x, i) => `<div class="ng-n"><button class="link" data-act="see" data-r="${i}" data-s="published">${nf(x.published)} đang đăng</button><button class="link" data-act="see" data-r="${i}" data-s="pending">${nf(x.pending)} chờ duyệt</button><button class="link nhat" data-act="see" data-r="${i}" data-s="all">tất cả ${nf(x.total)}</button></div>`;
    const people = (x, i) => Object.entries(x.sides).filter(([, list]) => list.length).map(([v, list]) => `<div class="src">${NAME[v]}: ${list.slice(0, 4).map(p => `<button class="link" data-act="both" data-r="${i}" data-k="${FIL[v]}" data-v="${esc(p.key)}">${esc(p.name || "Chưa rõ tên")}</button> (${nf(p.n)})`).join(", ")}${list.length > 4 ? ` và ${list.length - 4} ${v === "group" ? "nguồn" : "người"} khác` : ""}</div>`).join("");
    const row = (x, i) => {
      const z = group(x), pick = (k, l, first, list, cur) => `<label class="ng-s"><span>${l}</span>${can ? `<select class="select${cur ? "" : " trong"}" data-set="${k}" data-id="${esc(z.id)}">${opt("", first, cur)}${list.map(([v, t]) => opt(v, t, cur)).join("")}</select>` : `<b>${esc((list.find(y => y[0] === cur) || [0, first])[1])}</b>`}</label>`;
      return `<div class="ng-r"><div class="ng-t"><div><strong>${esc(x.name || "Chưa rõ tên")}</strong> ${z ? st(z.status) : ""}</div>${z ? `<div class="muted">${z.last_scan_at ? `Quét ${when(z.last_scan_at)}` : "Chưa quét lần nào"} • ${esc(z.added_by || "chưa rõ ai")} thêm nhóm</div>` : x.last_at ? `<div class="muted">Tin mới nhất ${when(x.last_at)}</div>` : ""}${people(x, i)}</div>${nums(x, i)}
        ${z ? `<div class="ng-c">${pick("officer_id", "Cán bộ phụ trách", "Chưa giao ai", T.officers().map(u => [u.id, u.name]), z.officer_id || "")}${pick("supplier", "Đơn do ai tuyển", "Chưa chọn", SUP.slice(1), z.supplier || "")}${can ? `<div class="row"><button class="btn btn-outline btn-sm" data-act="toggle" data-id="${esc(z.id)}" data-s="${z.status === "active" ? "paused" : "active"}">${z.status === "active" ? "Tạm dừng" : "Dùng lại"}</button><button class="btn btn-outline btn-sm" data-act="del" data-id="${esc(z.id)}">Gỡ nhóm</button></div>` : ""}</div>` : ""}</div>`;
    };
    const draw = () => {
      const on = g.zalo.state === "connected", none = g.groups.filter(x => !x.supplier).length, b = $('[data-act="add"]', m); if (b) b.disabled = !on;
      $("#sw").innerHTML = `${can && !on ? `<div class="warn bad"><span>${esc(g.zalo.message || "Chưa kết nối Zalo nên chưa thêm được nhóm.")}</span><button class="btn btn-outline btn-sm" data-act="link">Xem kết nối Zalo</button></div>` : ""}${can && none ? `<div class="warn"><span>${none} nhóm chưa chọn đơn do ai tuyển. Khách đang thấy "Đang cập nhật" ở các đơn của nhóm đó.</span></div>` : ""}`;
      $("#sl").innerHTML = r.rows.map(row).join("") || `<p class="muted" style="margin:0;">${state.q ? "Không tìm thấy nguồn nào." : "Chưa có nguồn nào. Bấm Thêm nhóm Zalo để chọn nhóm có đơn hàng."}</p>`;
    };
    const see = f => go(c.page, { ...DON.NO_FILTER, status: "all", ...f }), patch = async (id, body, say) => { await api("PATCH", `${base}/${encodeURIComponent(id)}`, body); toast(say); await load(); };
    act(m, {
      tab: d => go(T.sourcesPage(), { by: d.s }), layd: () => go(c.intake, { tab: "zalo", mode: "old" }), link: () => go(T.canOpen("zalo") ? "zalo" : c.intake, { tab: "zalo" }), see: d => see({ [FIL[r.by]]: r.rows[d.r].key, status: d.s }), both: d => see({ [FIL[r.by]]: r.rows[d.r].key, [d.k]: d.v }), toggle: d => patch(d.id, { status: d.s }, d.s === "active" ? "Đã dùng lại nhóm." : "Đã tạm dừng. Web không đọc nhóm này nữa."),
      del: d => { const z = byId(d.id); confirmBox(`Gỡ nhóm ${z.name}?`, "Web sẽ ngừng đọc nhóm này và xóa các tin đã lưu của nhóm.", "Gỡ nhóm", async f => { const x = await api("DELETE", `${base}/${encodeURIComponent(d.id)}?archive=${val(f, "arc") ? 1 : 0}`); toast(`Đã gỡ nhóm, lưu trữ ${x.archived} đơn.`); await load(); }, `<label class="check"><input type="checkbox" name="arc" checked> <span>Gỡ ${nf(z.order_count)} đơn của nhóm khỏi web, chuyển vào Lưu trữ (khôi phục được)</span></label>`); },
      add: async () => {
        const a = (await api("GET", `${base}/available?refresh=1`)).groups;
        const d = dialog({ title: "Chọn nhóm có đơn hàng", body: `<p class="muted" style="margin:0;">Web chỉ đọc các nhóm được chọn. Mọi nhóm khác của tài khoản Zalo đều bị bỏ qua, không lưu tin.</p><input class="input" id="gs" type="search" placeholder="Tìm tên nhóm..." aria-label="Tìm nhóm"><div class="chon">${a.map(x => `<label class="check" data-n="${esc(x.name.toLowerCase())}"><input type="checkbox" name="g" value="${esc(x.id)}" ${x.added ? "checked disabled" : ""}> <span>${esc(x.name)} <span class="muted">${x.added ? "đã thêm" : x.member_count ? `${nf(x.member_count)} thành viên` : ""}</span></span></label>`).join("") || "Tài khoản Zalo này chưa tham gia nhóm nào."}</div><div class="f"><label for="of">Cán bộ phụ trách đơn của nhóm</label><select class="select" name="officer" id="of">${opt("", "Chưa giao ai, khách gọi hotline", "")}${T.officers().map(u => opt(u.id, u.name, "")).join("")}</select></div>`, foot: '<button type="button" class="btn btn-outline" data-close>Thôi</button><button class="btn btn-brand">Thêm các nhóm đã chọn</button>',
          onSubmit: async f => { const ids = $$('[name="g"]:checked:not(:disabled)', f).map(x => x.value); if (!ids.length) throw new Error("Hãy chọn ít nhất một nhóm."); const x = await api("POST", base, { ids, officer_id: val(f, "officer") || null }); await load(); oldPosts(x.added); return false; } });
        $("#gs", d).oninput = e => $$("[data-n]", d).forEach(l => l.classList.toggle("hidden", !l.dataset.n.includes(e.target.value.toLowerCase())));
      }
    });
    /** Vừa thêm nhóm: tin đăng trước lúc này còn nằm trong điện thoại, hỏi lấy luôn để khỏi phải tìm chỗ bấm. */
    const oldPosts = n => dialog({ title: `Đã thêm ${n} nhóm`, small: true, body: `<p style="margin:0;">Từ giờ web tự nhận tin mới của nhóm. Lấy luôn đơn đăng mấy ngày trước thì mở sẵn Zalo ${g.zalo.account ? T.zaloName(g.zalo.account) : ""} trên điện thoại, chọn số ngày rồi bấm nút dưới.</p><div class="pdays">${[1, 3, 7].map(d => `<label><input type="radio" name="pd" value="${d}" ${d === 3 ? "checked" : ""}><span>${d} ngày</span></label>`).join("")}</div><p class="muted" style="margin:0;">Zalo hiện hộp Đồng bộ tin nhắn thì bấm <strong>Đồng bộ ngay</strong>. Web nhận xong sẽ tự quét đơn.</p>`, foot: '<button type="button" class="btn btn-outline" data-close>Để sau</button><button class="btn btn-brand">Gọi Zalo đồng bộ</button>',
      onSubmit: async f => { await api("POST", `${c.api}/zalo/phone-sync`, { days: Number(f.elements.pd.value) }); go(c.intake, { tab: "zalo", mode: "old" }); } });
    /** Nhóm vừa có người phụ trách: đơn đang có mà chưa ai nhận thì hỏi giao luôn, khỏi phải mở từng đơn. */
    const handOver = async (id, officer_id) => {
      const lists = await Promise.all(["pending", "published"].map(status => api("GET", `${c.api}/orders?${new URLSearchParams({ status, source: `g:${id}`, officer: "none", size: 1 })}`))), ids = lists.flatMap(x => x.ids), name = (T.officers().find(u => u.id === officer_id) || {}).name; if (!ids.length || !ok()) return;
      confirmBox(`Giao luôn ${nf(ids.length)} đơn đang có?`, `Nhóm này có ${nf(ids.length)} đơn chưa giao ai. Giao hết cho ${name}, khách sẽ thấy tên người này trên đơn.`, "Giao luôn", async () => { let n = 0; for (let i = 0; i < ids.length; i += 100) n += (await api("POST", `${c.api}/orders/bulk-edit`, { ids: ids.slice(i, i + 100), patch: { officer_id } })).ok; toast(`Đã giao ${nf(n)} đơn cho ${name}.`); await load(); });
    };
    const SAY = { supplier: c.side === "dai_loan" ? "Đã lưu. Khách thấy ngay trong các đơn của nhóm." : "Đã lưu. Đơn lấy về từ giờ theo lựa chọn này.", officer_id: "Đã lưu. Đơn lấy về từ giờ sẽ giao cho người này." };
    m.onchange = async e => {
      const { set: k, id } = e.target.dataset, v = e.target.value; if (!k) return;
      try { await patch(id, { [k]: v || (k === "officer_id" ? null : "") }, k === "officer_id" && !v ? "Đã lưu. Đơn lấy về từ giờ chưa giao ai." : SAY[k]); if (k === "officer_id" && v) await handOver(id, v); } catch (err) { toast(err.message); load(); }
    };
    let deb; $("#sq").oninput = e => { clearTimeout(deb); deb = setTimeout(() => { state.q = e.target.value; load().catch(err => toast(err.message)); }, 350); }; await load();
  };
};
