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
/** say(chữ): báo đang tới đâu. alive(): khung còn mở không, đóng rồi thì thôi hỏi. Trả về kết quả, hoặc null khi khách đã đóng khung. */
async function findByPic(file, say, alive) {
  // Ảnh đã có trên web thì nhận ra ngay bằng vân tay (van-anh.js), không phải gửi ảnh và chờ đọc chữ.
  say("Đang tìm ảnh này trên web..."); const prints = window.VAN ? await VAN.prints(file) : []; if (!alive()) return null;
  if (prints.length) { const known = await api("/api/public/find-print", { method: "POST", body: JSON.stringify({ market: BEN.market, persona: CHAT_PERSONA, prints }) }).catch(() => null); if (!alive()) return null; if (known && known.found) return known; }
  say("Đang gửi ảnh lên đọc chữ..."); let r = await api(`/api/public/find-pic?market=${BEN.market}&persona=${CHAT_PERSONA}`, { method: "POST", raw: true, body: await shrinkPic(file) }), miss = 0;
  for (let first = true; r.status === "reading"; first = false) {
    if (!alive()) return null; say(r.ahead > 0 ? `Đang chờ đọc, trước anh/chị còn ${r.ahead} ảnh.` : r.slow ? "Ảnh này đọc lâu hơn thường lệ. Anh/chị dán chữ của tin thì có kết quả ngay." : "Đang đọc chữ trong ảnh...");
    // cho=1: máy chủ giữ câu hỏi tới khi đọc xong mới trả lời, nên có kết quả ngay lúc xong. Nghỉ một nhịp ngắn giữa hai lần hỏi, phòng khi máy chủ trả lời liền.
    if (!first) await new Promise(ok => { setTimeout(ok, 400); });
    try { r = await api(`/api/public/find-pic/${r.id}?cho=1`); miss = 0; } catch (err) { if (err.status || ++miss > 3) throw err; await new Promise(ok => { setTimeout(ok, 1500); }); }
  }
  if (r.status === "error") throw new Error(r.note || "Không đọc được ảnh này. Anh/chị thử ảnh khác."); return alive() ? r : null;
}
/** Hộp chọn ảnh của máy: thư viện ảnh hoặc chụp mới. */
function pickPic(done, camera = false) { const i = Object.assign(document.createElement("input"), { type: "file", accept: "image/*" }); if (camera) i.setAttribute("capture", "environment"); i.onchange = () => { if (i.files[0]) done(i.files[0]); }; i.click(); }

/** Mở thẳng camera sau để chụp tờ rơi. Công tắc riêng flyer_camera, tắt tới khi chủ dự án duyệt câu trong chính sách và đo xong tốc độ đọc ảnh. */
function snapFlyer() { dem("chup"); pickPic(f => runPaste({ file: f }), true); }

// ===== Tấm "Tìm từ tin, ảnh có sẵn", mở từ ô tìm kiếm =====
let DAN_TURN = 0;
function openPaste(what) {
  if (!$("dan-body").firstChild) {
    $("dan-body").innerHTML = `<p>Sao chép tin tuyển dụng hoặc ảnh đơn ở Zalo, Facebook rồi dán vào đây. Web tìm đúng đơn đó và cán bộ phụ trách.</p>
      <textarea id="dan-chu" class="input" rows="4" aria-label="Tin tuyển dụng" placeholder="Nhấn giữ vào đây rồi chọn Dán"></textarea>
      <div class="dan-nut">${navigator.clipboard && navigator.clipboard.read ? `<button type="button" class="btn btn-vien" onclick="pasteNow()">${icon("i-chep", 20)}Dán</button>` : ""}<button type="button" class="btn btn-vien" onclick="pickPic(f=>runPaste({file:f}))">${icon("i-anh", 21)}Chọn ảnh</button>${CAMERA_ON ? `<button type="button" class="btn btn-vien" onclick="snapFlyer()">${icon("i-anh", 21)}Chụp tờ rơi</button>` : ""}<button type="button" class="btn btn-brand" onclick="runPaste({text:$('dan-chu').value})">Tìm đơn</button></div>
      <div id="dan-kq" aria-live="polite"></div><p class="nho-chu">Ảnh chỉ dùng để đọc chữ, đọc xong web bỏ ngay, không lưu.</p>`;
    $("dan-chu").addEventListener("paste", e => { const f = picOf(e.clipboardData), t = e.clipboardData ? e.clipboardData.getData("text") : ""; if (f) { e.preventDefault(); runPaste({ file: f }); } else if (isPost(t) && !$("dan-chu").value.trim()) { e.preventDefault(); runPaste({ text: t }); } });
    for (const k of ["dragover", "drop"]) $("dan-sheet").addEventListener(k, e => { e.preventDefault(); const f = k === "drop" && picOf(e.dataTransfer); if (f) runPaste({ file: f }); });
  }
  show("dan-sheet"); if (what) return runPaste(what);
  if (!PHONE.matches) $("dan-chu").focus();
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
async function runPaste({ text, file }) {
  const turn = ++DAN_TURN, out = $("dan-kq"), alive = () => turn === DAN_TURN && isOpen("dan-sheet"), say = t => { if (turn === DAN_TURN) out.innerHTML = `<p class="dan-cho" role="status">${esc(t)}</p>`; };
  if (!file && String(text || "").trim().length < 12) return showToast("Anh/chị dán cả tin tuyển dụng vào ô trắng nhé.");
  $("dan-chu").value = file ? "" : String(text).trim(); $("dan-chu").scrollTop = 0; $("dan-chu").blur(); say("Đang tìm...");
  try {
    const r = file ? await findByPic(file, say, alive) : await api("/api/public/find", { method: "POST", body: JSON.stringify({ market: BEN.market, persona: CHAT_PERSONA, text: String(text) }) }); if (!r || turn !== DAN_TURN) return;
    out.innerHTML = `<div class="dan-tim"><p><strong>${textHtml(r.reply)}</strong></p>${foundHtml(r)}</div>`; out.scrollIntoView({ block: "start", behavior: "smooth" });
  } catch (err) { if (turn === DAN_TURN) out.innerHTML = `<p class="dan-cho loi" role="alert">${esc(err.message)}</p>`; }
}

// ===== Trong khung trợ lý =====
async function chatPic(file) {
  if (CHAT_BUSY) return showToast("Đợi trợ lý trả lời xong đã nhé."); if (!isOpen("chat-drawer")) openChat();
  CHAT_BUSY = true; const round = CHAT_ROUND; bubble("user", "Tìm giúp tôi đơn trong ảnh này"); suggestions([]);
  const wait = bubble("assistant", ""), say = t => { if (round === CHAT_ROUND) wait.innerHTML = `<span class="typing" aria-hidden="true"><i></i><i></i><i></i></span><span class="dan-cho" role="status">${esc(t)}</span>`; };
  try { const r = await findByPic(file, say, () => round === CHAT_ROUND); if (r && round === CHAT_ROUND) chatFound(wait, r, "Tôi gửi ảnh một đơn tuyển dụng."); }
  catch (err) { if (round === CHAT_ROUND) { wait.innerHTML = `${esc(err.message)}<div class="co-act"><button type="button" class="btn btn-vien">Gửi ảnh khác</button></div>`; wait.querySelector("button").onclick = () => pickPic(chatPic); } }
  finally { if (round === CHAT_ROUND) { CHAT_BUSY = false; toAnswer(wait); } }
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
