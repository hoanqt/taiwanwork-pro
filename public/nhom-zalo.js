/**
 * Lấy đơn từ nhóm Zalo, dùng chung cho hai bên và hai web. Mọi việc về Zalo nằm ở một chỗ:
 *   frame     khung Zalo: đang nối nick nào, sống hay rớt, đổi nick, thoát.
 *   how       hướng dẫn lấy đơn không cần nối nick: chia sẻ tin, ảnh từ Zalo sang app quản trị (nap-don.js nhận).
 *   tab       bảng nhóm: nhóm nào đang lấy, tin gần nhất, ra bao nhiêu đơn, vướng gì và nút xử lý.
 *   addGroups, settings   thêm nhóm, cài đặt một nhóm; trang Nguồn đơn cũng dùng.
 * Web tự đọc tin mới (server/zalo/auto.js), trang này chỉ hiện tình trạng và cho người dùng ra lệnh. Quyền do máy chủ kiểm tra.
 * Nạp sau don-hang.js, trước nap-don.js và nguon-don.js.
 */
window.TWNhomZalo = T => {
  const { $, $$, esc, nf, when, dur, may, opt, api, toast, dialog, confirmBox, st, S, val, go } = T;
  const CFG = window.TW_CONFIG || {}, KIA = CFG.webKia ? CFG.webKia.ten : "", cfg = () => T.DON.SIDES[T.side()];
  const name = a => `<strong>${esc(a.name)}</strong>${a.phone_tail ? ` (số cuối ${esc(a.phone_tail)})` : ""}`;
  /** Khung Zalo ở quản trị của web kia. */
  const other = () => esc(`${CFG.webKia ? CFG.webKia.url : ""}#zalo`), openZalo = label => `<a class="btn btn-zalo" href="${TWApp.zalo}">${label}</a>`;
  const ago = t => { const s = Math.max(0, (Date.now() - t) / 1000); return s < 60 ? "vừa xong" : s < 3600 ? `${Math.floor(s / 60)} phút trước` : s < 86400 ? `${Math.floor(s / 3600)} giờ trước` : `lúc ${when(new Date(t).toISOString())}`; };
  /** Chỉ vẽ lại khi có gì đổi, và trả lại ô đang chọn, để trang tự cập nhật mà không làm phiền người đang bấm. */
  const put = (el, html) => { if (!el || el.dataset.cu === html) return; const a = document.activeElement, k = a && el.contains(a) && a.dataset.act ? `[data-act="${a.dataset.act}"]${a.dataset.id ? `[data-id="${CSS.escape(a.dataset.id)}"]` : ""}` : ""; el.innerHTML = html; el.dataset.cu = html; if (k) { const b = $(k, el); if (b) b.focus({ preventScroll: true }); } };

  // ---------- Lấy đơn không cần nối Zalo ----------
  /** Chỉ Android cho app web nhận chia sẻ. App đã cài giữ khai báo cũ tới khi trình duyệt tự cập nhật, nên có lời nhắc gỡ ra cài lại. */
  const how = () => {
    const app = `<strong>${esc(T.app)}</strong>`; if (TWApp.ios) return '<ol class="ins-steps mot"><li><strong>Tin chữ:</strong> trong Zalo nhấn giữ tin, chọn Sao chép, rồi mở mục <strong>Dán tin</strong> ở trang này.</li><li><strong>Ảnh:</strong> lưu ảnh về máy, rồi mở mục <strong>Ảnh, tệp</strong> và chọn các ảnh đó.</li></ol><p class="muted">iPhone chưa cho app cài từ web nhận tin chia sẻ thẳng từ Zalo.</p>';
    return `<ol class="ins-steps mot"><li><strong>Cài app ${esc(T.app)}</strong> ra màn hình điện thoại này, bằng Chrome. Làm một lần.${TWApp.installed() ? "" : '<div class="row"><button class="btn btn-outline btn-sm" data-act="ins">Cài app</button></div>'}</li>
      <li><strong>Chia sẻ từ Zalo.</strong> Nhấn giữ tin hoặc ảnh có đơn, bấm <strong>Chuyển tiếp</strong> (có máy ghi Chia sẻ), chọn <strong>App khác</strong>, rồi chọn ${app}.</li><li>App mở ra với tin, ảnh vừa gửi. Bấm <strong>Lấy đơn</strong>.</li></ol>
      <p class="muted">Một đơn có cả tin chữ và ảnh thì chia sẻ lần lượt, web gom lại rồi bấm Lấy đơn một lần. Nhiều ảnh thì lưu về máy, vào Thư viện ảnh chọn hết rồi bấm Chia sẻ.</p><p class="muted">Không thấy ${app} trong danh sách, hoặc chỉ gửi được chữ: gỡ app ra rồi cài lại một lần.</p>`;
  };

  // ---------- Khung Zalo ----------
  const BUSY = ["connecting", "waiting_qr", "scanned"], RISK = "Nên dùng một nick Zalo phụ, không dùng số hotline: đây không phải kênh chính thức của Zalo nên tài khoản có thể bị khóa. Web chỉ đọc tin, không gửi tin nào.";
  /**
   * Khung Zalo trong el. Đổi nick thì nick cũ vẫn chạy tới khi nick mới vào xong. changed(z) được gọi khi nick hoặc tình trạng nối đã đổi.
   * Hai web dùng chung một Zalo do web chính nối (z.shared): web hai tab chỉ xem, đổi và thoát làm ở web chính. Muốn thì vẫn nối được Zalo riêng.
   */
  function frame(el, ok, { changed = () => {} } = {}) {
    const KEEP = `${CFG.luu || "tw_"}zalo_mat_khau`, kept = () => { try { return Date.now() - Number(localStorage.getItem(KEEP)) < 2 * 3600e3; } catch { return false; } };
    // solo: đang làm theo hướng dẫn đăng nhập bằng mật khẩu. Giữa chừng phải sang Firefox, máy có thể đóng app này, nên nhớ lại để mở ra đúng chỗ.
    let z = null, was = null, t = null, solo = kept(), pick = solo; const can = may("zalo.connect"), here = TWApp.phone(), android = /Android/i.test(navigator.userAgent), url = T.side() === "chau_au" ? "/admin/eu/zalo" : "/admin/zalo";
    // Zalo chỉ nhận mã khi quét bằng camera từ một màn hình khác, không nhận ảnh đã lưu. Chỉ có một điện thoại thì cho máy khác hiện mã, xem trang /ma.
    const at = `${location.host}${location.pathname.replace(/\/[^/]*$/, "")}/ma`, spaced = c => `${c.slice(0, 3)} ${c.slice(3)}`;
    const second = () => {
      const m = z.screen; if (!m) return ""; if (!m.code) return `<p class="ma-on" role="status">${m.open ? "Máy kia đang hiện mã. Mở Zalo trên điện thoại này và quét." : "Máy kia đã đóng trang hiện mã."}</p><button class="btn btn-outline btn-sm" data-act="zscreen">Lấy số mới cho máy khác</button>`;
      return `<div class="ma-so"><span>Mở trang <strong>${esc(at)}</strong></span><span>rồi nhập số <strong class="so">${spaced(m.code)}</strong></span></div><button class="btn btn-outline btn-sm" data-act="zsend">Gửi link sang máy khác</button>`;
    };
    const qr = l => {
      const img = `<img class="qr" src="${esc(l.qr)}" alt="Mã QR đăng nhập Zalo">`, late = '<p class="muted">Mã hết hạn thì web tự đổi mã mới.</p>', scan = "Bấm biểu tượng quét mã QR ở góc trên, đưa camera vào mã";
      return here ? `<div class="same"><strong>Nick Zalo nằm trên chính điện thoại này</strong><p class="muted">Zalo bắt quét bằng camera từ một màn hình khác, không nhận ảnh đã lưu. Máy tính, máy tính bảng hay điện thoại cũ đều được, máy đó không cần đăng nhập. Mỗi nick làm một lần.</p><ol class="ins-steps"><li>Trên máy tính hoặc điện thoại khác:${second()}</li><li>Trên điện thoại này, mở Zalo. ${scan} trên máy kia.</li><li>Bấm <strong>Đăng nhập</strong>, rồi quay lại đây.</li></ol></div><div class="same"><strong>Nick Zalo nằm trên điện thoại khác</strong><p class="muted">Dùng Zalo trên máy đó quét thẳng mã này.</p>${img}</div>${late}`
        : `<div class="zk-qr">${img}<div><ol class="ins-steps"><li>Mở nick Zalo muốn dùng trên điện thoại.</li><li>${scan} này.</li><li>Bấm <strong>Đăng nhập</strong>.</li></ol>${late}</div></div><details class="zk-m"><summary>Hiện mã ở máy khác</summary>${second()}</details>`;
    };
    const setSolo = v => { solo = v; try { if (v) localStorage.setItem(KEEP, Date.now()); else localStorage.removeItem(KEEP); } catch { /* không nhớ được cũng dùng được */ } };
    const FF = "org.mozilla.firefox", ADDON = "addons.mozilla.org/android/addon/cookie-editor/", inFirefox = `intent://${ADDON}#Intent;scheme=https;package=${FF};S.browser_fallback_url=${encodeURIComponent(`https://play.google.com/store/apps/details?id=${FF}`)};end`;
    /** Nối bằng một điện thoại: tự đăng nhập trên trang của Zalo trong Firefox rồi chép phiên sang đây (server/zalo/pasted.js). Chỉ Firefox trên Android gắn được tiện ích chép phiên. */
    const guide = err => `<h3>Đăng nhập bằng mật khẩu</h3><div class="warn"><span><strong>Zalo có thể từ chối cách này.</strong> Nếu ở bước 3 Zalo báo "Vì lý do bảo mật, vui lòng đăng nhập bằng QR Code" thì dừng lại, thử thêm cũng không được. Bấm Chọn cách khác ở cuối trang.</span></div>
      <ol class="ins-steps mot"><li><strong>Cài Firefox và tiện ích Cookie-Editor</strong> (chỉ lần đầu). Cài Firefox xong thì mở trang tiện ích bằng nút dưới đây, bấm <strong>Thêm vào Firefox</strong> (Add to Firefox). Đúng bản của <strong>cgagnier</strong>; có nhiều bản đặt tên giống, đừng cài nhầm.<div class="row"><a class="btn btn-outline btn-sm" href="https://play.google.com/store/apps/details?id=${FF}" target="_blank" rel="noopener">Cài Firefox</a><a class="btn btn-outline btn-sm" href="${esc(inFirefox)}">Mở trang tiện ích</a></div></li>
      <li><strong>Bật trang cho máy tính.</strong> Vẫn ở trang vừa mở trong Firefox, bấm nút ba chấm cạnh ô địa chỉ, bật <strong>Trang cho máy tính</strong> (Desktop site). Thiếu bước này thì Zalo đẩy sang Google Play.</li>
      <li><strong>Đăng nhập Zalo.</strong> Xóa địa chỉ đang có ở Firefox, gõ <strong>chat.zalo.me</strong>. Bấm nút ba gạch ở góc phải, ngay trên mã QR (không thấy thì xoay ngang điện thoại), chọn <strong>Đăng nhập với mật khẩu</strong>. Zalo hỏi thêm gì thì làm theo, tới khi thấy danh sách trò chuyện. Chữ nhỏ quá thì chụm hai ngón để phóng to.<div class="row"><button class="btn btn-outline btn-sm" data-act="zcopy">Chép địa chỉ chat.zalo.me</button></div></li>
      <li><strong>Chép phiên đăng nhập.</strong> Bấm nút ba chấm, chọn <strong>Tiện ích mở rộng</strong> (Extensions), chọn <strong>Cookie-Editor</strong>. Nó xin quyền ở trang này thì đồng ý. Bấm <strong>Export</strong>, chọn <strong>JSON</strong>.</li>
      <li><strong>Đóng thẻ Zalo trong Firefox</strong>, đừng bấm Đăng xuất. Quay lại đây rồi bấm nút này:${err}<div class="row"><button class="btn btn-brand" data-act="zpaste">Dán và nối Zalo</button></div>
        <details class="zk-m"><summary>Bấm mà không dán được</summary><label for="zphien">Giữ ngón tay vào ô này, chọn Dán</label><textarea id="zphien" class="textarea" rows="3" autocomplete="off" spellcheck="false"></textarea><div class="row"><button class="btn btn-outline btn-sm" data-act="zsendin">Nối Zalo</button></div></details></li></ol>
      <div class="warn"><span>Đoạn chép ở bước 4 mở được nick Zalo của anh/chị. Chỉ dán vào đây, không gửi cho ai, kể cả người nói là hỗ trợ kỹ thuật. Web không hỏi và không giữ mật khẩu Zalo.</span></div>
      <p class="muted">Chưa có hoặc quên mật khẩu: đặt lại trong app Zalo, mục Cá nhân, Cài đặt, Tài khoản và bảo mật.</p><p class="muted">Nối xong thì gỡ Cookie-Editor khỏi Firefox cũng được.</p>`;
    const ways = again => `<div class="zk-w"><button class="btn btn-brand" data-act="zqr">${again ? "Lấy mã QR mới" : "Quét mã QR từ màn hình khác"}</button><p class="muted">Làm một lần, chừng một phút. Máy tính, máy tính bảng, điện thoại cũ đều được, kể cả điện thoại đang giữ web. Máy đó chỉ mở một trang, không cần đăng nhập.</p></div><details class="zk-m"><summary>Cách khác: đăng nhập bằng mật khẩu</summary><p class="muted">Không cần màn hình khác, nhưng phải cài thêm Firefox và Zalo có thể từ chối.</p><button class="btn btn-outline btn-sm" data-act="zsolo">Thử bằng mật khẩu</button></details>`;
    /** Phần chọn nick, mở ra khi bấm Đổi Zalo hoặc Nối Zalo. */
    const choose = (on, l) => {
      const past = z.past || [], busy = l && BUSY.includes(l.state), err = l && l.state === "error" && (on || pick) ? `<div class="warn bad"><span>${esc(l.message)}</span></div>` : "";
      const keep = on ? `<p class="muted">Zalo ${name(z.account)} vẫn chạy tới khi nick mới vào xong. Nhóm, đơn và lịch sử giữ nguyên.</p>` : "", stop = `<button class="btn btn-outline" data-act="zstop">${on ? "Thôi, giữ nick cũ" : busy ? "Hủy" : "Đóng"}</button>`;
      if (busy) return `<div class="zk-l">${keep}<p role="status"><strong>${esc(l.message)}</strong></p>${l.state === "waiting_qr" && l.qr ? qr(l) : ""}<div class="row">${android && l.state === "waiting_qr" ? '<button class="btn btn-outline" data-act="zback">Không có màn hình khác</button>' : ""}${stop}</div></div>`;
      if (solo) return `<div class="zk-l">${keep}${guide(err)}<div class="row"><button class="btn btn-outline" data-act="zback">Chọn cách khác</button></div></div>`;
      return `<div class="zk-l">${keep}${err}${past.length ? `<h3>Nick đã dùng</h3>${past.map(a => `<div class="zk-c"><span>${name(a)}</span><div class="row"><button class="btn btn-brand btn-sm" data-act="zuse" data-id="${esc(a.uid)}">Dùng nick này</button><button class="btn btn-outline btn-sm" data-act="zforget" data-id="${esc(a.uid)}" data-n="${esc(a.name)}">Quên</button></div></div>`).join("")}<h3>Nick khác</h3>` : ""}<p class="muted">${RISK}</p>${here ? '<p class="muted">Đăng nhập trong app Zalo không tự nối sang web. Lần đầu dùng một nick thì chọn một cách dưới đây.</p>' : ""}
        ${android ? ways(err) : ""}<div class="row">${android ? "" : `<button class="btn ${past.length ? "btn-outline" : "btn-brand"}" data-act="zqr">${err ? "Lấy mã mới" : past.length ? "Nối nick mới bằng mã QR" : "Quét mã QR"}</button>`}${on || !past.length ? stop : ""}</div></div>`;
    };
    const draw = () => {
      const on = z.state === "connected", shared = z.shared === "on", wait = z.shared === "wait", l = z.swap || (on ? null : z), busy = l && BUSY.includes(l.state), idle = !on && !busy && !shared && !wait && !z.has_saved_session && (z.past || []).length > 0, open = can && (pick || busy || !!z.swap || idle) && !(wait && !pick && !busy);
      const who = z.account ? `Zalo ${name(z.account)}` : "Zalo", btn = [], b = (a, t2, c = "btn-outline") => btn.push(`<button class="btn ${c}" data-act="${a}">${t2}</button>`), far = (t2, c) => btn.push(`<a class="btn ${c}" href="${other()}">${t2}</a>`);
      const [cls, head, sub] = on ? ["on", who, `Đang nhận tin nhóm.${z.heard && z.heard.last_at ? ` Tin gần nhất ${ago(z.heard.last_at)}.` : ""}${shared ? ` Dùng chung nick của ${esc(KIA)}.` : z.shared === "lend" ? ` ${esc(KIA[0].toUpperCase() + KIA.slice(1))} cũng dùng nick này.` : ""}`]
        : busy ? ["wait", z.state === "connecting" && z.account ? `Đang nối lại ${who}` : "Đang nối Zalo", esc(z.state === "connecting" ? "Chờ một lát." : "Làm theo các bước dưới.")]
          : z.state === "error" ? ["off", z.account ? `${who} đang mất kết nối` : "Chưa nối được Zalo", esc(z.message)] : ["off", wait ? `Chờ Zalo của ${esc(KIA)}` : "Chưa nối Zalo", esc(z.message || "Nối một nick Zalo đang ở trong các nhóm có đơn.")];
      if (!can) { if (!on) btn.push('<span class="muted">Nhờ Super Admin nối Zalo.</span>'); } else if (!open) {
        if (shared || wait) far(on ? `Đổi Zalo ở ${esc(KIA)}` : `Nối Zalo ở ${esc(KIA)}`, on ? "btn-outline" : "btn-brand");
        else { if (!on && z.has_saved_session) b("zagain", "Nối lại", "btn-brand"); b("zopen", on ? "Đổi Zalo" : z.has_saved_session ? "Dùng nick khác" : "Nối Zalo", !on && !z.has_saved_session ? "btn-brand" : "btn-outline"); if (on || z.has_saved_session) b("zoff", "Thoát"); }
      }
      const more = can && !open && KIA && (shared || wait || z.shared === "own") ? `<details class="zk-m"><summary>Khác</summary>${z.shared === "own" ? `<p class="muted">Web này đang nối nick riêng.</p><button class="btn btn-outline btn-sm" data-act="zshare">Dùng chung Zalo của ${esc(KIA)}</button>` : `<p class="muted">Không cần nối thêm gì. Chỉ khi muốn web này chạy một nick khác hẳn ${esc(KIA)} thì mới nối riêng.</p><button class="btn btn-outline btn-sm" data-act="zopen">Nối nick riêng cho web này</button>`}</details>` : "";
      put(el, `<div class="zk"><span class="den ${cls}" aria-hidden="true"></span><div class="zk-t"><div>${head}</div><p class="muted" role="status">${sub}</p></div><div class="row">${btn.join("")}</div></div>${open ? choose(on, l) : more}${here && !on && !busy && !(open && solo) && may("orders.create") ? `<details class="zk-m zk-k"><summary>Lấy đơn không cần nối Zalo</summary><p class="muted">Chia sẻ từng tin, từng ảnh từ Zalo sang app. Web không tự lấy, nhưng làm được ngay trên một điện thoại.</p>${how()}</details>` : ""}`);
    };
    const tick = async () => {
      clearTimeout(t); const got = await api("GET", url).catch(() => null); if (!ok() || !el.isConnected) return; clearTimeout(t);
      if (got) { const swapped = z && z.swap && !got.swap; z = got; const now = `${z.state === "connected"} ${z.state === "connected" ? z.account.uid : ""}`, moved = was !== null && was !== now; if ((moved || swapped) && z.state === "connected") { pick = false; setSolo(false); } was = now; draw(); if (moved) changed(z); }
      t = setTimeout(tick, got && (z.swap || BUSY.includes(z.state)) ? 1500 : got && z.state === "connected" ? 10000 : 4000);
    };
    const now = async p => { await p; await tick(); };
    const send = async () => {
      if (!z.screen || !z.screen.code) return; const url = `${location.protocol}//${at}#${z.screen.code}`;
      if (navigator.share && here) { try { await navigator.share({ title: "Hiện mã QR để nối Zalo", url }); } catch { /* bấm hủy */ } return; }
      try { await navigator.clipboard.writeText(url); toast("Đã sao chép link. Mở link này trên máy khác, dùng được một lần."); } catch { toast(`Mở ${at} trên máy kia rồi nhập số ${spaced(z.screen.code)}.`); }
    };
    const paste = async text => {
      if (!text.trim()) { const d = $(".mot .zk-m", el); if (d) { d.open = true; $("textarea", d).focus(); } return toast("Máy chưa cho đọc chỗ vừa chép. Giữ ngón tay vào ô, chọn Dán, rồi bấm Nối Zalo."); }
      await now(api("POST", "/admin/zalo/pasted", { session: text })); navigator.clipboard?.writeText("").catch(() => { /* máy không cho xóa thì thôi */ });
    };
    const getQr = async () => { pick = true; setSolo(false); await now(api("POST", "/admin/zalo/qr")); el.scrollIntoView({ block: "nearest" }); }, both = () => (z && z.shared === "lend" ? "Cả hai web" : "Web");
    const acts = {
      // Chưa dùng nick nào khác thì đi thẳng tới mã QR, khỏi bấm thêm lần nữa.
      zsend: send, zscreen: () => now(api("POST", "/admin/zalo/screen")), zqr: getQr, zopen: async () => { if (!(z.past || []).length && !android) return getQr(); pick = true; draw(); }, zagain: () => now(api("POST", "/admin/zalo/reconnect")),
      zsolo: async () => { pick = true; setSolo(true); if (BUSY.includes((z.swap || z).state)) return now(api("POST", "/admin/zalo/qr/cancel")); draw(); el.scrollIntoView({ block: "start" }); }, zback: async () => { pick = true; setSolo(false); if (BUSY.includes((z.swap || z).state)) await now(api("POST", "/admin/zalo/qr/cancel")); draw(); const d = $(".zk-k", el); if (d) d.open = true; },
      zcopy: async () => { try { await navigator.clipboard.writeText("chat.zalo.me"); toast("Đã chép. Sang Firefox dán vào ô địa chỉ."); } catch { toast("Máy không cho chép, gõ tay chat.zalo.me."); } },
      zpaste: async () => { let text = ""; try { text = await navigator.clipboard.readText(); } catch { /* chưa cho phép: dán tay */ } return paste(text); }, zsendin: () => paste($("#zphien", el).value),
      zstop: async () => { pick = false; setSolo(false); if (z.swap || BUSY.includes(z.state)) return now(api("POST", "/admin/zalo/qr/cancel")); draw(); },
      zuse: d => { pick = true; return now(api("POST", "/admin/zalo/past", { uid: d.id })); },
      zforget: d => { confirmBox(`Quên nick ${d.n}?`, "Web xóa phiên đăng nhập đã lưu của nick này. Muốn dùng lại thì quét mã QR.", "Quên nick", () => now(api("DELETE", `/admin/zalo/past/${encodeURIComponent(d.id)}`))); },
      zoff: () => { confirmBox(`Thoát Zalo${z.account ? ` ${z.account.name}` : ""}?`, `${both()} ngừng lấy tin mới. Nhóm, đơn và lịch sử giữ nguyên. Web vẫn nhớ nick này, muốn vào lại chỉ cần bấm Dùng nick này. Muốn đổi sang nick khác thì bấm Đổi Zalo, không cần thoát trước.`, "Thoát Zalo", f => now(api("POST", "/admin/zalo/disconnect", { forget: !!val(f, "quen") })), '<label class="check"><input type="checkbox" name="quen"> <span>Quên luôn nick này, lần sau phải quét mã QR</span></label>'); },
      zshare: () => { confirmBox(`Dùng chung Zalo của ${KIA}?`, `Web này thôi dùng nick riêng và đọc tin qua nick đang nối ở ${KIA}. Nhóm nào nick đó không tham gia thì không có tin mới. Đơn đã lấy giữ nguyên.`, "Dùng chung", () => now(api("POST", "/admin/zalo/disconnect"))); }
    };
    return { acts, tick };
  }

  // ---------- Thêm nhóm, cài đặt một nhóm ----------
  const SUP = [["", "Chưa chọn"], ["company", "Công ty trực tiếp tuyển"], ["other", "Đơn vị khác tuyển"]];
  const people = (first, cur) => `${opt("", first, cur)}${T.officers().map(u => opt(u.id, u.name, cur)).join("")}`;
  /** Nhóm vừa có người phụ trách: đơn đang có mà chưa ai nhận thì hỏi giao luôn, khỏi phải mở từng đơn. Trả về true khi có hỏi. */
  async function handOver(id, officer_id, done) {
    const c = cfg(), lists = await Promise.all(["pending", "published"].map(status => api("GET", `${c.api}/orders?${new URLSearchParams({ status, source: `g:${id}`, officer: "none", size: 1 })}`))), ids = lists.flatMap(x => x.ids), who = (T.officers().find(u => u.id === officer_id) || {}).name; if (!ids.length) return false;
    confirmBox(`Giao luôn ${nf(ids.length)} đơn đang có?`, `Nhóm này có ${nf(ids.length)} đơn chưa giao ai. Giao hết cho ${who}, khách sẽ thấy tên người này trên đơn.`, "Giao luôn", async () => { let n = 0; for (let i = 0; i < ids.length; i += 100) n += (await api("POST", `${c.api}/orders/bulk-edit`, { ids: ids.slice(i, i + 100), patch: { officer_id } })).ok; toast(`Đã giao ${nf(n)} đơn cho ${who}.`); await done(); }); return true;
  }
  const patch = (id, body) => api("PATCH", `${cfg().api}/groups/${encodeURIComponent(id)}`, body);
  /** Mọi cài đặt của một nhóm trong một hộp. g: nhóm trong danh sách của máy chủ. done(): đã đổi xong, trang tải lại. */
  function settings(g, done) {
    const c = cfg(), on = g.status === "active", close = () => $("#dlg").close();
    const d = dialog({ title: g.name, small: true, body: `<p class="muted" style="margin:0;">${esc(g.added_by || "Chưa rõ ai")} thêm nhóm${g.added_at ? ` ngày ${when(g.added_at).split(" ").pop()}` : ""}. Đang có ${nf(g.order_count)} đơn.</p>
      <div class="f"><label for="nz-of">Cán bộ phụ trách đơn của nhóm</label><select class="select" name="officer_id" id="nz-of">${people("Chưa giao ai, khách gọi hotline", g.officer_id || "")}</select></div><div class="f"><label for="nz-su">Đơn của nhóm do ai tuyển</label><select class="select" name="supplier" id="nz-su">${SUP.map(([v, l]) => opt(v, l, g.supplier || "")).join("")}</select></div>
      <div class="row nz-x"><button type="button" class="btn btn-outline btn-sm" data-x="stop">${on ? "Tạm dừng lấy đơn" : "Lấy đơn trở lại"}</button><button type="button" class="btn btn-outline btn-sm" data-x="del">Gỡ nhóm khỏi web</button></div>`, foot: '<button type="button" class="btn btn-outline" data-close>Đóng</button><button class="btn btn-brand">Lưu</button>',
      onSubmit: async f => {
        const officer = val(f, "officer_id"), next = { ...(officer !== (g.officer_id || "") ? { officer_id: officer || null } : {}), ...(val(f, "supplier") !== (g.supplier || "") ? { supplier: val(f, "supplier") } : {}) }; if (!Object.keys(next).length) return true;
        await patch(g.id, next); toast("Đã lưu cài đặt nhóm."); await done(); return next.officer_id && (await handOver(g.id, next.officer_id, done)) ? false : true;
      } });
    $(".nz-x", d).onclick = async e => {
      const x = e.target.dataset.x; if (x === "del") return remove(g, done); if (x !== "stop") return; e.target.disabled = true;
      try { await toggle(g, on ? "paused" : "active"); close(); await done(); } catch (err) { toast(err.message); e.target.disabled = false; }
    };
  }
  const toggle = async (g, status) => { await patch(g.id, { status }); toast(status === "active" ? "Đã lấy đơn của nhóm trở lại." : "Đã tạm dừng. Web không đọc nhóm này nữa, đơn đã có giữ nguyên."); };
  const remove = (g, done) => confirmBox(`Gỡ nhóm ${g.name}?`, "Web ngừng đọc nhóm này và xóa các tin đã lưu của nhóm.", "Gỡ nhóm", async f => { const x = await api("DELETE", `${cfg().api}/groups/${encodeURIComponent(g.id)}?archive=${val(f, "arc") ? 1 : 0}`); toast(`Đã gỡ nhóm${x.archived ? `, chuyển ${nf(x.archived)} đơn vào Lưu trữ` : ""}.`); await done(); }, `<label class="check"><input type="checkbox" name="arc"> <span>Gỡ luôn ${nf(g.order_count)} đơn của nhóm khỏi web, chuyển vào Lưu trữ (khôi phục được)</span></label>`);
  async function addGroups(done) {
    const base = `${cfg().api}/groups`, a = (await api("GET", `${base}/available?refresh=1`)).groups, d = dialog({ title: "Chọn nhóm có đơn hàng", body: `<p class="muted" style="margin:0;">Web chỉ đọc các nhóm được chọn. Nhóm khác và chat riêng của nick Zalo này đều bị bỏ qua, không lưu tin.</p><input class="input" id="gs" type="search" placeholder="Tìm tên nhóm..." aria-label="Tìm nhóm"><div class="chon">${a.map(x => `<label class="check" data-n="${esc(x.name.toLowerCase())}"><input type="checkbox" name="g" value="${esc(x.id)}" ${x.added ? "checked disabled" : ""}> <span>${esc(x.name)} <span class="muted">${x.added ? "đã thêm" : x.member_count ? `${nf(x.member_count)} thành viên` : ""}</span></span></label>`).join("") || "Nick Zalo này chưa tham gia nhóm nào."}</div><div class="f"><label for="of">Cán bộ phụ trách đơn của nhóm</label><select class="select" name="officer" id="of">${people("Chưa giao ai, khách gọi hotline", "")}</select></div>`, foot: '<button type="button" class="btn btn-outline" data-close>Thôi</button><button class="btn btn-brand">Thêm các nhóm đã chọn</button>',
      onSubmit: async f => { const ids = $$('[name="g"]:checked:not(:disabled)', f).map(x => x.value); if (!ids.length) throw new Error("Hãy chọn ít nhất một nhóm."); const x = await api("POST", base, { ids, officer_id: val(f, "officer") || null }); toast(`Đã thêm ${nf(x.added)} nhóm. Từ giờ có tin mới là web tự đọc.`); await done(); } });
    $("#gs", d).oninput = e => $$("[data-n]", d).forEach(l => l.classList.toggle("hidden", !l.dataset.n.includes(e.target.value.toLowerCase())));
  }

  // ---------- Kết quả lấy đơn ----------
  const COLS = [["found", "Đơn", ""], ["published", "Đã đăng", "published"], ["duplicate", "Trùng", "duplicate"], ["pending", "Chờ duyệt", "pending"], ["expired", "Hết hạn", "expired"], ["error", "Lỗi", "error"]];
  function scanTable(v) {
    const num = (n, g, r) => (n ? `<button class="link" data-act="items" data-scan="${v.id}" data-group="${esc(g)}" data-result="${r}">${nf(n)}</button>` : "0");
    const line = (g, id) => `<td class="n" data-l="Tin đã đọc">${nf(g.messages)}</td><td class="n" data-l="Ảnh, tệp">${nf(g.images)}</td>${COLS.map(([k, l, r]) => `<td class="n" data-l="${l}">${num(g[k], id, r)}</td>`).join("")}`;
    return `<div class="tablewrap"><table class="t stack"><thead><tr><th>Nhóm</th><th class="n">Tin đã đọc</th><th class="n">Ảnh, tệp</th>${COLS.map(c => `<th class="n">${c[1]}</th>`).join("")}<th>Trạng thái</th></tr></thead><tbody>${v.groups.map(g => `<tr><td class="name"><strong>${esc(g.name)}</strong>${g.note ? `<div class="muted">${esc(g.note)}</div>` : ""}</td>${line(g, g.group_id)}<td data-l="Trạng thái">${st(g.status)}</td></tr>`).join("")}<tr class="sum"><td class="name">TỔNG ${v.groups.length} nhóm</td>${line(v.total, "")}<td></td></tr></tbody></table></div>`;
  }
  const RES = { published: "Đã đăng", duplicate: "Trùng, không đăng", pending: "Chờ duyệt", expired: "Hết hạn, không đăng", error: "Lỗi" };
  async function showItems({ scan, group, result }, p = 1) {
    const r = await api("GET", `/admin/scans/${scan}/items?group=${encodeURIComponent(group)}&result=${result}&page=${p}`), more = r.total > r.page * r.size;
    const d = dialog({ title: `${result ? RES[result] : "Tất cả đơn lấy được"} (${nf(r.total)})`, body: r.items.map(i => `<div class="qi"><div class="row">${st(i.result, RES[i.result])}<span class="muted">${esc(i.group_name)} • ${esc(i.sender_name)} • ${when(i.msg_ts)}</span></div><strong>${esc(i.title)}</strong>${i.reason ? `<div class="muted">${esc(i.reason)}</div>` : ""}<div class="row">${i.order_id ? `<button type="button" class="btn btn-outline btn-sm" data-open="${i.order_id}">Mở đơn ${esc(i.order_code)}</button>` : ""}${i.duplicate_of ? `<button type="button" class="btn btn-outline btn-sm" data-so="i${i.id}">So với đơn ${esc(i.dup_code)}</button><button type="button" class="btn btn-outline btn-sm" data-open="${i.duplicate_of}">Mở đơn ${esc(i.dup_code)}</button>` : ""}</div>${i.excerpt ? `<details><summary class="muted">Tin gốc</summary><pre class="raw">${esc(i.excerpt)}</pre></details>` : ""}</div>`).join("") || "Không có đơn nào.",
      foot: more || p > 1 ? `${p > 1 ? '<button type="button" class="btn btn-outline" data-pg="-1">Trang trước</button>' : ""}${more ? '<button type="button" class="btn btn-outline" data-pg="1">Trang sau</button>' : ""}` : "" });
    $("form", d).onclick = e => { const o = e.target.closest("[data-open]"), g = e.target.closest("[data-pg]"), c = e.target.closest("[data-so]"); if (c) T.SO.open(c.dataset.so, () => T.go(T.page())).catch(err => toast(err.message)); if (o) { d.close(); T.DON.open(o.dataset.open).catch(err => toast(err.message)); } if (g) showItems({ scan, group, result }, p + Number(g.dataset.pg)); };
  }
  const WHAT = { pending: ["pending", "Đơn mới"], duplicate: ["closed", "Đã có"], none: ["closed", "Không có đơn"], error: ["error", "Lỗi"] }, KW = { text: "Tin chữ", image: "Ảnh", file: "Tệp" }, EU_COLS = [["messages", "Tin"], ["files", "Ảnh, tệp"], ["orders", "Đơn mới"], ["duplicate", "Đã có"], ["error", "Lỗi"]];
  /** Hai bên có hai bộ đọc tin khác nhau. Chỗ khác nhau gom hết vào đây. */
  const SCAN = {
    dai_loan: {
      list: async () => (await api("GET", "/admin/scans?size=10")).scans, view: id => api("GET", `/admin/scans/${id}`), table: scanTable,
      line: t => `${nf(t.found)} đơn: ${nf(t.pending)} chờ duyệt, ${nf(t.published)} tự đăng, ${nf(t.duplicate)} đã có${t.expired ? `, ${nf(t.expired)} hết hạn` : ""}${t.error ? `, ${nf(t.error)} lỗi` : ""}`,
      live: p => ({ group: p.group_name, percent: p.percent, stopping: p.cancelling, text: p.phase === "fetch" ? `Đang hỏi Zalo nhóm ${p.group_index}/${p.group_total}${p.eta_ms === null ? "" : `, còn khoảng ${dur(p.eta_ms)}`}` : `Đang đọc tin ${nf(p.processed)}/${nf(p.to_process)}` })
    },
    chau_au: {
      list: async () => (await api("GET", "/admin/eu/scans")).scans, view: id => api("GET", `/admin/eu/scans/${id}`),
      line: t => `${nf(t.messages)} tin, trong đó ${nf(t.files)} ảnh và tệp: ${nf(t.orders)} đơn chờ duyệt, ${nf(t.duplicate)} đã có${t.error ? `, ${nf(t.error)} lỗi` : ""}`,
      table: v => `<div class="tablewrap"><table class="t stack"><thead><tr><th>Nhóm</th>${EU_COLS.map(x => `<th class="n">${x[1]}</th>`).join("")}</tr></thead><tbody>${v.groups.map(g => `<tr><td class="name"><strong>${esc(g.name)}</strong>${g.note ? `<div class="muted">${esc(g.note)}</div>` : ""}</td>${EU_COLS.map(([k, l]) => `<td class="n" data-l="${l}">${nf(g[k])}</td>`).join("")}</tr>`).join("")}</tbody></table></div>${(v.items || []).map(i => `<div class="qi"><div class="row">${st(...WHAT[i.result])}${i.order_id ? `<button class="link" data-act="open" data-id="${i.order_id}">${esc(i.code)} – ${esc(i.title)}</button>` : `<strong>${esc(i.title || KW[i.kind])}</strong>`}</div><div class="muted">${esc(KW[i.kind])} • ${esc(i.group)}${i.sender ? ` • ${esc(i.sender)}` : ""} • ${when(i.at)}${i.reason ? `<br>${esc(i.reason)}` : ""}</div></div>`).join("")}`,
      live: p => ({ group: p.group, percent: p.percent, stopping: p.cancelling, text: p.phase === "fetch" ? "Đang hỏi Zalo" : `Đã đọc ${nf(p.done)}/${nf(p.todo)} tin` })
    }
  };

  // ---------- Trang Lấy đơn, mục Nhóm Zalo ----------
  const STEPS = who => [`Mở sẵn Zalo ${who} trên điện thoại, để màn hình sáng.`, "Chọn số ngày rồi bấm <strong>Lấy tin cũ từ điện thoại</strong>.", "Trong Zalo hiện hộp <strong>Đồng bộ tin nhắn</strong>, bấm <strong>Đồng bộ ngay</strong>.", "Chờ web nhận xong. Web tự đọc ra đơn."];
  const AT = { calling: 0, silent: 0, sleeping: 0, relink: 1, confirm: 2, receiving: 3 }, FEW = matchMedia("(max-width: 860px)").matches ? 4 : 6, ORDER = { out: 0, error: 0, ok: 1, quiet: 1, zalo: 1, paused: 2 };
  /** el: khung trên, extra: khung dưới danh sách chờ duyệt. X: { ok, c, acts, pend }. arg.old: mở sẵn phần lấy tin cũ. */
  function tab(el, extra, X, arg = {}) {
    const { ok, c, acts } = X, Q = SCAN[c.side], run = may("scan.run"), man = may("groups.manage"), sw = may("settings.manage");
    let g = null, all = false, watching = null, mine = false, sum = null, timer = null, phoneT = null, shown = "", ran = false, note = "";
    const later = ms => { clearTimeout(timer); if (ok()) timer = setTimeout(poll, ms); }, byId = id => g.groups.find(x => x.id === id), linked = () => !!g && g.zalo.state === "connected", who = () => (linked() && g.zalo.account ? name(g.zalo.account) : "");
    el.innerHTML = `<section class="panel zk-p" id="zl" aria-label="Zalo đang nối"><p class="muted" style="margin:0;">Đang xem Zalo...</p></section><div id="nz-w"></div><section class="panel" id="nz"><div id="nz-a"></div><div id="live" aria-live="polite"></div><div id="nz-l"><p class="muted" style="margin:0;">Đang tải nhóm...</p></div></section>`;
    extra.innerHTML = `${man ? `<details class="panel hd" id="cu" ${arg.old ? "open" : ""}><summary>Lấy thêm tin của những ngày trước</summary><div id="phone"></div></details>` : ""}<details class="panel hd" id="lsu"><summary>Lịch sử lấy đơn</summary><div id="hist"></div></details>
      <details class="panel hd"><summary>Cách dùng</summary><ol class="ins-steps"><li><strong>Nối một nick Zalo</strong> đang ở trong các nhóm có đơn. Làm một lần, web tự giữ kết nối.</li><li><strong>Thêm nhóm</strong> và chọn cán bộ phụ trách.</li><li>Nhóm có tin mới là web tự đọc chữ, ảnh, PDF, Word, Excel. Đơn nằm ở <strong>Đơn chờ duyệt</strong>, xem rồi đăng.</li></ol><p class="muted">Đổi sang nick khác thì bấm Đổi Zalo. Các nhóm cũ được giữ, nick mới có trong nhóm nào thì web lấy tiếp nhóm đó. Ảnh hộ chiếu, căn cước và ảnh không có đơn thì web xóa ngay. Đơn giống từ 95% một đơn đã có thì không tự đăng, nằm ở mục Đơn trùng để so.</p>${TWApp.phone() && may("orders.create") ? `<h3>Lấy một tin hay ảnh ngoài các nhóm trên</h3>${how()}` : ""}</details>`;

    const drawAuto = () => {
      const on = g.auto.on, any = g.groups.some(x => x.status === "active");
      put($("#nz-a"), `<div class="nz-h"><div class="nz-s">${sw ? `<label class="gat"><input type="checkbox" role="switch" data-auto ${on ? "checked" : ""}><i aria-hidden="true"></i><strong>Tự lấy đơn</strong></label>` : `<strong>Tự lấy đơn: ${on ? "bật" : "tắt"}</strong>`}<p class="muted">${on && !linked() ? "Đang bật, chờ nối Zalo xong là chạy tiếp." : on ? `Nhóm có tin mới là web tự đọc, đơn vào Chờ duyệt.${g.auto.publish ? " Đơn chữ đủ thông tin và không trùng thì tự lên web." : ""}` : "Đang tắt. Web chỉ đọc khi có người bấm Lấy đơn ngay."}</p></div>${run && any ? `<button class="btn btn-brand" data-act="pull" ${linked() && !g.auto.live ? "" : "disabled"}>Lấy đơn ngay</button>` : ""}</div>`);
    };
    const row = x => {
      const bad = ["out", "error"].includes(x.state), fit = (g.lost || []).find(y => y.id === x.id && y.match), n = (k, l, a, cls = "") => (x[k] ? `<button class="link ${cls}" data-act="${a}" data-id="${esc(x.id)}" data-s="${l[0]}">${nf(x[k])} ${l[1]}</button>` : "");
      const todo = fit ? '<span class="muted">Nick này có một nhóm trùng tên.</span>' : x.state === "out" ? "Cho nick đang nối vào nhóm này rồi bấm Xem lại, hoặc đổi sang nick có trong nhóm." : "";
      const fix = !man ? "" : fit ? `<button class="btn btn-brand btn-sm" data-act="relink" data-id="${esc(x.id)}">Nối lại</button>` : x.state === "out" ? '<button class="btn btn-outline btn-sm" data-act="recheck">Xem lại</button>' : x.state === "paused" ? `<button class="btn btn-outline btn-sm" data-act="gon" data-id="${esc(x.id)}">Lấy trở lại</button>` : "";
      const pull = run && ["ok", "quiet", "error"].includes(x.state) ? `<button class="btn btn-outline btn-sm" data-act="pull" data-id="${esc(x.id)}" ${linked() && !g.auto.live ? "" : "disabled"}>${x.state === "error" ? "Thử lại" : "Lấy ngay"}</button>` : "";
      return `<li class="gz${bad ? " vuong" : ""}"><span class="den ${x.state === "ok" ? "on" : bad ? "off" : "wait"}" aria-hidden="true"></span><div class="gz-t"><strong>${esc(x.name)}</strong><p>${esc(x.state_text)}${x.state !== "paused" && x.last_msg_ts ? ` Tin gần nhất ${ago(x.last_msg_ts)}.` : ""}</p>${todo ? `<p>${todo}</p>` : ""}<p class="muted">${x.officer_name ? `${esc(x.officer_name)} phụ trách` : "Chưa giao cán bộ"}${x.supplier ? "" : " • chưa chọn đơn do ai tuyển"}</p></div>
        <div class="gz-n">${n("pending_count", ["pending", "chờ duyệt"], "see", "cho")}${n("twin_count", ["", "đơn trùng"], "twins", "cho")}${n("published_count", ["published", "đang đăng"], "see")}${x.order_count ? "" : '<span class="muted">Chưa có đơn</span>'}</div><div class="gz-b row">${fix}${pull}${man ? `<button class="btn btn-outline btn-sm" data-act="gset" data-id="${esc(x.id)}">Cài đặt</button>` : ""}</div></li>`;
    };
    const drawGroups = () => {
      if (!g) return; const list = [...g.groups].sort((a, b) => ORDER[a.state] - ORDER[b.state] || (b.last_msg_ts || 0) - (a.last_msg_ts || 0)), on = list.filter(x => x.status === "active").length, few = all ? list : list.slice(0, Math.max(FEW, list.filter(x => ["out", "error"].includes(x.state)).length)), fit = (g.lost || []).filter(x => x.match), out = list.filter(x => x.state === "out").length;
      put($("#nz-l"), `<div class="head nz-c"><h2>${list.length ? `${nf(on)} nhóm ${linked() ? "đang lấy đơn" : "chờ nối Zalo"}${list.length > on ? `, ${nf(list.length - on)} nhóm tạm dừng` : ""}` : "Chưa có nhóm nào"}</h2>${man ? `<button class="btn ${list.length ? "btn-outline btn-sm" : "btn-brand"}" data-act="gadd" ${linked() ? "" : "disabled"}>Thêm nhóm</button>` : ""}</div>${list.length ? `<ul class="gz-l">${few.map(row).join("")}</ul>${list.length > few.length ? `<button class="link" data-act="more">Xem cả ${nf(list.length)} nhóm</button>` : ""}` : `<p class="muted" style="margin:0;">${!linked() ? "Nối Zalo ở khung trên, rồi thêm các nhóm có đơn hàng." : man ? "Bấm Thêm nhóm để chọn các nhóm có đơn hàng." : "Nhờ quản lý thêm nhóm."}</p>`}`);
      put($("#nz-w"), `${note ? `<div class="warn okbox"><span>${note}</span></div>` : ""}${fit.length && man ? `<div class="warn"><span><strong>${nf(fit.length)} nhóm cũ trùng tên với nhóm của nick đang nối:</strong> ${esc(fit.slice(0, 4).map(x => x.name).join(", "))}${fit.length > 4 ? "..." : ""}. Đúng là các nhóm đó thì nối lại, đơn và lịch sử giữ nguyên.</span><button class="btn btn-brand btn-sm" data-act="relink">Nối lại ${fit.length > 1 ? "tất cả" : ""}</button></div>` : ""}${out && out > fit.length && linked() ? `<div class="warn bad"><span>Nick đang nối không có trong ${nf(out - fit.length)} nhóm nên các nhóm đó không có tin mới. Xem dòng đỏ bên dưới.</span></div>` : ""}`);
    };
    const drawLive = v => { const p = v.progress && Q.live(v.progress); if (!p) return; put($("#live"), `<div class="chay"><div class="row"><span class="grow"><strong>${mine ? "Đang lấy đơn" : "Web đang tự đọc tin mới"}</strong>${p.group ? `: ${esc(p.group)}` : ""}</span>${run && mine ? `<button class="btn btn-outline btn-sm" data-act="cancel" data-id="${v.id}" ${p.stopping ? "disabled" : ""}>${p.stopping ? "Đang dừng..." : "Dừng"}</button>` : ""}</div><div class="bar" role="progressbar" aria-label="Tiến độ lấy đơn" aria-valuenow="${p.percent}" aria-valuemin="0" aria-valuemax="100"><i style="width:${p.percent}%"></i></div><p class="muted">${esc(p.text)}. ${Q.line(v.total)}.</p></div>`); };
    const drawDone = v => put($("#live"), `<div class="chay"><p class="warn ${v.status === "done" ? "okbox" : "bad"}"><span><strong>${v.status === "done" ? "Lấy xong." : `${S[v.status]}.`}</strong> ${Q.line(v.total)}.${v.message ? `<br>${esc(v.message)}` : ""}</span></p><details><summary>Xem từng nhóm</summary>${Q.table(v)}</details></div>`);
    const hist = async () => { const list = (await Q.list().catch(() => [])).filter(v => v.status !== "running"); if (!ok()) return; $("#hist").innerHTML = `${c.side === "dai_loan" && list.length ? '<div class="row"><button class="btn btn-outline btn-sm" data-act="xlsx">Tải Excel</button></div>' : ""}${list.map(v => `<details class="ndh" data-scan="${v.id}"><summary>${v.status === "done" ? "" : `${st(v.status)} `}<strong>${v.trigger === "auto" || v.auto ? `Web tự lấy, ngày ${when(v.started_at).split(" ").pop()}` : `${when(v.started_at)} • ${esc(v.user_name)}`}</strong> • ${Q.line(v.total)}</summary><div class="its"></div></details>`).join("") || '<p class="muted" style="margin:0;">Chưa có lần nào.</p>'}`; $$("[data-scan]", extra).forEach(d => { d.ontoggle = async () => { if (!d.open || d.dataset.on) return; d.dataset.on = 1; const v = await Q.view(d.dataset.scan).catch(() => null); if (v && d.isConnected) $(".its", d).innerHTML = `${v.message ? `<p class="muted">${esc(v.message)}</p>` : ""}${Q.table(v)}`; }; }); };

    /** Một nhịp: hỏi tình trạng nhóm; đang có lần lấy nào chạy thì theo dõi sát, xong thì báo kết quả. */
    async function load() {
      const r = await api("GET", `${c.api}/groups`).catch(err => { if (!g) throw err; return null; }); if (!ok()) return 0; if (!r) return 5000; g = r; drawAuto(); drawGroups();
      const now = g.groups.reduce((n, x) => n + x.pending_count * 1000 + x.twin_count, 0); if (sum !== null && sum !== now) X.pend(); sum = now;
      if (g.auto.live) { watching = g.auto.live; const v = await Q.view(watching).catch(() => null); if (ok() && v && v.status === "running") drawLive(v); return 1500; }
      if (watching) { const v = mine ? await Q.view(watching).catch(() => null) : null; watching = null; if (!ok()) return 0; if (v) drawDone(v); else put($("#live"), ""); mine = false; X.pend(); if ($("#lsu").open) hist(); }
      return 8000;
    }
    async function poll() { const ms = await load().catch(() => 5000); if (ms) later(ms); }

    // Tin những ngày trước: chỉ lấy được khi người dùng đồng ý trên điện thoại. Hỏi máy chủ mỗi giây một lần cho đến khi điện thoại gửi xong hoặc báo lỗi.
    const phoneBox = () => {
      const e = $("#phone"); if (!e || e.dataset.on) return; e.dataset.on = 1;
      e.innerHTML = `${g.zalo.phone_reader === "error" ? '<div class="warn bad"><span>Zalo vừa đổi cách gửi tin cũ nên phần này tạm hỏng. Tin mới vẫn đọc được.</span></div>' : ""}<p class="muted">Không bắt buộc. Web tự nhận tin từ lúc nối Zalo; tin đăng trước đó còn nằm trong điện thoại, muốn lấy thì làm lần lượt:</p><ol class="buoc" id="buoc">${STEPS(who()).map(x => `<li>${x}</li>`).join("")}</ol><div class="pdays" role="radiogroup" aria-label="Lấy tin của mấy ngày">${[1, 2, 3, 7, 14].map(d => `<label><input type="radio" name="pd" value="${d}" ${d === 3 ? "checked" : ""}><span>${d} ngày</span></label>`).join("")}</div><button class="btn btn-brand" data-act="phone" ${linked() ? "" : "disabled"}>Lấy tin cũ từ điện thoại</button><div id="pst" role="status" aria-live="polite"></div><p class="muted">Chỉ lấy tin của các nhóm đang dùng, không lấy chat riêng.</p>`; pollPhone();
    };
    const drawPhone = p => {
      const e = $("#pst"), now = !p ? -1 : p.state === "running" && !p.other_side ? AT[p.step] ?? 1 : p.state === "done" ? 4 : -1; $$("#buoc li", extra).forEach((x, i) => { x.className = now < 0 ? "" : i < now || (p.step === "calling" && i === 1) ? "xong" : i === now ? "dang" : ""; }); if (!e || !p || (p.state === "idle" && !p.text)) return;
      const busy = p.state === "running", wait = busy && !p.other_side && p.step !== "receiving", onPhone = T.phone(), swap = !may("zalo.connect") ? "" : g.zalo.shared === "on" ? `<a class="btn btn-outline btn-sm" href="${other()}">Đổi Zalo ở ${esc(KIA)}</a>` : '<button class="btn btn-outline btn-sm" data-act="zopen">Đổi Zalo</button>', sig = JSON.stringify([p.state, p.step, p.text, p.message]); $('[data-act="phone"]', extra).disabled = busy || !linked();
      if (sig !== shown || !e.innerHTML) {
        shown = sig; const ask = AT[p.step] === 0, help = wait ? `${ask ? `<div class="row wide">${onPhone ? openZalo("Mở Zalo trên máy này") : ""}<button class="btn btn-brand" data-act="again">Zalo đã mở, gọi lại ngay</button></div>` : onPhone ? openZalo("Mở Zalo trên máy này") : ""}<div class="wide muted">Hộp hỏi chỉ hiện trên điện thoại đang đăng nhập Zalo ${who()}, kể cả khi anh/chị bấm từ máy tính. ${onPhone ? "Zalo mở ra là nick khác thì cầm đúng điện thoại kia, hoặc đổi sang nick của máy này:" : "Không còn dùng nick đó thì đổi nick khác:"} ${swap}</div>`
          : p.state === "error" && p.phone_side ? `<ol class="ins-steps wide"><li>Mở Zalo trên điện thoại, vào <strong>Cá nhân</strong> xem có đúng là ${who()} không.</li><li>Đúng rồi: để Zalo mở trên màn hình, quay lại bấm nút lần nữa.</li><li>Khác nick: ${swap || "nhờ Super Admin đổi Zalo."}</li></ol>` : "";
        e.innerHTML = `<div class="warn${p.state === "error" ? " bad" : p.state === "done" ? " okbox" : ""}"><span>${esc(p.text || p.message)} <span class="muted" id="pwait" aria-hidden="true"></span></span>${help}</div>`;
      } const w = $("#pwait"); if (w) w.textContent = busy && p.started_at ? `Đã chờ ${dur(Date.now() - Date.parse(p.started_at))}.` : "";
    };
    const pollPhone = async () => { clearTimeout(phoneT); if (!ok()) return; const p = await api("GET", `${c.api}/zalo/phone-sync`).catch(() => null); if (!ok()) return; clearTimeout(phoneT); if (p && p.state === "running" && !p.other_side && $("#cu") && !ran) { $("#cu").open = true; phoneBox(); } drawPhone(p); if (!p || p.state === "running") { ran ||= !!p; phoneT = setTimeout(pollPhone, 1000); } else if (p.state === "done" && ran) { ran = false; mine = true; poll(); X.pend(); } };

    const zp = frame($("#zl"), ok, { changed: async z => {
      // Vừa đổi nick: máy chủ cần vài giây để đối chiếu nhóm, rồi mới nói được nối lại bao nhiêu nhóm.
      if (z.state === "connected") { note = `Đã nối Zalo ${name(z.account)}. Đang đối chiếu các nhóm...`; drawGroups(); setTimeout(async () => { await load().catch(() => 0); if (!ok() || !g) return; const on = g.groups.filter(x => ["ok", "quiet"].includes(x.state)).length; note = linked() ? `Đã nối Zalo ${who()}. ${on ? `Web lấy tiếp ${nf(on)} nhóm, đơn và lịch sử giữ nguyên.` : "Bấm Thêm nhóm để chọn nhóm có đơn."}` : ""; drawGroups(); setTimeout(() => { note = ""; if (ok()) drawGroups(); }, 20000); }, 2500); } else note = "";
      const e = $("#phone"); if (e && e.dataset.on) { delete e.dataset.on; shown = ""; await load().catch(() => 0); if (ok() && $("#cu").open) phoneBox(); } else later(300);
    } });
    const start = async ids => { const v = await api("POST", `${c.api}/scans`, { group_ids: ids, window: "new" }); watching = v.id; mine = true; drawLive(v); later(600); };
    Object.assign(acts, zp.acts, {
      items: showItems, xlsx: () => T.download("/admin/scans/export.xlsx", "lich-su-lay-don.xlsx"), pull: d => start(d.id ? [d.id] : []), cancel: async d => { drawLive(await api("POST", `${c.api}/scans/${d.id}/cancel`)); toast("Đang dừng. Đơn đã tạo vẫn giữ."); },
      gadd: () => addGroups(load), gset: d => settings(byId(d.id), load), gon: async d => { await toggle(byId(d.id), "active"); await load(); }, more: () => { all = true; drawGroups(); },
      see: d => go(c.page, { ...T.DON.NO_FILTER, status: d.s, source: `g:${d.id}` }), twins: () => $("#trung").scrollIntoView({ behavior: "smooth", block: "start" }),
      relink: async d => { const r = await api("POST", `${c.api}/groups/relink`, { ids: d.id ? [d.id] : [] }); toast(`Đã nối lại ${nf(r.linked)} nhóm.`); await load(); },
      recheck: async () => { await api("GET", `${c.api}/groups/available?refresh=1`); await load(); toast(g.groups.some(x => x.state === "out") ? "Đã xem lại. Còn nhóm mà nick này chưa tham gia." : "Nick này đã có trong mọi nhóm đang dùng."); },
      again: async () => { drawPhone(await api("POST", `${c.api}/zalo/phone-sync/again`, {})); toast("Đang gọi lại. Nhìn vào Zalo trên điện thoại."); },
      phone: async () => { drawPhone(await api("POST", `${c.api}/zalo/phone-sync`, { days: Number($("input[name=pd]:checked", extra).value) })); ran = true; phoneT = setTimeout(pollPhone, 300); }
    });
    el.addEventListener("change", async e => { if (!ok() || !e.target.matches("[data-auto]")) return; const on = e.target.checked; try { await api("PATCH", "/admin/settings", { zalo_auto: on }); toast(on ? "Đã bật. Có tin mới là web tự đọc." : "Đã tắt tự lấy đơn."); } catch (err) { toast(err.message); } await load().catch(() => 0); });
    // Bấm mở Zalo ngay trên máy này: báo web gọi lại sau hai giây, lúc Zalo vừa hiện lên, để hộp hỏi ra liền.
    extra.addEventListener("click", e => { if (ran && e.target.closest(".btn-zalo[href]")) api("POST", `${c.api}/zalo/phone-sync/again`, { opening: true }).catch(() => { /* web vẫn tự gọi lại theo nhịp */ }); });
    $("#lsu").ontoggle = () => { if ($("#lsu").open) hist(); }; if ($("#cu")) $("#cu").ontoggle = () => { if ($("#cu").open && g) phoneBox(); };
    // Vừa từ Zalo quay lại thì cập nhật ngay, không đợi nhịp hỏi máy chủ đã bị điện thoại làm chậm.
    const back = () => { if (!ok()) return document.removeEventListener("visibilitychange", back); if (!document.hidden) { if (ran) pollPhone(); zp.tick(); poll(); } }; document.addEventListener("visibilitychange", back);
    return { refresh: load, ready: (async () => { zp.tick(); const ms = await load(); if (!ok()) return; if (man && linked()) pollPhone(); if (arg.old) phoneBox(); later(ms || 8000); })() };
  }

  return { name, how, frame, tab, addGroups, settings, handOver, patch, scanTable, showItems, SUP };
};
