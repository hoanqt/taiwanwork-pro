/**
 * Ảnh, PDF của đơn trên trang khách, dùng chung cho đơn Đài Loan và châu Âu ở cả hai web (tệp ở public/ và public-hai-ben/ giống nhau từng chữ): chuyển qua lại giữa phần chữ và phần ảnh trong trang đơn, và khung xem ảnh toàn màn hình (vuốt sang trang, chụm hai ngón hoặc chạm hai lần để phóng to).
 * Máy chủ chỉ đưa các tệp khách được xem, PDF đã thành ảnh từng trang. Tên tệp gốc không có trong dữ liệu. Nạp trước tệp trang khách, vì trang khách vẽ đơn ngay khi nạp.
 */
const CALM = window.matchMedia("(prefers-reduced-motion: reduce)");
/** Mọi trang ảnh của đơn, theo thứ tự: { f: số của tệp, n: trang thứ mấy, of: tệp có mấy trang, pdf, tin: ảnh web tự chụp từ tin chữ, w, h }. */
const picsOf = o => (o.pics || []).flatMap(f => f.pages.map(([w, h], i) => ({ f: f.id, v: f.v, n: i + 1, of: f.pages.length, pdf: f.kind === "pdf", tin: f.kind === "tin", w, h, small: !i && f.small })));
/** Trong khung xem như khách của trang quản trị, ảnh do trang quản trị đưa vào vì đơn có thể chưa đăng. */
const picUrl = (o, p, small = false) => (window.xemThu ? (window.xemThu.pics || {})[`${p.f}/${p.n}`] || "data:," : `${API_BASE}${BEN.orders}/${o.id}/tep/${p.f}/${small && p.small ? "nho" : p.n}?v=${p.v}`);
const picName = (p, i, all) => (p.tin ? "Ảnh chụp tin tuyển dụng" : all.length < 2 ? (p.pdf ? "Tệp PDF đơn hàng" : "Ảnh đơn hàng") : `${p.pdf ? "PDF" : "Ảnh"} ${i + 1}/${all.length}`);

/** Ảnh nhỏ trên thẻ đơn trong danh sách. Ảnh chụp tin chữ thì đơn nào cũng có và chỉ toàn chữ, nên không đưa ra thẻ cho danh sách nhẹ. */
function cardPic(o) {
  const all = picsOf(o).filter(p => !p.tin); if (!all.length) return "";
  return `<button type="button" class="don-anh" onclick="event.stopPropagation();openDetail(${o.id});goPane(1, true)" aria-label="Xem ảnh đơn hàng${all.length > 1 ? `, ${all.length} ${all.some(p => p.pdf) ? "trang" : "ảnh"}` : ""}"><img src="${picUrl(o, all[0], true)}" alt="" loading="lazy" decoding="async" onerror="this.parentNode.remove()"><span>${all.length > 1 ? `${all.length} ảnh` : "Xem ảnh"}</span></button>`;
}
/** Lối sang phần ảnh, nằm ngay dưới lương. Màn hình rộng đã có ảnh bên cạnh nên không hiện. */
function picLink(o, all) {
  return all.length ? `<button type="button" class="sang-anh" onclick="goPane(1)">${all[0].tin ? `<i>${icon("i-giay", 24)}</i>` : `<img src="${picUrl(o, all[0], true)}" alt="" decoding="async">`}<span><b>Xem ${all[0].tin ? "ảnh chụp đủ tin tuyển dụng" : `${all.every(p => p.pdf) ? "tệp PDF" : "ảnh"} đơn hàng`}</b><small>${all.length > 1 ? `${all.length} ${all.some(p => p.pdf) ? "trang" : "ảnh"}, bấm` : "Bấm"} hoặc vuốt sang trái</small></span>${icon("i-phai", 18)}</button>` : "";
}
function picPane(o, all) {
  return `<div id="ct-anh" class="ct-anh" role="tabpanel" aria-label="Ảnh đơn hàng">${all.map((p, i) => `<figure><button type="button" class="to-anh${p.tin ? " tin" : ""}" onclick="openPic(${o.id}, ${i})" aria-label="Phóng to ${picName(p, i, all).toLowerCase()}"><img src="${picUrl(o, p)}" width="${p.w}" height="${p.h}" alt="${picName(p, i, all)} của đơn ${esc(jobName(o))}" ${i || p.tin ? 'loading="lazy"' : ""} decoding="async" onerror="picFailed(this)"><i>${icon("i-tim", 17)}Phóng to</i></button>${all.length > 1 ? `<figcaption>${picName(p, i, all)}</figcaption>` : ""}</figure>`).join("")}
    <p class="nho-chu">Phần chữ có thể được cập nhật sau ảnh. Chỗ nào hai bên khác nhau, anh/chị hỏi cán bộ.</p></div>`;
}
/** Mạng chập chờn: cho bấm để tải lại, không để ô trống. */
function picFailed(img) {
  if (window.xemThu) return; const b = img.closest("button"), src = img.src; if (b.querySelector(".hong")) return; img.style.visibility = "hidden"; const p = document.createElement("span"); p.className = "hong"; p.textContent = "Chưa tải được ảnh. Bấm để thử lại."; b.append(p);
  b.addEventListener("click", e => { e.stopImmediatePropagation(); e.preventDefault(); p.remove(); img.style.visibility = ""; img.src = `${src.replace(/&lan=\d+$/, "")}&lan=${Date.now()}`; }, { capture: true, once: true });
}

// ===== Trang đơn hai phần: Thông tin và Ảnh đơn =====
/** Đầu trang đơn loại mảnh, để dành chỗ cho phần chữ và ảnh. field: tên ô của nơi làm việc. */
const headGon = (o, tone, map, field, name, sub) => `<header class="ct-dau ct-gon ${tone}">${map}<div class="ct-nut"><button type="button" onclick="closeDetail()" aria-label="Quay lại">${icon("i-trai", 24)}</button><div class="ct-noi" data-o="${field}"><b>${esc(name)}</b><span>${esc(sub)}</span></div><button type="button" onclick="shareOrder(${o.id})" aria-label="Gửi đơn này cho người khác">${icon("i-gui", 22)}</button>${saveBtn(o, "ct-luu")}</div></header>`;
/** Vẽ trang đơn. words: phần chữ. Vẽ lại đúng đơn đang xem thì giữ nguyên chỗ khách đang đọc. */
function drawPanes(o, all, head, words) {
  const body = $("ct-body"), keep = body.dataset.don === String(o.id) && $("ct-tin") ? paneState() : null, tab = (i, on, ic, t) => `<button type="button" role="tab" aria-selected="${on}" ${on ? "" : 'tabindex="-1"'} onclick="goPane(${i})">${icon(ic, 18)}${t}</button>`;
  body.dataset.don = o.id; $("detail").classList.toggle("co-anh", all.length > 0); body.classList.add("hai-phan"); body.style.setProperty("--t", 0);
  body.innerHTML = `${head}
    ${all.length ? `<div id="ct-doi" class="ct-doi" role="tablist" aria-label="Xem đơn bằng chữ hay bằng ảnh"><i aria-hidden="true"></i>${tab(0, true, "i-giay", "Thông tin")}${tab(1, false, "i-xem", `${all.every(p => p.pdf) ? "PDF đơn hàng" : "Ảnh đơn hàng"}${all.length > 1 ? `<b>${all.length}</b>` : ""}`)}</div>` : ""}
    <div id="ct-truot" class="ct-truot"><div id="ct-tin" class="ct-than" ${all.length ? 'role="tabpanel" aria-label="Thông tin đơn"' : ""}>${words}</div>${all.length ? picPane(o, all) : ""}</div>`;
  $("ct-truot").addEventListener("scroll", paneMoved, { passive: true }); if (keep) paneRestore(keep);
}
/** Đơn không có ảnh, trang đơn chỉ một phần: trả khung về như cũ. */
function onePane() { const body = $("ct-body"); body.classList.remove("hai-phan"); delete body.dataset.don; $("detail").classList.remove("co-anh"); }
/** Hai phần nằm cạnh nhau, vuốt ngang hoặc bấm nút. Thanh trắng dưới chữ chạy theo ngón tay nhờ biến --t (0 là chữ, 1 là ảnh). */
function goPane(i, now = false) { const t = $("ct-truot"); if (!t || !PHONE.matches) return; t.scrollTo({ left: i * t.clientWidth, behavior: now || CALM.matches ? "instant" : "smooth" }); if (now) paneMoved(); }
function paneMoved() {
  const t = $("ct-truot"), bar = $("ct-doi"); if (!t || !bar || !t.clientWidth) return; const at = Math.max(0, Math.min(1, t.scrollLeft / t.clientWidth)); $("ct-body").style.setProperty("--t", at.toFixed(3));
  bar.querySelectorAll("button").forEach((b, i) => { const on = i === Math.round(at); b.setAttribute("aria-selected", on); b.tabIndex = on ? 0 : -1; });
}
/** Ghi lại đang xem phần nào, cuộn tới đâu, để vẽ lại trang đơn mà khách không bị nhảy chỗ. */
const paneState = () => ({ x: $("ct-truot") ? $("ct-truot").scrollLeft : 0, tin: $("ct-tin") ? $("ct-tin").scrollTop : 0, anh: $("ct-anh") ? $("ct-anh").scrollTop : 0 });
function paneRestore(s) { if ($("ct-truot")) $("ct-truot").scrollLeft = s.x; $("ct-tin").scrollTop = s.tin; if ($("ct-anh")) $("ct-anh").scrollTop = s.anh; paneMoved(); }

// ===== Xem ảnh toàn màn hình =====
/** Đang xem: { o, all, i: trang, z: mức phóng }. */
let PIC = null;
const picBox = () => $("anh-xem") || (() => {
  const d = document.createElement("div"); d.id = "anh-xem"; d.className = "anh-xem hidden"; d.setAttribute("role", "dialog"); d.setAttribute("aria-modal", "true"); d.setAttribute("aria-label", "Ảnh đơn hàng");
  d.innerHTML = `<div class="ax-dau"><span id="ax-dem" aria-live="polite"></span><a id="ax-luu" class="ax-nut">Lưu ảnh</a><button type="button" id="ax-to" class="ax-nut" onclick="picToggle(0, 0)">Phóng to</button><button type="button" class="ax-x" onclick="closePic()" aria-label="Đóng ảnh">${icon("i-x", 24)}</button></div><div id="ax-day" class="ax-day"></div><button type="button" class="ax-qua ax-truoc" onclick="picStep(-1)" aria-label="Trang trước">${icon("i-trai", 26)}</button><button type="button" class="ax-qua ax-sau" onclick="picStep(1)" aria-label="Trang sau">${icon("i-phai", 26)}</button>`;
  document.body.append(d); picHands(d.querySelector(".ax-day")); return d;
})();
const picSlide = () => $("ax-day").children[PIC.i], picImg = () => picSlide().querySelector("img"), ease = "cubic-bezier(.2, .8, .2, 1)";
/** Ảnh vừa khít màn hình, rồi nhân với mức phóng. */
function picFit() { const W = $("ax-day").clientWidth, H = $("ax-day").clientHeight; if (!PIC || !W) return; [...$("ax-day").children].forEach((s, i) => { const p = PIC.all[i], k = Math.min(W / p.w, H / p.h); s.firstChild.style.width = `${Math.floor(p.w * k * (i === PIC.i ? PIC.z : 1))}px`; }); }
function openPic(id, i) {
  const o = findOrder(id), all = o ? picsOf(o) : []; if (!all[i]) return; const thumb = document.querySelectorAll("#ct-anh .to-anh img")[i], from = thumb && thumb.getBoundingClientRect(); picBox(); PIC = { o, all, i, z: 1 };
  $("ax-day").innerHTML = all.map((p, k) => `<div class="ax-o"><img src="${picUrl(o, p)}" width="${p.w}" height="${p.h}" alt="${picName(p, k, all)}" ${Math.abs(k - i) > 1 ? 'loading="lazy"' : ""} draggable="false"></div>`).join("");
  show("anh-xem"); picFit(); $("ax-day").scrollTo({ left: i * $("ax-day").clientWidth, behavior: "instant" }); picShown(); $("anh-xem").querySelector(".ax-x").focus({ preventScroll: true });
  if (from && !CALM.matches) { picFly(picImg(), from, picImg().getBoundingClientRect(), 300); $("anh-xem").animate([{ backgroundColor: "rgba(5, 24, 29, 0)" }, { backgroundColor: "rgba(5, 24, 29, 1)" }], { duration: 240, easing: "ease-out" }); }
}
/** Ảnh bay từ chỗ đang đứng tới chỗ mới. */
const picFly = (img, a, b, ms) => { if (a.width && b.width) img.animate([{ transformOrigin: "0 0", transform: `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${a.width / b.width}, ${a.height / b.height})` }, { transformOrigin: "0 0", transform: "none" }], { duration: ms, easing: ease }); };
function closePic() {
  if (!PIC) return; const { i } = PIC, a = picImg().getBoundingClientRect(), src = picImg().src; PIC = null; hide("anh-xem"); $("ax-day").innerHTML = "";
  const thumb = document.querySelectorAll("#ct-anh .to-anh img")[i]; if (!thumb) return; const pane = $("ct-anh"), y = thumb.getBoundingClientRect(), box = pane.getBoundingClientRect(); if (y.top > box.bottom - 60 || y.bottom < box.top + 60) thumb.closest("figure").scrollIntoView({ block: "start" });
  thumb.closest("button").focus({ preventScroll: true }); if (CALM.matches) return; const b = thumb.getBoundingClientRect(), fly = new Image(); fly.src = src; fly.className = "anh-bay"; Object.assign(fly.style, { left: `${b.left}px`, top: `${b.top}px`, width: `${b.width}px`, height: `${b.height}px` }); document.body.append(fly);
  fly.animate([{ transform: `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${a.width / b.width}, ${a.height / b.height})` }, { transform: "none" }], { duration: 240, easing: ease }).finished.catch(() => {}).then(() => fly.remove());
}
/** Cập nhật số trang, nút lưu, nút phóng to. */
function picShown() {
  const { o, all, i, z } = PIC, big = z > 1.02, p = all[i], b = $("anh-xem"); $("ax-dem").textContent = all.length > 1 ? `Trang ${i + 1}/${all.length}` : p.pdf ? "PDF đơn hàng" : "Ảnh đơn hàng"; $("ax-to").textContent = big ? "Thu lại" : "Phóng to"; $("ax-day").classList.toggle("to", big);
  const a = $("ax-luu"); a.href = picUrl(o, p); a.download = `don-hang-${o.id}-${i + 1}.jpg`; b.querySelector(".ax-truoc").hidden = big || !i; b.querySelector(".ax-sau").hidden = big || i === all.length - 1;
}
function picStep(d) { if (!PIC || !PIC.all[PIC.i + d]) return; if (PIC.z !== 1) picZoom(1); $("ax-day").scrollTo({ left: (PIC.i + d) * $("ax-day").clientWidth, behavior: CALM.matches ? "instant" : "smooth" }); }
/** Phóng quanh một điểm trên màn hình, điểm đó đứng yên dưới ngón tay. */
function picZoom(z, x = innerWidth / 2, y = innerHeight / 2, smooth = false) {
  const img = picImg(), s = picSlide(), was = PIC.z, r = img.getBoundingClientRect(), fx = Math.max(0, Math.min(1, (x - r.left) / r.width)), fy = Math.max(0, Math.min(1, (y - r.top) / r.height)); PIC.z = Math.max(1, Math.min(6, z)); if (PIC.z === was) return; picFit();
  const n = img.getBoundingClientRect(); s.scrollLeft += n.left + fx * n.width - x; s.scrollTop += n.top + fy * n.height - y; picShown();
  if (smooth && !CALM.matches) img.animate([{ transformOrigin: `${fx * 100}% ${fy * 100}%`, transform: `scale(${was / PIC.z})` }, { transformOrigin: `${fx * 100}% ${fy * 100}%`, transform: "none" }], { duration: 220, easing: ease });
}
/** Mức phóng đọc được chữ: ảnh rộng gấp đôi rưỡi màn hình điện thoại, hoặc đúng cỡ thật trên máy tính. Bấm nút thì bắt đầu từ góc trên bên trái, chạm hai lần thì phóng chỗ vừa chạm. */
function picToggle(x, y) { if (PIC.z > 1.02) return picZoom(1, x, y, true); const p = PIC.all[PIC.i]; picZoom(Math.max(2.2, Math.min(4, p.w / Math.max(1, picImg().getBoundingClientRect().width) / (PHONE.matches ? 1.4 : 1))), x, y, true); }
/** Cử chỉ: chụm hai ngón, chạm hai lần, vuốt sang trang, vuốt xuống để đóng, chuột và phím mũi tên. */
function picHands(day) {
  let two = null, tap = null, one = null, busy = false; const mid = t => [(t[0].clientX + t[1].clientX) / 2, (t[0].clientY + t[1].clientY) / 2], gap = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  day.addEventListener("scroll", () => { if (busy) return; busy = true; requestAnimationFrame(() => { busy = false; if (!PIC || PIC.z > 1.02) return; const i = Math.round(day.scrollLeft / day.clientWidth); if (i !== PIC.i && PIC.all[i]) { PIC.i = i; picShown(); } }); }, { passive: true });
  day.addEventListener("touchstart", e => { const t = e.touches; one = null; if (t.length === 2) { two = { d: gap(t), z: PIC.z }; tap = null; e.preventDefault(); } else if (t.length === 1 && PIC.z <= 1.02) one = { x: t[0].clientX, y: t[0].clientY, dy: 0, down: null }; }, { passive: false });
  day.addEventListener("touchmove", e => {
    const t = e.touches; if (two && t.length === 2) { e.preventDefault(); picZoom(two.z * gap(t) / two.d, ...mid(t)); return; } if (!one || t.length !== 1) return;
    const dx = t[0].clientX - one.x, dy = t[0].clientY - one.y; if (one.down === null && Math.hypot(dx, dy) > 8) one.down = dy > Math.abs(dx) * 1.3; if (!one.down) return; e.preventDefault(); one.dy = Math.max(0, dy); picImg().style.transform = `translateY(${one.dy}px) scale(${1 - Math.min(0.2, one.dy / 1500)})`;
  }, { passive: false });
  day.addEventListener("touchend", e => {
    if (two) { if (e.touches.length < 2) { two = null; if (PIC.z < 1.08) picZoom(1); } return; }
    if (one && one.down) { const img = picImg(), dy = one.dy; one = null; if (dy > 90) return closePic(); img.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: 160, easing: ease }); img.style.transform = ""; return; }
    const c = e.changedTouches[0], now = Date.now(); if (tap && now - tap.at < 320 && Math.hypot(tap.x - c.clientX, tap.y - c.clientY) < 34) { tap = null; e.preventDefault(); picToggle(c.clientX, c.clientY); } else tap = { at: now, x: c.clientX, y: c.clientY };
  }, { passive: false });
  day.addEventListener("dblclick", e => { if (!PHONE.matches) picToggle(e.clientX, e.clientY); });
  day.addEventListener("wheel", e => { if (!PIC || !(e.ctrlKey || e.metaKey)) return; e.preventDefault(); picZoom(PIC.z * Math.exp(-e.deltaY / 300), e.clientX, e.clientY); }, { passive: false });
  document.addEventListener("keydown", e => { if (!PIC) return; if (e.key === "ArrowRight") picStep(1); if (e.key === "ArrowLeft") picStep(-1); if (e.key === "Tab") { const f = [...$("anh-xem").querySelectorAll("a, button:not([hidden])")], k = f.indexOf(document.activeElement); e.preventDefault(); f[(k + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus(); } });
  addEventListener("resize", () => { if (!PIC) return; picFit(); if (PIC.z <= 1.02) day.scrollTo({ left: PIC.i * day.clientWidth, behavior: "instant" }); });
}
addEventListener("load", () => addEventListener("resize", () => { if ($("ct-truot") && isOpen("detail")) paneMoved(); })); // chờ các tệp sau nạp xong: xoay máy lúc trang đang mở thì chưa có $
