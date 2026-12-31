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
      if (PIC.includes(kind)) { const src = await load(`${base}/content?xem=1`); el.innerHTML = `<img class="ndimg" src="${src}" alt="Tệp gốc: ${esc(name)}">`; return; }
      const v = await api("GET", `${base}/view`); if (!el.isConnected) return;
      if (v.pages) {
        el.innerHTML = Array.from({ length: v.pages }, (_, i) => `<div class="tep-t" data-n="${i + 1}"><p class="muted">Trang ${i + 1}/${v.pages}</p></div>`).join("");
        for (const t of el.querySelectorAll(".tep-t")) { if (!el.isConnected) return; const src = await load(`${base}/page/${t.dataset.n}`); t.innerHTML = `<img class="ndimg" src="${src}" alt="Trang ${t.dataset.n} của tệp ${esc(name)}">`; }
      } else el.innerHTML = `<div class="tep-c">${(v.blocks || []).map(block).join("") || '<p class="muted">Tệp này không có chữ.</p>'}</div>`;
      if (v.note) el.insertAdjacentHTML("afterbegin", `<p class="muted">${esc(v.note)}</p>`);
    } catch (err) { say(el, err.message); }
  }
  /** Mở to trong hộp thoại. Bấm vào ảnh để phóng to, bấm lần nữa để thu lại. list: mọi tệp của đơn, có từ hai tệp thì bấm qua lại được. */
  function open(at, f, list = []) {
    let i = Math.max(0, list.findIndex(x => String(x.id) === String(f.id))); const all = list.length ? list : [f], many = all.length > 1;
    const d = dialog({ title: f.name, body: '<div class="tep tep-to"></div>', foot: `${many ? '<div class="tep-q"><button type="button" class="btn btn-outline btn-sm" data-qua="-1">Trước</button><span></span><button type="button" class="btn btn-outline btn-sm" data-qua="1">Sau</button></div>' : ""}<button type="button" class="btn btn-outline" data-tai>Tải về máy</button><button type="button" class="btn btn-brand" data-close>Đóng</button>` }); d.classList.add("rong"); d.addEventListener("close", () => d.classList.remove("rong"), { once: true });
    // Mỗi tệp một khung mới, để tệp trước tải chậm không vẽ đè lên tệp đang xem.
    const show = () => { const x = all[i], el = document.createElement("div"); el.className = "tep tep-to"; d.querySelector(".tep-to").replaceWith(el); d.querySelector("h2").textContent = x.name; if (many) { d.querySelector(".tep-q span").textContent = `${i + 1}/${all.length}`; d.querySelectorAll("[data-qua]").forEach(b => { b.disabled = !all[i + Number(b.dataset.qua)]; }); } el.addEventListener("click", e => { if (e.target.matches(".ndimg")) el.classList.toggle("phong"); }); return put(el, at, x); };
    d.querySelector("[data-tai]").onclick = () => T.saveFile(at, all[i].id, all[i].name).catch(err => T.toast(err.message)); d.querySelectorAll("[data-qua]").forEach(b => { b.onclick = () => { if (all[i + Number(b.dataset.qua)]) { i += Number(b.dataset.qua); show(); } }; }); return show();
  }
  /** Ảnh nhỏ của tệp vào khung el: ảnh thì là chính nó, PDF thì trang đầu, tệp khác để nguyên chữ đang có. */
  async function thumb(el, at, { id, kind }) { if (!PIC.includes(kind) && kind !== "pdf") return; try { const src = await load(`${at}/files/${id}/${kind === "pdf" ? "page/1" : "content"}`); el.innerHTML = `<img src="${src}" alt="">`; } catch { /* không tải được thì để chữ loại tệp */ } }
  return { put, open, load, thumb, PIC };
};
