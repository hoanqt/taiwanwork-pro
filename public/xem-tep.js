/** Xem tệp gốc của đơn ngay trong trang quản trị: ảnh, PDF từng trang, Word và Excel thành chữ và bảng. Dùng chung hai bên và hai web. */
window.TWXemTep = T => {
  const { esc, api, dialog } = T, PIC = ["png", "jpg", "webp", "bmp"];
  const dataUrl = b => new Promise((ok, no) => { const r = new window.FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(new Error("Không mở được ảnh.")); r.readAsDataURL(b); });
  const load = async url => dataUrl(await api("GET", url, null, { blob: true }));
  const lines = s => esc(s).replace(/\n/g, "<br>");
  const table = rows => `<div class="tep-b"><table>${rows.map(r => `<tr>${r.map(c => `<td${c.across > 1 ? ` colspan="${c.across}"` : ""}${c.down > 1 ? ` rowspan="${c.down}"` : ""}>${lines(c.text)}</td>`).join("")}</tr>`).join("")}</table></div>`;
  const block = b => (b.rows ? table(b.rows) : b.pic ? `<img class="ndimg" src="${esc(b.pic)}" alt="Ảnh trong tệp">` : b.head ? `<h4>${esc(b.head)}</h4>` : `<p>${lines(b.text)}</p>`);
  const say = (el, m) => { el.innerHTML = `<p class="muted">${esc(m)}</p>`; };

  /** Đưa tệp vào khung el. at: "/admin" hoặc "/admin/eu". Khung bị thay giữa chừng thì thôi, không tải tiếp. */
  async function put(el, at, { id, kind, name }) {
    const base = `${at}/files/${id}`; say(el, "Đang mở tệp gốc...");
    try {
      if (PIC.includes(kind)) { const src = await load(`${base}/content`); el.innerHTML = `<img class="ndimg" src="${src}" alt="Tệp gốc: ${esc(name)}">`; return; }
      const v = await api("GET", `${base}/view`); if (!el.isConnected) return;
      if (v.pages) {
        el.innerHTML = Array.from({ length: v.pages }, (_, i) => `<div class="tep-t" data-n="${i + 1}"><p class="muted">Trang ${i + 1}/${v.pages}</p></div>`).join("");
        for (const t of el.querySelectorAll(".tep-t")) { if (!el.isConnected) return; const src = await load(`${base}/page/${t.dataset.n}`); t.innerHTML = `<img class="ndimg" src="${src}" alt="Trang ${t.dataset.n} của tệp ${esc(name)}">`; }
      } else el.innerHTML = `<div class="tep-c">${(v.blocks || []).map(block).join("") || '<p class="muted">Tệp này không có chữ.</p>'}</div>`;
      if (v.note) el.insertAdjacentHTML("afterbegin", `<p class="muted">${esc(v.note)}</p>`);
    } catch (err) { say(el, err.message); }
  }
  /** Mở to trong hộp thoại. Bấm vào ảnh để phóng to, bấm lần nữa để thu lại. */
  function open(at, f) {
    const d = dialog({ title: f.name, body: '<div class="tep tep-to"></div>', foot: '<button type="button" class="btn btn-outline" data-tai>Tải về máy</button><button type="button" class="btn btn-brand" data-close>Đóng</button>' }), el = d.querySelector(".tep-to"); d.classList.add("rong"); d.addEventListener("close", () => d.classList.remove("rong"), { once: true });
    d.querySelector("[data-tai]").onclick = () => T.saveFile(at, f.id, f.name).catch(err => T.toast(err.message)); el.addEventListener("click", e => { if (e.target.matches(".ndimg")) el.classList.toggle("phong"); }); return put(el, at, f);
  }
  return { put, open, load };
};
