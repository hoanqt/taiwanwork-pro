/** Các ô của đơn Đài Loan trong màn hình sửa đơn. Nạp sau don-hang.js, trước admin.js. Cách bày chung nằm ở don-hang.js. */
window.TWDonDaiLoan = (T, DON) => {
  const { nf, esc, opt } = T;
  /** Khu vực và huyện là một ô chọn: chọn huyện thì khu vực tự theo, chỉ biết khu vực thì chọn "chưa rõ huyện". */
  const places = o => { const cur = o.county || (o.region ? `r:${o.region}` : ""); return Object.entries(T.meta().regions).map(([r, list]) => `<optgroup label="${esc(r)}">${opt(`r:${r}`, `${r}, chưa rõ huyện`, cur)}${list.map(c => opt(c, c, cur)).join("")}</optgroup>`).join(""); };
  const FIELD = { region: "place" };
  return DON.add({
    side: "dai_loan", api: "/admin", page: "orders", pics: true, intake: "scan", hints: "order_sources", title: "Đơn hàng", start: "pending", first: "company_name",
    tris: ["accepts_tattoo", "accepts_short", "couple_friendly", "accepts_returnee", "experience_required"], nulls: ["industry", "gender", "deadline", "interview_date", "officer_id"],
    names: { title: "Tên đơn", company_name: "Nhà máy", region: "Khu vực", county: "Huyện", location_detail: "Địa điểm chi tiết", industry: "Ngành nghề", gender: "Giới tính", total_slots: "Số lượng", age_min: "Tuổi từ", age_max: "Tuổi đến", base_salary_ntd: "Lương cơ bản", overtime_text: "Tăng ca", housing_text: "Ăn ở", fee_internal: "Phí nội bộ", fee_text: "Phí báo khách", supplier: "Đơn vị tuyển", officer_id: "Cán bộ phụ trách", deadline: "Hạn nộp", interview_date: "Ngày phỏng vấn", requirements: "Yêu cầu", health_text: "Sức khỏe", summary: "Nội dung công việc" },
    /** Khi chép thành đơn mới chỉ giữ những ô thường giống nhau giữa hai đơn. */
    keep: ["title", "company_name", "industry", "region", "county", "location_detail", "gender", "age_min", "age_max", "height_male", "height_female", "weight_male", "weight_female", "base_salary_ntd", "total_income_min_ntd", "total_income_max_ntd", "overtime_text", "housing_text", "contract_text", "interview_type", "fee_text", "fee_internal", "accepts_tattoo", "accepts_short", "couple_friendly", "accepts_returnee", "experience_required", "requirements", "health_text", "summary", "officer_id", "supplier", "source_name", "source_officer"],
    required: () => Object.fromEntries(Object.entries(T.meta().required_choices).map(([k, l]) => [l, FIELD[k] || k])),
    guest: o => `./don/${o.id}`, preview: "./xem-thu",
    facts: o => [o.county || o.region || "Chưa rõ nơi làm", o.total_slots ? `${nf(o.total_slots)} ${(o.gender || "người").toLowerCase()}` : "Chưa ghi số lượng", o.base_salary_ntd ? `${nf(o.base_salary_ntd)} NT$${o.salary_assumed ? " (tạm ghi)" : ""}` : "Chưa ghi lương", o.industry],
    load: async id => ({ order: (await T.api("GET", `/admin/orders/${id}`)).order }),
    blank: async () => ({ order: { officer_id: T.mine() } }),
    read: o => { const p = o.place; delete o.place; if (p === undefined) return o; return { ...o, county: p && !p.startsWith("r:") ? p : null, region: p.startsWith("r:") ? p.slice(2) : null }; },
    parts: (o, K) => [
      { id: "don", name: "Đơn hàng", short: "Đơn hàng", html: `${K.t("title", "Tên đơn khách thấy", { wide: true, ph: "Ví dụ: Đóng gói thực phẩm – Đào Viên" })}${K.t("company_name", "Nhà máy, chủ sử dụng")}${K.sel("industry", "Ngành nghề", T.meta().industries, "Chưa rõ")}
        ${K.sel("place", "Khu vực, huyện", [], "Chưa rõ", { html: places(o), value: o.county || (o.region ? `r:${o.region}` : "") })}${K.t("location_detail", "Địa điểm chi tiết")}${K.num("total_slots", "Số lượng tuyển")}${K.seg("gender", "Giới tính", [["Nam", "Nam"], ["Nữ", "Nữ"], ["Nam / Nữ", "Cả hai"], ["", "Chưa rõ"]], o.gender || "")}
        ${K.area("summary", "Nội dung công việc", 3)}${K.t("code", "Mã đơn", { ph: "Bỏ trống thì tự đánh số" })}<div class="f checks">${K.check("urgent", "Tuyển gấp")}${K.check("fast_visa", "Bay nhanh, đủ giấy tờ")}</div>` },
      { id: "luong", name: "Lương, tăng ca", short: "Lương", html: `${K.num("base_salary_ntd", "Lương cơ bản (Đài tệ)")}${K.pair("Tổng thu nhập", "total_income_min_ntd", "total_income_max_ntd", ["Từ", "Đến"], "Đài tệ")}${o.salary_assumed ? `<div class="wide tam">${K.check("salary_assumed", "Tin không ghi lương nên web đang <strong>tạm ghi</strong>, khách cũng thấy chữ này. Bỏ dấu khi đã hỏi được lương thật.")}</div>` : ""}${K.t("overtime_text", "Tăng ca", { wide: true })}` },
      { id: "dk", name: "Điều kiện tuyển", short: "Điều kiện", html: `${K.pair("Độ tuổi", "age_min", "age_max")}${K.pair("Cao tối thiểu", "height_male", "height_female", ["Nam", "Nữ"], "cm")}${K.pair("Nặng tối thiểu", "weight_male", "weight_female", ["Nam", "Nữ"], "kg")}${K.tri("experience_required", "Yêu cầu kinh nghiệm")}${K.tri("accepts_tattoo", "Nhận hình xăm")}${K.tri("accepts_short", "Nhận người thấp bé")}${K.tri("couple_friendly", "Nhận cặp vợ chồng")}${K.tri("accepts_returnee", "Nhận người đi về")}${K.area("requirements", "Yêu cầu khác", 2)}${T.meta().info_gaps ? K.area("health_text", "Sức khỏe", 2, { ph: "Chỉ ghi điều tin có nêu: thị lực, viêm gan B, hình xăm...", hint: "Để lọc đơn và để trợ lý trả lời. Trên trang đơn, khách đọc ở Yêu cầu khác." }) : ""}` },
      { id: "ao", name: "Ăn ở, hợp đồng", short: "Ăn ở", html: `${K.t("housing_text", "Ăn ở", { wide: true })}${K.t("contract_text", "Hợp đồng")}${K.t("approval_no", "Số phiếu chấp thuận")}` },
      { id: "han", name: "Phỏng vấn, hạn nộp", short: "Hạn nộp", html: `${K.t("interview_type", "Hình thức tuyển")}${K.date("interview_date", "Ngày phỏng vấn")}${K.date("deadline", "Hạn nộp hồ sơ")}` }
    ]
  });
};
