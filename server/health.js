/**
 * Đọc yêu cầu sức khỏe trong tin tuyển dụng: thị lực, mù màu, viêm gan B, hình xăm, dị tật, mồ hôi tay, tay thuận, thể lực...
 * Chỉ chép lại đúng ý trong tin, không suy thêm; tin không ghi thì trả chuỗi rỗng. Điều kiện vẫn nằm nguyên ở ô Yêu cầu, ô Sức khỏe chỉ gom riêng để cán bộ lọc và trợ lý trả lời. Chỉ web hai tab dùng.
 */
const say = require("./wording");
const { normalizeVi, stripContacts } = require("./parser");

const MAX = 400;
/** Tên một điều kiện sức khỏe. */
const THING = "(?:hinh |bi )?(?:xam|sam(?= |$)(?! sua))|thi luc|canthi|matnhin|run tay|nhuoc thi|loan thi|vien thi|mu mau|roi loan (?:sac giac|mau sac)|deo (?:mat )?kinh|kinh can|viem gan|gan b|\\bhbv\\b|\\bhbsag\\b|\\bhiv\\b|giang mai|hoa lieu|lao phoi|benh (?:lao|phoi|tim|nao|than|gan|da lieu|ngoai da|da(?= |$)(?! khoa)|xa hoi|nen|man tinh|truyen nhiem)|truyen nhiem|man tinh|tien su benh|di tat|khuyet tat|di ung|huyet ap|tim mach|(?:tung |da )?(?:mo xe|phau thuat)|ra (?:nhieu )?mo hoi|mo hoi (?:tay|chan)|\\bdiec\\b|khiem thinh|thinh luc|mang thai|co thai|suc khoe|the luc|khoe manh|thuan tay|tay thuan|tay trai|cut ngon|du (?:ngon|10 ngon)";
const HAS = new RegExp(`(?:^|[^a-z0-9])(?:${THING})`), BARE = new RegExp(`^(?:${THING})`);
/** Có chữ trên nhưng nói chuyện khác: giấy khám, bảo hiểm, chăm người bệnh, thực phẩm chức năng, ngành sản xuất. */
const OTHER = /kham suc khoe|giay (?:to|kham)|bao hiem|(?:nguoi|benh nhan|cham soc|chua|dieu tri) (?:benh|suc khoe)|benh vien|bao ve suc khoe|thuc pham|san xuat|cham soc|nghi (?:om|benh)|chi phi|\bphi\b|\bcoc\b|\bvisa\b|thue|cong ty|nha may|ngay \d|(?:lap|sua|cat|mai|han) kinh|kinh (?:can luc|cuong luc)|khung kinh|ho so|xet nghiem .*(?:phi|tien)/;
const NOT = /^(?:va |hoac )?(tuyet doi khong(?: duoc)?|khong(?: (?:duoc|bi|nhan|lay|mac|co))*|ko(?: (?:nhan|lay|bi|co))?|k (?:nhan|lay|bi)|cam|chua tung)(?= |$)/;
/** Bỏ dấu để so chữ. "Cận", "mắt sáng" phải nhận ra trước khi bỏ dấu, vì bỏ dấu rồi thì giống hệt "cần", "cân" và "mặt sàng". */
const plain = t => normalizeVi(String(t).normalize("NFC").replace(/(?<!\p{L})(?:cận(?:\s+thị)?|can\s+thi)(?!\p{L})/giu, "canthi").replace(/(?<!\p{L})mắt(?=\s+(?:tốt|sáng|kém|yếu)(?!\p{L}))/giu, "matnhin")).replace(/\s+/g, " ").trim();
/** Tên mục khác trên cùng một dòng của bảng chụp ảnh: cắt ở đó. */
const LABEL = /(?<!\p{L})[I|]?(?=(?:yêu cầu khác|tay thuận|hôn nhân|hút thuốc|uống rượu|thể lực|xăm mình|hình xăm|thị lực|trình độ(?: học vấn)?|học vấn|kinh nghiệm|chiều cao|cân nặng|số lượng|lương|ngoại ngữ|độ tuổi|giới tính)\s*[:：])/giu;
const NOTHING = /[:：]?\s*(?:khong|ko|k)(?: co)?(?: yeu cau| gioi han| quan trong)\.?$/;

/** Cắt một dòng thành các ý. Dấu phẩy trong ngoặc giữ nguyên: "(viêm gan B, HIV, giang mai)". */
function pieces(line) {
  const out = []; let deep = 0, cur = "";
  for (let i = 0; i < line.length; i++) { const c = line[i]; if (c === "(") deep++; if (c === ")") deep = Math.max(0, deep - 1); const stop = !deep && (c === "," || c === ";" || (c === "." && !/\d/.test(line[i + 1] || "")) || (c === "-" && /\s/.test(line[i - 1] || " ") && /[\s\p{L}]/u.test(line[i + 1] || ""))); if (stop) { out.push({ t: cur, end: c }); cur = ""; } else cur += c; }
  return [...out, { t: cur, end: "" }];
}

/** text: tin gốc hoặc ô Yêu cầu. */
function healthOf(text) {
  const out = [], keys = [];
  for (const raw of stripContacts(String(text || "").slice(0, 20000)).split(/[\n\t]+/).flatMap(l => l.split(LABEL))) {
    const line = raw.replace(/^[^\p{L}\d(]+/u, "").replace(/^\d{1,2}\s*[.)]\s*/, "").replace(/^\s*(?:yêu cầu(?: khác)?|điều kiện|tiêu chuẩn|ghi chú|lưu ý|đối tượng(?: tuyển)?)\s*[:：]\s*/iu, ""), said = []; let no = "", kept = false, last = "";
    if (!HAS.test(plain(line))) continue;
    for (const { t, end } of pieces(line)) {
      let p = t.replace(/^[\s\-–•+*]+|\s+$/g, "").replace(/\s*(?:yêu cầu khác|ghi chú)$/iu, "").replace(/(?<!\p{L})săm(?!\p{L})/gu, "xăm").replace(/(?<!\p{L})(?:k|ko|kg)(?=\s+(?:mù|cận|xăm|hình|bị|nhận|lấy|viêm))/giu, "không"), f = plain(p); if (!f) continue; const m = NOT.exec(f);
      if (m) no = p.split(/\s+/).slice(0, m[0].trim().split(" ").length).join(" "); // Danh sách bệnh có chữ ngắn đứng riêng: "viêm gan B, C, HIV", "bệnh não, tim, phổi".
      const hit = (HAS.test(f) && !OTHER.test(f) && f.length <= 160) || (!m && kept && f.split(" ").length <= 2 && /benh|viem gan/.test(last));
      if (hit) {
        if (/^(?:tay thuan|the luc|thi luc|suc khoe)/.test(f) && NOTHING.test(f)) { kept = false; continue; }
        // "không hút thuốc, uống rượu, xăm": lấy riêng chữ "xăm" thì ngược nghĩa, nên mang chữ "không" theo.
        if (!m && no && !kept && BARE.test(f) && !/[:：]|\b(?:tot|binh thuong|on dinh|dam bao)\b/.test(f) && !/^(?:thi luc|suc khoe|the luc|khoe manh)/.test(f)) p = `${no} ${p}`;
        if (!said.some(x => plain(x.t) === f)) said.push({ t: p, join: kept }); kept = true; if (HAS.test(f)) last = f;
      } else { kept = false; if (!m && !/^(?:hut|uong|ruou|bia|thuoc|co bac|ma tuy|an trau|danh bac|nghien)/.test(f)) no = ""; }
      if (end === "." || end === ";") { no = ""; kept = false; }
    }
    // Các ý đứng liền nhau trong tin thì vẫn đi liền nhau, để chữ "không" đầu câu còn áp cho cả câu.
    for (const g of said.reduce((a, x) => { if (x.join && a.length) a[a.length - 1].push(x.t); else a.push([x.t]); return a; }, [])) {
      let s = say.phrase(g.join(", ")).replace(/[\s.,;]+$/, "").trim(); const k = normalizeVi(s).replace(/[^a-z0-9]+/g, " ").trim(); if (!k || keys.some(x => x.includes(k))) continue; for (let i = keys.length - 1; i >= 0; i--) if (k.includes(keys[i])) { keys.splice(i, 1); out.splice(i, 1); }
      if ((s.match(/\(/g) || []).length > (s.match(/\)/g) || []).length) s += ")"; keys.push(k); out.push(say.up(s));
    }
  }
  let text2 = ""; for (const s of out) { if ((text2 + s).length > MAX) break; text2 += (text2 ? "; " : "") + s; } return text2;
}

/**
 * Điền ô Sức khỏe một lần cho các đơn đã có trước khi web có ô này, lấy từ tin gốc, không có tin gốc thì từ ô Yêu cầu.
 * Chỉ điền ô đang trống; không đổi lần sửa, ngày sửa hay nội dung khách đang thấy.
 */
function fillHealth({ db, settings, audit }) {
  if (settings.getRaw("health_filled")) return;
  db.tx(() => {
    for (const [side, table] of [["dai_loan", "orders"], ["chau_au", "eu_orders"]]) {
      let n = 0;
      for (const o of db.all(`SELECT id, raw_text, requirements FROM ${table} WHERE health_text=''`)) { const t = healthOf(o.raw_text) || healthOf(o.requirements); if (t) { db.run(`UPDATE ${table} SET health_text=? WHERE id=?`, t, o.id); n++; } }
      if (n) audit.write(null, "Tự điền ô Sức khỏe từ tin gốc", `${n} đơn`, null, null, side);
    }
    settings.setRaw("health_filled", true);
  });
}

module.exports = { healthOf, fillHealth };
