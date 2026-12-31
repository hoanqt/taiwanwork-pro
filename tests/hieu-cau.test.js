/** Ô tìm kiếm và trợ lý của web hai tab hiểu câu nói thường của người lao động. Bộ câu mẫu tự đặt ở tests/mau-cau.js. */
const test = require("node:test"), assert = require("node:assert/strict");
const HIEU = require("../public-hai-ben/hieu-cau.js"), CAU = require("./mau-cau"), { REGIONS, INDUSTRIES } = require("../server/constants"), EU = require("../server/europe/constants");
const { readTw, addEu, twoWays, otherCountry } = require("../server/agent/cau-noi");

const BANG = { dl: { mien: REGIONS, nganh: INDUSTRIES, rate: 810, nam: 2026 }, eu: { eu: true, nuoc: EU.COUNTRIES, nganh: EU.INDUSTRIES, rate: 30000, nam: 2026 } };
/** Đúng khi hiểu đủ mọi điều, không thêm điều khách không nói, và chỉ hỏi lại khi câu có hai nghĩa. */
function sai([ben, cau, muon, hoi]) {
  const r = HIEU.hieu(cau, BANG[ben]), got = r ? { ...r.ai, ...r.loc } : {}, bad = [];
  for (const k of new Set([...Object.keys(muon), ...Object.keys(got)])) if (got[k] !== muon[k]) bad.push(`${k}: ra ${got[k]}, phải là ${muon[k]}`);
  if ((r && r.hoi && r.hoi.khoa) !== hoi && (hoi || (r && r.hoi))) bad.push("hỏi lại"); return bad.length ? `${ben} | ${cau} | ${bad.join("; ")}` : "";
}

test("Hiểu câu nói thường: bộ mẫu từ 60 câu, đúng từ 90% trở lên", () => {
  assert.ok(CAU.length >= 60, `có ${CAU.length} câu`); const loi = CAU.map(sai).filter(Boolean);
  assert.ok(loi.length <= CAU.length * 0.02, `đúng ${CAU.length - loi.length}/${CAU.length}\n${loi.join("\n")}`);
});

test("Tìm bằng tên việc, tên nơi như cũ thì không bị hiểu thành câu nói; chữ trống, chữ lạ không làm hỏng ô tìm", () => {
  for (const q of ["", " ", "???", "a", "😀", "x".repeat(3000), "<script>"]) { const r = HIEU.hieu(q, BANG.dl); assert.ok(r === null || !Object.keys({ ...r.ai, ...r.loc }).length, q.slice(0, 20)); }
});

test("Chữ có hai nghĩa thì hỏi lại đúng một câu, kèm hai lựa chọn; nói rõ rồi thì không hỏi", () => {
  const h = twoWays("em trai 30 tủi muốn đi hàn"); assert.match(h.say, /thợ hàn, hay muốn đi Hàn Quốc/); assert.equal(h.choices.length, 2);
  for (const c of [...h.choices, "nam 30 tuổi làm thợ hàn", "đi Hàn Quốc", "nữ 25 tuổi làm điện tử"]) assert.equal(twoWays(c), null, c);
  assert.equal(otherCountry("nam 30 tuổi đi Ba Lan"), "Ba Lan"); assert.equal(otherCountry("nam 30 tuổi đi Đài Trung"), "");
});

test("Trợ lý hiểu cùng câu như ô tìm kiếm, bên Đài Loan và bên Châu Âu", () => {
  const { set } = readTw("con trai hai lăm tuổi cao m bảy muốn làm điện tử", { rate: 810 }); assert.deepEqual([set.gender, set.age, set.height, set.industry], ["Nam", 25, 170, "Điện tử"]);
  const eu = addEu("chị 40 tuổi muốn đi ba lan làm nông", {}); assert.deepEqual([eu.gender, eu.age, eu.country, eu.industry], ["Nữ", 40, "Ba Lan", "Nông nghiệp"]);
});
