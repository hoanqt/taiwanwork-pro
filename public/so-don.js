/**
 * So hai đơn giống nhau, dùng chung cho hai bên: khung "Đơn trùng từ 95%" ở trang Lấy đơn, hộp so sánh khi bấm Đăng một đơn trùng.
 * Nạp trước don-hang.js. Đơn nào là trùng, ai được quyết định đều do máy chủ trả lời (server/duplicates.js); ở đây chỉ bày hai đơn cạnh nhau.
 */
window.TWSoDon = T => {
  const { $, $$, esc, nf, when, may, api, toast, dialog, st } = T;
  const SUPPLIER = { company: "Công ty", other: "Đơn vị khác" }, YES_NO = ["urgent", "fast_visa", "salary_assumed"], blank = v => v === null || v === undefined || v === "", cfg = () => T.DON.SIDES[T.side()];
  const LIVE = { published: "Đơn đang đăng", pending: "Đơn đang chờ duyệt", closed: "Đơn đã hết hạn", archived: "Đơn đang lưu trữ" };

  // ---------- Bảng so từng ô ----------
  const say = (c, k, o) => (k === "officer_id" ? o.officer_name || "Chưa giao ai" : k === "supplier" ? SUPPLIER[o[k]] || "Chưa rõ" : blank(o[k]) ? "Chưa ghi" : c.tris.includes(k) || YES_NO.includes(k) ? (Number(o[k]) ? "Có" : "Không") : k === "docs" && Array.isArray(o[k]) ? o[k].join("\n") || "Chưa ghi" : typeof o[k] === "number" ? nf(o[k]) : o[k]);
  /** heads: tên hai cột. Ô khác nhau hiện trước và tô màu, ô giống nhau gập lại. */
  function table(c, mine, old, heads) {
    const rows = Object.entries(c.names).filter(([k]) => k in old).map(([k, l]) => ({ l, a: String(say(c, k, mine)), b: String(say(c, k, old)) })).filter(r => r.a !== "Chưa ghi" || r.b !== "Chưa ghi"), diff = rows.filter(r => r.a !== r.b), same = rows.filter(r => r.a === r.b);
    const draw = (list, cls) => `<table class="t cmp${cls}"><thead><tr><th></th><th>${esc(heads[0])}</th><th>${esc(heads[1])}</th></tr></thead><tbody>${list.map(r => `<tr><td>${esc(r.l)}</td><td>${esc(r.a)}</td><td>${esc(r.b)}</td></tr>`).join("")}</tbody></table>`;
    return `${diff.length ? `<p class="cmp-n"><strong>${diff.length} chỗ khác nhau</strong></p>${draw(diff, " khac")}` : '<p class="cmp-n"><strong>Các ô chính giống hệt nhau.</strong></p>'}${same.length ? `<details><summary>Xem ${same.length} ô giống nhau</summary>${draw(same, "")}</details>` : ""}`;
  }
  /** Đơn này từ đâu ra: nguồn, người đăng, ngày, ai phụ trách. */
  const from = v => [v.source_name && `Nguồn: ${v.source_name}`, v.poster && `Người đăng tin: ${v.poster}`, v.posted_at && `Tin đăng ${when(v.posted_at)}`, v.published_at && v.status === "published" && `Lên web ${when(v.published_at)}`, v.id && `Phụ trách: ${v.officer_name || "chưa giao ai"}`].filter(Boolean);
  const card = (v, head) => `<div class="sd-c"><span class="sd-h">${esc(head)}</span><strong>${v.code ? `${esc(v.code)} – ` : ""}${esc(v.title)}</strong><ul>${from(v).map(x => `<li>${esc(x)}</li>`).join("")}${(v.again || []).length ? `<li>Cũng thấy ở: ${v.again.slice(0, 3).map(a => esc(a.group_name)).join(", ")}</li>` : ""}</ul></div>`;
  const raw = (v, head) => (v.order && v.order.raw_text ? `<details><summary>${esc(head)}: tin gốc</summary><pre class="raw">${esc(v.order.raw_text)}</pre></details>` : "");
  /** p: { score, mine, old }, mỗi bên có thông tin nguồn và order là nội dung đơn. */
  const pair = (p, first) => { const l = p.old.order && p.old.order.is_filled ? "Đơn đã tuyển xong" : LIVE[p.old.status] || "Đơn đã có"; return `<div class="sd-2">${card(p.mine, first)}${card(p.old, l)}</div>${table(cfg(), p.mine.order, p.old.order, [first, l])}${raw(p.mine, first)}${raw(p.old, l)}`; };
  const side = o => { const s = o.origin || {}; return { id: o.id, code: o.code, title: o.title, status: o.status, source_name: s.source_name, poster: s.poster, posted_at: s.posted_at || o.created_at, published_at: o.published_at, officer_name: o.officer_name, again: s.again || [], order: o }; };

  // ---------- Hộp so sánh, bấm là quyết định luôn ----------
  /** key: "o12" là đơn số 12, "i34" là tin trùng trong nhóm Zalo. done(việc vừa chọn, đơn) được gọi sau khi máy chủ làm xong. */
  async function open(key, done = () => {}) {
    const c = cfg(), url = `${c.api}/duplicates/${key}`, p = await api("GET", url), can = p.waiting && may("orders.publish"), live = p.old.status === "published";
    dialog({ title: `Giống nhau ${p.score}%`, body: pair(p, "Đơn trùng"), foot: can ? `<button class="btn ${p.score === 100 ? "btn-brand" : "btn-outline"}" value="keep">${live ? "Giữ đơn đang đăng" : "Giữ đơn cũ"}, bỏ đơn trùng</button><button class="btn btn-outline" value="edit">Sửa rồi đăng</button><button class="btn ${p.score === 100 ? "btn-outline" : "btn-brand"}" value="publish">Vẫn đăng đơn này</button>` : '<button type="button" class="btn btn-outline" data-close>Đóng</button>',
      onSubmit: async (_f, how) => {
        const r = await api("POST", url, { action: how }); toast(r.action === "keep" ? "Đã bỏ đơn trùng, giữ đơn cũ." : r.action === "publish" ? "Đã đăng thành đơn riêng." : r.note || "Mở đơn để sửa."); await done(r.action, r.order);
      } });
  }
  /** Đơn đang gõ, chưa có trên máy chủ, trùng với đơn số oldId: xem hai đơn rồi mới lưu thành đơn riêng. yes(): lưu lại với dấu đã so. */
  async function draft(mine, oldId, score, label, yes) {
    const old = side((await api("GET", `${cfg().api}/orders/${oldId}`)).order), me = { ...side({ ...mine, id: null, origin: { source_name: mine.source_name, poster: mine.source_officer } }), order: mine };
    dialog({ title: `Giống nhau ${score || 100}%`, body: pair({ mine: me, old }, "Đơn đang nhập"), foot: `<button type="button" class="btn btn-outline" data-close>Quay lại sửa</button><button class="btn btn-brand">${esc(label)}</button>`, onSubmit: yes });
  }

  // ---------- Khung đơn trùng ở trang Lấy đơn ----------
  const line = (v, l) => `<div class="sd-l"><span>${l}</span><strong>${v.code ? `${esc(v.code)} – ` : ""}${esc(v.title)}</strong><small>${esc([v.source_name, v.poster, v.posted_at && when(v.posted_at), v.id && v.status !== "pending" && (v.officer_name ? `${v.officer_name} phụ trách` : "chưa giao ai")].filter(Boolean).join(" • "))}</small></div>`;
  /** Vẽ vào el, trả { load, acts }. changed(): đơn vừa đổi, trang ngoài tải lại phần của mình. */
  function box(el, ok, changed) {
    let data = { items: [], total: 0 }; const pub = may("orders.publish"), at = () => `${cfg().api}/duplicates`;
    const after = async (how, o) => { await Promise.all([load(), changed()]); if (how === "edit" && o) await T.DON.open(o.id, { done: async () => { await Promise.all([load(), changed()]); } }); };
    const load = async () => {
      const r = await api("GET", at()).catch(() => null); if (!r || !ok()) return; data = r; el.classList.toggle("hidden", !r.total);
      el.innerHTML = r.total ? `<div class="head"><h2>Đơn trùng từ ${r.same}%, chờ duyệt (${nf(r.total)})</h2>${pub && r.total > 1 ? '<button class="btn btn-outline btn-sm" data-act="sdall">Giữ hết đơn cũ</button>' : ""}</div><p class="muted">Web không tự đăng các đơn này, kể cả khi đang bật Tự động đăng. So với đơn đã có rồi chọn.</p><ul class="sd">${r.items.map(p => `<li><b class="sd-p">${p.score}%</b>${line(p.mine, "Đơn trùng")}${line(p.old, LIVE[p.old.status] || "Đơn đã có")}<div class="row"><button class="btn btn-brand btn-sm" data-act="sd" data-k="${p.key}">So sánh</button>${pub ? `<button class="btn btn-outline btn-sm" data-act="sdkeep" data-k="${p.key}">Bỏ đơn trùng</button>` : ""}</div></li>`).join("")}</ul>` : "";
    };
    return { load, count: () => data.total, acts: {
      sd: d => open(d.k, after), sdkeep: async d => { await api("POST", `${at()}/${d.k}`, { action: "keep" }); toast("Đã bỏ đơn trùng, giữ đơn cũ."); await after("keep"); },
      sdall: () => T.confirmBox(`Bỏ ${nf(data.items.length)} đơn trùng?`, "Đơn cũ trên web giữ nguyên. Đơn trùng đã tạo thì chuyển vào Lưu trữ, khôi phục lại được.", "Bỏ các đơn trùng", async () => { const r = await api("POST", `${at()}/keep-all`, { keys: data.items.map(x => x.key) }); toast(`Đã bỏ ${nf(r.ok)} đơn trùng.`); await after("keep"); })
    } };
  }

  return { table, open, draft, box, near: err => err.code === "NEAR_DUPLICATE", same: err => err.code === "DUPLICATE" && err.data && err.data.order_id };
};
