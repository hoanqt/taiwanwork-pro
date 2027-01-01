/**
 * Khách, cộng tác viên có sẵn tin hoặc ảnh đơn (chép ở Zalo, Facebook) thì dán vào ô tìm kiếm hay khung trợ lý là ra đúng đơn, kèm tên cán bộ phụ trách.
 * Chủ dự án duyệt lúc 00:38 ngày 01/01/2027. Chỉ web hai tab có. Dùng chung cho hai tab, nạp sau khach-chung.js. Phần so đơn nằm ở server/finder.js.
 * Ảnh gửi lên máy giữ web để đọc chữ, đọc xong là bỏ. Web không nhớ gì trên máy khách ngoài khung đang mở.
 */
const DON = { dai_loan: "/hai-ben/don/", chau_au: "/hai-ben/chau-au/don/" };
/** Cả một tin tuyển dụng hay link đơn, khác với vài chữ khách gõ để lọc. */
const isPost = t => { const s = String(t || "").trim(); return s.length >= 60 || (s.length >= 30 && s.includes("\n")) || /\/hai-ben(\/chau-au)?\/don\/\d+/.test(s); };
const picOf = dt => [...((dt && dt.files) || [])].find(f => /^image\//.test(f.type));
const FOUND = {};

// ===== Kết quả =====
/** Đơn tìm được có thể ở tab bên kia, nên chữ trên thẻ lấy từ máy chủ, không dùng cách viết riêng của từng tab. */
function foundCard(x, market) {
  const o = x.order, here = market === BEN.market; FOUND[market + o.id] = o; if (here && !findOrder(o.id)) CHAT_ORDERS.push(o);
  return `<div class="chat-order${x.sure ? " dung" : ""}"><div class="co-top">${x.percent ? `<em class="${x.sure ? "" : x.percent >= 70 ? "gan" : "xa"}">${x.sure ? "Đúng đơn này, giống" : "Giống"} ${x.percent}%</em>` : ""}${o.code ? `<b>${esc(o.code)}</b>` : ""}<span>${esc(x.place || "Nơi làm: đang cập nhật")}</span></div><div class="co-title">${esc(tidy(o.title))}</div><div class="co-pay tabular">${esc(x.pay || "Lương: hỏi cán bộ")}${x.people ? ` <span>${esc(x.people)}</span>` : ""}</div>
    <p class="co-ai">Cán bộ phụ trách: <b>${esc(contactName(o))}</b></p>
    <div class="co-act">${here ? `<button type="button" class="btn btn-vien" onclick="openDetail(${o.id})">Chi tiết</button>` : `<a class="btn btn-vien" href="${DON[market]}${o.id}">Chi tiết</a>`}<button type="button" class="btn btn-call" onclick="openContact(${o.id},null,'${market}')">${ICON_CALL} Liên hệ</button></div></div>`;
}
const foundHtml = r => r.items.map(x => foundCard(x, r.market)).join("") + (r.handoff ? handoffHtml(r.handoff) : "");

// ===== Gửi ảnh lên đọc =====
/** Thu ảnh vừa đủ để đọc chữ, đỡ tốn mạng của khách. Ảnh chụp màn hình dài thì giữ tỷ lệ, chỉ giảm tổng số điểm ảnh. */
async function shrinkPic(file) {
  if (!window.createImageBitmap) return file;
  try {
    const b = await createImageBitmap(file, { imageOrientation: "from-image" }), k = Math.min(1, Math.sqrt(6e6 / (b.width * b.height)), 9000 / Math.max(b.width, b.height)), c = document.createElement("canvas"); c.width = Math.round(b.width * k); c.height = Math.round(b.height * k);
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(b, 0, 0, c.width, c.height); b.close();
    for (const q of [0.9, 0.75, 0.55]) { const out = await new Promise(ok => { c.toBlob(ok, "image/jpeg", q); }); if (out && out.size < 3.8e6) return out; } return file;
  } catch { return file; }
}
/** Như api(), nhưng báo được đã gửi bao nhiêu phần trăm: mạng yếu thì đây là chỗ chờ lâu. */
const sendPic = (url, body, tick) => new Promise((ok, fail) => {
  const x = new XMLHttpRequest(); x.open("POST", API_BASE + url); x.setRequestHeader("Content-Type", "application/octet-stream"); x.upload.onprogress = e => { if (e.lengthComputable) tick(Math.round(e.loaded / e.total * 100)); };
  x.onload = () => { let d = {}; try { d = JSON.parse(x.responseText) || {}; } catch { /* không phải dữ liệu thì báo lỗi chung ở dưới */ } if (x.status >= 200 && x.status < 300) return ok(d); fail(Object.assign(new Error(d.error || "Máy chủ đang bận, vui lòng thử lại."), { status: x.status })); };
  x.onerror = () => fail(new Error("Không kết nối được máy chủ. Vui lòng kiểm tra mạng và thử lại.")); x.send(body);
});
/** say(bước, chữ): báo đang tới đâu, theo BUOC. alive(): khách còn chờ không, đã bấm Dừng hay tìm ảnh khác thì thôi hỏi. Trả về kết quả, hoặc null khi đã dừng. */
async function findByPic(file, say, alive) {
  // Ảnh đã có trên web thì nhận ra ngay bằng vân tay (van-anh.js), không phải gửi ảnh và chờ đọc chữ.
  say(0, "Đang so với ảnh đã có trên web"); const prints = window.VAN ? await VAN.prints(file) : []; if (!alive()) return null;
  if (prints.length) { const known = await api("/api/public/find-print", { method: "POST", body: JSON.stringify({ market: BEN.market, persona: CHAT_PERSONA, prints }) }).catch(() => null); if (!alive()) return null; if (known && known.found) return known; }
  say(1, "Đang gửi ảnh lên"); const small = await shrinkPic(file); if (!alive()) return null;
  let r = await sendPic(`/api/public/find-pic?market=${BEN.market}&persona=${CHAT_PERSONA}`, small, n => { if (alive()) say(1, n < 100 ? `Đang gửi ảnh lên, được ${n}%` : "Đã gửi ảnh, chờ máy nhận"); }), miss = 0;
  for (let first = true; r.status === "reading"; first = false) {
    if (!alive()) return null; say(2, miss ? "Mạng chập chờn, web đang hỏi lại" : r.ahead > 0 ? `Đang chờ tới lượt, trước anh/chị còn ${r.ahead} ảnh` : r.slow ? "Ảnh này đọc lâu hơn thường lệ. Có chữ của tin thì dán chữ, ra kết quả ngay" : "Đang đọc chữ trong ảnh");
    // cho=1: máy chủ giữ câu hỏi tới khi đọc xong mới trả lời, nên có kết quả ngay lúc xong. Nghỉ một nhịp ngắn giữa hai lần hỏi, phòng khi máy chủ trả lời liền.
    if (!first) await new Promise(ok => { setTimeout(ok, 400); });
    try { r = await api(`/api/public/find-pic/${r.id}?cho=1`); miss = 0; } catch (err) { if (err.status || ++miss > 3) throw err; await new Promise(ok => { setTimeout(ok, 1500); }); }
  }
  if (r.status === "error") throw new Error(r.note || "Không đọc được ảnh này. Anh/chị thử ảnh khác."); return alive() ? r : null;
}

// ===== Cho khách thấy web đang tìm tới đâu (chủ dự án yêu cầu 19:36 ngày 01/01/2027) =====
/** Ba bước thật của findByPic. Ảnh đã có trên web thì xong ngay ở bước đầu. */
const BUOC = ["So với ảnh đã có trên web", "Gửi ảnh lên", "Đọc chữ, so với các đơn đang tuyển"];
/** Ảnh nhỏ để khách biết đang tìm ảnh nào. Trang chỉ cho hiện ảnh dạng data: nên vẽ lại ra một ảnh bé. Máy không vẽ được thì hiện hình mẫu. */
async function thumbOf(file) {
  try { const b = await createImageBitmap(file), k = 132 / Math.min(b.width, b.height), c = document.createElement("canvas"); c.width = 132; c.height = 132; const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, 132, 132); g.drawImage(b, (132 - b.width * k) / 2, 0, b.width * k, b.height * k); b.close(); return c.toDataURL("image/jpeg", 0.7); } catch { return ""; }
}
const secs = t => Math.max(0, Math.round(((t.end || Date.now()) - t.at) / 1000)), picHtml = t => (t.thumb ? `<img src="${t.thumb}" alt="">` : `<span class="tt-hinh">${icon(t.file ? "i-anh" : "i-chep", 22)}</span>`);
/** Một lần tìm: { file, thumb, at, step, note, end }. draw() vẽ lại khi đổi bước, mỗi giây chỉ đổi con số. */
function track(file, draw) {
  const t = { file, thumb: "", at: Date.now(), step: 0, note: "Đang so tin này với các đơn đang tuyển", end: 0, n: 0, bad: "" }, tick = setInterval(() => { for (const e of document.querySelectorAll(`[data-giay="${t.at}"]`)) e.textContent = `${secs(t)} giây`; }, 1000);
  t.say = (step, note) => { if (t.end || (t.step === step && t.note === note)) return; t.step = step; t.note = note; draw(t); }; t.stop = () => { clearInterval(tick); t.end = t.end || Date.now(); };
  if (file) thumbOf(file).then(src => { t.thumb = src; if (src) for (const e of document.querySelectorAll(`[data-hinh="${t.at}"]`)) e.innerHTML = picHtml(t); }); return t;
}
/** Khung tiến trình, dùng chung cho tấm tìm và khung trợ lý. */
const trackHtml = (t, stop) => `<div class="tt"><div class="tt-dau"><span data-hinh="${t.at}">${picHtml(t)}</span><p><strong role="status">${esc(t.note)}</strong><small>${t.file ? `Bước ${t.step + 1} trên ${BUOC.length}, ` : ""}<span data-giay="${t.at}" aria-hidden="true">${secs(t)} giây</span></small></p>${stop ? `<button type="button" class="btn btn-vien" onclick="${stop}">Dừng</button>` : ""}</div>
  ${t.file ? `<ol class="tt-buoc">${BUOC.map((b, i) => `<li class="${i < t.step ? "xong" : i === t.step ? "dang" : ""}"><i>${i < t.step ? icon("i-ok", 15) : i + 1}</i>${b}</li>`).join("")}</ol>` : '<div class="tt-vach"></div>'}</div>`;

/** Hộp chọn ảnh của máy: thư viện ảnh hoặc chụp mới. */
function pickPic(done, camera = false) { const i = Object.assign(document.createElement("input"), { type: "file", accept: "image/*" }); if (camera) i.setAttribute("capture", "environment"); i.onchange = () => { if (i.files[0]) done(i.files[0]); }; i.click(); }

/** Mở thẳng camera sau để chụp tờ rơi. Công tắc riêng flyer_camera, tắt tới khi chủ dự án duyệt câu trong chính sách và đo xong tốc độ đọc ảnh. */
function snapFlyer() { dem("chup"); pickPic(f => runPaste({ file: f }), true); }

// ===== Tấm "Tìm từ tin, ảnh có sẵn", mở từ ô tìm kiếm =====
let DAN_TURN = 0, DAN = null; // DAN: lần tìm đang chạy hoặc vừa xong mà khách chưa xem
function openPaste(what) {
  if (!$("dan-body").firstChild) {
    $("dan-body").innerHTML = `<div id="dan-soan"><p>Sao chép tin tuyển dụng hoặc ảnh đơn ở Zalo, Facebook rồi dán vào đây. Web tìm đúng đơn đó và cán bộ phụ trách.</p>
      <textarea id="dan-chu" class="input" rows="4" aria-label="Tin tuyển dụng" placeholder="Nhấn giữ vào đây rồi chọn Dán"></textarea>
      <div class="dan-nut">${navigator.clipboard && navigator.clipboard.read ? `<button type="button" class="btn btn-vien" onclick="pasteNow()">${icon("i-chep", 20)}Dán</button>` : ""}<button type="button" class="btn btn-vien" onclick="pickPic(f=>runPaste({file:f}))">${icon("i-anh", 21)}Chọn ảnh</button>${CAMERA_ON ? `<button type="button" class="btn btn-vien" onclick="snapFlyer()">${icon("i-anh", 21)}Chụp tờ rơi</button>` : ""}<button type="button" class="btn btn-brand" onclick="runPaste({text:$('dan-chu').value})">Tìm đơn</button></div></div>
      <div id="dan-kq"></div><p class="nho-chu">Ảnh chỉ dùng để đọc chữ, đọc xong web bỏ ngay, không lưu.</p>`;
    $("dan-chu").addEventListener("paste", e => { const f = picOf(e.clipboardData), t = e.clipboardData ? e.clipboardData.getData("text") : ""; if (f) { e.preventDefault(); runPaste({ file: f }); } else if (isPost(t) && !$("dan-chu").value.trim()) { e.preventDefault(); runPaste({ text: t }); } });
    for (const k of ["dragover", "drop"]) $("dan-sheet").addEventListener(k, e => { e.preventDefault(); const f = k === "drop" && picOf(e.dataTransfer); if (f) runPaste({ file: f }); });
  }
  show("dan-sheet"); if (what) return runPaste(what); if (DAN && DAN.end) DAN = null; drawBar();
  if (!PHONE.matches && !DAN) $("dan-chu").focus();
}
/** Nút Dán: máy hỏi quyền đọc bộ nhớ tạm. Máy không cho thì chỉ cách khác, không coi là lỗi. */
async function pasteNow() {
  try {
    for (const it of await navigator.clipboard.read()) {
      const pic = it.types.find(t => /^image\//.test(t)); if (pic) return runPaste({ file: await it.getType(pic) });
      if (it.types.includes("text/plain")) { const text = await (await it.getType("text/plain")).text(); if (text.trim()) return runPaste({ text }); }
    } showToast("Chưa có gì để dán. Anh/chị sao chép tin hoặc ảnh trước.", 5000);
  } catch { showToast("Máy chưa cho web dán. Anh/chị nhấn giữ vào ô trắng rồi chọn Dán, hoặc bấm Chọn ảnh.", 7000); }
}
/** Ngay trong ô tìm kiếm: đang tìm ảnh nào, tới bước nào, mấy giây. Đóng tấm thì việc tìm vẫn chạy, bấm vào ô là mở lại; xong mà tấm đang đóng thì ô báo có kết quả. */
function drawBar() {
  const t = DAN, box = $("q-tien"), form = box.parentElement; form.classList.toggle("co-anh", !!t); box.classList.toggle("dang", !!t && !t.end); if (!t) { box.innerHTML = ""; return; }
  const big = !t.end ? t.note : t.bad ? "Chưa tìm được" : t.n ? `Thấy ${t.n} đơn` : "Chưa thấy đơn giống"; box.style.setProperty("--b", `${t.end ? 100 : t.file ? (t.step * 2 + 1) * 100 / 6 : 50}%`);
  box.innerHTML = `<span data-hinh="${t.at}">${picHtml(t)}</span><span class="q-chu"><b>${esc(big)}</b><small>${t.end ? "Bấm để xem" : `${t.file ? `Bước ${t.step + 1} trên ${BUOC.length}, ` : ""}<span data-giay="${t.at}">${secs(t)} giây</span>`}</small></span>`;
}
/** Dừng tìm, hoặc bỏ kết quả đang chờ xem: ô tìm kiếm về như cũ. */
function stopPaste() { DAN_TURN++; if (DAN) DAN.stop(); DAN = null; $("dan-kq").innerHTML = ""; newPaste(); drawBar(); }
function newPaste() { $("dan-soan").classList.remove("hidden"); $("dan-ten").textContent = "Có sẵn tin hoặc ảnh đơn"; }
async function runPaste({ text, file }) {
  if (!file && String(text || "").trim().length < 12) return showToast("Anh/chị dán cả tin tuyển dụng vào ô trắng nhé.");
  const turn = ++DAN_TURN, out = $("dan-kq"), alive = () => turn === DAN_TURN; if (DAN) DAN.stop();
  const t = DAN = track(file, () => { if (alive()) { out.innerHTML = trackHtml(t, "stopPaste()"); drawBar(); } });
  $("dan-chu").value = file ? "" : String(text).trim(); $("dan-chu").scrollTop = 0; $("dan-chu").blur(); $("dan-soan").classList.add("hidden"); $("dan-ten").textContent = file ? "Đang tìm bằng ảnh" : "Đang tìm bằng tin"; out.innerHTML = trackHtml(t, "stopPaste()"); drawBar(); $("dan-body").scrollTop = 0;
  const end = (title, html) => { t.stop(); $("dan-ten").textContent = title; out.innerHTML = html; if (isOpen("dan-sheet")) DAN = null; drawBar(); $("dan-body").scrollTop = 0; };
  try {
    const r = file ? await findByPic(file, t.say, alive) : await api("/api/public/find", { method: "POST", body: JSON.stringify({ market: BEN.market, persona: CHAT_PERSONA, text: String(text) }) }); if (!r || !alive()) return;
    t.n = r.items.length; end("Kết quả tìm", `<div class="tt-dau tt-xong"><span data-hinh="${t.at}">${picHtml(t)}</span><p><small>Xong sau ${Math.max(1, secs(t))} giây</small></p><button type="button" class="btn btn-vien" onclick="$('dan-kq').innerHTML='';newPaste()">Tìm ảnh, tin khác</button></div><div class="dan-tim"><p role="status"><strong>${textHtml(r.reply)}</strong></p>${foundHtml(r)}</div>`);
  } catch (err) { if (alive()) { t.bad = err.message; end("Có sẵn tin hoặc ảnh đơn", `<p class="dan-cho loi" role="alert">${esc(err.message)}</p>`); newPaste(); } }
}

// ===== Trong khung trợ lý =====
async function chatPic(file) {
  if (CHAT_BUSY) return showToast("Đợi trợ lý trả lời xong đã nhé."); if (!isOpen("chat-drawer")) openChat();
  CHAT_BUSY = true; const round = CHAT_ROUND; bubble("user", "Tìm giúp tôi đơn trong ảnh này"); suggestions([]);
  const wait = bubble("assistant", ""), t = track(file, () => { if (round === CHAT_ROUND) wait.innerHTML = trackHtml(t); }); wait.innerHTML = trackHtml(t); wait.classList.add("msg-wide"); $("chat-messages").scrollTop = $("chat-messages").scrollHeight;
  try { const r = await findByPic(file, t.say, () => round === CHAT_ROUND); if (r && round === CHAT_ROUND) chatFound(wait, r, "Tôi gửi ảnh một đơn tuyển dụng."); }
  catch (err) { if (round === CHAT_ROUND) { wait.innerHTML = `${esc(err.message)}<div class="co-act"><button type="button" class="btn btn-vien">Gửi ảnh khác</button></div>`; wait.querySelector("button").onclick = () => pickPic(chatPic); } }
  finally { t.stop(); if (round === CHAT_ROUND) { CHAT_BUSY = false; toAnswer(wait); } }
}
/** Trả lời cho tin hoặc ảnh khách vừa dán. Đúng một đơn ở tab này thì các câu sau hiểu là hỏi về đơn đó. */
function chatFound(wait, r, asked) {
  const top = r.items[0], one = top && top.sure && r.market === BEN.market; wait.innerHTML = `${textHtml(r.reply)}${foundHtml(r)}`; wait.classList.add("msg-wide");
  CHAT_CONTEXT = { focus_id: one ? top.order.id : null }; CHAT_ABOUT = CHAT_CONTEXT.focus_id; CHAT_HISTORY.push({ role: "user", text: asked.slice(0, 1200) }, { role: "assistant", text: r.reply }); drawChatOrder();
  suggestions([...(one ? askList(top.order).slice(0, 3).map(([t, k]) => [t, () => askOrder(top.order.id, k)]) : [[CHAT_PERSONA === "ctv" ? "Tìm cho ứng viên khác" : "Tìm đơn hợp với tôi", chatForm]]), ["Gửi ảnh khác", () => pickPic(chatPic)]]);
}

function setupPaste() {
  const q = $("f-q"), chat = $("chat-input"); let long = 0;
  q.addEventListener("paste", e => { const f = picOf(e.clipboardData), t = e.clipboardData ? e.clipboardData.getData("text") : ""; if (f || isPost(t)) { e.preventDefault(); openPaste(f ? { file: f } : { text: t }); } });
  // Bàn phím Android có nút dán riêng: chữ vào ô mà không báo là dán, nên nhận ra bằng việc ô bỗng dài thêm nhiều chữ một lúc.
  q.addEventListener("input", () => { const n = q.value.length, jump = n - long; long = n; if (jump >= 40 && isPost(q.value)) { const text = q.value; long = 0; q.value = ""; set({ q: "" }); openPaste({ text }); } });
  chat.addEventListener("paste", e => { const f = picOf(e.clipboardData), t = e.clipboardData ? e.clipboardData.getData("text") : ""; if (f) { e.preventDefault(); chatPic(f); } else if (isPost(t) && !chat.value.trim() && !CHAT_BUSY) { e.preventDefault(); sendChat(t.trim()); } });
}
