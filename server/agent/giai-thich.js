/**
 * Phần trợ lý giải thích cho người lao động, chỉ web hai tab (lần 11): lương cơ bản khác thu nhập thế nào, chuẩn bị hồ sơ, phỏng vấn, ngày bay, cuộc sống bên đó; và lời mời để lại số.
 * Chuẩn bị đi thì chỉ nói đúng nội dung Super Admin đã duyệt ở Trang hướng dẫn (prep-guide.js). Mục chưa duyệt thì nói là chưa có và mời hỏi cán bộ, không lấy bản nháp.
 */
const { fold } = require("./nlu");
const { formOpen } = require("../leads");

/** Không có con số nào ở đây, nên không cần sửa khi lương tối thiểu đổi. */
const PAY = {
  dai_loan: "Lương cơ bản là số tiền ghi trong hợp đồng cho giờ làm chuẩn, tháng nào cũng có. Tổng thu nhập là lương cơ bản cộng tiền tăng ca và phụ cấp, nên tháng nhiều việc thì cao, tháng ít việc thì thấp. Tiền thực nhận còn bị trừ bảo hiểm, thuế và tiền ăn ở nếu đơn có ghi. So hai đơn thì nhìn lương cơ bản và các khoản bị trừ trước, đừng chỉ nhìn tổng thu nhập.",
  chau_au: "Lương ghi trong hợp đồng là cho giờ làm chuẩn. Thu nhập dự kiến đã cộng thêm tiền làm thêm giờ, phụ cấp, nên có tháng cao, tháng thấp. Anh/chị hỏi kỹ lương đó là trước thuế hay sau thuế, có trừ tiền nhà, tiền ăn không, rồi mới so hai đơn với nhau."
};
const PAY_ASK = /(luong (?:co ban|cung|chinh|trong hop dong).{0,40}(?:khac|la gi|nghia la|voi (?:tong )?thu nhap|so voi)|(?:tong thu nhap|thu nhap (?:du kien|tong)|thuc linh|thuc nhan).{0,30}(?:la gi|khac|nghia la|gom|tinh (?:sao|the nao))|luong .{0,20}(?:tinh|bi tru) (?:the nao|sao|nhung gi|gi)|(?:truoc|sau) thue)/;
/** [mục trong Trang hướng dẫn, câu khách hay hỏi, mục này chỉ trả lời khi công ty đã duyệt, còn lại để phần khác trả lời] */
const ASKS = [
  ["phong_van", /(?:(?:chuan bi|can (?:gi|nhung)|hoi (?:gi|nhung)|mac (?:gi|do)|mang (?:gi|theo)|tra loi (?:sao|the nao)|luu y|kinh nghiem|nhu the nao|the nao|ra sao|so qua|run).{0,40}(?:phong van|thi tuyen|don thi)|(?:phong van|thi tuyen).{0,40}(?:chuan bi|can (?:gi|nhung|mang)|hoi (?:gi|nhung)|mac (?:gi|do)|mang (?:gi|theo)|luu y|nhu the nao|the nao|ra sao))/],
  ["xuat_canh", /(?:hanh ly|(?:chuan bi|mang (?:theo )?|dem (?:theo )?|can) ?(?:nhung |cac )?(?:gi|do|do dac|thu gi)?.{0,25}(?:truoc (?:khi|ngay) (?:bay|di)|ngay bay|(?:khi|luc) (?:bay|sang|xuat canh)|xuat canh|ra san bay)|truoc (?:khi|ngay) (?:bay|xuat canh).{0,25}(?:chuan bi|can|lam) (?:gi|nhung))/],
  ["cuoc_song", /(cuoc song|sinh hoat|(?:ben|o) (?:do|ben do|dai loan|chau au) (?:song|sinh song)|song (?:ben|o) (?:do|ben do))/],
  ["van_hoa", /(van hoa|phong tuc|nep song)/],
  ["ho_so", /((?:ho so|giay to).{0,20}(?:can|gom|gi|nhung|chuan bi)|(?:can|chuan bi) (?:nhung |cac )?(?:ho so|giay to))/, true],
  ["ngon_ngu", /(hoc tieng (?:the nao|sao|cach)|cach hoc tieng|hoc tieng (?:trung|hoa|anh|duc|hy lap|ba lan) (?:the nao|sao))/, true]
];
const LINES = 5;

class Explain {
  constructor({ guide, settings, base = "" }) { Object.assign(this, { guide, settings, base }); }
  _section(side, id) { return this.guide.public(side).find(s => s.id === id) || null; }
  /** Vài dòng đầu của mục đã duyệt, kèm đường dẫn đọc đủ. */
  section(side, id) {
    const s = this._section(side, id); if (!s) return null; const rows = s.text.split("\n").map(x => x.trim()).filter(Boolean), more = rows.length > LINES;
    return { say: `${s.title}, theo hướng dẫn của công ty:\n${rows.slice(0, LINES).map(x => `• ${x.replace(/^[-•–]\s*/, "")}`).join("\n")}${more ? "\nCòn nữa, anh/chị bấm vào nguồn bên dưới để đọc đủ." : ""}`, source: { title: `Hướng dẫn chuẩn bị đi: ${s.title}`, url: `${this.base}${side === "chau_au" ? "/chau-au" : ""}/chuan-bi#${id}` } };
  }
  /** { topic, say, source, hand } hoặc null khi câu này thuộc phần khác. hand: chưa có nội dung, phải chuyển cán bộ. */
  find(text, side) {
    const s = fold(text); if (PAY_ASK.test(s)) return { topic: "giai_thich_luong", say: PAY[side] };
    for (const [id, re, soft] of ASKS) if (re.test(s)) {
      const hit = this.section(side, id); if (hit) return { topic: `chuan_bi_${id}`, ...hit }; if (soft) return null;
      return { topic: `chuan_bi_${id}`, hand: true, say: "Phần này tôi chưa có nội dung công ty đã duyệt nên không trả lời phỏng đoán. Anh/chị bấm nút liên hệ để hỏi cán bộ." };
    }
    return null;
  }
  /** Mời để lại số: chỉ khi trợ lý hết câu để trả lời, và mỗi cuộc trò chuyện một lần. */
  invite(asked) { return !asked && formOpen(this.settings.all()) ? "\n\nAnh/chị để lại số điện thoại ở nút bên dưới, cán bộ gọi lại cho anh/chị." : ""; }
}
module.exports = { Explain, PAY };
