/**
 * Khung gửi phản ánh, khiếu nại của khách, chỉ web hai tab. Nạp sau khach-chung.js. Phần máy chủ ở server/tickets.js.
 * Công tắc complaint_form đang tắt thì nút này chỉ mở số liên hệ của công ty. Câu xin đồng ý lấy từ máy chủ, ô đồng ý không tích sẵn. Chữ khách gõ dở không lưu ở đâu cả.
 */
function openComplaint(orderId = null) {
  const c = COMPLAINT.consent; if (!COMPLAINT.enabled) { openContact(null); $("call-title").textContent = "Phản ánh, khiếu nại"; return; }
  const o = orderId ? findOrder(orderId) : null; dem("phan_anh"); if (isOpen("call-modal")) hide("call-modal");
  $("lead-title").textContent = "Phản ánh, khiếu nại"; $("lead-body").innerHTML = `<form id="pa-form" class="lead" novalidate>
    <p class="lead-about">${o ? `Đơn: <strong>${esc(o.title)}</strong>` : "Quản lý của công ty đọc và gọi lại cho anh/chị."}</p>
    <fieldset class="lead-slots"><legend>Việc cần phản ánh</legend>${COMPLAINT.kinds.map((k, i) => `<label><input type="radio" name="kind" value="${esc(k.id)}"${i ? "" : " checked"}><span>${esc(k.name)}</span></label>`).join("")}</fieldset>
    <label class="lead-f">Nội dung<textarea class="input" name="text" rows="5" maxlength="2000" required></textarea></label>
    <p class="lead-note">Ghi rõ việc gì, lúc nào, với ai. Đừng ghi số căn cước, hộ chiếu hay tài khoản ngân hàng.</p>
    <label class="lead-f">Họ và tên<input class="input" name="name" autocomplete="name" maxlength="60" required></label>
    <label class="lead-f">Số điện thoại<input class="input" name="phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="20" required></label>
    <label class="lead-trap" aria-hidden="true">Để trống ô này<input name="website" tabindex="-1" autocomplete="off"></label>
    <label class="lead-ok"><input type="checkbox" name="consent"><span>${esc(c.main)}</span></label>
    <p class="lead-note">${esc(c.note)}</p>
    <p class="lead-err" role="alert" hidden></p>
    <button class="btn btn-brand lead-send">Gửi phản ánh</button></form>`;
  const f = $("pa-form"), e = f.elements, err = f.querySelector(".lead-err"), send = f.querySelector(".lead-send");
  f.onsubmit = async ev => {
    ev.preventDefault(); err.hidden = true; const stop = (text, el) => { err.textContent = text; err.hidden = false; if (el) el.focus(); };
    if (e.text.value.trim().length < 10) return stop("Anh/chị ghi rõ việc cần phản ánh.", e.text); if (e.name.value.trim().length < 2) return stop("Anh/chị cho biết tên để công ty tiện xưng hô.", e.name);
    if (e.phone.value.replace(/\D/g, "").length < 9) return stop("Anh/chị nhập số điện thoại 10 số.", e.phone); if (!e.consent.checked) return stop("Anh/chị tích ô đồng ý thì công ty mới được lưu số để trả lời.", e.consent);
    send.disabled = true;
    try {
      const r = await api("/api/public/phan-anh", { method: "POST", body: JSON.stringify({ kind: e.kind.value, text: e.text.value, name: e.name.value, phone: e.phone.value, consent: true, consent_version: c.version, website: e.website.value, order_id: orderId, market: BEN.market }) });
      $("lead-body").innerHTML = `<div class="lead-done" role="status"><strong>Đã nhận phản ánh</strong>${r.code ? `<p>Mã phiếu của anh/chị:</p><p class="pa-ma">${esc(r.code)}</p><p>Anh/chị chụp lại màn hình này. Khi gọi công ty, đọc mã phiếu là tra ra ngay.</p>` : ""}<p>Cần gấp thì anh/chị gọi luôn, không phải chờ.</p><button type="button" class="btn btn-call" onclick="hide('lead-modal');openContact(null)">${ICON_CALL} Gọi ngay</button></div>`;
    } catch (x) { stop(x.message); send.disabled = false; }
  };
  show("lead-modal"); $("lead-body").scrollTop = 0;
}
