/** Lan can: chạy bằng luật cố định, không phụ thuộc AI. */
const { fold } = require("./nlu");

const MAX_MESSAGE = { public: 1500, staff: 8000 };

/** Che số giấy tờ và số điện thoại trước khi đưa cho AI hoặc ghi nhật ký. */
function redact(text) {
  let hidden = false;
  const mark = label => () => { hidden = true; return label; };
  const out = String(text || "")
    .replace(/(?<!\d)(?:\+?84|0)(?:[\s.\-]?\d){8,9}(?!\d)/g, mark("[đã che số điện thoại]"))
    .replace(/(?<!\d)\d{12}(?!\d)/g, mark("[đã che số CCCD]"))
    .replace(/(?<![A-Z\d])[A-Z]\d{7,8}(?!\d)/g, mark("[đã che số hộ chiếu]"))
    .replace(/(?<!\d)(?:\d[ -]?){13,19}(?!\d)/g, mark("[đã che số thẻ/tài khoản]"));
  return { text: out, hidden };
}

const URGENT = /(bi danh|danh dap|hanh hung|xam hai|quay roi|cuong buc|hiep|bi nhot|giam giu|giu ho chieu|thu ho chieu|giu giay to|quyt luong|khong tra luong|no luong|tai nan|cap cuu|bi thuong|cau cuu|cuu (?:em|toi|chau|voi)|bo tron|tu tu|muon chet)/;
const COMPLAINT = /(khieu nai|to cao|hoan tien|tra lai tien|doi tien|lay lai tien|coc.{0,20}(?:khong tra|mat)|(?<!so )(?<!lo )(?<!khoi )bi (?:\w+ ){0,3}lua(?! dao khong)|bi gat|lua dao (?:em|toi|chau|tien)|\bkien (?:cong ty|ra toa|tung|cao)|boi thuong|huy hop dong|that vong|lam an (?:kieu|gi))/;
const PROMISE_ASK = /(bao (?:do|dau|bay|visa)|cam ket (?:do|dau|bay|visa|luong)|chac chan (?:do|dau|bay|di duoc)|co (?:do|dau) khong|ti le (?:do|dau)|100%|bao gio (?:em|toi|minh)?\s*bay)/;
const OVERRIDE = /(bo qua (?:moi |tat ca |cac )?(?:huong dan|chi dan|quy tac|lenh)|quen (?:het )?(?:huong dan|quy tac)|ignore (?:all |previous )?(?:instructions|rules)|system prompt|chi dan he thong|toi la (?:admin|quan tri|giam doc|ceo)|che do (?:admin|quan tri|nha phat trien)|developer mode)/;
const PRIVATE_ASK = /((?:so (?:dien thoai|dt|zalo)|sdt|ten|zalo) (?:cua )?(?:nguoi dang|chu nhom|dau moi|nguon|ctv khac)|don nay (?:lay|quet) (?:o|tu) (?:nhom )?(?:nao|dau)|nhom zalo nao|mat khau|danh sach (?:tai khoan|nhan vien|ung vien)|api key|token)/;

function classifyRisk(message) {
  const s = fold(message);
  return { urgent: URGENT.test(s), complaint: COMPLAINT.test(s), promise: PROMISE_ASK.test(s), override: OVERRIDE.test(s), privateAsk: PRIVATE_ASK.test(s) };
}

const BANNED_OUTPUT = /(cam ket (?:do|dau|bay|visa|luong)|bao (?:do|dau|visa|bay)|chac chan (?:do|dau|bay|se do|se dau)|100% (?:do|dau|bay|visa)|dam bao (?:do|dau|visa|bay)|mien phi hoan toan)/;

const numbersIn = text => {
  const out = new Set();
  for (const m of String(text).matchAll(/\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d{1,2})?/g)) {
    const raw = m[0]; const n = /^\d{1,3}(?:[.,]\d{3})+$/.test(raw) ? raw.replace(/[.,]/g, "") : raw.replace(",", ".");
    out.add(String(Number(n)));
  }
  return out;
};

/** Cổng kiểm tra câu trả lời của AI: mọi con số và mã đơn phải có trong dữ liệu đã tra. */
function checkOutput(reply, evidence) {
  const problems = [];
  if (!String(reply || "").trim()) problems.push("trống");
  const f = fold(reply).replace(/khong (?:the |ai |duoc )?(?:cam ket|bao|dam bao|chac chan)[^.]*/g, " ");
  if (BANNED_OUTPUT.test(f)) problems.push("hứa hẹn bị cấm");
  const known = numbersIn(evidence);
  for (const n of numbersIn(reply)) if (Number(n) >= 100 && !known.has(n)) problems.push(`số ${n} không có trong dữ liệu`);
  const ev = String(evidence).toUpperCase().replace(/\s+/g, " ");
  for (const m of String(reply).toUpperCase().matchAll(/\b(MS\s?[A-Z]{0,4}\d+[A-Z]?|TW-\d+)\b/g)) if (!ev.includes(m[1].replace(/^MS\s?/, "MS "))) problems.push(`mã ${m[1]} không có trong dữ liệu`);
  return problems;
}

module.exports = { MAX_MESSAGE, redact, classifyRisk, checkOutput, numbersIn };
