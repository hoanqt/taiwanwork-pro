/**
 * Trang hướng dẫn chuẩn bị đi, chỉ có ở web hai tab (lần 9). Mỗi bên bảy mục. Khách chỉ thấy mục đã được Super Admin duyệt đúng từng chữ; bản nháp sửa thoải mái mà trang khách không đổi.
 * DRAFTS là bản nháp Claude soạn để công ty đọc và sửa, không tự hiện cho khách. Số khẩn cấp lấy từ trang của Bộ Lao động Đài Loan, Liên minh châu Âu, Cục Lãnh sự Bộ Ngoại giao; người duyệt kiểm tra lại trước khi bấm.
 */
const crypto = require("crypto");
const { AppError } = require("./errors");
const { MARKETS, can, marketsOf } = require("./permissions");

const SECTIONS = { ho_so: "Chuẩn bị hồ sơ", phong_van: "Trước buổi phỏng vấn, thi tuyển", ngon_ngu: "Học tiếng", van_hoa: "Văn hóa, nếp sống", xuat_canh: "Trước ngày bay", cuoc_song: "Cuộc sống bên đó", su_co: "Khi gặp sự cố" };
const MAX = 4000, KEY = "prep_guide";
const INTERVIEW = `- Hỏi cán bộ: phỏng vấn trực tiếp hay qua video, mấy giờ, cần mang gì, có thi tay nghề không.
- Tới sớm 30 phút. Phỏng vấn qua video thì thử mạng, loa, camera từ hôm trước, chọn chỗ sáng và yên tĩnh.
- Ăn mặc gọn gàng, quần áo sạch, tóc gọn.
- Tập nói ngắn: tên, tuổi, quê, đã làm việc gì, mấy năm, vì sao muốn đi.
- Nói đúng việc mình làm được. Khai không đúng có thể bị loại, hoặc sang tới nơi không làm được việc.
- Chưa nghe rõ thì xin nhắc lại, đừng đoán.
- Hỏi lại những điều mình cần biết: việc làm cụ thể, giờ làm, chỗ ở, các khoản bị trừ vào lương.`;
const PAPERS = `- Hỏi cán bộ phụ trách danh sách giấy tờ của đúng đơn mình đi. Mỗi đơn, mỗi nước một khác.
- Hộ chiếu: xem ngày hết hạn trước tiên. Còn ngắn hạn thì làm lại sớm, vì nhiều nơi đòi hộ chiếu còn hạn dài.
- Họ tên, ngày sinh, nơi sinh trên mọi giấy tờ phải giống nhau. Lệch một chữ cũng nên báo cán bộ ngay để kịp sửa.
- Giấy có thời hạn như phiếu lý lịch tư pháp, giấy khám sức khỏe: hỏi cán bộ lúc nào làm là vừa, làm sớm quá có thể hết hạn.
- Giữ bản gốc ở chỗ khô ráo. Chụp lại từng giấy và cất trong điện thoại của mình.
- Nộp tiền hay nộp giấy gốc thì xin giấy biên nhận, ghi rõ khoản gì, ngày nào, ai nhận.`;
const DRAFTS = {
  dai_loan: {
    ho_so: PAPERS, phong_van: INTERVIEW,
    ngon_ngu: `- Học trước những câu dùng hằng ngày: chào hỏi, số đếm, giờ giấc, tên đồ dùng, tên việc trong xưởng.
- Học kỹ các câu an toàn: dừng lại, nguy hiểm, tôi bị đau, tôi không hiểu, gọi giúp tôi.
- Mỗi ngày 30 phút đều đặn tốt hơn học dồn một buổi.
- Nghe và nói quan trọng hơn viết chữ. Nhận mặt được các chữ trên biển báo trong xưởng là rất có ích.`,
    van_hoa: `- Đúng giờ. Tới nơi làm trước giờ vào ca.
- Bỏ rác đúng chỗ, phân loại rác theo hướng dẫn của ký túc xá.
- Trong tàu điện của các thành phố lớn không ăn, không uống, không nhai kẹo cao su.
- Giữ yên lặng ở chỗ ở vào buổi tối.
- Không tự mang thịt, xúc xích, trái cây tươi từ Việt Nam sang. Đài Loan phạt rất nặng việc này.`,
    xuat_canh: `- Đọc kỹ hợp đồng trước khi ký: việc làm, lương, giờ làm, các khoản bị trừ. Chỗ nào chưa rõ thì hỏi cho tới khi rõ. Giữ một bản.
- Ghi ra giấy, để trong ví: tên và số của cán bộ, của công ty, địa chỉ nơi làm, số người nhà.
- Mang theo áo ấm nếu sang vào mùa lạnh, thuốc mình đang dùng kèm đơn của bác sĩ.
- Cân hành lý ở nhà. Hỏi cán bộ vé của mình được bao nhiêu ký.
- Hộ chiếu, vé, hợp đồng để trong túi xách tay, không để trong hành lý ký gửi.
- Tới sân bay sớm theo giờ cán bộ hẹn.`,
    cuoc_song: `- Giữ hộ chiếu, thẻ cư trú của chính mình. Không đưa cho người khác giữ hộ.
- Xem phiếu lương mỗi tháng, giữ lại. Thấy trừ khoản lạ thì hỏi ngay.
- Gửi tiền về nhà qua ngân hàng hoặc công ty chuyển tiền được phép, không nhờ người lạ.
- Không bỏ ra ngoài làm chui. Người bỏ trốn mất quyền lợi và có thể bị trục xuất.
- Không cho người khác mượn tài khoản ngân hàng, sim điện thoại. Kẻ lừa đảo hay thuê, mượn các thứ này.
- Ốm đau thì đi khám, mang theo thẻ bảo hiểm y tế.`,
    su_co: `- Nguy hiểm, cần công an: gọi 110. Cháy, tai nạn, cấp cứu: gọi 119.
- Bị nợ lương, bị ép làm việc không đúng hợp đồng, bị đánh, bị quấy rối: gọi 1955. Đây là đường dây tư vấn, khiếu nại dành cho lao động nước ngoài của Bộ Lao động Đài Loan, miễn phí, nghe máy cả ngày đêm, có người nói tiếng Việt.
- Tổng đài bảo hộ công dân Việt Nam của Cục Lãnh sự: xem số ở trang lanhsuvietnam.gov.vn, ghi lại trước khi bay.
- Báo cho cán bộ phụ trách hoặc hotline của công ty. Người đã lập hồ sơ có thể gửi yêu cầu ngay trên trang riêng của mình.
- Chụp ảnh, giữ lại phiếu lương, tin nhắn, giấy khám. Các thứ này giúp giải quyết nhanh hơn.
- Mất hộ chiếu: báo công an nơi gần nhất, rồi báo công ty để được chỉ cách làm lại.`
  },
  chau_au: {
    ho_so: `${PAPERS}
- Nhiều nước châu Âu cần dịch, chứng thực hoặc hợp pháp hóa giấy tờ. Hỏi cán bộ giấy nào phải làm, đừng tự đi dịch trước.`,
    phong_van: INTERVIEW,
    ngon_ngu: `- Hỏi cán bộ nơi mình đi dùng tiếng gì trong công việc: tiếng nước đó hay tiếng Anh.
- Học trước những câu dùng hằng ngày: chào hỏi, số đếm, giờ giấc, tên đồ dùng, tên việc mình làm.
- Học kỹ các câu an toàn: dừng lại, nguy hiểm, tôi bị đau, tôi không hiểu, gọi giúp tôi.
- Cài sẵn một ứng dụng dịch trong điện thoại và tải gói tiếng để dùng khi không có mạng.
- Mỗi ngày 30 phút đều đặn tốt hơn học dồn một buổi.`,
    van_hoa: `- Đúng giờ, kể cả với hẹn ngoài công việc.
- Xếp hàng, nói vừa đủ nghe ở nơi công cộng.
- Giữ yên lặng ở chỗ ở vào buổi tối và ngày nghỉ.
- Phân loại rác theo hướng dẫn của nơi ở.
- Làm việc theo đúng quy định an toàn, mặc đủ đồ bảo hộ kể cả khi người khác không mặc.
- Không mang thịt, sữa và món làm từ thịt, sữa vào các nước Liên minh châu Âu.`,
    xuat_canh: `- Đọc kỹ hợp đồng trước khi ký: việc làm, lương trước thuế hay sau thuế, giờ làm, chỗ ở, các khoản bị trừ. Chỗ nào chưa rõ thì hỏi cho tới khi rõ. Giữ một bản.
- Xem lại thị thực, giấy phép lao động: đúng tên, đúng ngày, đúng nơi làm.
- Ghi ra giấy, để trong ví: tên và số của cán bộ, của công ty, địa chỉ nơi làm, số người nhà.
- Mang áo ấm, giày chống trơn. Mùa đông ở nhiều nước lạnh dưới 0 độ.
- Mang thuốc mình đang dùng kèm đơn của bác sĩ.
- Hộ chiếu, vé, hợp đồng để trong túi xách tay, không để trong hành lý ký gửi.
- Bay qua nước khác thì hỏi cán bộ trước: đổi máy bay ở đâu, chờ mấy tiếng.`,
    cuoc_song: `- Giữ hộ chiếu, thẻ cư trú của chính mình. Không đưa cho người khác giữ hộ.
- Hỏi chủ hoặc cán bộ ngay tuần đầu: phải khai báo nơi ở, làm thẻ cư trú ở đâu, hạn mấy ngày.
- Xem phiếu lương mỗi tháng, giữ lại. Thấy trừ khoản lạ thì hỏi ngay.
- Chỉ làm đúng nơi ghi trong giấy phép. Muốn đổi chỗ làm thì hỏi công ty trước, tự ý bỏ đi có thể mất quyền ở lại.
- Không cho người khác mượn tài khoản ngân hàng, sim điện thoại. Kẻ lừa đảo hay thuê, mượn các thứ này.
- Gửi tiền về nhà qua ngân hàng hoặc công ty chuyển tiền được phép.`,
    su_co: `- Nguy hiểm, cháy, tai nạn, cấp cứu: gọi 112. Số này gọi miễn phí ở mọi nước Liên minh châu Âu.
- Tổng đài bảo hộ công dân Việt Nam của Cục Lãnh sự: xem số ở trang lanhsuvietnam.gov.vn, ghi lại trước khi bay.
- Hỏi cán bộ số của Đại sứ quán Việt Nam ở nước mình tới, ghi lại trước khi bay.
- Bị nợ lương, bị ép làm việc không đúng hợp đồng: báo cán bộ phụ trách hoặc hotline của công ty. Người đã lập hồ sơ có thể gửi yêu cầu ngay trên trang riêng của mình.
- Chụp ảnh, giữ lại phiếu lương, tin nhắn, giấy khám. Các thứ này giúp giải quyết nhanh hơn.
- Mất hộ chiếu: báo công an nơi gần nhất, rồi báo Đại sứ quán và công ty để được chỉ cách làm lại.`
  }
};
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const stampOf = text => crypto.createHash("sha256").update(text).digest("hex").slice(0, 16);
/** Chữ thường thành đoạn và gạch đầu dòng. Chỉ có hai kiểu này, không nhận HTML. */
function toHtml(text) { return String(text).split(/\n{2,}/).map(part => { const out = []; let list = []; const end = () => { if (list.length) out.push(`<ul>${list.map(x => `<li>${esc(x)}</li>`).join("")}</ul>`); list = []; }; for (const l of part.split("\n").map(x => x.trim()).filter(Boolean)) { const m = /^[-•–]\s+(.+)$/.exec(l); if (m) list.push(m[1]); else { end(); out.push(`<p>${esc(l)}</p>`); } } end(); return out.join(""); }).join(""); }

class GuideService {
  constructor({ settings, audit, now = Date.now }) { Object.assign(this, { settings, audit, now }); }
  _all() { return this.settings.getRaw(KEY) || {}; }
  _one(all, side, id) { const s = (all[side] || {})[id] || {}; return { draft: s.draft ?? DRAFTS[side][id], text: s.text || "", approved_at: s.approved_at || null, approved_by: s.approved_by || "" }; }
  _pick({ side, id }) { if (!MARKETS[side] || !SECTIONS[id]) throw new AppError(400, "Không có mục này."); return { side, id }; }
  _put(side, id, next) { const all = this._all(); this.settings.setRaw(KEY, { ...all, [side]: { ...(all[side] || {}), [id]: { ...((all[side] || {})[id] || {}), ...next } } }); }
  /** Mục khách đang được xem. */
  public(side) { const all = this._all(); return Object.entries(SECTIONS).map(([id, title]) => ({ id, title, text: this._one(all, side, id).text })).filter(s => s.text); }
  view(actor) { const all = this._all(); return { can_edit: can(actor, "settings.manage"), can_approve: can(actor, "lock.manage"), max: MAX, sides: marketsOf(actor).map(side => ({ side, name: MARKETS[side], sections: Object.entries(SECTIONS).map(([id, title]) => { const s = this._one(all, side, id); return { id, title, ...s, stamp: stampOf(s.draft), state: !s.text ? "draft" : s.text === s.draft ? "live" : "changed" }; }) })) }; }
  save(actor, data) {
    const { side, id } = this._pick(data), text = String(typeof data.text === "string" ? data.text : "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f]/g, " ").trim(); if (text.length < 20) throw new AppError(400, "Nội dung ngắn quá. Hãy viết ít nhất vài câu."); if (text.length > MAX) throw new AppError(400, `Mỗi mục tối đa ${MAX.toLocaleString("vi-VN")} chữ cái.`);
    if (!marketsOf(actor).includes(side)) throw new AppError(403, "Tài khoản của bạn không làm ở bên này.", "OTHER_SIDE"); this._put(side, id, { draft: text }); this.audit.write(actor, "Sửa nháp trang hướng dẫn", SECTIONS[id], null, null, side); return this.view(actor);
  }
  /** on: cho khách xem đúng bản nháp đang hiện (kèm dấu của bản đó). Không thì gỡ khỏi trang khách. */
  approve(actor, data) {
    const { side, id } = this._pick(data), s = this._one(this._all(), side, id);
    if (data.on === true) { if (data.stamp !== stampOf(s.draft)) throw new AppError(409, "Nội dung vừa đổi so với bản anh/chị đang đọc. Hãy tải lại và đọc lại giúp.", "STALE"); this._put(side, id, { draft: s.draft, text: s.draft, approved_at: new Date(this.now()).toISOString(), approved_by: actor.name }); } else this._put(side, id, { text: "", approved_at: null, approved_by: "" });
    this.audit.write(actor, data.on === true ? "Duyệt mục hướng dẫn cho khách xem" : "Gỡ mục hướng dẫn khỏi trang khách", SECTIONS[id], null, null, side); return this.view(actor);
  }
}

/** Trang hướng dẫn toàn chữ, không cần JavaScript. Chỉ nhận mục đã duyệt. */
function guidePage({ origin, home, side, sections, company = {}, css, other }) {
  const title = `Chuẩn bị đi làm việc tại ${side === "chau_au" ? "châu Âu" : "Đài Loan"}`, name = company.short || company.name;
  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${esc(title)}${name ? ` | ${esc(name)}` : ""}</title>
  <meta name="description" content="${esc(`Hướng dẫn cho người sắp đi: ${sections.map(s => s.title.toLowerCase()).join(", ")}.`)}" />
  <link rel="canonical" href="${esc(`${origin}${home}/chuan-bi`)}" />
  <link rel="stylesheet" href="${esc(css)}" />
</head>
<body class="hs-trang">
  <header><a href="${esc(home)}">← Về trang tìm việc</a><h1>${esc(title)}</h1><p>Nội dung do công ty duyệt. Chỗ nào chưa rõ, anh/chị hỏi cán bộ phụ trách.</p></header>
  <main class="hd">
    <nav aria-label="Các mục">${sections.map(s => `<a href="#${s.id}">${esc(s.title)}</a>`).join("")}</nav>
${sections.map(s => `    <section id="${s.id}"><h2>${esc(s.title)}</h2>${toHtml(s.text)}</section>`).join("\n")}
  </main>
  <footer>${other ? `<p><a href="${esc(other[0])}">${esc(other[1])}</a></p>` : ""}${company.name ? `<p>${esc([company.name, company.license_no && `giấy phép số ${company.license_no}`, company.address].filter(Boolean).join(", "))}</p>` : ""}</footer>
</body>
</html>
`;
}

module.exports = { GuideService, guidePage, SECTIONS, DRAFTS, toHtml };
