/**
 * Trang /ma, mở trên máy thứ hai (máy tính, điện thoại của người bên cạnh) để hiện mã QR nối Zalo cho web.
 * Zalo chỉ nhận mã khi quét bằng camera từ màn hình khác, nên điện thoại đang có nick đó không tự quét màn hình của mình được.
 * Nhập số đang hiện trên trang quản trị, hoặc mở link có sẵn số. Trang này không cần tài khoản và chỉ thấy đúng mã của lượt nối đó.
 */
(() => {
  const box = document.getElementById("ma"), base = `${(window.TW_CONFIG || {}).apiBase || ""}/api/public/zalo-screen`, KEEP = `${(window.TW_CONFIG || {}).luu || "tw_"}ma`;
  const store = v => { try { if (v === "") sessionStorage.removeItem(KEEP); else if (v) sessionStorage.setItem(KEEP, v); return sessionStorage.getItem(KEEP) || ""; } catch { return ""; } };
  const post = async (url, body) => {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store" }), d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.error || "Web chưa trả lời. Thử lại sau ít giây."), { status: r.status }); return d;
  };
  let key = store(), shown = "", timer = null;
  const draw = (sig, html) => { if (sig === shown) return false; shown = sig; box.innerHTML = html; return true; };
  const error = t => { const e = box.querySelector(".loi"); if (e) e.textContent = t; };

  function ask(why = "", code = "") {
    clearTimeout(timer); shown = "";
    draw("ask", `<h1>Hiện mã QR để thêm nick Zalo</h1><p class="mo">Nhập số gồm 6 chữ số đang hiện ở trang quản trị, trang Lấy đơn, khung Tài khoản Zalo.</p>
      <form novalidate><label for="so">Số để hiện mã</label><input id="so" name="so" inputmode="numeric" autocomplete="off" maxlength="7" placeholder="000 000"><button>Hiện mã QR</button><p class="loi" role="alert"></p></form>`);
    const f = box.querySelector("form"), i = f.elements.so, b = f.querySelector("button"); error(why); i.value = code; i.focus();
    f.onsubmit = async e => {
      e.preventDefault(); const so = i.value.replace(/\D/g, ""); if (so.length !== 6) return error("Số này có 6 chữ số. Xem lại trên trang quản trị.");
      b.disabled = true; error("");
      try { key = (await post(base, { code: so })).key; store(key); shown = ""; look(); } catch (err) { error(err.message); b.disabled = false; i.select(); }
    };
    if (code) f.requestSubmit ? f.requestSubmit() : b.click();
  }

  const STEPS = '<ol><li>Cầm điện thoại đang có nick Zalo cần thêm, mở Zalo.</li><li>Bấm biểu tượng quét mã QR ở góc trên, đưa camera vào mã này.</li><li>Bấm <strong>Đăng nhập</strong> trên điện thoại.</li></ol><p class="mo">Quét xong, web đọc được tin trong các nhóm Zalo của nick đó. Chỉ quét nếu chính anh/chị đang nối Zalo cho web.</p>';
  const said = (sig, head, text, done) => draw(sig, `<h1>${head}</h1><p class="tin${done ? " xong" : ""}" role="status">${text}</p>`);
  async function look() {
    clearTimeout(timer); let wait = 1500;
    try {
      const v = await post(`${base}/view`, { key });
      if (v.state === "connected") { store(""); said("done", "Đã thêm nick Zalo", "Xong. Đóng trang này được rồi.", true); return; }
      if (v.qr) { if (draw(v.qr, `<h1>Quét mã này bằng Zalo</h1><img class="qr" alt="Mã QR đăng nhập Zalo">${STEPS}`)) box.querySelector(".qr").src = v.qr; }
      else if (v.state === "scanned") said("scanned", "Đã quét được mã", "Giờ bấm Đăng nhập trên điện thoại vừa quét.");
      else if (v.state === "connecting") said("connecting", "Chờ một lát", "Đang lấy mã QR từ Zalo.");
      else { said("stop", "Chưa nối được Zalo", "Xem lý do trên trang quản trị rồi bấm Lấy mã mới ở đó. Trang này sẽ tự hiện mã."); wait = 3000; }
    } catch (err) { if (err.status === 410) { store(""); key = ""; return ask(err.message); } if (err.status) wait = 5000; else wait = 3000; }
    timer = setTimeout(look, wait);
  }

  const inLink = location.hash.replace(/\D/g, ""); if (location.hash) history.replaceState(null, "", location.pathname);
  if (inLink.length === 6) ask("", inLink); else if (key) look(); else ask();
  document.addEventListener("visibilitychange", () => { if (!document.hidden && key) look(); });
})();
