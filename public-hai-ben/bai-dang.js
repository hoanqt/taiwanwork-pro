/**
 * Bài đăng, ảnh giới thiệu đơn và kho mẫu, chỉ web hai tab. Nạp trước admin.js, sau các tệp dùng chung. Phần máy chủ ở server/posts.js, phần vẽ ảnh ở ve-anh.js.
 * Web chỉ soạn để cán bộ xem, sửa, chép hoặc chia sẻ. Không tự đăng, không tự gửi đi đâu.
 * open(o): hộp bài và ảnh của một đơn. page: trang Mẫu bài đăng, ảnh (người giữ Cài đặt).
 */
window.TWBaiDang = T => {
  const { $, $$, esc, nf, api, toast, dialog, confirmBox, act, go } = T, at = side => (side === "chau_au" ? "/admin/eu" : "/admin"), KEY = "bai_dang", A4 = window.TWVeAnh;
  const plain = s => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase(), keep = { get: () => { try { return JSON.parse(localStorage.getItem(T.LUU + KEY)) || {}; } catch { return {}; } }, set: v => { try { localStorage.setItem(T.LUU + KEY, JSON.stringify({ ...keep.get(), ...v })); } catch { /* máy chặn lưu */ } } };
  const nums = s => new Set((String(s).replace(/https?:\/\/\S+/g, " ").match(/\d[\d.,/\s]*\d|\d/g) || []).flatMap(x => x.split(/[\s/]+/)).map(x => x.replace(/[.,]/g, "")).filter(Boolean));
  const copy = async text => { try { await navigator.clipboard.writeText(text); } catch { const a = document.createElement("textarea"); a.value = text; ($("#dlg[open]") || document.body).append(a); a.select(); document.execCommand("copy"); a.remove(); } };
  const canShare = typeof navigator.share === "function", share = async d => { try { await navigator.share(d); } catch (err) { if (err.name !== "AbortError") throw err; } };
  /** Chữ người dùng sửa dở, nhớ trong lúc trang còn mở. */
  const drafts = new Map();

  // ---------- Một đơn ----------
  async function open(o) {
    const side = T.side(), mine = keep.get(), s = { ch: mine.ch || "facebook", i: {}, size: mine.size || "vuong", img: 0, zalo: mine.zalo !== false, pay: true }; let r = await api("GET", `${at(side)}/orders/${o.id}/posts${s.zalo ? "" : "?zalo=0"}`);
    const d = dialog({ title: "Bài đăng, ảnh giới thiệu", body: '<div class="bd" id="bd"></div>' }), el = $("#bd", d), id = () => `${side}:${o.id}:${s.zalo}:${s.ch}:${s.i[s.ch] || 0}`; d.classList.add("bd-d"); let run = 0;
    const tabs = () => [...Object.entries(r.channels), ["anh", "Ảnh"]], say = e => toast(e.message);
    function draw() {
      const pic = s.ch === "anh", list = pic ? r.images : r.posts[s.ch], k = pic ? s.img : s.i[s.ch] || 0;
      el.innerHTML = `<p class="bd-o">${esc(r.order.title)}</p>${r.notes.length ? `<details class="bd-n" ${s.note ?? innerWidth > 860 ? "open" : ""}><summary>${nf(r.notes.length)} điều nên xem lại trước khi đăng</summary><ul>${r.notes.map(x => `<li>${esc(x)}</li>`).join("")}</ul></details>` : ""}
        <div class="tabs" role="tablist">${tabs().map(([c, n]) => `<button type="button" role="tab" aria-selected="${s.ch === c}" data-act="ch" data-c="${c}">${esc(n)}</button>`).join("")}</div>
        ${list.length ? `<div class="chips bd-c" role="group" aria-label="${pic ? "Chọn mẫu ảnh" : "Chọn bản"}">${list.map((p, i) => `<button type="button" class="chip" aria-pressed="${i === k}" data-act="ban" data-i="${i}">${esc(p.title)}</button>`).join("")}</div>` : `<p class="muted">Kho mẫu đang tắt hết mẫu của mục này.</p>`}
        ${!list.length ? "" : pic ? `<div class="chips bd-c" role="group" aria-label="Cỡ ảnh">${Object.entries(A4.SIZES).map(([z, v]) => `<button type="button" class="chip" aria-pressed="${s.size === z}" data-act="co" data-z="${z}">${v[2]}</button>`).join("")}</div>
          <div class="bd-v"><canvas id="bd-cv" class="bd-${s.size}" role="img" aria-label="Ảnh giới thiệu đơn"></canvas></div><p class="bd-w" id="bd-w" hidden></p>
          <div class="bd-f"><label class="f">Câu lớn trên ảnh<input class="input" id="bd-h" maxlength="60" value="${esc(text("h", list[k].headline))}"></label><label class="f">Tên đơn trên ảnh<input class="input" id="bd-t" maxlength="140" value="${esc(text("t", r.image.ten))}"></label></div>
          ${r.image.luong.co ? `<label class="check"><input type="checkbox" id="bd-l" ${s.pay ? "checked" : ""}><span>Ghi lương trên ảnh${r.image.luong.tam ? ", kèm chữ tạm ghi" : ""}</span></label>` : ""}`
          : `<textarea class="textarea bd-x" id="bd-x" rows="14" aria-label="Nội dung bài">${esc(drafts.get(id()) ?? list[k].text)}</textarea><p class="bd-w" id="bd-w" hidden></p>`}
        <label class="check"><input type="checkbox" id="bd-z" ${s.zalo ? "checked" : ""}><span>Kèm tên và Zalo của tôi${r.me.phone ? ` (${esc(r.me.name)}, ${esc(r.me.phone)})` : ""}</span></label>
        ${list.length ? `<div class="bd-b">${pic ? `<button type="button" class="btn btn-brand" data-act="tai">Tải ảnh</button>${canShare ? '<button type="button" class="btn btn-outline" data-act="gui">Chia sẻ ảnh</button>' : ""}` : `<button type="button" class="btn btn-brand" data-act="chep">Chép bài</button>${canShare ? '<button type="button" class="btn btn-outline" data-act="gui">Chia sẻ</button>' : ""}<button type="button" class="btn btn-outline" data-act="goc" hidden>Về bản gốc</button>`}<a class="link" href="${esc(r.order.url)}" target="_blank" rel="noopener">Xem đơn</a></div>` : ""}
        <p class="muted bd-k">Web không tự đăng. ${pic ? "Ảnh vẽ ngay trên máy này; mã QR mở đúng đơn." : s.ch === "tiktok" ? "Đây là lời để quay video, kèm chữ đăng ở cuối." : "Chép rồi dán vào nơi muốn đăng."}</p>`;
      if (pic && list.length) paint(); else if (list.length) check();
    }
    function text(k, goc) { const v = drafts.get(`${side}:${o.id}:${k}:${k === "h" ? s.img : ""}`); return v === undefined ? goc : v; }
    const warn = list => { const w = $("#bd-w", el); if (!w) return; w.innerHTML = list.map(esc).join("<br>"); w.hidden = !list.length; };
    /** Số lạ, câu hứa chắc, hoa hồng mà người dùng tự gõ thêm. */
    const odd = (now, goc) => { const has = nums(goc), extra = [...nums(now)].filter(x => !has.has(x)), p = plain(now); return [extra.length && `Số ${extra.slice(0, 4).join(", ")} không có trong bản web soạn. So lại với đơn trước khi đăng.`, new RegExp(r.watch.promise).test(p) && !new RegExp(r.watch.promise).test(plain(goc)) && "Có câu hứa chắc (bao đậu, cam kết bay, 100%...). Luật cấm quảng cáo như vậy, nên bỏ.", new RegExp(r.watch.commission).test(p) && "Có nói tới hoa hồng. Không đưa hoa hồng vào bài đăng."].filter(Boolean); };
    function check() { const goc = r.posts[s.ch][s.i[s.ch] || 0].text, now = $("#bd-x", el).value; warn(odd(now, goc)); $('[data-act="goc"]', el).hidden = now === goc; }
    async function paint() {
      const my = ++run, cv = $("#bd-cv", el), st = r.images[s.img], h = $("#bd-h", el).value.trim(), t = $("#bd-t", el).value.trim(); let out; try { out = await A4.draw(cv, r, st, s.size, { headline: h || st.headline, ten: t || r.image.ten, luong: s.pay }); } catch { return warn(["Máy này chưa vẽ được ảnh. Cập nhật trình duyệt rồi thử lại."]); } if (my !== run || !el.isConnected) return;
      warn([...odd(`${h} ${t}`, `${st.headline} ${r.image.ten} ${JSON.stringify(r.image)}`), out.cut.includes("Tên đơn") && "Tên đơn dài quá nên ảnh đã bớt chữ cuối. Viết ngắn lại ở ô Tên đơn trên ảnh.", out.see.length && `${out.see.join(", ")}: nội dung dài quá ảnh, đã ghi "Xem trong đơn".`, st.kind === "ban_do" && !out.map && "Đơn này không có bản đồ nơi làm nên ảnh chỉ có chữ."].filter(Boolean));
    }
    const blob = () => new Promise((ok, no) => $("#bd-cv", el).toBlob(b => (b ? ok(b) : no(new Error("Chưa tạo được tệp ảnh."))), "image/png")), name = () => `don-${o.id}-${s.size}.png`, later = fn => { let w; return () => { clearTimeout(w); w = setTimeout(fn, 250); }; }, again = later(() => $("#bd-cv", el) && paint());
    el.onclick = async e => {
      const b = e.target.closest("[data-act]"); if (!b) return;
      try {
        const k = b.dataset.act; if (k === "ch") { s.ch = b.dataset.c; keep.set({ ch: s.ch }); draw(); } if (k === "ban") { if (s.ch === "anh") s.img = Number(b.dataset.i); else s.i[s.ch] = Number(b.dataset.i); draw(); } if (k === "co") { s.size = b.dataset.z; keep.set({ size: s.size }); draw(); }
        if (k === "goc") { drafts.delete(id()); draw(); } if (k === "chep") { await copy($("#bd-x", el).value); toast("Đã chép bài."); }
        if (k === "tai") { const a = document.createElement("a"); a.href = URL.createObjectURL(await blob()); a.download = name(); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); toast("Đã tải ảnh về máy."); }
        if (k === "gui") { if (s.ch !== "anh") return await share({ text: $("#bd-x", el).value }); const f = new File([await blob()], name(), { type: "image/png" }); if (!navigator.canShare || !navigator.canShare({ files: [f] })) throw new Error("Máy này không chia sẻ thẳng được ảnh. Hãy bấm Tải ảnh."); await share({ files: [f] }); }
      } catch (err) { say(err); }
    };
    el.addEventListener("toggle", e => { if (e.target.matches(".bd-n")) s.note = e.target.open; }, true);
    el.oninput = e => { if (e.target.id === "bd-x") { drafts.set(id(), e.target.value); check(); } if (e.target.id === "bd-h" || e.target.id === "bd-t") { const k = e.target.id.slice(-1); drafts.set(`${side}:${o.id}:${k}:${k === "h" ? s.img : ""}`, e.target.value); again(); } };
    el.onchange = async e => { if (e.target.id === "bd-l") { s.pay = e.target.checked; paint(); } if (e.target.id === "bd-z") { s.zalo = e.target.checked; keep.set({ zalo: s.zalo }); try { r = await api("GET", `${at(side)}/orders/${o.id}/posts${s.zalo ? "" : "?zalo=0"}`); draw(); } catch (err) { say(err); } } };
    draw();
  }

  // ---------- Trang Mẫu bài đăng, ảnh ----------
  let dirty = false; const busy = () => dirty && T.page() === "khomau";
  /** Logo thu nhỏ ngay trên máy trước khi gửi, để kho mẫu nhẹ. */
  async function logoOf(file) {
    const url = await new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = () => no(new Error("Không đọc được tệp này.")); f.readAsDataURL(file); }), im = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error("Tệp này không phải ảnh PNG, JPG.")); i.src = url; });
    for (const max of [640, 480, 320, 220]) { const k = Math.min(1, max / Math.max(im.width, im.height)), c = document.createElement("canvas"); c.width = Math.max(1, Math.round(im.width * k)); c.height = Math.max(1, Math.round(im.height * k)); c.getContext("2d").drawImage(im, 0, 0, c.width, c.height); const out = c.toDataURL("image/png"); if (out.length <= 190e3) return out; } throw new Error("Logo quá nặng. Hãy chọn tệp khác.");
  }
  async function page(m, arg, ok) {
    const r = await api("GET", "/admin/post-kit"); if (ok && !ok()) return; const K = structuredClone(r.kit), s = { tab: (arg && arg.tab) || "facebook", open: -1 }; dirty = false;
    const list = () => (s.tab === "anh" ? K.images : K[s.tab]), mark = () => { dirty = true; const b = $("#km-luu", m); if (b) b.hidden = false; }, lacks = t => r.parts.filter(p => !p.any.some(x => t.includes(`{${x}}`))).map(p => p.name);
    const card = (p, i) => { const on = s.open === i, pic = s.tab === "anh", miss = pic ? [] : lacks(p.text); return `<li class="km-i${p.on ? "" : " tat"}"><div class="km-h"><button type="button" class="km-n" data-act="mo" data-i="${i}" aria-expanded="${on}"><strong>${esc(p.title || "Mẫu chưa đặt tên")}</strong><span class="muted">${pic ? esc(r.kinds[p.kind]) : miss.length ? `Chưa có: ${esc(miss.join(", "))}` : "Đủ các phần cần có"}</span></button><label class="sw km-s"><input type="checkbox" data-on="${i}" ${p.on ? "checked" : ""} aria-label="Dùng mẫu ${esc(p.title)}"></label></div>
      ${!on ? "" : `<div class="km-b"><label class="f">Tên mẫu<input class="input" data-k="title" maxlength="${r.max.title}" value="${esc(p.title)}"></label>${pic ? `<label class="f">Cách bố trí<select class="select" data-k="kind">${Object.entries(r.kinds).map(([k, n]) => `<option value="${k}" ${k === p.kind ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></label><label class="f">Câu lớn trên ảnh<input class="input" data-k="headline" maxlength="${r.max.headline}" value="${esc(p.headline)}"></label><div class="km-t">${chips(["nuoc", "noi", "nganh"])}</div><label class="check"><input type="checkbox" data-own ${p.main ? "checked" : ""}><span>Mẫu này dùng màu riêng</span></label>${p.main ? `<label class="km-m">Màu nền <input type="color" data-k="main" value="${esc(p.main)}"></label>` : ""}<div class="chips" role="group" aria-label="Xem thử cỡ">${Object.entries(A4.SIZES).map(([z, v]) => `<button type="button" class="chip" aria-pressed="${(s.size || "vuong") === z}" data-act="co" data-z="${z}">${v[2]}</button>`).join("")}</div><div class="bd-v"><canvas id="km-cv" class="bd-${s.size || "vuong"}" role="img" aria-label="Xem thử mẫu ảnh"></canvas></div>`
        : `<label class="f">Nội dung<textarea class="textarea" data-k="text" rows="14" maxlength="${r.max.text}">${esc(p.text)}</textarea></label><div class="km-t"><span class="muted">Bấm để chèn:</span>${chips(r.slots.map(x => x.id))}</div><div id="km-x"></div>`}<p class="err" id="km-e" role="alert" hidden></p><div class="row">${pic ? "" : '<button type="button" class="btn btn-outline" data-act="thu">Xem thử với một đơn</button>'}<button type="button" class="link" data-act="xoa">Xóa mẫu này</button></div></div>`}</li>`; };
    const chips = ids => ids.map(k => `<button type="button" class="chip" data-act="chen" data-s="${k}">${esc(r.slots.find(x => x.id === k).name)}</button>`).join("");
    const gone = () => { const have = new Set(list().map(p => p.title)); return (s.tab === "anh" ? r.samples.images : r.samples.posts[s.tab]).filter(p => !have.has(p.title)); };
    function draw() {
      m.innerHTML = `<div class="head"><h1>Mẫu bài đăng, ảnh</h1></div><p class="muted">Cán bộ mở một đơn đang đăng, bấm Bài đăng, ảnh là có các bản này, điền sẵn số liệu của đơn. Ô nào đơn chưa ghi thì web viết "liên hệ để biết".</p>
        <section class="panel km-c"><h2>Logo, màu công ty</h2><div class="km-l">${K.logo ? `<img src="${esc(K.logo)}" alt="Logo công ty">` : '<p class="muted">Chưa có logo. Ảnh đang ghi tên công ty bằng chữ.</p>'}<div class="row"><label class="btn btn-outline">${K.logo ? "Đổi logo" : "Chọn logo"}<input type="file" id="km-logo" accept="image/png,image/jpeg,image/webp" hidden></label>${K.logo ? '<button type="button" class="link" data-act="bologo">Bỏ logo</button>' : ""}</div></div>
          <div class="km-mau"><label class="km-m">Màu chính <input type="color" id="km-main" value="${esc(K.main)}"></label><label class="km-m">Màu nổi bật <input type="color" id="km-accent" value="${esc(K.accent)}"></label>${K.main !== r.samples.main || K.accent !== r.samples.accent ? '<button type="button" class="link" data-act="mauweb">Dùng lại màu của web</button>' : ""}</div></section>
        <section class="panel"><div class="tabs" role="tablist">${[...Object.entries(r.channels), ["anh", "Ảnh"]].map(([c, n]) => `<button type="button" role="tab" aria-selected="${s.tab === c}" data-act="tab" data-c="${c}">${esc(n)} <b>${nf((c === "anh" ? K.images : K[c]).filter(p => p.on).length)}</b></button>`).join("")}</div><ul class="km">${list().map(card).join("") || '<li class="muted">Chưa có mẫu nào.</li>'}</ul>
          <div class="row"><button type="button" class="btn btn-outline" data-act="them">Thêm mẫu</button>${gone().length ? `<button type="button" class="link" data-act="lai">Lấy lại ${nf(gone().length)} mẫu có sẵn đã xóa hoặc đổi tên</button>` : ""}</div></section>
        <div class="km-luu" id="km-luu" ${dirty ? "" : "hidden"}><span class="err" role="alert" hidden></span><button type="button" class="btn btn-outline" data-act="huy">Bỏ thay đổi</button><button type="button" class="btn btn-brand" data-act="luu">Lưu kho mẫu</button></div>`;
      if (s.tab === "anh" && s.open >= 0) paint();
    }
    const fail = (msg, sel = "#km-e") => { const e = $(sel, m); if (!e) return toast(msg); e.textContent = msg; e.hidden = !msg; }; let run = 0, wait;
    /** Ảnh xem thử dùng đơn mới đăng nhất của bên đang chọn. */
    async function paint() { const my = ++run, p = K.images[s.open]; if (!p) return; try { const x = await api("POST", "/admin/post-kit/preview", { side: T.side(), text: p.headline }); if (my !== run || !$("#km-cv", m)) return; fail(""); await A4.draw($("#km-cv", m), { ...x, brand: { ...x.brand, logo: K.logo, main: K.main, accent: K.accent } }, { ...p, headline: x.text }, s.size || "vuong"); } catch (err) { if (my === run) fail(err.message); } }
    const soon = () => { clearTimeout(wait); wait = setTimeout(() => s.tab === "anh" && s.open >= 0 && paint(), 350); };
    m.onclick = async e => {
      const b = e.target.closest("[data-act]"); if (!b) return; const k = b.dataset.act, p = list()[s.open];
      try {
        if (k === "tab") { s.tab = b.dataset.c; s.open = -1; draw(); } if (k === "mo") { s.open = s.open === Number(b.dataset.i) ? -1 : Number(b.dataset.i); draw(); } if (k === "co") { s.size = b.dataset.z; draw(); }
        if (k === "them") { if (list().length >= r.max.list) throw new Error(`Mỗi mục tối đa ${r.max.list} mẫu.`); list().push(s.tab === "anh" ? { ...r.samples.images[0], title: "", on: true } : { title: "", text: r.samples.posts[s.tab][0].text, on: true }); s.open = list().length - 1; mark(); draw(); $('[data-k="title"]', m).focus(); }
        if (k === "lai") { list().push(...gone().map(x => ({ ...x, on: true }))); mark(); draw(); } if (k === "xoa") { list().splice(s.open, 1); s.open = -1; mark(); draw(); } if (k === "bologo") { K.logo = ""; mark(); draw(); } if (k === "mauweb") { K.main = r.samples.main; K.accent = r.samples.accent; mark(); draw(); }
        if (k === "chen") { const box = $('[data-k="text"], [data-k="headline"]', m), v = `{${b.dataset.s}}`, a = box.selectionStart ?? box.value.length; box.setRangeText(v, a, box.selectionEnd ?? a, "end"); box.focus(); box.dispatchEvent(new Event("input", { bubbles: true })); }
        if (k === "thu") { fail(""); const x = await api("POST", "/admin/post-kit/preview", { side: T.side(), text: p.text }); $("#km-x", m).innerHTML = `<div class="km-xt"><small>Xem thử với đơn: ${esc(x.order.title)}</small><pre>${esc(x.text)}</pre></div>`; }
        if (k === "huy") { dirty = false; await go("khomau", { tab: s.tab }); } if (k === "luu") { b.disabled = true; try { await api("PUT", "/admin/post-kit", K); } finally { b.disabled = false; } dirty = false; toast("Đã lưu kho mẫu."); await go("khomau", { tab: s.tab }); }
      } catch (err) { if (k === "thu") fail(err.message); else if (k === "luu") fail(err.message, "#km-luu .err"); else toast(err.message); }
    };
    m.oninput = e => { const t = e.target, p = list()[s.open]; if (t.id === "km-main" || t.id === "km-accent") { K[t.id.slice(3)] = t.value; mark(); return soon(); } if (t.dataset.k && p) { p[t.dataset.k] = t.value; mark(); soon(); if (t.dataset.k === "text") { const miss = lacks(t.value); $(".km-i .km-n .muted", t.closest(".km-i").parentElement.children[s.open]).textContent = miss.length ? `Chưa có: ${miss.join(", ")}` : "Đủ các phần cần có"; } } };
    m.onchange = async e => { const t = e.target; if (t.dataset.on) { list()[t.dataset.on].on = t.checked; mark(); draw(); } if (t.hasAttribute("data-own")) { list()[s.open].main = t.checked ? K.main : ""; mark(); draw(); } if (t.id === "km-logo" && t.files[0]) { try { K.logo = await logoOf(t.files[0]); mark(); draw(); } catch (err) { toast(err.message); } } };
    draw();
  }

  Object.assign(T.NAMES, { mau_anh: "Mẫu ảnh", mau_sac: "Màu", logo: "Logo", Facebook: "Facebook", Zalo: "Zalo", TikTok: "TikTok" });
  return { open, page, busy };
};
