/**
 * Bộ công cụ của agent. Tất cả đều CHỈ ĐỌC: agent không thể đăng, sửa, xóa hay gửi tin.
 * Mỗi công cụ khai báo nhóm được dùng (faces) và quyền (perm); quyền được kiểm tra lại ngay lúc chạy.
 */
const { hotlines } = require("../settings");
const { AppError } = require("../errors");
const { can } = require("../permissions");
const { REGIONS, INDUSTRIES } = require("../constants");
const { splitOrders, normalizeVi } = require("../parser");
const { TOPICS, getTopic, approvedTopics, wageWarning, payText, nt, dmy, vnDate } = require("./knowledge");
const { standardOf } = require("../order-standard");
const { cleanProfile, describe } = require("./nlu");
const { explainMatch, searchWithRelax } = require("./match");

const PUBLIC = ["lao_dong", "ctv"], STAFF = ["can_bo", "quan_tri"], ALL = [...PUBLIC, ...STAFF];

const PROFILE_SCHEMA = {
  gender: { type: "string", enum: ["Nam", "Nữ"], description: "Giới tính người đi. Cặp vợ chồng thì dùng couple" },
  age: { type: "integer", description: "Tuổi, ví dụ 28" }, height: { type: "integer", description: "Chiều cao cm, ví dụ 165" }, weight: { type: "integer", description: "Cân nặng kg" },
  region: { type: "string", enum: Object.keys(REGIONS) }, county: { type: "string", enum: Object.values(REGIONS).flat() }, industry: { type: "string", enum: INDUSTRIES },
  tattoo: { type: "boolean", description: "true nếu người đi có hình xăm" }, returnee: { type: "boolean", description: "true nếu đã từng đi Đài Loan về" }, couple: { type: "boolean" },
  short: { type: "boolean", description: "Cần đơn nhận người thấp bé" }, noExp: { type: "boolean", description: "true nếu chưa có kinh nghiệm" }, lowFee: { type: "boolean" }, freeHousing: { type: "boolean", description: "Cần đơn bao ăn ở" }, fastFlight: { type: "boolean" },
  minBaseSalary: { type: "integer", description: "Lương cơ bản tối thiểu, Đài tệ/tháng, ví dụ 30000" }, minTotalIncome: { type: "integer", description: "Tổng thu nhập tối thiểu, Đài tệ/tháng" }
};

const show = v => (v === null || v === undefined || v === "" ? "tin đơn chưa ghi" : v);
function brief(o, now) {
  const s = standardOf("dai_loan", o);
  return {
    ma_don: o.code, ten: s.ten, noi_lam: show(s.noi_lam), nganh: show(s.nganh_nghe), luong_co_ban: payText(o) || "tin đơn chưa ghi",
    tong_thu_nhap: o.total_income_min_ntd ? `${nt(o.total_income_min_ntd)} – ${nt(o.total_income_max_ntd)}` : "tin đơn chưa ghi", gioi_tinh: show(s.gioi_tinh), so_luong: show(s.so_luong),
    tuoi: s.tuoi.tu || s.tuoi.den ? `${s.tuoi.tu || "?"}–${s.tuoi.den || "?"}` : "tin đơn chưa ghi", han_nop: s.han.nop ? dmy(s.han.nop) : "tin đơn chưa ghi", canh_bao_luong: wageWarning(o, now) || undefined
  };
}

/** Bài đăng cho CTV: chỉ dùng trường có thật trong đơn. */
function composePost(o, channel, now) {
  const L = [], s = standardOf("dai_loan", o);
  const add = (label, v) => { if (v) L.push(`${label}: ${v}`); };
  const place = [o.county, o.region].filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).join(", ");
  L.push(`${channel === "facebook" ? "TUYỂN LAO ĐỘNG ĐI ĐÀI LOAN" : "ĐƠN ĐÀI LOAN"} – ${o.code}`); L.push(s.ten);
  add("Nơi làm việc", place); add("Ngành", s.nganh_nghe);
  add("Số lượng", s.so_luong ? `${s.so_luong}${s.gioi_tinh ? ` ${s.gioi_tinh.toLowerCase()}` : ""}` : s.gioi_tinh);
  add("Tuổi", s.tuoi.tu && s.tuoi.den ? `${s.tuoi.tu}–${s.tuoi.den}` : s.tuoi.den ? `đến ${s.tuoi.den}` : s.tuoi.tu ? `từ ${s.tuoi.tu}` : "");
  add("Lương cơ bản", !s.luong.tu ? "" : s.luong.tam_ghi ? `${nt(s.luong.tu)}/tháng (tạm ghi, hỏi lại cán bộ)` : `${nt(s.luong.tu)}/tháng (chưa gồm tăng ca)`);
  add("Tổng thu nhập ghi trong đơn", o.total_income_min_ntd ? `${nt(o.total_income_min_ntd)} – ${nt(o.total_income_max_ntd)}, tùy tăng ca thực tế` : "");
  add("Tăng ca", s.tang_ca); add("Ăn ở", s.an_o); add("Chi phí", s.phi);
  add("Điều kiện", [o.accepts_tattoo === true && "nhận hình xăm", o.accepts_returnee === true && "nhận người đi về", o.couple_friendly === true && "nhận cặp vợ chồng", o.experience_required === false && "không cần kinh nghiệm"].filter(Boolean).join(", ")); add("Sức khỏe", s.suc_khoe);
  add("Hình thức tuyển", o.interview_type); add("Hạn nộp hồ sơ", s.han.nop ? dmy(s.han.nop) : ""); add("Số phiếu chấp thuận", s.so_phieu);
  L.push("Liên hệ: [điền tên và số điện thoại của bạn]");
  if (channel === "facebook") L.push("#xuatkhaulaodong #dailoan");
  const missing = [!s.phi && "chi phí", !s.so_phieu && "số phiếu chấp thuận", (!s.luong.tu || s.luong.tam_ghi) && "lương cơ bản", !s.han.nop && "hạn nộp hồ sơ"].filter(Boolean);
  return { text: L.join("\n"), missing, wage: wageWarning(o, now) };
}

/** Đơn do ai tuyển. Chưa ai xác nhận hoặc là đơn của đơn vị khác thì nói rõ, không để khách hiểu mọi đơn đều của công ty. */
function supplierText(o, c) {
  const own = c.company_short || c.company_name;
  if (o.supplier === "company" && own) return `${own} trực tiếp tuyển`;
  return o.supplier === "other" ? "đơn vị khác tuyển, hỏi cán bộ tên đơn vị và số giấy phép trước khi nộp hồ sơ" : "đang cập nhật, hỏi cán bộ tên đơn vị và số giấy phép trước khi nộp hồ sơ";
}

function askSender(missing, order) {
  if (!missing.length) return "";
  return `Chào anh/chị, đơn ${order.code || order.company_name || order.title} bên em cần thêm: ${missing.map(m => m.toLowerCase()).join(", ")}. Anh/chị bổ sung giúp em để đăng cho đúng ạ. Em cảm ơn!`;
}

function buildTools({ orders, db, settings, users, now }) {
  /** Tên nhóm Zalo chỉ nói với người được xem nguồn của nhóm đó. */
  const seesGroup = id => orders.lock.seesGroup(db.get("SELECT officer_id FROM zalo_groups WHERE id=?", id));
  const findPublic = code => {
    const c = String(code || "").trim().toUpperCase().replace(/^MS[\s\-:.]*/, "MS ");
    return orders.queryPublic({}).find(o => o.code === c || String(o.id) === c.replace(/^#/, "")) || null;
  };
  const findStaff = code => {
    const c = String(code || "").trim().toUpperCase().replace(/^MS[\s\-:.]*/, "MS ").replace(/^#/, "");
    return db.get("SELECT * FROM orders WHERE code=? OR CAST(id AS TEXT)=? ORDER BY CASE status WHEN 'published' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END, id DESC LIMIT 1", c, c) || null;
  };
  const need = code => { const o = findPublic(code); if (!o) throw new AppError(404, "Không có đơn mã này đang hiển thị trên web."); return o; };

  const tools = {
    tim_don: {
      faces: ALL, title: "Tìm đơn đang tuyển theo hồ sơ người lao động. Dùng khi có ít nhất một điều kiện. Không dùng để tra một mã đơn cụ thể (dùng xem_don).",
      schema: { type: "object", properties: { ...PROFILE_SCHEMA, sort: { type: "string", enum: ["base_desc", "total_desc", "ot_desc"], description: "Xếp theo lương cơ bản, tổng thu nhập hoặc tăng ca từ cao xuống. Bỏ trống thì ưu tiên đơn gấp" } }, additionalProperties: false },
      run(args, ctx) {
        const profile = cleanProfile(args);
        const { results, dropped } = searchWithRelax(f => orders.queryPublic(f), profile); ctx.found = { n: results.length, relaxed: dropped.length > 0 };
        ctx.profile = { ...(ctx.profile.anyRegion ? { anyRegion: true } : {}), ...profile }; ctx.orders = results.slice(0, 6).map(r => r.order);
        return { so_don_phu_hop: results.length, da_bo_dieu_kien: dropped, don: results.slice(0, 5).map(r => ({ ...brief(r.order, now()), dat: r.match.ok, chua_ghi: r.match.unknown, luu_y_luong: wageWarning(r.order, now(), { short: true }) || undefined })) };
      }
    },
    xem_don: {
      faces: ALL, title: "Xem đầy đủ một đơn theo mã. Dùng khi người dùng hỏi chi tiết ăn ở, chi phí, tăng ca, hạn nộp của một đơn.",
      schema: { type: "object", properties: { ma_don: { type: "string", description: "Ví dụ MS 0053 hoặc TW-00012" } }, required: ["ma_don"], additionalProperties: false },
      run({ ma_don }, ctx) {
        const o = need(ma_don); ctx.orders = [o]; ctx.focusId = o.id;
        return { ...brief(o, now()), dia_diem: show(o.location_detail), tang_ca: show(o.overtime_text), an_o: show(o.housing_text), chi_phi: show(o.fee_text), hop_dong: show(o.contract_text), hinh_thuc_tuyen: show(o.interview_type), yeu_cau: show(o.requirements), suc_khoe: o.health_text || undefined, cong_viec: show(o.summary), so_phieu_chap_thuan: show(o.approval_no), nha_may: show(o.company_name), don_vi_tuyen: supplierText(o, settings.all()), trang_thai: o.status === "closed" ? "đã ngừng tuyển" : "đang tuyển" };
      }
    },
    kiem_tra_phu_hop: {
      faces: ALL, title: "So hồ sơ một người với điều kiện của một đơn. Dùng khi hỏi 'em có đi được đơn này không'.",
      schema: { type: "object", properties: { ma_don: { type: "string" }, ho_so: { type: "object", properties: PROFILE_SCHEMA, additionalProperties: false } }, required: ["ma_don", "ho_so"], additionalProperties: false },
      run({ ma_don, ho_so }, ctx) {
        const o = need(ma_don); const p = cleanProfile(ho_so); const m = explainMatch(p, o);
        ctx.orders = [o]; ctx.focusId = o.id; ctx.profile = { ...ctx.profile, ...p };
        return { ma_don: o.code, ket_luan: m.no.length ? "không đủ điều kiện" : m.ask.length ? "cần hỏi thêm" : "đạt các điều kiện ghi trong đơn", dat: m.ok, khong_dat: m.no, don_chua_ghi: m.unknown, can_hoi_nguoi_dung: m.ask };
      }
    },
    tra_kien_thuc: {
      faces: ALL, title: "Tra nội dung đã được duyệt theo chủ đề. Nếu trả về chua_duyet thì KHÔNG tự trả lời, hãy chuyển cán bộ.",
      schema: { type: "object", properties: { chu_de: { type: "string", enum: Object.keys(TOPICS) } }, required: ["chu_de"], additionalProperties: false },
      run({ chu_de }, ctx) { ctx.topic = chu_de; const t = getTopic(chu_de, now(), approvedTopics(settings.all())); if (!t) throw new AppError(400, "Không có chủ đề này."); if (t.source) ctx.sources.push({ title: t.title, url: t.source }); return t.usable ? { chu_de: t.title, noi_dung: t.text } : { chu_de: t.title, chua_duyet: true }; }
    },
    chuyen_can_bo: {
      faces: ALL, title: "Nối với người thật. Dùng khi khiếu nại, hoàn tiền, khẩn cấp, thiếu thông tin đã duyệt, hoặc người dùng yêu cầu.",
      schema: { type: "object", properties: { ly_do: { type: "string", enum: ["khan_cap", "khieu_nai", "can_thong_tin", "yeu_cau_gap_nguoi"] }, ma_don: { type: "string" } }, required: ["ly_do"], additionalProperties: false },
      run({ ly_do, ma_don }, ctx) { const o = ma_don ? findPublic(ma_don) : null; ctx.handoff = { reason: ly_do, order_id: o ? o.id : null, officer: o && o.officer ? o.officer.name : null, has_hotline: hotlines(settings.all()).length > 0 }; return { da_hien_nut_lien_he: true }; }
    },
    soan_tin_dang: {
      faces: ["ctv", ...STAFF], title: "Soạn bài đăng Zalo hoặc Facebook từ dữ liệu có thật của đơn.",
      schema: { type: "object", properties: { ma_don: { type: "string" }, kenh: { type: "string", enum: ["zalo", "facebook"] } }, required: ["ma_don", "kenh"], additionalProperties: false },
      run({ ma_don, kenh }, ctx) { const o = need(ma_don); if (o.status === "closed") throw new AppError(409, "Đơn này đã ngừng tuyển, không nên đăng nữa."); const p = composePost(o, kenh, now()); ctx.draft = { kind: "post", channel: kenh, text: p.text }; ctx.orders = [o]; ctx.focusId = o.id; return { bai_dang: p.text, con_thieu: p.missing, canh_bao_luong: p.wage || undefined }; }
    },
    doc_tin_tuyen_dung: {
      faces: STAFF, perm: "orders.create", title: "Đọc tin tuyển dụng dán vào, tách đơn, báo thiếu, trùng và cảnh báo. Chỉ tạo bản nháp trên màn hình, KHÔNG lưu và KHÔNG đăng.",
      schema: { type: "object", properties: { noi_dung: { type: "string" } }, required: ["noi_dung"], additionalProperties: false },
      run({ noi_dung }, ctx) {
        const parts = splitOrders(noi_dung).slice(0, 10);
        if (!parts.length) return { so_don: 0, ghi_chu: "Nội dung không giống tin tuyển dụng hoặc quá ngắn." };
        const out = parts.map(t => {
          const { order, missing, similar } = orders.preview(t);
          const warn = [wageWarning(order, now())];
          if (order.deadline && order.deadline < vnDate(now())) warn.push(`Hạn nộp hồ sơ ${dmy(order.deadline)} đã qua.`);
          if (/(bao (?:do|dau|visa)|cam ket (?:do|dau|bay)|100%)/.test(normalizeVi(t))) warn.push("Tin gốc có lời hứa kiểu bao đậu, nên bỏ khi đăng.");
          if (!order.fee_text) warn.push("Tin chưa ghi chi phí.");
          if (!order.approval_no) warn.push("Tin chưa có số phiếu chấp thuận.");
          return { order, missing, similar, warnings: warn.filter(Boolean), ask_sender: askSender(missing, order) };
        });
        ctx.proposals.push(...out.map(d => ({ type: "create_order_draft", requires_click: true, blocked: d.similar && d.similar.score === 100 ? `Trùng đơn ${d.similar.code}` : "", ...d })));
        return { so_don: out.length, don: out.map(d => ({ ...brief({ ...d.order, code: d.order.code || "chưa có mã" }, now()), thieu: d.missing, giong_don: d.similar ? `${d.similar.code} (${d.similar.score}%)` : null, canh_bao: d.warnings, tin_hoi_nguoi_dang: d.ask_sender })) };
      }
    },
    kiem_tra_don: {
      faces: STAFF, perm: "orders.view", title: "Kiểm tra một đơn đã có trong hệ thống, kể cả đơn chờ duyệt: thiếu gì, giống đơn nào, cảnh báo, và tin nhắn hỏi lại người đăng.",
      schema: { type: "object", properties: { ma_don: { type: "string" } }, required: ["ma_don"], additionalProperties: false },
      run({ ma_don }, ctx) {
        const o = findStaff(ma_don); if (!o) throw new AppError(404, "Không có đơn mã này trong hệ thống.");
        const v = orders.staffView(o); ctx.staff_orders = [{ id: o.id, code: o.code, title: o.title, status: o.status }];
        const warn = [wageWarning(o, now()), o.deadline && o.deadline < vnDate(now()) && `Hạn nộp hồ sơ ${dmy(o.deadline)} đã qua.`, !o.fee_text && "Chưa ghi chi phí.", !o.approval_no && "Chưa có số phiếu chấp thuận."].filter(Boolean);
        return { ma_don: o.code, ten: o.title, trang_thai: { published: "đang đăng", pending: "chờ duyệt", closed: "đã đóng", archived: "lưu trữ" }[o.status], ly_do_cho: v.pending_reasons, thieu: v.missing, giong_don: v.similar ? `${v.similar.code} (${v.similar.score}%)` : null, canh_bao: warn, tin_hoi_nguoi_dang: askSender(v.missing, o) };
      }
    },
    nang_suat: {
      faces: ["quan_tri"], perm: "audit.view", title: "Số đơn mỗi người đã đăng hoặc duyệt đăng trong số ngày gần nhất.",
      schema: { type: "object", properties: { so_ngay: { type: "integer", description: "1 đến 90, mặc định 7" } }, additionalProperties: false },
      run({ so_ngay }) {
        const d = Math.min(90, Math.max(1, Number(so_ngay) || 7));
        return { so_ngay: d, nguoi: db.all("SELECT published_by AS ten, COUNT(*) AS so_don FROM orders WHERE published_by IS NOT NULL AND published_at>=? GROUP BY published_by ORDER BY so_don DESC", new Date(now() - d * 86400e3).toISOString()) };
      }
    },
    don_can_xu_ly: {
      faces: STAFF, perm: "orders.view", title: "Liệt kê đơn cần xử lý theo loại.",
      schema: { type: "object", properties: { loai: { type: "string", enum: ["cho_duyet", "thieu_thong_tin", "nghi_trung", "sap_het_han", "luong_thap"] } }, required: ["loai"], additionalProperties: false },
      run({ loai }, ctx) {
        const soon = vnDate(now() + 3 * 86400e3);
        const pend = () => orders.listStaff({ status: "pending", size: 500 }).orders, live = () => orders.listStaff({ status: "published", size: 1000 }).orders;
        const list = { cho_duyet: pend, thieu_thong_tin: () => pend().filter(o => o.missing.length), nghi_trung: () => pend().filter(o => o.similar), sap_het_han: () => live().filter(o => o.deadline && o.deadline <= soon), luong_thap: () => [...live(), ...pend()].filter(o => wageWarning(o, now())) }[loai]();
        ctx.staff_orders = list.slice(0, 10).map(o => ({ id: o.id, code: o.code, title: o.title, status: o.status }));
        return { tong: list.length, don: list.slice(0, 10).map(o => ({ ma_don: o.code, ten: o.title, nhom: o.source_hidden || o.group_name || "nhập tay", thieu: o.missing, giong_don: o.similar ? `${o.similar.code} (${o.similar.score}%)` : undefined, han_nop: o.deadline ? dmy(o.deadline) : undefined, canh_bao_luong: wageWarning(o, now()) || undefined })) };
      }
    },
    ket_qua_quet: {
      faces: STAFF, perm: "scan.view", title: "Kết quả lần quét Zalo gần nhất theo từng nhóm.",
      schema: { type: "object", properties: {}, additionalProperties: false },
      run() {
        const s = db.get("SELECT * FROM scans WHERE status<>'running' ORDER BY id DESC LIMIT 1");
        if (!s) return { chua_co: true, ghi_chu: "Hệ thống chưa có lần quét nào." };
        const groups = db.all("SELECT * FROM scan_groups WHERE scan_id=? ORDER BY position", s.id).filter(g => seesGroup(g.group_id)).map(g => {
          const c = Object.fromEntries(db.all("SELECT result, COUNT(*) AS n FROM scan_items WHERE scan_id=? AND group_id=? GROUP BY result", s.id, g.group_id).map(r => [r.result, r.n]));
          const n = k => c[k] || 0;
          return { nhom: g.group_name, trang_thai: g.status, loi: g.note || undefined, tin_da_doc: g.messages, don_quet_duoc: n("published") + n("duplicate") + n("pending") + n("expired") + n("error"), da_dang: n("published"), trung: n("duplicate"), cho_duyet: n("pending"), het_han: n("expired"), don_loi: n("error") };
        });
        const sum = k => groups.reduce((t, g) => t + g[k], 0);
        return { luc: s.finished_at, nguoi_quet: orders.lock.all() || orders.lock.is(s.user_id) || !s.user_id ? s.user_name : "Cán bộ khác", trang_thai: s.status, tong: { don_quet_duoc: sum("don_quet_duoc"), da_dang: sum("da_dang"), trung: sum("trung"), cho_duyet: sum("cho_duyet"), het_han: sum("het_han"), don_loi: sum("don_loi") }, nhom: groups };
      }
    },
    tong_quan: {
      faces: ["quan_tri"], perm: "audit.view", title: "Tình hình toàn hệ thống và danh sách việc cần xử lý, việc gấp trước.",
      schema: { type: "object", properties: {}, additionalProperties: false },
      run(_a, ctx) {
        const c = orders.counts(), t = now(), tasks = [];
        const live = orders.listStaff({ status: "published", size: 1000 }).orders, pend = orders.listStaff({ status: "pending", size: 1000 }).orders;
        const add = (level, text, link) => tasks.push({ muc: level, viec: text, mo_trang: link });
        const low = live.filter(o => wageWarning(o, t)); if (low.length) add("gấp", `${low.length} đơn đang đăng có lương dưới mức tối thiểu Đài Loan: ${low.slice(0, 5).map(o => o.code).join(", ")}`, "orders");
        const exp = live.filter(o => o.deadline && o.deadline <= vnDate(t + 3 * 86400e3)); if (exp.length) add("gấp", `${exp.length} đơn hết hạn trong 3 ngày tới: ${exp.slice(0, 5).map(o => o.code).join(", ")}`, "orders");
        if (!hotlines(settings.all()).length) add("gấp", "Chưa cài số hotline, đơn không có cán bộ phụ trách sẽ không có nút liên hệ", "settings");
        const old = pend.filter(o => t - Date.parse(o.created_at) > 48 * 3600e3); if (old.length) add("cần làm", `${old.length} đơn chờ duyệt quá 2 ngày`, "orders");
        const scan = tools.ket_qua_quet.run({}, ctx);
        for (const g of scan.nhom || []) if (g.trang_thai === "error" || g.trang_thai === "partial") add("cần làm", `Nhóm "${g.nhom}" quét lỗi: ${g.loi || "không rõ"}`, "scan");
        const quiet = db.all("SELECT id, name FROM zalo_groups g WHERE status='active' AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.group_id=g.id AND o.created_at>=?)", new Date(t - 7 * 86400e3).toISOString()).filter(g => seesGroup(g.id));
        if (quiet.length) add("nên xem", `${quiet.length} nhóm không có đơn mới trong 7 ngày: ${quiet.slice(0, 5).map(g => g.name).join(", ")}`, "groups");
        if (can(ctx.user, "users.manage")) { const n = users.pendingApplications(); if (n) add("cần làm", `${n} hồ sơ đăng ký cán bộ chờ duyệt`, "users"); }
        return { don_dang_tuyen: c.published, cho_duyet: c.pending, da_dong: c.closed, luu_tru: c.archived, lan_quet_gan_nhat: scan.chua_co ? "chưa có" : scan.tong, viec_can_xu_ly: tasks };
      }
    }
  };

  function allowed(name, face, user) {
    const t = tools[name];
    if (!t || !t.faces.includes(face)) return false;
    if (STAFF.includes(face) && !user) return false;
    return !t.perm || (!!user && can(user, t.perm));
  }
  return {
    list: (face, user) => Object.keys(tools).filter(n => allowed(n, face, user)).map(n => ({ name: n, description: tools[n].title, input_schema: tools[n].schema })),
    call(name, args, ctx) {
      if (!allowed(name, ctx.face, ctx.user)) throw new AppError(403, "Công cụ này không dành cho nhóm người dùng hiện tại.");
      const clean = {}; const props = tools[name].schema.properties;
      for (const k of Object.keys(props)) if (args && args[k] !== undefined && args[k] !== null) {
        if (props[k].enum && !props[k].enum.includes(args[k])) throw new AppError(400, `Giá trị "${args[k]}" không hợp lệ cho ${k}.`);
        clean[k] = args[k];
      }
      for (const k of tools[name].schema.required || []) if (clean[k] === undefined) throw new AppError(400, `Thiếu ${k}.`);
      ctx.calls.push(name);
      return tools[name].run(clean, ctx);
    },
    findPublic, findStaff, supplier: o => supplierText(o, settings.all()),
    urgent: () => orders.queryPublic({ status: "urgent" }),
    withDeadline: () => orders.queryPublic({ status: "recruiting" }).filter(o => o.deadline).sort((a, b) => a.deadline.localeCompare(b.deadline))
  };
}

module.exports = { supplierText, buildTools, composePost, askSender, describe };
