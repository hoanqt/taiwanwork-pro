/**
 * Bài đăng và ảnh giới thiệu đơn, chỉ web hai tab. Chủ dự án duyệt lúc 07:33 ngày 01/01/2027: phần cho cán bộ; phần cộng tác viên chưa duyệt.
 * Web chỉ soạn theo mẫu, không dùng AI, không tự đăng đi đâu. Chữ và số lấy từ bản khách đang thấy của đơn đang đăng, nên không bao giờ có mã đơn, nguồn đơn,
 * phí nội bộ, ghi chú nội bộ. Ô nào đơn chưa ghi thì viết "liên hệ để biết", không tự điền. Ảnh vẽ trên máy cán bộ (public-hai-ben/bai-dang.js) từ phần "image" ở đây.
 * Kho mẫu nằm ở cài đặt post_kit: mẫu bài từng kênh, mẫu ảnh, logo, hai màu của công ty.
 */
const { AppError } = require("./errors");
const { normalizeVi } = require("./parser");
const { companyInfo } = require("./settings");
const { standardOf, infoOf } = require("./order-standard");
const { supplierText } = require("./agent/tools");
const { wageWarning } = require("./agent/knowledge");
const { payText, payNote, lines, ageText, bodyText, placeText } = require("./europe/orders");
const { inMarket, MARKETS } = require("./permissions");
const { matrix } = require("./qr");

const UNKNOWN = "liên hệ để biết", MORE = "Còn nữa, xem trong đơn", DAY = 86400e3;
const CHANNELS = { facebook: "Facebook", zalo: "Zalo", tiktok: "TikTok" };
/** Chữ được thay trong mẫu. opt: trống thì bỏ cả dòng; còn lại trống thì ghi "liên hệ để biết". */
const SLOTS = {
  ten: ["tên đơn"], nuoc: ["nước"], noi: ["nơi làm"], nganh: ["ngành"], so_luong: ["số lượng tuyển"], cong_viec: ["công việc"], luong: ["lương"], thu_nhap: ["thu nhập ghi trong đơn", 1], quyen_loi: ["quyền lợi"], phi: ["chi phí báo cho khách"], dieu_kien: ["điều kiện"], yeu_cau: ["yêu cầu khác", 1],
  han: ["hạn nộp, lịch thi"], chua_ro: ["những điều đơn chưa ghi rõ", 1], don_vi: ["đơn vị tuyển"], link: ["đường dẫn của đơn"], link_dang_ky: ["đường dẫn của đơn, mở sẵn phần đăng ký tư vấn"], zalo: ["đường dẫn Zalo của người đăng", 1], so_zalo: ["số Zalo của người đăng", 1], can_bo: ["tên người đăng", 1], cong_ty: ["tên công ty", 1], giay_phep: ["số giấy phép", 1], hashtag: ["thẻ #", 1]
};
/** Một bài giới thiệu cần đủ các phần này; mẫu thiếu phần nào thì trang kho mẫu nhắc. */
const PARTS = { quyen_loi: "quyền lợi", cong_viec: "công việc", luong: "lương", phi: "phí", dieu_kien: "điều kiện", han: "hạn nộp" };
/** Câu hứa chắc và chuyện hoa hồng: không được nằm trong mẫu. */
const PROMISE = /\b(?:cam ket|chac chan|dam bao|bao) (?:do|dau|trung|bay|visa|di duoc|xuat canh)\b|\b100 ?%/;
const COMMISSION = /\bhoa hong (?:cho|ctv|cong tac|gioi thieu|\d)|\b(?:tien|phi|muc|huong|nhan) hoa hong|\bchiet khau\b|\b(?:tien|phi|thuong) (?:gioi thieu|ctv|cong tac vien)|\b(?:ctv|cong tac vien) (?:huong|nhan)\b/;

const END = "Xem đơn và để lại số, cán bộ gọi lại: {link_dang_ky}\nTư vấn: {can_bo}\nZalo {so_zalo}: {zalo}", CO = "{cong_ty}\nGiấy phép {giay_phep}";
const POSTS = {
  facebook: [
    { title: "Đủ thông tin", text: `{ten}\n\nNơi làm: {noi}\nNgành: {nganh}\nSố lượng: {so_luong}\n\nCông việc:\n{cong_viec}\n\nLương: {luong}\nThu nhập ghi trong đơn: {thu_nhap}\n\nQuyền lợi:\n{quyen_loi}\n\nChi phí: {phi}\n\nĐiều kiện:\n{dieu_kien}\nYêu cầu khác:\n{yeu_cau}\n\nHạn nộp hồ sơ: {han}\n{chua_ro}\n\n${END}\n\nĐơn vị tuyển: {don_vi}\n${CO}\n{hashtag}` },
    { title: "Hỏi và đáp", text: `{ten}\nAnh/chị hay hỏi mấy câu này trước, nên trả lời luôn.\n\nĐi đâu? {noi}\n\nLàm gì?\n{cong_viec}\n\nLương bao nhiêu? {luong}\n\nĐược những gì?\n{quyen_loi}\n\nHết bao nhiêu tiền? {phi}\n\nAi đi được?\n{dieu_kien}\n\nNộp tới khi nào? {han}\n\n{chua_ro}\n\n${END}\n\nĐơn vị tuyển: {don_vi}\n${CO}\n{hashtag}` },
    { title: "Nói về tiền trước", text: `Lương: {luong}\nChi phí đi: {phi}\n\nĐó là đơn {ten}, làm ở {noi}.\n\nCông việc:\n{cong_viec}\n\nQuyền lợi:\n{quyen_loi}\n\nĐiều kiện:\n{dieu_kien}\n\nHạn nộp hồ sơ: {han}\n{chua_ro}\n\n${END}\n\nĐơn vị tuyển: {don_vi}\n${CO}\n{hashtag}` },
    { title: "Ngắn gọn", text: `{ten}\nLàm ở {noi}. Tuyển: {so_luong}.\n\nCông việc: {cong_viec}\nLương: {luong}\nQuyền lợi: {quyen_loi}\nChi phí: {phi}\nĐiều kiện: {dieu_kien}\nHạn nộp: {han}\n{chua_ro}\n\nXem đơn, để lại số: {link_dang_ky}\nZalo {so_zalo}: {zalo}\n\n${CO}\n{hashtag}` }
  ],
  zalo: [
    { title: "Gửi vào nhóm", text: `{ten}\nNơi làm: {noi}\nTuyển: {so_luong}\nLương: {luong}\nChi phí: {phi}\nHạn nộp: {han}\n\nCông việc:\n{cong_viec}\n\nQuyền lợi:\n{quyen_loi}\n\nĐiều kiện:\n{dieu_kien}\n\n{chua_ro}\nXem đơn: {link}\nLiên hệ: {can_bo}\nZalo: {so_zalo}` },
    { title: "Nhắn riêng một người", text: `Em gửi anh/chị đơn {ten}, làm ở {noi} ạ.\n\nLương: {luong}\nChi phí: {phi}\n\nCông việc:\n{cong_viec}\n\nQuyền lợi:\n{quyen_loi}\n\nĐiều kiện:\n{dieu_kien}\n\nHạn nộp: {han}\n{chua_ro}\n\nAnh/chị xem đủ ở đây: {link}\nChỗ nào chưa rõ anh/chị nhắn lại, em trả lời ạ.` },
    { title: "Hỏi xem có hợp không", text: `Anh/chị xem mình có hợp đơn này không:\n{dieu_kien}\n\nHợp thì đơn là {ten}, ở {noi}.\nLương: {luong}\nChi phí: {phi}\n\nCông việc:\n{cong_viec}\n\nQuyền lợi:\n{quyen_loi}\n\nHạn nộp: {han}\n{chua_ro}\n\nXem đơn và đăng ký tư vấn: {link_dang_ky}\nLiên hệ: {can_bo}\nZalo: {so_zalo}` }
  ],
  tiktok: [
    { title: "Lương và chi phí trước", text: `[Mở đầu, 3 giây]\nĐơn {ten}. Lương: {luong}.\n\n[Công việc, 8 giây]\nNơi làm là {noi}. Việc hằng ngày: {cong_viec}.\n\n[Quyền lợi và chi phí, 10 giây]\nQuyền lợi: {quyen_loi}.\nChi phí: {phi}.\n\n[Ai đi được, 8 giây]\n{dieu_kien}.\nHạn nộp: {han}.\n\n[Kết, 5 giây]\nAi thấy hợp thì mở đường dẫn ở phần giới thiệu, xem đủ đơn rồi để lại số. Chưa rõ chỗ nào cứ hỏi ở bình luận.\n\nChữ đăng kèm:\n{ten}. {chua_ro}\n{link}\n{hashtag}` },
    { title: "Ba câu hay hỏi", text: `[Mở đầu, 3 giây]\nBa câu ai cũng hỏi về đơn {ten}.\n\n[Câu một: làm gì, ở đâu]\nLàm ở {noi}. Công việc: {cong_viec}.\n\n[Câu hai: lương bao nhiêu, hết bao nhiêu]\nLương: {luong}. Chi phí: {phi}.\nQuyền lợi: {quyen_loi}.\n\n[Câu ba: tôi có đi được không]\n{dieu_kien}.\nHạn nộp: {han}.\n\n[Kết, 5 giây]\nCòn câu nào khác thì để ở bình luận. Muốn xem đủ đơn thì mở đường dẫn ở phần giới thiệu.\n\nChữ đăng kèm:\n{ten}. {chua_ro}\n{link}\n{hashtag}` },
    { title: "Ai hợp đơn này", text: `[Mở đầu, 3 giây]\nXem mình có đi được đơn này không.\n\n[Điều kiện, 10 giây]\n{dieu_kien}.\n\n[Đơn gì, 10 giây]\n{ten}, làm ở {noi}. Công việc: {cong_viec}.\n\n[Tiền, 10 giây]\nLương: {luong}. Chi phí: {phi}.\nQuyền lợi: {quyen_loi}.\n\n[Kết, 5 giây]\nHạn nộp: {han}. Ai hợp thì mở đường dẫn ở phần giới thiệu, để lại số, cán bộ gọi lại.\n\nChữ đăng kèm:\n{ten}. {chua_ro}\n{link}\n{hashtag}` }
  ]
};
/** Cách bố trí ảnh, vẽ trong bai-dang.js. */
const KINDS = { ban_do: "Bản đồ nơi làm", luong: "Số lương lớn", bang: "Bảng thông tin", chia: "Hai mảng màu" };
const IMAGES = [{ title: "Bản đồ nơi làm", kind: "ban_do", headline: "Tuyển lao động đi {nuoc}", main: "" }, { title: "Số lương lớn", kind: "luong", headline: "Đơn đi {nuoc} đang tuyển", main: "" }, { title: "Bảng thông tin", kind: "bang", headline: "Đơn hàng {nuoc}", main: "" }, { title: "Hai mảng màu", kind: "chia", headline: "Tìm việc ở {nuoc}?", main: "" }];
const COLORS = { main: "#0c414d", accent: "#f0a92b" };
const MAX = { list: 12, title: 60, text: 3000, headline: 60, logo: 200e3 };
const fresh = () => ({ version: 0, ...Object.fromEntries(Object.keys(CHANNELS).map(c => [c, POSTS[c].map(p => ({ ...p, on: true }))])), images: IMAGES.map(p => ({ ...p, on: true })), logo: "", ...COLORS });

/** Câu nói thêm về lương của đơn châu Âu, bỏ phần chỉ là tiêu đề viết hoa chép từ tin ("LƯƠNG VÀ CÁC CHẾ ĐỘ"). */
const noteOf = g => payNote(g).split(";").map(x => x.trim()).filter(x => x && !(x === x.toUpperCase() && !/\d/.test(x))).join("; ");
const nf = n => Number(n).toLocaleString("vi-VN"), dmy = d => String(d).split("-").reverse().map(Number).join("/"), up = s => (s ? s[0].toUpperCase() + s.slice(1) : ""), low = s => (/^\p{Lu}[\p{Ll}\s]/u.test(s || "") ? s[0].toLowerCase() + s.slice(1) : s || ""), vn = s => normalizeVi(String(s || ""));
const clean = list => list.map(x => String(x || "").replace(/\s+/g, " ").replace(/\.\s*;/g, ";").trim()).filter(x => x && !COMMISSION.test(vn(x))), cut = (list, n) => (list.length > n ? [...list.slice(0, n), MORE] : list);
const slug = s => vn(s).replace(/[^a-z0-9]+/g, "");

/** Mọi chữ, mọi số của một đơn để ghép vào mẫu. g: bản khách đang thấy; health: ô Sức khỏe của đơn. Danh sách để dạng mảng, mỗi ý một phần tử. */
function factsOf(side, g, { health = "", company = {}, me = null, url = "" }) {
  const eu = side === "chau_au", s = standardOf(side, { ...g, health_text: health }), info = infoOf(side, { ...g, health_text: health }), lacks = new Set(info.lacks), yes = (v, a, b) => (v === true ? a : v === false ? b : "");
  const jobs = clean(eu ? (lines(g.jobs_text).length ? lines(g.jobs_text) : lines(g.summary)) : lines(g.summary)), age = ageText(g), body = bodyText(g), perJob = eu && !s.luong.tu && /\d/.test(g.jobs_text || "") && /luong|thu nhap|\/ ?(?:h|gio|thang)\b/.test(vn(g.jobs_text));
  const pay = eu ? [payText(g), low(noteOf(g))].filter(Boolean).join(", ") || (perJob ? "theo từng nghề, xem phần công việc" : "") : s.luong.tu ? `${nf(s.luong.tu)} NT$/tháng${s.luong.tam_ghi ? " (mức tạm ghi, hỏi lại cán bộ)" : ", lương cơ bản chưa gồm tăng ca"}` : "";
  const label = (k, v, own) => (v && String(v).trim() ? (own.test(vn(v)) ? up(String(v).trim()) : `${k}: ${v}`) : ""), gains = clean(eu ? [label("Chỗ ở", g.housing_text, /^(?:cho o|noi o|nha o|o )/), label("Ăn uống", g.meal_text, /^(?:an |tien an|bao an|ho tro an)/), label("Vé máy bay", g.flight_text, /^ve /), label("Giờ làm", g.hours_text, /^(?:gio lam|lam viec|thoi gian lam)/), label("Làm thêm", g.overtime_text, /^(?:lam them|tang ca)/), label("Hợp đồng", g.contract_text, /^(?:hop dong|thoi han)/), ...lines(g.welfare_text).filter(x => !/^quyen loi/.test(vn(x)))] : [label("Ăn ở", g.housing_text, /^(?:an o|o |ky tuc|ktx)/), label("Tăng ca", g.overtime_text, /^(?:tang ca|lam them)/), label("Hợp đồng", g.contract_text, /^(?:hop dong|thoi han)/)]);
  const must = [[up(g.gender), age].filter(Boolean).join(" "), age ? "" : `Tuổi: ${UNKNOWN}`, up(body), s.suc_khoe ? `Sức khỏe: ${s.suc_khoe}` : body ? "" : `Sức khỏe: ${UNKNOWN}`, yes(g.experience_required, "Cần có kinh nghiệm", "Không cần kinh nghiệm"), yes(g.accepts_tattoo, "Nhận người có hình xăm", "Không nhận người có hình xăm"), yes(g.accepts_returnee, "Nhận người từng đi Đài Loan về", ""), yes(g.couple_friendly, "Nhận cặp vợ chồng", "")];
  const open = info.lacks.map((k, i) => (k === "no_salary" && s.luong.tam_ghi ? "lương (đang tạm ghi)" : k === "no_salary" && perJob ? "" : info.thieu[i])).filter(Boolean), phone = me && me.phone ? String(me.phone) : "";
  return {
    ten: s.ten, nuoc: s.quoc_gia, noi: eu ? placeText(g) : [s.noi_lam, "Đài Loan"].filter(Boolean).join(", "), nganh: s.nganh_nghe, so_luong: s.so_luong ? `${nf(s.so_luong)} người` : "", cong_viec: cut(jobs, 10), luong: clean([pay])[0] || "", thu_nhap: !eu && g.total_income_min_ntd ? `${nf(g.total_income_min_ntd)}${g.total_income_max_ntd && g.total_income_max_ntd !== g.total_income_min_ntd ? ` – ${nf(g.total_income_max_ntd)}` : ""} NT$/tháng, tùy tăng ca thực tế` : "",
    quyen_loi: cut(gains, 8), phi: clean([s.phi])[0] && lacks.has("no_fee") ? `${UNKNOWN} (đơn mới ghi: ${s.phi})` : clean([s.phi])[0] || "", dieu_kien: clean(must), yeu_cau: cut(clean(lines(g.requirements)), 8),
    han: [s.han.nop && dmy(s.han.nop), s.han.thi && `thi tuyển ngày ${dmy(s.han.thi)}`].filter(Boolean).join(", "), chua_ro: open.length ? `Đơn chưa ghi rõ: ${open.join(", ")}. Anh/chị hỏi cán bộ trước khi quyết định.` : "", don_vi: supplierText(g, { company_short: company.short, company_name: company.name }),
    link: url, link_dang_ky: `${url}#dang-ky`, zalo: phone && `https://zalo.me/${phone}`, so_zalo: phone.replace(/^(\d{4})(\d{3})(\d+)$/, "$1 $2 $3"), can_bo: phone ? me.name : "", cong_ty: company.name || company.short || "", giay_phep: company.license_no || "", hashtag: ["xuatkhaulaodong", slug(s.quoc_gia), slug(s.nganh_nghe.split(",")[0])].filter(Boolean).map(t => `#${t}`).join(" ")
  };
}
/** Nhiều ý trong một câu: ý ngắn cách nhau dấu chấm phẩy; có ý dài hay đã có dấu chấm phẩy thì mỗi ý một câu. */
const joinAll = list => { const a = list.map(x => x.replace(/[.;,\s]+$/, "")), long = a.some(x => x.length > 60 || x.includes(";")); return long ? a.map(up).join(". ") : a.join("; "); };
/** Ghép một mẫu. Danh sách đứng một mình trên dòng thì mỗi ý một gạch đầu dòng, nằm giữa câu thì nối lại (joinAll). Dòng chỉ chờ một ô không bắt buộc mà ô đó trống thì bỏ, kèm dòng tiêu đề của nó. */
function fillText(text, f) {
  const out = [];
  for (const raw of String(text).split("\n")) {
    const keys = [...raw.matchAll(/\{(\w+)\}/g)].map(m => m[1]), alone = /^\s*\{(\w+)\}\s*$/.exec(raw), has = k => (Array.isArray(f[k]) ? f[k].length : f[k]);
    if (keys.some(k => SLOTS[k][1] && !has(k))) { const rest = keys.length > 1 && raw.replace(/\{(\w+)\}/g, (_m, k) => (SLOTS[k][1] && !has(k) ? "\u0000" : _m)); if (rest && /^\{ten\}\. \u0000$/.test(rest)) out.push(f.ten); else if (alone && out.length && /:\s*$/.test(out[out.length - 1])) out.pop(); continue; }
    if (alone && Array.isArray(f[alone[1]]) && has(alone[1])) { out.push(...f[alone[1]].map(x => `- ${x}`)); continue; }
    out.push(raw.replace(/\{(\w+)\}/g, (_m, k) => (!has(k) ? UNKNOWN : Array.isArray(f[k]) ? joinAll(f[k]) : f[k])).replace(/([.?!])\.(?=\s|$)/g, "$1"));
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
/** Phần để vẽ ảnh. Ô nào không vừa khung thì máy vẽ ghi "xem trong đơn", không cắt giữa chừng. */
function imageOf(side, g, f) {
  const s = standardOf(side, g), eu = side === "chau_au", per = /^theo từng nghề/.test(f.luong);
  const pay = eu ? { nhan: "Lương", so: payText(g) || (per ? "Theo từng nghề" : ""), ghi: up(clean([noteOf(g)])[0] || "") } : { nhan: "Lương cơ bản", so: s.luong.tu ? `${nf(s.luong.tu)} NT$/tháng` : "", ghi: s.luong.tu ? (s.luong.tam_ghi ? "Mức tạm ghi, hỏi lại cán bộ" : "Chưa gồm tăng ca") : "" };
  const age = ageText(g), rows = [["Nơi làm", f.noi], ["Tuyển", f.so_luong ? [f.so_luong, String(g.gender || "").toLowerCase()].filter(Boolean).join(", ") : up(g.gender)], ["Tuổi", up(age)], ["Chi phí", s.phi && !f.phi.startsWith(UNKNOWN) ? s.phi : ""], ["Hạn nộp", s.han.nop ? dmy(s.han.nop) : ""], ...(s.han.thi ? [["Thi tuyển", dmy(s.han.thi)]] : []), ...(s.an_o && clean([s.an_o]).length ? [["Ăn ở", s.an_o]] : [])];
  return { ten: f.ten, nuoc: f.nuoc, tinh: eu ? "" : g.county || "", vung: eu ? "" : g.region || "", luong: { ...pay, so: pay.so || up(UNKNOWN), co: !!pay.so, tam: !!s.luong.tam_ghi }, dong: rows.map(([k, v]) => [k, v || up(UNKNOWN)]), so_zalo: f.so_zalo, can_bo: f.can_bo, cong_ty: f.cong_ty, giay_phep: f.giay_phep };
}

class PostService {
  /** services: kho đơn của từng bên. clashes: số chỗ chữ và ảnh ghi khác nhau. */
  constructor({ audit, settings, lock, services, clashes = null, now = Date.now }) { Object.assign(this, { audit, settings, lock, services, clashes, now }); }

  // ---------- Kho mẫu ----------
  _kit() { return { ...fresh(), ...(this.settings.getRaw("post_kit") || {}) }; }
  /** Cho trang kho mẫu: mẫu đang có, mẫu gốc của web, các chữ được thay, mẫu nào còn thiếu phần nào. */
  kit() { const k = this._kit(); return { kit: k, samples: { posts: POSTS, images: IMAGES, ...COLORS }, channels: CHANNELS, kinds: KINDS, parts: [...Object.entries(PARTS).map(([k, name]) => ({ name, any: [k] })), { name: "cách liên hệ", any: ["link", "link_dang_ky", "zalo", "so_zalo"] }], slots: Object.entries(SLOTS).map(([id, [name]]) => ({ id, name })), lacks: Object.fromEntries(Object.keys(CHANNELS).map(c => [c, k[c].map(p => this.lacks(p.text))])), max: MAX }; }
  lacks(text) { const out = Object.entries(PARTS).filter(([k]) => !text.includes(`{${k}}`)).map(([, name]) => name); return /\{(?:link|link_dang_ky|zalo|so_zalo)\}/.test(text) ? out : [...out, "cách liên hệ"]; }
  _check(text, name, { only = null, short = false } = {}) {
    const bad = [...text.matchAll(/\{([^{}]*)\}/g)].map(m => m[1]).filter(k => !Object.hasOwn(SLOTS, k) || (only && !only.includes(k))); if (bad.length) throw new AppError(400, `Mẫu "${name}": không có chữ thay {${bad[0]}}.`);
    const plain = text.replace(/\{\w+\}/g, " "), v = vn(plain); if (PROMISE.test(v)) throw new AppError(400, `Mẫu "${name}" có câu hứa chắc (bao đậu, cam kết bay, 100%...). Luật cấm quảng cáo như vậy, hãy bỏ câu đó.`); if (COMMISSION.test(v) || /\bhoa hong\b/.test(v)) throw new AppError(400, `Mẫu "${name}" có nói tới hoa hồng. Hoa hồng không đưa vào bài đăng hay ảnh.`);
    if (/\d[\d.,\s]*\d{2}/.test(plain)) throw new AppError(400, `Mẫu "${name}" có ghi số cụ thể. Mẫu dùng cho mọi đơn, nên số tiền, số điện thoại phải dùng chữ thay như {luong}, {phi}, {so_zalo}.`); if (!short && text.length < 20) throw new AppError(400, `Mẫu "${name}" quá ngắn.`);
  }
  _list(v, name) { if (!Array.isArray(v) || v.length > MAX.list) throw new AppError(400, `Mục ${name}: tối đa ${MAX.list} mẫu.`); return v; }
  save(actor, d) {
    const cur = this._kit(), line = (v, n) => String(typeof v === "string" ? v : "").replace(/\s+/g, " ").trim().slice(0, n), color = (v, name, blank) => { const c = String(v || "").toLowerCase(); if (!c && blank) return ""; if (!/^#[0-9a-f]{6}$/.test(c)) throw new AppError(400, `Màu của ${name} không hợp lệ.`); return c; };
    if (Number(d.version) !== cur.version) throw new AppError(409, "Kho mẫu vừa được người khác sửa. Hãy tải lại trang rồi sửa tiếp.", "STALE"); const next = { version: cur.version + 1 };
    for (const [c, name] of Object.entries(CHANNELS)) next[c] = this._list(d[c], name).map(p => { const title = line(p?.title, MAX.title), text = String(typeof p?.text === "string" ? p.text : "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f]/g, " ").trim(); if (!title) throw new AppError(400, `Mục ${name}: có mẫu chưa đặt tên.`); if (text.length > MAX.text) throw new AppError(400, `Mẫu "${title}" dài quá ${nf(MAX.text)} chữ.`); this._check(text, title); return { title, text, on: p.on !== false }; });
    next.images = this._list(d.images, "Ảnh").map(p => { const title = line(p?.title, MAX.title), headline = line(p?.headline, MAX.headline); if (!title || !headline) throw new AppError(400, "Mỗi mẫu ảnh cần có tên và câu lớn trên ảnh."); if (!KINDS[p.kind]) throw new AppError(400, `Mẫu ảnh "${title}" chưa chọn cách bố trí.`); this._check(headline, title, { only: ["nuoc", "noi", "nganh"], short: true }); return { title, kind: p.kind, headline, main: color(p.main, `mẫu ảnh "${title}"`, true), on: p.on !== false }; });
    next.main = color(d.main, "công ty"); next.accent = color(d.accent, "phần nổi bật"); next.logo = String(d.logo || "");
    if (next.logo && (next.logo.length > MAX.logo || !/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(next.logo))) throw new AppError(400, "Logo không hợp lệ hoặc quá nặng. Hãy chọn ảnh PNG, JPG khác.");
    const brief = k => ({ ...Object.fromEntries(Object.entries(CHANNELS).map(([c, name]) => [name, k[c].map(p => `${p.title}${p.on ? "" : " (tắt)"}`).join(", ")])), mau_anh: k.images.map(p => `${p.title}${p.on ? "" : " (tắt)"}`).join(", "), mau_sac: `${k.main}, ${k.accent}`, logo: k.logo ? "có" : "chưa có" });
    this.settings.setRaw("post_kit", next); this.audit.write(actor, "Sửa kho mẫu bài đăng, ảnh", Object.keys(CHANNELS).concat("images").filter(k => JSON.stringify(cur[k]) !== JSON.stringify(next[k])).map(k => CHANNELS[k] || "Ảnh").join(", ") || "Logo, màu", brief(cur), brief(next)); return this.kit();
  }

  // ---------- Một đơn ----------
  _guest(side, id) {
    const sv = this.services[side], o = sv.byId(id); if (!o) throw new AppError(404, "Không tìm thấy đơn hàng."); const p = o.status === "published" || o.status === "closed" ? sv.publicById(o.id) : null;
    if (!p && o.status !== "closed") throw new AppError(409, "Đơn chưa đăng lên web nên chưa tạo được bài. Duyệt và đăng đơn trước.", "NOT_LIVE"); if (!p || p.status === "closed") throw new AppError(409, "Đơn đã ngừng tuyển nên không tạo bài nữa.", "NOT_LIVE");
    return { o, g: side === "chau_au" ? p : sv.guestView(p), health: o.health_text || "" };
  }
  /** Điều cán bộ cần xem lại trước khi đăng. Không nói gì về nguồn đơn. */
  _notes(actor, side, { o, g, health }, info) {
    const s = standardOf(side, { ...g, health_text: health }), age = Math.floor((this.now() - Date.parse(side === "chau_au" ? o.published_at : this.services[side].postedAt(o))) / DAY), own = this.lock.owner(side, o), who = own && own !== actor.id ? this.lock.ownerName(side, o) : "", miss = info.thieu.filter((_x, i) => !(info.lacks[i] === "no_salary" && s.luong.tam_ghi));
    const n = this.clashes && this.lock.sees(side, o) ? this.clashes.countOf(side, [o.id]).get(o.id) || 0 : 0;
    return [miss.length && `Đơn chưa ghi: ${miss.join(", ")}. Trong bài và ảnh, chỗ đó viết "${UNKNOWN}".`, s.luong.tam_ghi && "Lương là mức web tạm ghi, tin gốc chưa nêu. Trong bài có chữ tạm ghi; trên ảnh bỏ được cả dòng lương.", side === "dai_loan" && wageWarning(g, this.now()), n && `Chữ và ảnh của đơn đang ghi khác nhau ${n} chỗ. Xem lại đơn trước khi đăng bài.`, g.supplier !== "company" && "Đơn chưa xác nhận do công ty trực tiếp tuyển, nên bài không nói là công ty tuyển.", age > 10 && `Tin đã đăng ${age} ngày. Hỏi lại xem còn tuyển không.`, who && `Đơn này do ${who} phụ trách, còn bài đang ghi tên và Zalo của anh/chị.`, PROMISE.test(vn(`${g.title} ${g.summary} ${g.requirements} ${g.welfare_text || ""}`)) && "Trong đơn có câu giống lời hứa chắc (bao đậu, cam kết bay...). Bỏ câu đó trước khi đăng."].filter(Boolean);
  }
  _build(side, guest, { zalo, origin, actor }) {
    const url = `${origin}/hai-ben${side === "chau_au" ? "/chau-au" : ""}/don/${guest.o.id}`, f = factsOf(side, guest.g, { health: guest.health, company: companyInfo(this.settings.all()), me: zalo ? actor : null, url });
    return { url, f, image: imageOf(side, guest.g, f), qr: matrix(url).map(r => r.join("")) };
  }
  _brand(k = this._kit()) { const c = companyInfo(this.settings.all()); return { logo: k.logo, main: k.main, accent: k.accent, short: c.short || c.name || "" }; }
  ofOrder(actor, side, id, { zalo = true, origin }) {
    const guest = this._guest(side, id), k = this._kit(), { url, f, image, qr } = this._build(side, guest, { zalo, origin, actor }), info = infoOf(side, { ...guest.g, health_text: guest.health }), on = list => list.filter(p => p.on);
    return { order: { id: guest.o.id, title: f.ten, url }, notes: this._notes(actor, side, guest, info), me: { name: actor.name, phone: actor.phone || "" }, zalo: !!zalo, channels: CHANNELS, posts: Object.fromEntries(Object.keys(CHANNELS).map(c => [c, on(k[c]).map(p => ({ title: p.title, text: fillText(p.text, f) }))])), images: on(k.images).map(p => ({ title: p.title, kind: p.kind, headline: fillText(p.headline, f), main: p.main || k.main })), image, qr, brand: this._brand(k), watch: { promise: PROMISE.source, commission: COMMISSION.source } };
  }
  /** Xem thử một mẫu chưa lưu với đơn mới đăng nhất của một bên. Chỉ dùng phần khách đã thấy nên người giữ Cài đặt mà không xem đơn cũng dùng được. */
  preview(actor, d, origin) {
    const side = MARKETS[d.side] && inMarket(actor, d.side) ? d.side : "dai_loan", text = String(d.text || "").slice(0, MAX.text); if (!inMarket(actor, side)) throw new AppError(403, "Tài khoản này không thuộc bên đang xem.", "FORBIDDEN"); this._check(text, "đang soạn", { short: true });
    const sv = this.services[side], first = sv.queryPublic({}).find(o => o.status !== "closed"); if (!first) throw new AppError(409, "Chưa có đơn nào đang đăng để xem thử."); const { url, f, image, qr } = this._build(side, this._guest(side, first.id), { zalo: true, origin, actor });
    return { order: { title: f.ten, url }, text: fillText(text, f), image, qr, brand: this._brand(), lacks: this.lacks(text) };
  }
}

/** Đường dẫn: bài và ảnh của một đơn (từng bên), kho mẫu (người giữ Cài đặt). */
function postRoutes(route, posts, originOf) {
  for (const [base, side] of [["/admin", "dai_loan"], ["/admin/eu", "chau_au"]]) route("GET", `${base}/orders/:id/posts`, "orders.view", req => posts.ofOrder(req.user, side, req.params.id, { zalo: req.query.zalo !== "0", origin: originOf(req) }));
  route("GET", "/admin/post-kit", "settings.manage", () => posts.kit(), { side: "both" });
  route("PUT", "/admin/post-kit", "settings.manage", req => posts.save(req.user, req.body || {}), { side: "both" });
  route("POST", "/admin/post-kit/preview", "settings.manage", req => posts.preview(req.user, req.body || {}, originOf(req)), { side: "both" });
}

module.exports = { PostService, postRoutes, factsOf, fillText, imageOf, fresh, POSTS, IMAGES, SLOTS, KINDS, UNKNOWN, PROMISE, COMMISSION };
