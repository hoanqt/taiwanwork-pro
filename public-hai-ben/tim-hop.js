/**
 * Tìm bằng câu nói thường, lọc thêm, giải thích vì sao đơn hợp, so sánh đơn, nhắn Zalo, đếm lượt bấm. Dùng chung cho hai tab, chỉ web hai tab có.
 * Nạp sau khach-chung.js, trước khach.js hay chau-au.js. Phần hiểu câu nằm ở hieu-cau.js, nạp sau khi trang đã hiện đơn (HIEU có thể chưa có ở lần vẽ đầu).
 * Mọi việc tìm, lọc, so đều làm ngay trên máy khách: câu khách gõ, tuổi, chiều cao không gửi đi đâu.
 */
const DAY = 864e5, HOM_NAY = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10), daysTo = d => (d ? Math.round((Date.parse(d) - Date.parse(HOM_NAY())) / DAY) : null);
const DOC = new WeakMap();
/** Điều đọc thêm từ chữ trong đơn: học vấn, bao lâu thì bay, phí. Đơn không ghi thì là null. */
function docThem(o) { if (!window.HIEU) return { hoc: null, bay: null, phi: null }; if (!DOC.has(o)) DOC.set(o, { hoc: HIEU.hocVan(o), bay: HIEU.baoLau(o), phi: HIEU.phi(o) }); return DOC.get(o); }

// ===== Hiểu câu khách gõ hay nói =====
let CAU = { q: null }; // câu đang tìm và điều đã hiểu, tính một lần cho mỗi câu
let BO_Y = { q: "", k: {} }; // ý khách đã bấm bỏ
/** Điều đã hiểu từ ô tìm, hoặc null khi nên tìm theo đúng chữ khách gõ. */
function hieuQ() {
  if (!S.q || !window.HIEU) return null; if (BO_Y.q !== S.q) BO_Y = { q: S.q, k: {} };
  const key = Object.keys(BO_Y.k).join(); if (CAU.q === S.q && CAU.of === ORDERS && CAU.key === key) return CAU.u;
  CAU = { q: S.q, of: ORDERS, key, u: null }; const r = HIEU.hieu(S.q, bangHieu()); if (!r) return null;
  const f = makeSearch(S.q), co = !!f && ORDERS.some(f), chiNguoi = r.moi.length === 1 && r.ai.who && r.con.length; // "nam phát" là tên công ty, không phải khách nam
  const ro = Object.keys(r.ai).length || ["pay", "sort", "lowFee", "fastFlight", "soon", "edu"].some(k => r.loc[k]); if (co && (!ro || chiNguoi)) { if (!r.hoi) return null; }
  const u = { hoi: r.hoi, sang: r.sang, ai: {}, dk: [], moi: [], la: [], edu: 0 }; for (const [nhom, k, t] of r.moi) if (!BO_Y.k[k]) { u.moi.push([k, t]); if (nhom === "ai") u.ai[k] = r.ai[k]; else { const g = dkCau(k, r.loc[k], r.loc); if (g) u.dk.push([k, t, g]); if (k === "sort") u.sort = r.loc.sort; if (k === "edu") u.edu = r.loc.edu; } }
  // Chữ chưa hiểu: đơn nào có đúng cụm đó thì lọc theo, không đơn nào có thì nói thật.
  for (const c of r.con) { const w = ` ${words(c)} `, flat = w === plain(w) ? 1 : 0, g = o => hayOf(o)[flat].includes(w); if (ORDERS.some(g)) { if (!BO_Y.k[`c:${c}`]) { u.moi.push([`c:${c}`, `"${c}"`]); u.dk.push([`c:${c}`, c, g]); } } else u.la.push(c); }
  return (CAU.u = u.moi.length || u.hoi || u.sang ? u : null);
}
/** Khách đang tìm cho ai: thông tin đã lưu, cộng với điều vừa nói trong ô tìm. Nói về người khác thì không trộn với người đã lưu. */
function toi() { const u = hieuQ(), a = u && u.ai; if (!a || !Object.keys(a).length) return ME; return (a.who && ME.who && a.who !== ME.who) || (a.age && ME.age && Math.abs(a.age - ME.age) > 1) ? a : { ...ME, ...a }; }
const dropIdea = k => { BO_Y.k[k] = 1; set({}); }, sapXep = () => S.sort || (hieuQ() || {}).sort || "";
/** Ghi thẻ của từng ý đã hiểu, thay cho một thẻ chứa cả câu. */
const qChips = () => { const u = hieuQ(); return !S.q ? [] : u && u.moi.length ? u.moi.map(([k, t]) => [t, () => dropIdea(k), `h:${k}`]) : [[`"${S.q}"`, () => { $("f-q").value = ""; set({ q: "" }); }, "q"]]; };
function pickIdea(i) { const h = hieuQ().hoi, w = h.chon[i][1], q = $("f-q"); q.value = S.q.replace(/hàn|han/iu, w).replace(/làm thợ/iu, "thợ"); set({}); }
function drawIdeas() {
  const u = hieuQ(), el = $("hieu-dong"), other = EU ? "/hai-ben" : "/hai-ben/chau-au"; if (!u) { el.innerHTML = ""; return; }
  el.innerHTML = `${u.hoi ? `<div class="hoi-lai" role="group"><p>${esc(u.hoi.cau)}</p>${u.hoi.chon.map(([t], i) => `<button type="button" class="btn btn-vien" onclick="pickIdea(${i})">${esc(t)}</button>`).join("")}</div>` : ""}${u.sang ? `<p>Đơn đi ${esc(u.sang)} nằm ở tab ${EU ? "Đài Loan" : "Châu Âu"}. <a href="${other}#tim=${encodeURIComponent(S.q)}">Xem đơn đi ${esc(u.sang)}</a></p>` : ""}${u.moi.length ? `<p>Tôi hiểu anh/chị tìm:</p>` : ""}${u.la.length ? `<p>Chưa hiểu "${esc(u.la.join('", "'))}". Anh/chị nói cách khác, hoặc hỏi trợ lý.</p>` : ""}`;
}

// ===== Lọc thêm: phí, học vấn, lịch thi, ngày bay =====
/** true: đơn ghi và đạt; false: đơn ghi và không đạt; null: đơn không ghi. Đơn không ghi vẫn hiện, xếp sau và nhắc hỏi cán bộ. */
const THEM = {
  fee: ["phí", (o, v) => (known(docThem(o).phi) ? docThem(o).phi <= v : null), v => `Phí tới ${v} triệu`],
  edu: ["học vấn", (o, v) => (known(docThem(o).hoc) ? docThem(o).hoc <= v : null), v => `Học ${HIEU.HOC[v].toLowerCase()}`],
  soon: ["lịch thi", (o, v) => (o.interview_date ? daysTo(o.interview_date) >= 0 && daysTo(o.interview_date) <= v : null), v => `Thi trong ${v} ngày`],
  fly: ["ngày bay", (o, v) => (known(docThem(o).bay) ? docThem(o).bay <= v : null), v => `Bay trong ${v} tháng`]
};
const LOC_THEM = { fee: [["Phí báo cho khách", [80, 100, 130]]], edu: [["Tôi học hết", [2, 3, 4, 6]]], soon: [["Lịch thi tuyển", [7, 14, 30]]], fly: [["Dự kiến bay", [1, 3, 6]]] };
const conHan = o => { const a = daysTo(o.deadline), b = daysTo(o.interview_date); return (known(a) || known(b)) && !(known(a) && a < 0) && !(known(b) && b < 0); }, quaHan = o => { const a = daysTo(o.deadline), b = daysTo(o.interview_date); return known(a) && a < 0 ? "Hạn nộp ghi trong tin đã qua" : known(b) && b < 0 ? "Ngày thi ghi trong tin đã qua" : ""; };
/** Điều kiện nằm trong câu khách gõ, viết thành phép thử như trên. */
function dkCau(k, v, loc) {
  if (k === "sort") return null; if (k === "edu") return o => THEM.edu[1](o, v); if (k === "soon") return o => THEM.soon[1](o, 21); if (k === "pay") return o => duLuong(o, v);
  if (k === "lowFee") return o => (o.is_low_fee || (known(docThem(o).phi) && docThem(o).phi <= 80) ? true : o.fee_text ? false : null); if (k === "fastFlight") return o => (known(docThem(o).bay) ? docThem(o).bay <= 3 : null);
  if (k === "county") return o => o.county === v || (!o.county && o.region === loc.region ? null : false); return o => o[k] === v;
}
const O_CAU = { region: ["region", "county"], country: ["country"], industry: ["industry"], county: ["county"] }, TEN_HOI = { county: "huyện", pay: "thu nhập", lowFee: "phí", fastFlight: "ngày bay", soon: "lịch thi", edu: "học vấn" };
/** Đơn có qua được các điều đang lọc thêm không. Trả về null nếu không, hoặc danh sách điều đơn chưa ghi. skip: bỏ qua một điều, để đếm. */
function quaLoc(o, skip) {
  const ask = [], u = hieuQ();
  for (const k in THEM) if (S[k] && skip !== k) { const r = THEM[k][1](o, S[k]); if (r === false) return null; if (r === null) ask.push(THEM[k][0]); }
  if (!u || skip === "q") return ask; const s = skip.startsWith("h:") ? skip.slice(2) : "", bo = O_CAU[skip] || [];
  for (const [k, , f] of u.dk) { if (s === k || bo.includes(k)) continue; const r = f(o); if (r === false) return null; if (r === null) ask.push(TEN_HOI[k] || k); }
  if (Object.keys(u.ai).length) { let m = toi(); if (s in u.ai) { m = { ...m }; delete m[s]; } if (!fits(o, m)) return null; }
  return ask;
}
let ASK_AT = -1, ASK_WHAT = "";
/** Đơn ghi đủ điều đang lọc đứng trước. Đang tìm cho một người thì đơn đạt nhiều điều kiện hơn đứng trước. */
function xepHop(list) {
  const u = hieuQ(), loc = !!u || Object.keys(THEM).some(k => S[k]), nguoi = !sapXep() && hasMe() && (S.lens === "fit" || (u && Object.keys(u.ai).length)); ASK_AT = -1; if (!loc && !nguoi) return list;
  const rows = list.map(o => ({ o, ask: loc ? quaLoc(o, "") || [] : [], d: nguoi ? diem(o) : 0 })), du = rows.filter(r => !r.ask.length), thieu = rows.filter(r => r.ask.length).sort((a, b) => a.ask.length - b.ask.length || b.d - a.d); if (nguoi) du.sort((a, b) => b.d - a.d);
  if (thieu.length) { ASK_AT = du.length; ASK_WHAT = [...new Set(thieu.flatMap(r => r.ask))].join(", "); } return [...du, ...thieu].map(r => r.o);
}
const vachHoi = i => (i === ASK_AT ? `<p class="vach-hoi">${icon("i-hoi", 18)}<span>${ASK_AT ? "Các đơn dưới đây" : "Các đơn này"} chưa ghi ${esc(ASK_WHAT)}, anh/chị hỏi thêm cán bộ</span></p>` : "");
const cardAt = from => (o, i) => vachHoi(from + i) + card(o);
const onExtra = () => Object.keys(THEM).filter(k => S[k]).map(k => [THEM[k][2](S[k]), () => set({ [k]: 0 }), k]);
const extraFilters = chip => (!window.HIEU ? "" : Object.entries(LOC_THEM).map(([k, [[ten, muc]]]) => { const l = pick(k), c = muc.map(v => l.filter(o => THEM[k][1](o, v) === true).length); return Math.max(...c) || S[k] ? `<h3>${ten}</h3><div class="chips">${chip(!S[k], "Tất cả", `filterSet({${k}:0})`)}${muc.map((v, i) => (c[i] || S[k] === v ? chip(S[k] === v, k === "edu" ? HIEU.HOC[v] : THEM[k][2](v).replace(/^(?:Phí t|Thi t|Bay t)/, "T"), `filterSet({${k}:${v}})`, c[i]) : "")).join("")}</div><p class="nho-chu">Đơn chưa ghi ${THEM[k][0]} vẫn hiện, xếp ở cuối.</p>` : ""; }).join(""));

// ===== Vì sao hợp, chưa hợp =====
function diem(o) { let d = 0; for (const r of checks(o)) d += r.state === "ok" ? 10 : r.state === "no" ? -100 : r.state === "ask" ? -1 : 0; return d; }
const tenDk = a => a.map(x => x.name.toLowerCase()).join(", ");
function fitLine(o) {
  if (!hasMe()) return ""; const r = checks(o), no = r.filter(x => x.state === "no"), ok = r.filter(x => x.state === "ok"), ask = r.filter(x => x.state === "ask"), line = (cls, i, t) => `<span class="hop ${cls}">${icon(i, 16)}<span>${esc(t)}</span></span>`;
  if (no.length) return line("khong", "i-x", `Chưa hợp: ${no.map(x => `${x.name.toLowerCase()} (${x.need.charAt(0).toLowerCase()}${x.need.slice(1)})`).join(", ")}`);
  const thieu = ask.length ? `${ask.length} điều đơn chưa ghi: ${tenDk(ask)}` : ""; return ok.length ? line("dat", "i-ok", `Đạt ${ok.length} điều kiện${thieu ? `, ${thieu}` : " đơn ghi"}`) : line("", "i-hoi", cap(thieu));
}
/** Câu giải thích đầu mục Anh/chị có đi được không. Chỉ so theo chữ trong đơn, không hứa trúng tuyển. */
function fitWhy(o) {
  if (!hasMe()) return ""; const r = checks(o), of = s => r.filter(x => x.state === s), no = of("no"), ok = of("ok"), ask = of("ask");
  return `<p class="vi-sao">${no.length ? `<b>Chưa hợp</b> vì đơn cần: ${esc(no.map(x => `${x.name.toLowerCase()} ${x.need.toLowerCase()}`).join("; "))}.` : ok.length ? `<b>Đạt ${ok.length} điều kiện</b> đơn có ghi: ${esc(tenDk(ok))}.` : ""}${ask.length ? ` Đơn chưa ghi ${esc(tenDk(ask))}, anh/chị hỏi thêm cán bộ.` : ""} Web chỉ so theo chữ trong đơn, chủ sử dụng mới là người chọn.</p>`;
}
/** Tin đăng đã lâu hoặc quá hạn ghi trong tin: nhắc hỏi lại, không tự coi là hết. */
const staleLine = o => { if (o.status === "closed") return ""; const n = Math.floor((Date.now() - Date.parse(o.published_at)) / DAY), q = quaHan(o); return q || n > 10 ? `<p class="cu">${icon("i-hoi", 16)}<span>${q || `Tin đăng ${n} ngày trước`}, hỏi lại cán bộ</span></p>` : ""; };
const hanLine = o => [o.interview_date && daysTo(o.interview_date) >= 0 && `Thi ${vnDate(o.interview_date)}`, o.deadline && daysTo(o.deadline) >= 0 && `Hạn nộp ${vnDate(o.deadline)}`].filter(Boolean).join(", ");

// ===== Hai nút trên thẻ đơn =====
const cardButtons = o => (o.status === "closed" ? "" : `<div class="don-hai" onclick="event.stopPropagation()">${leadBtn(o, "order", "btn btn-brand").replace("Tư Vấn Miễn Phí", "Đăng ký tư vấn") || `<button type="button" class="btn btn-brand" onclick="openContact(${o.id})">${ICON_CALL}Liên hệ</button>`}<button type="button" class="btn btn-zalo" onclick="openZalo(${o.id})">Nhắn Zalo</button></div>`);
const cardTools = o => (o.status === "closed" ? "" : `<div class="don-phu" onclick="event.stopPropagation()"><button type="button" class="btn btn-nhe" data-so="${o.id}" aria-pressed="${SO.includes(o.id)}" onclick="toggleSo(${o.id})">${SO.includes(o.id) ? "Bỏ so sánh" : "So sánh"}</button>${CTV || staffToken() || !PHONE.matches ? `<button type="button" class="btn btn-nhe" onclick="copyCTV(${o.id})">Copy tin</button>` : ""}</div>`);
/** Số điện thoại chỉ lấy từ máy chủ sau khi khách bấm. Tin soạn sẵn có tên và link đơn, chép vào máy để khách dán, web không tự gửi gì. */
async function openZalo(id) {
  const o = findOrder(id); if (!o) return; dem(`zalo:${o.id}`); const tin = `Chào ${o.officer ? o.officer.name : "công ty"}, tôi muốn hỏi đơn: ${shortName(o)}. ${orderUrl(o)}`; let chep = false;
  try { await navigator.clipboard.writeText(tin); chep = true; } catch { /* máy không cho chép thì khách tự gõ */ }
  $("call-title").textContent = "Nhắn Zalo hỏi đơn này"; $("call-modal-body").innerHTML = "<p>Đang lấy thông tin liên hệ...</p>"; show("call-modal");
  try {
    const c = await api("/api/public/contact", { method: "POST", body: JSON.stringify({ order_id: o.id, market: BEN.market, zalo: true }) });
    $("call-modal-body").innerHTML = `<p class="so-ten">${esc(c.name)}</p><p class="tin-san">${esc(tin)}</p><p>${chep ? "Tin trên đã chép sẵn. Vào Zalo, nhấn giữ ô nhắn tin rồi chọn Dán." : "Anh/chị nhắn tên đơn ở trên để cán bộ tra đúng đơn."}</p><a class="btn btn-zalo to" href="${esc(c.zalo_url)}" target="_blank" rel="noopener">Mở Zalo</a><button type="button" class="link-btn" onclick="openContact(${o.id})">Gọi điện hoặc xem số</button>`;
  } catch (err) { $("call-modal-body").innerHTML = `<p>${esc(err.message)}</p>`; }
}

// ===== So sánh 2 đến 3 đơn =====
let SO = [];
function toggleSo(id) {
  if (SO.includes(id)) SO = SO.filter(x => x !== id); else if (SO.length >= 3) return showToast("So sánh được nhiều nhất 3 đơn. Bỏ bớt một đơn trước nhé."); else SO.push(id);
  document.querySelectorAll("[data-so]").forEach(b => { const on = SO.includes(Number(b.dataset.so)); b.setAttribute("aria-pressed", on); b.textContent = on ? "Bỏ so sánh" : "So sánh"; }); drawTray(); if (isOpen("so-sheet")) (SO.length > 1 ? drawCompare() : hide("so-sheet"));
}
function drawTray() {
  const el = $("so-khay"), l = SO.map(findOrder).filter(Boolean); document.body.classList.toggle("co-so", l.length > 0); el.classList.toggle("hidden", !l.length);
  el.innerHTML = l.length ? `<p><b>${l.length === 1 ? "Đã chọn 1 đơn" : `So ${l.length} đơn`}</b><small>${l.length === 1 ? "Chọn thêm 1 đơn nữa để so" : esc(l.map(jobName).join(" / "))}</small></p>${l.length > 1 ? `<button type="button" class="btn" onclick="openCompare()">So sánh</button>` : ""}<button type="button" class="khay-x" onclick="clearSo()" aria-label="Thôi so sánh">${icon("i-x", 20)}</button>` : "";
}
function clearSo() { SO = []; drawTray(); document.querySelectorAll("[data-so]").forEach(b => { b.setAttribute("aria-pressed", false); b.textContent = "So sánh"; }); if (isOpen("so-sheet")) hide("so-sheet"); }
function openCompare(ids) { if (ids) { SO = ids.slice(0, 3); drawTray(); } dem("so_sanh"); drawCompare(); show("so-sheet"); $("so-body").scrollTop = 0; }
/** Mỗi điều một hàng, tên hàng nằm trên để ba đơn vẫn vừa màn hình nhỏ. Hàng nào các đơn ghi giống nhau thì gom xuống cuối. */
function drawCompare() {
  const l = SO.map(findOrder).filter(Boolean), cols = l.map(o => [...soRows(o), ["Phí báo cho khách", o.fee_text && cap(tidy(o.fee_text))], ["Học vấn", known(docThem(o).hoc) ? HIEU.HOC[docThem(o).hoc] : ""], ["Ngày thi, hạn nộp", [o.interview_date && `Thi ${vnDate(o.interview_date)}`, o.deadline && `Hạn ${vnDate(o.deadline)}`].filter(Boolean).join(", ")], ["Đơn vị tuyển", o.supplier ? supplierText(o).split(",")[0] : ""], ["Cán bộ phụ trách", contactName(o)]]);
  const same = [], diff = []; cols[0].forEach(([ten], i) => { const v = cols.map(c => c[i][1] || ""), so = cols.map(c => c[i][2] || 0), max = Math.max(...so), hon = max > 0 && so.some(x => x > 0 && x < max); if (v.every(x => !x)) return; (new Set(v.map(x => plain(x))).size === 1 ? same : diff).push(`<div class="so-hang"><h4>${ten}</h4><div>${v.map((x, j) => `<p class="${x ? "" : "cho"}">${esc(x || "Chưa ghi")}${hon && so[j] === max ? "<em>Cao nhất</em>" : ""}</p>`).join("")}</div></div>`); });
  const vs = hasMe() ? `<div class="so-hang"><h4>So với anh/chị</h4><div>${l.map(o => `<p>${fitLine(o)}</p>`).join("")}</div></div>` : "";
  $("so-body").innerHTML = `<div class="so-bang" style="--n:${l.length}"><div class="so-hang so-ten-don"><div>${l.map(o => `<p class="${tone(o)}"><b>${esc(jobName(o))}</b><small>${esc(placeText(o))}</small></p>`).join("")}</div></div>${vs}${diff.join("")}${same.length ? `<h3>Các đơn ghi giống nhau</h3>${same.join("")}` : ""}<div class="so-hang so-nut"><div>${l.map(o => `<p><button type="button" class="btn btn-vien" onclick="openDetail(${o.id})">Xem đơn</button><button type="button" class="link-btn" onclick="toggleSo(${o.id})">Bỏ ra</button></p>`).join("")}</div></div></div><p class="nho-chu">"Chưa ghi" là tin tuyển dụng không nêu. Lương tạm ghi thì không đem so cao thấp.</p>`;
}

// ===== Đếm lượt bấm: chỉ cộng con số theo ngày, không ghi ai, không ghi câu tìm =====
let DEM = {}, DEM_HEN = 0; const DA_XEM = new Set();
function dem(k) { if (NO_SERVER || staffToken()) return; DEM[k] = (DEM[k] || 0) + 1; clearTimeout(DEM_HEN); DEM_HEN = setTimeout(sendCounts, 12e3); }
const demXem = id => { if (!DA_XEM.has(id)) { DA_XEM.add(id); dem(`xem:${id}`); } };
function sendCounts() { clearTimeout(DEM_HEN); if (!Object.keys(DEM).length) return; const body = new Blob([JSON.stringify({ market: BEN.market, n: DEM })], { type: "application/json" }), url = `${API_BASE}/api/public/dem`; DEM = {}; if (!(navigator.sendBeacon && navigator.sendBeacon(url, body))) fetch(url, { method: "POST", body, keepalive: true }).catch(() => {}); }
addEventListener("pagehide", sendCounts); document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") sendCounts(); });
/** Trang bị lỗi ở đâu thì cộng một vào nơi đó, mỗi nơi một lần trong một lượt mở trang. Không gửi câu báo lỗi, địa chỉ hay loại máy. Mất mạng thì không tính. */
const NOI_LOI = { "lead-modal": "form", "chat-drawer": "tro", detail: "don" }, DA_LOI = new Set();
function demLoi(e) { if (!(e instanceof Error) || /fetch|network|load failed|abort/i.test(`${e.name} ${e.message}`)) return; const n = NOI_LOI[OPEN[OPEN.length - 1]] || "tim"; if (!DA_LOI.has(n)) { DA_LOI.add(n); dem(`loi:${n}`); } }
addEventListener("error", e => demLoi(e.error)); addEventListener("unhandledrejection", e => demLoi(e.reason));
let LOC_CU = new Set(), TIM_HEN = 0;
/** Bộ lọc nào vừa được bật, tìm có ra đơn không. Gõ xong một nhịp mới tính là một lượt tìm. */
function demLoc(on, n) {
  const now = new Set(on.map(x => x[2]).filter(k => k && k !== "q" && !k.startsWith("h:")).map(k => (k === "lens" ? `L${S.lens}` : k))); for (const k of now) if (!LOC_CU.has(k)) dem(`loc:${k}`); LOC_CU = now;
  clearTimeout(TIM_HEN); if (S.q) TIM_HEN = setTimeout(() => { dem("tim"); if (!n) dem("tim_0"); }, 1800);
}

/** Đơn quá 600 thì trang kèm 600 đơn đầu, phần còn lại lấy thêm khi trang đã hiện xong. */
async function loadRest(total) {
  try { while (ORDERS.length < total) { const r = await api(`${BEN.orders}?offset=${ORDERS.length}`), co = new Set(ORDERS.map(o => o.id)), them = (r.orders || []).filter(o => !co.has(o.id)); if (!them.length) break; ORDERS = ORDERS.concat(them); } hay.clear(); draw(); if (VIEW === "toi") drawMine(); } catch { /* mạng yếu: vẫn dùng được các đơn đã có */ }
}
/** Phần hiểu câu tải xong sau trang: vẽ lại nếu đang cần tới nó. Câu mang từ tab bên kia sang nằm sau dấu #, không gửi lên máy chủ. */
function hieuXong() { const m = /^#tim=(.+)$/.exec(location.hash); if (m) { try { $("f-q").value = decodeURIComponent(m[1]).slice(0, 200); } catch { /* link hỏng */ } history.replaceState(history.state, "", location.pathname); } if ($("f-q").value || DETAIL.length) { draw(); if (DETAIL.length) drawDetail(); } }
/** Phần hiểu câu, dán tin và ảnh, phản ánh không cần cho lần hiện đầu nên tải sau khi trang đã hiện đơn. Khách bấm sớm hơn thì tải xong là chạy luôn. */
let SAU = null;
function taiSau() {
  // Gọi lúc trang chưa đọc xong (mở từ bài đăng, có #dang-ky) thì chờ đủ thẻ rồi mới tải, nếu không sẽ tưởng là không có gì để tải.
  return SAU || (SAU = (document.readyState === "loading" ? new Promise(ok => addEventListener("DOMContentLoaded", ok, { once: true })) : Promise.resolve()).then(() => Promise.all([...document.querySelectorAll('script[type="text/x-sau"]')].map(s => new Promise(ok => { const n = document.createElement("script"); n.onload = n.onerror = ok; n.src = s.src; s.replaceWith(n); })))).then(() => { if (typeof setupPaste === "function") setupPaste(); if (window.HIEU) hieuXong(); }));
}
for (const f of ["openPaste", "pickPic", "openComplaint", "openLead"]) { const cho = window[f] = (...a) => taiSau().then(() => { if (window[f] !== cho) window[f](...a); }); }
