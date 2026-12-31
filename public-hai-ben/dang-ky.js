/**
 * Form Tư Vấn Miễn Phí của khách, chỉ web hai tab. Tải sau khi trang đã hiện đơn (taiSau trong tim-hop.js). Phần máy chủ ở server/leads.js.
 * LEAD_FORM.short (công tắc lead_v2) bật thì form chỉ có họ tên, số điện thoại, ô Số này có Zalo; giờ gọi hỏi sau khi gửi, không bắt buộc. Tắt thì form như cũ.
 * Câu xin đồng ý lấy từ máy chủ, ô đồng ý không tích sẵn. Chỉ đếm khách dừng ở ô nào, không gửi, không lưu chữ khách gõ dở.
 */
function openLead(orderId, from = "page") {
  if (!LEAD_FORM.enabled) return openContact(orderId);
  const o = orderId ? findOrder(orderId) : null, c = LEAD_FORM.consent, short = LEAD_FORM.short === true, slots = first => `<fieldset class="lead-slots"><legend>Gọi cho tôi lúc</legend>${LEAD_FORM.slots.map((s, i) => `<label><input type="radio" name="slot" value="${esc(s.id)}"${first && !i ? " checked" : ""}><span>${esc(s.name)}</span></label>`).join("")}</fieldset>`;
  if (isOpen("call-modal")) hide("call-modal"); dem("form_mo");
  $("lead-title").textContent = "Tư Vấn Miễn Phí"; $("lead-body").innerHTML = `<form id="lead-form" class="lead" novalidate>
    <p class="lead-about">${o ? `Đơn: <strong>${esc(o.title)}</strong>` : "Cán bộ gọi lại, tư vấn đơn hợp với anh/chị."}</p>
    <label class="lead-f">Họ và tên<input class="input" name="name" autocomplete="name" maxlength="60" required></label>
    <label class="lead-f">${short ? "Số điện thoại" : "Số điện thoại có Zalo"}<input class="input" name="phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="20" required></label>
    ${short ? '<label class="lead-ok"><input type="checkbox" name="zalo" checked><span>Số này có Zalo</span></label>' : slots(true)}
    <label class="lead-trap" aria-hidden="true">Để trống ô này<input name="website" tabindex="-1" autocomplete="off"></label>
    <label class="lead-ok"><input type="checkbox" name="consent"><span>${esc(c.main)}</span></label>
    ${short ? "" : `<label class="lead-ok"><input type="checkbox" name="news"><span>${esc(c.news)}</span></label>`}
    <p class="lead-note">${esc(c.note)}</p>
    <details class="lead-policy"><summary>Xem chính sách bảo vệ thông tin</summary>${policyHtml()}</details>
    <p class="lead-err" role="alert" hidden></p>
    <button class="btn btn-brand lead-send">Gửi, chờ cán bộ gọi</button></form>`;
  const f = $("lead-form"), e = f.elements, err = f.querySelector(".lead-err"), send = f.querySelector(".lead-send"), stop = (text, el) => { err.textContent = text; err.hidden = false; if (el) el.focus(); };
  const named = () => e.name.value.trim().length >= 2, phoned = () => e.phone.value.replace(/\D/g, "").length >= 9, da = new Set(), qua = () => { for (const [k, ok] of [["form_ten", named()], ["form_so", phoned()], ["form_ok", e.consent.checked]]) if (ok && !da.has(k)) { da.add(k); dem(k); } };
  f.onchange = qua;
  f.onsubmit = async ev => {
    ev.preventDefault(); err.hidden = true; qua();
    if (!named()) return stop("Anh/chị cho biết tên để cán bộ tiện xưng hô.", e.name);
    if (!phoned()) return stop("Anh/chị nhập số điện thoại 10 số.", e.phone);
    if (!e.consent.checked) return stop("Anh/chị tích ô đồng ý thì công ty mới được lưu số để gọi lại.", e.consent);
    send.disabled = true;
    try {
      const r = await api("/api/public/leads", { method: "POST", body: JSON.stringify({ name: e.name.value, phone: e.phone.value, ...(short ? { has_zalo: e.zalo.checked } : { call_slot: e.slot.value, want_news: e.news.checked }), consent: true, consent_version: c.version, website: e.website.value, order_id: orderId || null, market: BEN.market, source: from, who: CHAT_PERSONA === "ctv" && from === "chat" ? "ctv" : "lao_dong" }) });
      leadDone(r, orderId, short && r.pass ? slots(false) : "");
    } catch (x) { stop(x.message); send.disabled = false; }
  };
  show("lead-modal"); $("lead-body").scrollTop = 0;
}
/** Gửi xong: ai phụ trách, nút nhắn Zalo cho đúng người đó. Số của cán bộ chỉ lấy khi khách bấm. more: phần chọn thêm giờ gọi, bản cũ đã hỏi trước nên để trống. */
function leadDone(r, orderId, more) {
  $("lead-body").innerHTML = `<div class="lead-done" role="status"><strong>Đã nhận</strong>${r.officer ? `<p>Cán bộ phụ trách: <b>${esc(r.officer)}</b>. ${more ? "Công ty sẽ gọi lại cho anh/chị sớm." : "Công ty sẽ gọi lại theo giờ anh/chị chọn."}</p>` : `<p>${more ? "Đã nhận thông tin. Công ty sẽ gọi lại cho anh/chị sớm." : esc(r.message)}</p>`}
    <p>Cần gấp thì nhắn hoặc gọi luôn, không phải chờ.</p><div class="lead-ngay">${r.pass ? `<button type="button" class="btn btn-zalo" id="lead-zalo">Nhắn Zalo${r.officer ? ` cho ${esc(r.officer.split(" ").pop())}` : ""}</button>` : ""}<button type="button" class="btn btn-call" onclick="hide('lead-modal');openContact(${orderId || "null"})">${ICON_CALL} Gọi ngay</button></div></div>
    ${more ? `<form id="lead-more" class="lead lead-them"><h3>Muốn chọn giờ thì chọn thêm ở đây</h3><p class="lead-note">Không bắt buộc, bỏ qua cũng được.</p>${more}<fieldset class="lead-slots"><legend>Cách liên hệ</legend>${LEAD_FORM.by.map(b => `<label><input type="radio" name="by" value="${esc(b.id)}"><span>${esc(b.name)}</span></label>`).join("")}</fieldset><label class="lead-ok"><input type="checkbox" name="news"><span>${esc(LEAD_FORM.consent.news)}</span></label><p class="lead-err" role="alert" hidden></p><button class="btn btn-vien">Lưu lựa chọn</button></form>` : ""}`;
  $("lead-body").scrollTop = 0; const z = $("lead-zalo"), f = $("lead-more");
  if (z) z.onclick = async () => { z.disabled = true; try { const x = await api("/api/public/leads/zalo", { method: "POST", body: JSON.stringify({ pass: r.pass }) }); if (orderId) dem(`zalo:${orderId}`); const t = open(x.zalo_url, "_blank"); if (t) t.opener = null; else location.href = x.zalo_url; } catch (x) { showToast(x.message); } finally { z.disabled = false; } };
  if (f) f.onsubmit = async ev => {
    ev.preventDefault(); const e = f.elements, err = f.querySelector(".lead-err"), b = f.querySelector(".btn"); err.hidden = true; if (!e.slot.value && !e.by.value && !e.news.checked) { err.textContent = "Anh/chị chưa chọn gì. Bỏ qua cũng được."; err.hidden = false; return; }
    b.disabled = true; try { await api("/api/public/leads/more", { method: "POST", body: JSON.stringify({ pass: r.pass, call_slot: e.slot.value, contact_by: e.by.value, want_news: e.news.checked }) }); f.outerHTML = '<p class="lead-xong" role="status">Đã lưu lựa chọn của anh/chị.</p>'; } catch (x) { err.textContent = x.message; err.hidden = false; b.disabled = false; }
  };
}
