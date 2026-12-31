/**
 * Bộ trả lời theo luật: chạy ngay cả khi không có khóa AI, và là phương án dự phòng khi AI lỗi
 * hoặc câu trả lời của AI không qua cổng kiểm tra.
 */
const { fold, extractCriteria, mergeProfile, describe } = require("./nlu");
const { splitOrders } = require("../parser");
const { getTopic, wageWarning, payText, nt, dmy } = require("./knowledge");
const { salaryLine } = require("./match");

const list = a => (a.length <= 1 ? a.join("") : `${a.slice(0, -1).join(", ")} và ${a[a.length - 1]}`);
/** Nội dung có nhiều dòng (một đơn nhiều việc) thì giữ mỗi việc một dòng, đúng thứ tự trong đơn. */
const several = (name, text) => { const rows = String(text || "").split("\n").map(x => x.trim()).filter(Boolean); return rows.length > 1 ? `${name}:\n${rows.map(x => `• ${x.replace(/^[-•*]\s*/, "")}`).join("\n")}\n` : rows[0] && `${name}: ${rows[0]}`; };
const CODE = /\b(?:ms\s*[-:.]?\s*|don (?:hang )?(?=\d{3,}))([a-z]{0,4}\d{1,6}[a-z]?)\b|\btw-?(\d{1,6})\b|#(\d+)/;

const TOPIC_RULES = [
  ["thong_tin_cong_ty", /((?:cong ty|web(?:site)?|trang (?:nay|web)|ben (?:minh|em|ban|anh|chi))(?: \w+){0,4} (?:co )?(?:giay phep|ten (?:la )?gi|uy tin)|t ?& ?g|giay phep (?:cua|so|bao nhieu)|co giay phep|ai dung ten|(?:web|trang) (?:nay )?(?:la )?cua (?:ai|cong ty nao|don vi nao))/],
  ["hoa_hong_ctv", /(hoa k?hong|(?:lam|dang ky|tro thanh|thanh) (?:cong tac vien|ctv)|chinh sach (?:cho )?ctv|chinh sach cong tac vien|bao nhieu (?:mot|1) (?:nguoi|form)|thuong ctv)/],
  ["kiem_tra_don_that", /(lua dao|uy tin khong|co that khong|don that|don ma|so bi lua|tin duoc khong|giay phep)/],
  ["vay_von", /(vay (?:von|ngan hang|tien)|ho tro vay)/],
  ["luong_toi_thieu", /(luong toi thieu|luong co ban (?:dai loan|bao nhieu|hien nay|moi)|luong dai loan (?:bao nhieu|hien nay|nien))/],
  ["ho_so_giay_to", /(chua co (?:ho chieu|passport|cccd|can cuoc)|lam ho chieu|ho so (?:can|gom|gi|nhung)|giay to (?:gi|can|nao)|can chuan bi (?:gi|nhung)|can giay to)/],
  ["quy_trinh_thoi_gian", /(quy trinh|thu tuc|bao lau (?:thi )?(?:bay|di duoc|xuat canh)|mat bao lau|may thang (?:thi )?bay)/],
  ["chi_phi", /(het bao nhieu tien|chi phi (?:di|bao nhieu|the nao|khoang)|phi di (?:dai loan )?(?:bao nhieu|het)|tong phi|nop bao nhieu|di dai loan (?:mat|het) bao nhieu)/],
  ["hoc_tieng", /(hoc tieng|biet tieng|tieng trung|tieng hoa|ngoai ngu)/],
  ["suc_khoe", /(can thi|bi can|mat can|viem gan|benh (?:gi|nen|tim|phoi)|kham suc khoe|mang thai|co bau|cao huyet ap|tieu duong)/],
  ["thong_tin_cong_ty", /(cong ty (?:minh |ban |ta |em )?(?:o dau|ten gi|nao)|dia chi cong ty|van phong (?:o|dau))/],
  ["hinh_xam_tien_an", /(tien an|co an|di tu|xoa an)/]
];

const HEALTH = /((?<!kham )suc khoe|can thi|bi can|mat can|thi luc|deo kinh|mu mau|viem gan|benh (?:gi|nen|tim|phoi)|di tat)/;
const FIELD_RULES = [
  [/(an o|cho o|ky tuc|bao an|tien an)/, o => o.housing_text && `Ăn ở: ${o.housing_text}`, "chế độ ăn ở"],
  [/(phi|chi phi|bao nhieu tien)/, o => o.fee_text && `Chi phí ghi trong đơn: ${o.fee_text}`, "chi phí"],
  [/(tang ca|lam them)/, o => o.overtime_text && `Tăng ca: ${o.overtime_text}`, "tăng ca"],
  [/(luong|thu nhap)/, o => o.base_salary_ntd && `Lương cơ bản ${payText(o, "/tháng")}${o.total_income_min_ntd ? `, tổng thu nhập ghi trong đơn ${nt(o.total_income_min_ntd)} – ${nt(o.total_income_max_ntd)}` : ""}`, "lương cơ bản"],
  [/(may nguoi|bao nhieu nguoi|so luong|bao nhieu suat|nhan may)/, o => o.total_slots && `Số lượng tuyển: ${o.total_slots} người${o.gender ? ` (${o.gender.toLowerCase()})` : ""}`, "số lượng"],
  [/(tuoi)/, o => (o.age_min || o.age_max) && `Độ tuổi: ${o.age_min || "?"}–${o.age_max || "?"}`, "độ tuổi"],
  [/(han nop|han cuoi|khi nao het han|con nhan khong|con tuyen khong|con han|toi khi nao)/, o => (o.status === "closed" ? (o.closed_as === "Hết hạn" ? "Đơn này đã hết hạn" : "Đơn này đã ngừng tuyển") : `Đơn đang tuyển, ${o.deadline ? `hạn nộp hồ sơ ${dmy(o.deadline)}` : "tin chưa ghi hạn nộp hồ sơ"}`), "hạn nộp hồ sơ"],
  [/(phong van|thi tuyen|hinh thuc)/, o => (o.interview_type || o.interview_date) && `Hình thức tuyển: ${[o.interview_type, o.interview_date && dmy(o.interview_date)].filter(Boolean).join(", ")}`, "hình thức tuyển"],
  [/(xam)/, o => (o.accepts_tattoo === null ? null : o.accepts_tattoo ? "Đơn có nhận hình xăm" : "Đơn không nhận hình xăm"), "việc nhận hình xăm"],
  // Ô Sức khỏe chỉ có ở web hai tab. Đơn không có ô này thì câu hỏi đi tiếp tới phần kiến thức đã duyệt như trước.
  [HEALTH, o => `Yêu cầu sức khỏe ghi trong đơn: ${o.health_text}. Điều nào đơn chưa ghi thì hỏi lại cán bộ`, "yêu cầu sức khỏe", o => !!o.health_text],
  [/(o dau|cho nao|dia diem|khu vuc nao)/, o => (o.location_detail || o.county || o.region) && `Nơi làm việc: ${o.location_detail || o.county || o.region}`, "nơi làm việc"],
  [/(lam gi|cong viec|viec gi)/, o => several("Công việc", o.summary), "nội dung công việc"],
  [/(cong ty nao|nha may nao|don vi nao|xuong nao|chu nao|ai tuyen|(?:cong ty|nha may) (?:ten )?gi)/, (o, r) => [o.company_name && `Nhà máy / chủ sử dụng: ${o.company_name}`, `Đơn vị tuyển: ${r.don_vi_tuyen}`].filter(Boolean).join(". "), "nhà máy"],
  [/(hop dong|may nien)/, o => o.contract_text && `Hợp đồng: ${o.contract_text}`, "thời hạn hợp đồng"]
];

const HANDOFF = {
  khan_cap: "Anh/chị hãy ưu tiên an toàn của mình trước.",
  khieu_nai: "Việc này cần người có trách nhiệm xử lý, tôi không trả lời thay được. Anh/chị bấm nút liên hệ bên dưới, chuẩn bị sẵn họ tên, tên đơn, ngày nộp tiền và ảnh phiếu thu nếu có.",
  yeu_cau_gap_nguoi: "Anh/chị bấm nút liên hệ bên dưới để nói chuyện trực tiếp với cán bộ.",
  can_thong_tin: "Phần này tôi chưa có nội dung chính thức nên không trả lời thay. Anh/chị bấm nút liên hệ để hỏi cán bộ."
};

function resolveOrder(s, ctx, tools) {
  const m = s.match(CODE);
  if (m) {
    const code = m[1] ? `MS ${m[1].toUpperCase()}` : m[2] ? `TW-${m[2].padStart(5, "0")}` : m[3];
    return { order: tools.findPublic(code), code, explicit: true };
  }
  const ids = ctx.lastOrderIds;
  const ord = s.match(/\bdon\s*(?:hang\s*)?(?:so|thu)?\s*(1|2|3|4|5|6|dau tien|dau|nhat|hai|ba|cuoi)\b/);
  if (ord && ids.length) {
    const idx = { "dau tien": 0, dau: 0, nhat: 0, hai: 1, ba: 2, cuoi: ids.length - 1 }[ord[1]] ?? Number(ord[1]) - 1;
    if (ids[idx]) return { order: tools.findPublic(String(ids[idx])), explicit: true };
  }
  if (/\bdon (?:nay|do|kia|ay|vua roi)\b/.test(s)) { const id = ctx.focusId || (ids.length === 1 ? ids[0] : null); if (id) return { order: tools.findPublic(String(id)), explicit: true }; if (ids.length > 1) return { ambiguous: true, explicit: true }; }
  if (ctx.focusId) return { order: tools.findPublic(String(ctx.focusId)), explicit: false };
  return { order: null, explicit: false };
}

function nextQuestion(profile, face) {
  const who = face === "ctv" ? "Ứng viên" : "Anh/chị";
  if (!profile.gender && !profile.couple) return `${who} là nam hay nữ?`;
  if (!profile.age) return `${who} bao nhiêu tuổi?`;
  if (!profile.height) return `${who} cao bao nhiêu?`;
  if (!profile.region && !profile.anyRegion) return `${who} muốn làm ở khu vực nào của Đài Loan?`;
  return "";
}

const missingInfo = (o, what) => `Tin đơn ${o.code} chưa ghi ${what}. Anh/chị bấm nút liên hệ để hỏi cán bộ trước khi quyết định.`;

function answer(message, ctx, tools) {
  const { face } = ctx;
  const s = fold(message);
  const call = (n, a = {}) => tools.call(n, a, ctx);
  const staff = face === "can_bo" || face === "quan_tri";
  const crit = (ctx.read || extractCriteria)(message, { now: ctx.now, rate: ctx.rate });

  // ---------- Cán bộ và quản trị ----------
  if (staff) {
    if (splitOrders(message).length && message.length >= 60) return staffDraft(call("doc_tin_tuyen_dung", { noi_dung: message }));
    if (face === "quan_tri" && /(tinh hinh|tong quan|hom nay|bao cao|can xu ly gi|viec gi can|co gi (?:bat thuong|moi)|suc khoe he thong|nhom nao .{0,12}(?:im|khong co don|it don|ngung))/.test(s)) return overview(call("tong_quan"));
    const code = s.match(CODE);
    if (code && /(thieu|kiem tra|canh bao|co gi sai|van de|co on khong|sao chua dang|vi sao|trang thai|hoi (?:lai )?nguoi dang)/.test(s)) {
      const id = code[1] ? `MS ${code[1].toUpperCase()}` : code[2] ? `TW-${code[2].padStart(5, "0")}` : code[3];
      return tools.findStaff(id) ? orderCheck(call("kiem_tra_don", { ma_don: id })) : `Không có đơn ${id} trong hệ thống.`;
    }
    if (face === "quan_tri" && /(dang nhieu nhat|nang suat|ai dang|moi nguoi dang|can bo nao dang|dang duoc bao nhieu)/.test(s)) return productivity(call("nang_suat", { so_ngay: /thang/.test(s) ? 30 : 7 }));
    if (/(quet)/.test(s) && /(ket qua|bao nhieu|gan nhat|lan (?:cuoi|truoc)|nhom nao|the nao)/.test(s)) return scanText(call("ket_qua_quet"));
    const kind = /(nghi trung|bi trung|trung lap|don trung)/.test(s) ? "nghi_trung" : /(thieu (?:thong tin|luong|gi|phi)|chua du thong tin)/.test(s) ? "thieu_thong_tin" : /(het han|sap han|qua han)/.test(s) ? "sap_het_han" : /(luong thap|duoi (?:muc )?toi thieu)/.test(s) ? "luong_thap" : /(cho duyet|can duyet|chua duyet)/.test(s) ? "cho_duyet" : null;
    if (kind) return workList(call("don_can_xu_ly", { loai: kind }), kind);
    if (face === "can_bo" && /(tinh hinh|tong quan|bao cao|toan he thong|tai khoan nao|nhan vien nao)/.test(s)) return "Báo cáo toàn hệ thống dành cho Quản lý và Super Admin. Tôi có thể liệt kê giúp anh/chị đơn chờ duyệt, đơn thiếu thông tin, đơn nghi trùng hoặc kết quả quét gần nhất.";
    const act = ACTIONS.find(([re]) => re.test(s));
    if (act) return `Tôi chỉ đọc và kiểm tra, không tự ${act[1]}. Anh/chị mở mục ${act[2]} trong trang quản trị để tự bấm, thao tác sẽ được ghi vào nhật ký.${code ? ` Nhắn "kiểm tra đơn ${code[0].toUpperCase()}" nếu muốn tôi rà trước.` : ""}`;
    if (/(hom nay|can lam gi|viec can lam)/.test(s)) return workList(call("don_can_xu_ly", { loai: "cho_duyet" }), "cho_duyet");
  }

  const ref = resolveOrder(s, ctx, tools);
  if (ref.code && !ref.order && staff && tools.findStaff(ref.code)) return orderCheck(call("kiem_tra_don", { ma_don: ref.code }));
  if (ref.code && !ref.order) return `Tôi không thấy đơn ${ref.code} đang hiển thị trên web. Có thể đơn đã đóng hoặc mã chưa đúng. Anh/chị kiểm tra lại mã, hoặc cho tôi biết tuổi và khu vực để tìm đơn khác.`;

  // ---------- Soạn bài đăng ----------
  if (face !== "lao_dong" && /(viet|soan|lam|tao|lay|xin|cho (?:em|toi|minh)|gui)\b.{0,25}\b(bai|tin|content|noi dung dang|caption)/.test(s)) {
    if (ref.ambiguous || !ref.order) return staff ? "Anh/chị muốn soạn bài cho đơn nào? Gửi mã đơn giúp tôi, ví dụ: soạn tin Zalo đơn MS 0053." : "Anh/chị muốn soạn bài cho đơn nào? Mở đơn đó trên web rồi bấm Hỏi về đơn này, hoặc tìm đơn trước rồi nhắn \"soạn tin đơn số 1\".";
    const r = call("soan_tin_dang", { ma_don: ref.order.code, kenh: /(facebook|fb|fanpage)/.test(s) ? "facebook" : "zalo" });
    return `Bài đăng cho đơn ${ref.order.code} ở khung bên dưới, chỉ dùng thông tin có trong đơn.${r.con_thieu.length ? ` Đơn chưa ghi ${list(r.con_thieu)}, nên hỏi cán bộ trước khi khách hỏi tới.` : ""}${r.canh_bao_luong ? ` Lưu ý: ${r.canh_bao_luong}` : ""}`;
  }

  if (/(nhat ban|\b(?:o|di|don|sang) nhat\b(?! \w*dinh)|han quoc|chau au|hy lap|ba lan|hungary|\bduc\b|\buc\b)/.test(s) && !/dai loan/.test(s) && /(di|don|xuat khau|lam viec)/.test(s)) {
    ctx.topic = "nuoc_khac"; call("chuyen_can_bo", { ly_do: "can_thong_tin" });
    if (ctx.tab) return `Đơn đi nước khác nằm ở tab ${ctx.tab}, ngay đầu trang web này. Anh/chị bấm tab đó để xem đơn, hoặc bấm nút liên hệ để hỏi cán bộ.`;
    return "Tôi chỉ có dữ liệu đơn Đài Loan. Với nước khác, anh/chị bấm nút liên hệ để hỏi cán bộ.";
  }
  if (/(gap can bo|gap nguoi|noi chuyen voi|cho (?:em|toi|xin).{0,12}(?:so|sdt|zalo)|lien he|goi (?:cho|lai)|tu van vien)/.test(s)) { call("chuyen_can_bo", { ly_do: "yeu_cau_gap_nguoi", ...(ref.order ? { ma_don: ref.order.code } : {}) }); return HANDOFF.yeu_cau_gap_nguoi; }

  // ---------- Câu trả lời mẫu cho cộng tác viên ----------
  if (face === "ctv" && /(khach|ung vien|nguoi ta|phu huynh|ho)\b.{0,40}(che|so|lo|hoi|bao|noi|than|ngai)/.test(s) && /(tra loi|noi sao|noi the nao|noi gi|dap)/.test(s)) {
    const hit = SCRIPTS.find(([re]) => re.test(s));
    if (hit) { ctx.draft = { kind: "script", channel: "zalo", text: hit[1] }; return "Anh/chị có thể gửi câu trả lời ở khung bên dưới. Câu này không hứa hẹn và không nêu con số chưa duyệt."; }
  }

  // ---------- Hỏi mức lương có hợp lệ không ----------
  const asked = s.match(/luong[^\d]{0,20}(\d{2})[.,\s]?(\d{3})\b/);
  if (asked && /(dung luat|hop phap|dung quy dinh|co thap|thap qua|duoi muc|du (?:muc )?toi thieu)/.test(s)) {
    const t = call("tra_kien_thuc", { chu_de: "luong_toi_thieu" });
    const w = wageWarning({ base_salary_ntd: Number(asked[1] + asked[2]), industry: crit.set.industry }, ctx.now);
    return `${w || `Mức ${nt(Number(asked[1] + asked[2]))} không thấp hơn lương tối thiểu.`} ${t.noi_dung}`;
  }

  if (/(di cung|di chung)\b/.test(s) && !crit.set.couple && !ctx.profile.couple) {
    ctx.topic = "di_cung"; call("chuyen_can_bo", { ly_do: "can_thong_tin", ...(ref.order ? { ma_don: ref.order.code } : {}) });
    return "Đi cùng nhau thì mỗi người vẫn phải đủ điều kiện riêng và đơn phải còn đủ suất. Nếu là vợ chồng, anh/chị nhắn \"vợ chồng tôi\" kèm tuổi hai người để tôi lọc đơn nhận cặp. Nếu là bạn bè hoặc người thân, bấm nút liên hệ để cán bộ xếp chung đơn.";
  }

  // ---------- Hỏi về một đơn ----------
  if (/(so sanh|khac nhau|don nao (?:tot|hon|ngon|nen))/.test(s) && ctx.lastOrderIds.length >= 2) return compare(ctx, tools);
  const eligible = /(di duoc (?:khong|ko|don)|du dieu kien|co (?:hop|phu hop|duoc nhan|nhan (?:em|toi|chau|minh)) |nhan (?:em|toi|minh) khong|hop (?:voi )?(?:em|toi|minh) khong|co di duoc|\bdi .{0,25}duoc khong)/.test(s + " ");
  if (ref.ambiguous) return "Anh/chị muốn hỏi đơn nào trong danh sách vừa rồi? Nhắn giúp tôi \"đơn số 1\", \"đơn số 2\".";
  if (ref.order && (ref.explicit || eligible)) {
    const o = ref.order; ctx.focusId = o.id; ctx.orders = [o];
    if (eligible) { ctx.profile = mergeProfile(ctx.profile, crit); return eligibility(call("kiem_tra_phu_hop", { ma_don: o.code, ho_so: ctx.profile }), o, ctx); }
  }
  const topic = TOPIC_RULES.find(([, re]) => re.test(s));
  if (ref.order && !(topic && !ref.explicit && !(topic[0] === "suc_khoe" && ref.order.health_text && HEALTH.test(s)))) {
    const rules = FIELD_RULES.filter(([re, , , when]) => re.test(s) && (!when || when(ref.order))).slice(0, 3);
    const newSearch = !ref.explicit && (Object.keys(crit.set).length > 0 || crit.clear.length > 0);
    if (rules.length && !newSearch && (ref.explicit || s.length < 60)) {
      const o = ref.order; ctx.focusId = o.id; ctx.orders = [o]; ctx.calls.push("xem_don");
      const got = [], miss = [];
      for (const [, get, name] of rules) { const v = get(o, { don_vi_tuyen: tools.supplier(o) }); if (v) got.push(v); else miss.push(name); }
      ctx.missing = miss;
      const warn = /(luong|thu nhap)/.test(s) ? wageWarning(o, ctx.now) : "";
      return [got.length ? `Đơn ${o.code}:` : "", got.length ? got.map(v => (v.endsWith("\n") ? v : `${v.replace(/\.$/, "")}.`)).join(" ") : "", miss.length ? missingInfo(o, list(miss)) : "", warn ? `Lưu ý: ${warn} Anh/chị nên hỏi lại cán bộ.` : ""].filter(Boolean).join(" ").replace(/ *\n */g, "\n").trim();
    }
    if (ref.explicit) {
      const o = ref.order; ctx.focusId = o.id; ctx.orders = [o]; ctx.calls.push("xem_don");
      const warn = wageWarning(o, ctx.now);
      return `Đơn ${o.code}: ${o.title}. ${o.status === "closed" ? "Đơn đã ngừng tuyển." : `Đơn đang tuyển, ${salaryLine(o)}${o.deadline ? `, hạn nộp ${dmy(o.deadline)}` : ""}.`}${warn ? ` Lưu ý: ${warn}` : ""} Anh/chị muốn hỏi thêm về ăn ở, chi phí hay kiểm tra mình có đủ điều kiện không?`;
    }
  }

  // ---------- Kiến thức đã duyệt ----------
  if (topic) {
    const r = call("tra_kien_thuc", { chu_de: topic[0] });
    if (r.noi_dung) return r.noi_dung;
    call("chuyen_can_bo", { ly_do: "can_thong_tin", ...(ref.order ? { ma_don: ref.order.code } : {}) });
    return `Về ${r.chu_de[0].toLowerCase()}${r.chu_de.slice(1)}, tôi chưa có nội dung chính thức của công ty nên không trả lời phỏng đoán. Anh/chị bấm nút liên hệ để cán bộ trả lời chính xác; nếu là khoản tiền, hãy xin bảng kê bằng văn bản.`;
  }

  if (!staff && /(gan het han|sap het han|sap dong|han gan)/.test(s)) {
    const soon = tools.withDeadline().slice(0, 3); ctx.calls.push("tim_don");
    if (!soon.length) return "Hiện chưa có đơn nào ghi hạn nộp hồ sơ. Anh/chị cho biết tuổi và khu vực để tôi tìm đơn phù hợp.";
    ctx.orders = soon;
    return ["Các đơn hết hạn sớm nhất:", ...soon.map((o, i) => `${i + 1}. ${o.code} (${o.county || o.region}): hạn ${dmy(o.deadline)}, ${salaryLine(o)}.`)].join("\n");
  }

  // Hỏi "gấp" xét trên chữ có dấu, vì bỏ dấu thì trùng với "gặp cán bộ".
  if (!staff && /gấp/i.test(message.normalize("NFC")) && !Object.keys(crit.set).length) {
    const hot = tools.urgent().slice(0, 3); ctx.calls.push("tim_don");
    if (!hot.length) return "Hiện chưa có đơn nào ghi tuyển gấp. Anh/chị cho biết tuổi và khu vực để tôi tìm đơn phù hợp.";
    ctx.orders = hot;
    return ["Các đơn đang tuyển gấp:", ...hot.map((o, i) => `${i + 1}. ${o.code} (${o.county || o.region || "Đài Loan"}): ${salaryLine(o)}${o.deadline ? `, hạn ${dmy(o.deadline)}` : ""}.`)].join("\n");
  }

  // ---------- Tìm đơn ----------
  if (Object.keys(crit.set).length || crit.clear.length || crit.reset || /(tim don|loc don|co don|don nao|con don|don hang|viec lam|don moi|muon di|di dai loan|di lam)/.test(s)) {
    ctx.profile = mergeProfile(ctx.profile, crit);
    if (crit.reset && !Object.keys(ctx.profile).length) return "Tôi đã xóa các điều kiện cũ. Anh/chị cho biết giới tính, tuổi và khu vực muốn đi nhé.";
    return searchText(ctx, tools);
  }

  if (/^(xin )?(chao|hello|hi|alo)\b/.test(s) || s.length < 6) return GREET[face];
  if (/\b(cam on|thank|ok|oke|vang|da)\b/.test(s) && s.length < 30) return "Dạ, anh/chị cần tìm thêm đơn nào cứ nhắn tôi.";
  if (staff) return `Tôi chưa làm được yêu cầu này. ${GREET[face]}`;
  ctx.misses++; ctx.unknown = true;
  if (ctx.misses >= 2) { ctx.misses = 0; call("chuyen_can_bo", { ly_do: "can_thong_tin" }); return "Tôi chưa hiểu đúng ý anh/chị. " + HANDOFF.yeu_cau_gap_nguoi; }
  return `Tôi chưa rõ ý anh/chị. ${GREET[face]}`;
}

/** Việc phải do người có quyền tự bấm. */
const ACTIONS = [
  [/\b(khoa|mo khoa|xoa|doi vai tro|reset|dat lai mat khau)\b.{0,30}\b(tai khoan|can bo|nhan vien|mat khau)\b/, "thay đổi tài khoản", "Tài khoản"],
  [/\b(xoa|luu tru|go|dong)\b.{0,20}\b(don|ms|tw)\b/, "xóa hay đóng đơn", "Đơn hàng"],
  [/\b(dang|duyet)\b.{0,20}\b(giup|luon|ho|ngay|het|don|ms|tw)\b/, "đăng hay duyệt đơn", "Đơn hàng"],
  [/\b(them|go|xoa|tam dung)\b.{0,15}\bnhom\b/, "thay đổi danh sách nhóm", "Lấy đơn"],
  [/\b(chay|bat dau|bam) quet\b|\bquet (?:ngay|luon|di)\b/, "chạy quét", "Lấy đơn"]
];

const GREET = {
  lao_dong: "Anh/chị nhắn tuổi, chiều cao và nơi muốn đi, ví dụ: \"nữ 32 tuổi cao 1m52 muốn đi Đài Nam\", tôi tìm đơn phù hợp ngay.",
  ctv: "Anh/chị mô tả ứng viên (tuổi, chiều cao, khu vực, có xăm không) để tôi tìm đơn, hoặc nhắn \"soạn tin Zalo đơn MS ...\" để lấy bài đăng.",
  can_bo: "Anh/chị dán tin tuyển dụng vào đây để tôi đọc, kiểm tra thiếu và trùng. Hoặc hỏi: \"đơn nào chờ duyệt\", \"đơn nào thiếu thông tin\", \"kết quả quét gần nhất\".",
  quan_tri: "Anh/chị hỏi \"tình hình hôm nay\", \"kết quả quét gần nhất\", \"đơn nào lương thấp\", hoặc dán tin tuyển dụng để tôi kiểm tra."
};

function searchText(ctx, tools) {
  const r = tools.call("tim_don", ctx.profile, ctx);
  const p = ctx.profile, crit = describe(p), q = nextQuestion(p, ctx.face);
  if (!r.so_don_phu_hop) {
    return `Hiện chưa có đơn nào phù hợp${crit.length ? ` với: ${list(crit)}` : ""}. ${crit.length ? "Anh/chị thử đổi khu vực hoặc ngành, hoặc bấm liên hệ để cán bộ báo khi có đơn mới." : "Anh/chị quay lại sau hoặc bấm liên hệ để cán bộ báo khi có đơn mới."}`;
  }
  const lines = r.don.slice(0, 3).map((d, i) => {
    const why = d.dat.length ? d.dat.slice(0, 3).join(", ") : "đang tuyển";
    const pay = d.luong_co_ban === "tin đơn chưa ghi" ? "lương chưa ghi" : `lương cơ bản ${d.luong_co_ban}${d.luu_y_luong ? ` (${d.luu_y_luong})` : ""}`;
    return `${i + 1}. ${d.ma_don} (${d.noi_lam}): ${why}; ${pay}.${d.chua_ghi.length ? ` Đơn chưa ghi ${list(d.chua_ghi)}.` : ""}`;
  });
  const head = r.da_bo_dieu_kien.length
    ? `Chưa có đơn đủ mọi điều kiện. Nếu bỏ điều kiện ${list(r.da_bo_dieu_kien)} thì có ${r.so_don_phu_hop} đơn:`
    : crit.length ? `Có ${r.so_don_phu_hop} đơn phù hợp với: ${list(crit)}${p.sort === "base_desc" ? ", xếp lương cao trước" : ""}.` : `Hiện có ${r.so_don_phu_hop} đơn đang tuyển.`;
  return [head, ...lines, q].filter(Boolean).join("\n");
}

function eligibility(r, o, ctx) {
  const who = ctx.face === "ctv" ? "Ứng viên" : "Anh/chị";
  if (o.status === "closed") return `Đơn ${o.code} đã ngừng tuyển. Tôi tìm đơn khác tương tự nhé?`;
  if (r.khong_dat.length) return `${who} chưa đủ điều kiện đơn ${o.code}: ${list(r.khong_dat)}. Nhắn "tìm đơn khác" để tôi lọc đơn hợp hơn.`;
  const ok = r.dat.length ? `Đã khớp: ${list(r.dat)}. ` : "";
  if (r.can_hoi_nguoi_dung.length) return `${ok}Để kết luận cho đơn ${o.code}, cho tôi biết thêm ${list(r.can_hoi_nguoi_dung)}.`;
  return `${who} đạt các điều kiện ghi trong đơn ${o.code}. ${ok}${r.don_chua_ghi.length ? `Đơn chưa ghi ${list(r.don_chua_ghi)}, nên hỏi lại cán bộ. ` : ""}Kết quả cuối cùng do chủ sử dụng quyết định.`;
}

function compare(ctx, tools) {
  const os = ctx.lastOrderIds.slice(0, 3).map(id => tools.findPublic(String(id))).filter(Boolean);
  if (os.length < 2) return "Các đơn vừa rồi không còn đủ để so sánh. Anh/chị tìm lại giúp tôi nhé.";
  ctx.orders = os; ctx.calls.push("xem_don");
  const v = (x, f = y => y) => (x ? f(x) : "chưa ghi");
  const rows = os.map(o => `${o.code}: ${v(o.county || o.region)}, lương cơ bản ${payText(o) || "chưa ghi"}, tăng ca ${v(o.overtime_text)}, ăn ở ${v(o.housing_text)}, chi phí ${v(o.fee_text)}.`);
  const paid = os.filter(o => o.base_salary_ntd && !o.salary_assumed).sort((a, b) => b.base_salary_ntd - a.base_salary_ntd);
  const top = paid.length >= 2 && paid[0].base_salary_ntd > paid[1].base_salary_ntd ? `Lương cơ bản cao nhất là ${paid[0].code}. ` : "";
  return [...rows, `${top}Anh/chị nên so cả chi phí và tiền ăn ở bị trừ, không chỉ nhìn lương.`].join("\n");
}

function staffDraft(r) {
  if (!r.so_don) return r.ghi_chu;
  const parts = r.don.map((d, i) => [
    `${r.so_don > 1 ? `Đơn ${i + 1}: ` : ""}${d.ten}`,
    d.giong_don ? `Trùng hoặc gần giống: ${d.giong_don}` : "Không thấy đơn trùng",
    d.thieu.length ? `Thiếu: ${d.thieu.join(", ")}` : "Đủ các trường bắt buộc",
    ...d.canh_bao.map(c => `Cảnh báo: ${c}`),
    d.tin_hoi_nguoi_dang ? `Tin hỏi lại người đăng: "${d.tin_hoi_nguoi_dang}"` : ""
  ].filter(Boolean).join("\n"));
  return `Đọc được ${r.so_don} đơn. Chưa lưu gì, anh/chị kiểm tra rồi bấm "Lưu vào Chờ duyệt" trên thẻ.\n\n${parts.join("\n\n")}`;
}

function orderCheck(r) {
  return [`${r.ma_don} (${r.trang_thai}): ${r.ten}`, r.ly_do_cho.length ? `Lý do chờ: ${r.ly_do_cho.join("; ")}` : "", r.thieu.length ? `Thiếu: ${r.thieu.join(", ")}` : "Đủ các trường bắt buộc",
    r.giong_don ? `Giống đơn: ${r.giong_don}` : "", ...r.canh_bao.map(c => `Cảnh báo: ${c}`), r.tin_hoi_nguoi_dang ? `Tin hỏi lại người đăng: "${r.tin_hoi_nguoi_dang}"` : ""].filter(Boolean).join("\n");
}

function productivity(r) {
  return r.nguoi.length ? [`Số đơn đã đăng trong ${r.so_ngay} ngày qua:`, ...r.nguoi.map(n => `- ${n.ten}: ${n.so_don} đơn`)].join("\n") : `Trong ${r.so_ngay} ngày qua chưa có ai đăng đơn.`;
}

/** Câu trả lời mẫu, không chứa con số hay lời hứa. */
const SCRIPTS = [
  [/(lua|uy tin|that khong|tin duoc)/, "Anh/chị lo như vậy là đúng ạ. Mình cứ kiểm tra trước: tên công ty và số giấy phép tra trên trang Cục Quản lý lao động ngoài nước, hỏi số văn bản chấp thuận của đơn, đọc hợp đồng rồi mới nộp tiền. Nộp tiền thì nộp tại công ty và lấy phiếu thu có dấu. Em gửi thông tin để anh/chị tự đối chiếu nhé."],
  [/(phi|dat|tien)/, "Em hiểu ạ, phí là khoản lớn nên mình cần xem kỹ. Em xin cán bộ gửi bảng kê từng khoản bằng văn bản để anh/chị so sánh, gồm cả tiền ăn ở bị trừ hằng tháng. Anh/chị xem xong thấy hợp lý mới quyết định, chưa cần đặt tiền ngay."],
  [/(dau|do|bay|visa|bao gio)/, "Em không dám hứa trước ạ, vì kết quả do chủ sử dụng và cơ quan cấp visa quyết định. Em có thể kiểm tra trước anh/chị có đủ điều kiện ghi trong đơn không, và báo ngay khi có lịch phỏng vấn."],
  [/(luong|thu nhap)/, "Lương cơ bản là phần chắc chắn ghi trong hợp đồng, còn tổng thu nhập tùy số giờ tăng ca thực tế nên có tháng cao, tháng thấp. Anh/chị nên so lương cơ bản và khoản trừ ăn ở trước ạ."]
];

function workList(r, kind) {
  const label = { cho_duyet: "đơn chờ duyệt", thieu_thong_tin: "đơn thiếu thông tin", nghi_trung: "đơn nghi trùng", sap_het_han: "đơn đang đăng hết hạn trong 3 ngày tới", luong_thap: "đơn có lương dưới mức tối thiểu Đài Loan" }[kind];
  if (!r.tong) return `Không có ${label}.`;
  return [`Có ${r.tong} ${label}${r.tong > r.don.length ? `, đây là ${r.don.length} đơn đầu` : ""}:`, ...r.don.map(d => `- ${d.ma_don}: ${d.ten}${d.thieu.length ? ` | thiếu ${d.thieu.join(", ")}` : ""}${d.giong_don ? ` | giống ${d.giong_don}` : ""}${d.han_nop && kind === "sap_het_han" ? ` | hạn ${d.han_nop}` : ""}${d.canh_bao_luong && kind === "luong_thap" ? ` | ${d.canh_bao_luong}` : ""}`)].join("\n");
}

function scanText(r) {
  if (r.chua_co) return r.ghi_chu;
  const t = r.tong;
  return [`Lần quét gần nhất${r.nguoi_quet ? ` do ${r.nguoi_quet} chạy` : ""}: quét được ${t.don_quet_duoc} đơn, đã đăng ${t.da_dang}, trùng ${t.trung}, chờ duyệt ${t.cho_duyet}, hết hạn ${t.het_han}, lỗi ${t.don_loi}.`,
    ...r.nhom.map(g => `- ${g.nhom}: ${g.don_quet_duoc} đơn, đăng ${g.da_dang}, trùng ${g.trung}, chờ duyệt ${g.cho_duyet}${g.trang_thai === "error" || g.trang_thai === "partial" ? ` | LỖI: ${g.loi || "không rõ"}` : ""}`)].join("\n");
}

function overview(r) {
  const n = r.viec_can_xu_ly.length;
  return [n ? `Có ${n} việc cần xử lý.` : "Không có việc gì cần xử lý gấp.", ...r.viec_can_xu_ly.slice(0, 5).map((v, i) => `${i + 1}. [${v.muc}] ${v.viec}.`),
    `Đơn: ${r.don_dang_tuyen} đang tuyển, ${r.cho_duyet} chờ duyệt, ${r.da_dong} đã đóng, ${r.luu_tru} lưu trữ.`].join("\n");
}

module.exports = { answer, HANDOFF, GREET };
