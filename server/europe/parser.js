/**
 * Đọc tin tuyển dụng châu Âu thành đơn có cấu trúc. Dùng chung cho tin Zalo, chữ dán vào và chữ lấy từ ảnh, PDF, Word, Excel.
 * Tin không ghi thì để trống, không đoán. Dòng chưa biết xếp vào đâu thì trả lại trong `leftover` để cán bộ xem, không bỏ im.
 * Tin mục có thể viết "Nhãn: nội dung", nằm trong bảng (hai cột cách nhau bằng tab), hoặc không có dấu gì ("Độ tuổi Từ 20 đến 50 tuổi").
 */
const { parseOrder, stripContacts, stripStickers, jobName, normalizeVi, hasWord } = require("../parser");
const { COUNTRY_KEYS, CITY_KEYS, INDUSTRY_KEYS } = require("./constants");
const { tradesOf, tradeHead, headless, tradeLine, shortName, thousands, people } = require("./trades");
const say = require("../wording");

/** Bỏ dấu mà giữ nguyên độ dài, để vị trí tìm được trong bản không dấu cũng là vị trí trong tin gốc. "3 năm" không được đọc thành "3 nam". */
const flat = s => String(s).replace(/(?<!\p{L})năm(?!\p{L})/giu, "nxm").replace(/[\s\S]/g, c => { const n = normalizeVi(c); return n.length === 1 ? n : " "; });
/** Bỏ gạch đầu dòng, biểu tượng ở hai đầu, dấu ngoặc mở mà không đóng. */
const tidy = s => { const t = String(s || "").replace(/^[^\p{L}\p{N}(≥≤><€$]+/u, "").replace(/[^\p{L}\p{N})%€$!?.…]+$/u, "").replace(/[ \t]+/g, " ").trim(); return t.startsWith("(") && !t.includes(")") ? t.slice(1).trim() : t; };
const cut = (s, n) => (s.length <= n ? s : `${s.slice(0, n).replace(/\s+\S*$/, "")}…`);
const up = s => s.charAt(0).toUpperCase() + s.slice(1);

/** [ô, tên mục đã bỏ dấu, nhãn viết lại cho gọn]. Mục dài đứng trước mục ngắn. */
const LABELS = [
  ["deadline", "thoi gian (?:nhan|chot|nop) ho so|(?:thoi )?han (?:cuoi |chot )?(?:nop |nhan |dang ky )?(?:ho so|dang ky|form|don)|(?:thoi )?han nop|han chot|nhan ho so (?:den|toi)(?: het)?(?: ngay)?|chot (?:ho so|form|don)(?: ngay)?|deadline", "Hạn nộp hồ sơ"],
  ["approval", "so phieu(?: (?:tra loi|chap thuan|dang ky))?|phieu (?:tra loi|chap thuan)(?: so)?|(?:so )?cong van", "Số phiếu"],
  ["docs", "(?:thanh phan |danh muc |cac )?(?:ho so|giay to)(?: (?:du tuyen|xuat canh|yeu cau|ca nhan|dang ky|xin visa|can thiet|khi tham gia(?: don hang)?|can chuan bi|chuan bi|can nop|can co|phai nop|can|bao gom|gom co|gom|chung))*", "Hồ sơ"],
  ["employer", "ten (?:chu su dung(?: lao dong)?|nguoi su dung lao dong|chu|trang trai|nha may|cong ty|don vi tiep nhan)|chu su dung(?: lao dong)?|nguoi su dung lao dong|nha tuyen dung|don vi (?:tiep nhan|su dung lao dong)|cong ty (?:tiep nhan|su dung lao dong)|chu trang trai|csd", "Chủ sử dụng"],
  ["employerSep", "cong ty|cty|nha may|xi nghiep|trang trai|chu", "Chủ sử dụng"],
  ["country", "(?:nuoc|quoc gia)(?: (?:lam viec|den|tiep nhan))?|thi truong", "Nước"],
  ["place", "(?:dia (?:diem|chi)|diem(?= lam))(?: (?:lam viec|noi lam viec|cong ty|nha may))?|noi lam(?: viec)?|khu vuc(?: lam viec)?|thanh pho|lam viec tai", "Nơi làm"],
  ["trade", "nganh nghe(?: tuyen dung)?|nganh|nghe(?: nghiep)?|don hang|ten don(?: hang)?|loai hinh", "Ngành nghề"],
  ["job", "(?:(?:noi )?dung|mo ta|chi tiet)(?: (?:cong viec|cv))?(?: chi tiet)?|cong viec(?: (?:cu the|chinh|la))?|vi tri(?: (?:tuyen dung|cong viec|can tuyen))?", "Công việc"],
  ["jobSep", "cv", "Công việc"],
  ["gender", "gioi tinh", "Giới tính"],
  ["slots", "chi tiet tuyen dung|so luong(?: (?:can )?tuyen(?: dung)?| lao dong| nguoi)?|sl|chi tieu|can tuyen|so nguoi|so ld", "Số lượng"],
  ["slotsSep", "tuyen(?: dung)?", "Số lượng"],
  ["age", "(?:do )?tuoi", "Độ tuổi"],
  ["body", "ngoai hinh|the hinh|the luc|(?:chieu )?cao|can nang|chieu cao,? can nang", "Ngoại hình"],
  ["overtime", "(?:luong |tien |che do )?(?:lam them(?: gio)?|tang ca)(?: ?/ ?tang ca)?|tca", "Làm thêm"],
  ["income", "(?:tong )?thu nhap(?: (?:binh quan|du kien|hang thang))?|thuc (?:linh|nhan)", "Thu nhập"],
  ["salary", "(?:muc )?(?:luong|tien luong)(?: (?:co ban|cung|thang|chinh thuc|khoi diem|net|gross|sau thue|truoc thue))*(?: ?/ ?thang)?|lcb", "Lương"],
  ["hours", "(?:thoi gian|gio|ca|thoi gio) lam(?: viec)?(?: (?:co ban|hang ngay))?|thoi gian lv", "Giờ làm"],
  ["depart", "(?:thoi gian )?(?:du kien )?(?:ngay )?(?:xuat canh|bay)(?: du kien)?|thoi gian (?:cho|xu ly) (?:bay|visa|ho so)|du kien", "Dự kiến bay"],
  ["contract", "(?:thoi han |thoi gian |loai )?hop dong(?: (?:lao dong|lam viec))?|thoi han(?: (?:lam viec|visa))?|hd|visa", "Hợp đồng"],
  ["meal", "an uong|(?:tien|che do|chi phi) an|bua an", "Ăn uống"],
  ["mealSep", "an", "Ăn uống"],
  ["housing", "(?:dieu kien |che do )?(?:an(?:,| va)? ?o|sinh hoat)|(?:cho|noi|nha) (?:an,? )?o(?: va an uong)?|ky tuc xa|ktx", "Chỗ ở"],
  ["flight", "(?:tien |chi phi )?ve may bay|(?:chi phi )?di lai", "Vé máy bay"],
  ["language", "(?:trinh do )?(?:ngoai ngu|tieng anh|ngon ngu)", "Ngoại ngữ"],
  ["fee", "(?:tong |cac )?(?:chi phi|phi)(?: (?:xuat canh|dich vu|di|tron goi|tong|nguoi lao dong(?: phai)? nop|ld nop|ho so|xuat khau lao dong))*|tien (?:ky quy|dat coc|coc)|ky quy|dat coc|tien do (?:thanh toan|dong phi|nop phi)|lo trinh (?:dong|nop)(?: phi| tien)?|(?:phi |hoa hong )(?:ctv|cong tac vien|nguon)|hoa hong(?: ctv)?|ctv|chiet khau", "Chi phí"],
  ["interviewDate", "(?:ngay|lich|thoi gian) (?:thi tuyen|thi|phong van|pv|xet tuyen)", "Ngày phỏng vấn"],
  ["interview", "hinh thuc(?: (?:tuyen(?: dung| chon)?|thi(?: tuyen)?|phong van))?|cach (?:thuc )?tuyen|thi tuyen|phong van|pv", "Hình thức tuyển"],
  ["welfare", "(?:cac )?(?:che do|quyen loi|phuc loi)(?: (?:khac|bao hiem|phuc loi|dai ngo|duoc huong|lao dong))*|(?:thue va )?bao hiem|ho tro tu chu(?: su dung)?(?: lao dong)?", "Chế độ"],
  ["require", "doi tuong(?:(?:,| va)? tieu chuan)?(?: tuyen (?:dung|chon))?|(?:cac )?(?:yeu cau|dieu kien|tieu chuan)(?: (?:khac|chung|tuyen dung|tuyen chon|cong viec|doi voi (?:nguoi )?lao dong|ung vien|lao dong|co ban))*|suc khoe|thi luc|the luc|kinh nghiem(?: lam viec)?|tay nghe|trinh do(?: (?:van hoa|hoc van|tay nghe))?|hoc van|bang cap", "Yêu cầu"],
  ["note", "(?:ghi chu|luu y)(?: khac)?", "Ghi chú"]
];
/** Chữ trong ảnh hay bị dính liền ("Sốlượng tuyển"), nên khoảng trắng trong tên mục là không bắt buộc. */
const loose = re => re.replace(/ /g, "\\s*");
const LEAD = "[^a-z0-9]*(?:(?:\\d{1,2}|[ivx]{1,4}|[a-h])\\s?[.,)/\\]:|_-]+[^a-z0-9]*|\\d{1,2}[^a-z0-9]+(?=[a-z]))?";
const LABEL_RE = LABELS.map(([key, re, name]) => ({ key: key.replace("Sep", ""), name, sep: /Sep$/.test(key), re: new RegExp(`^(${LEAD})(${loose(re)})(?![a-z0-9])`) }));
const ANY = LABELS.map(l => loose(l[1])).join("|"), INLINE = new RegExp(`(?:[.;,|•]|\\s[-–]|\\s{2,}|\\t)\\s*(?=(?:${ANY})\\s*[:：])`, "g");

/** Bỏ số thứ tự ở đầu ý: "3. ", "4) ". "2/4 lao động biết lái xe" thì giữ. */
const unNumber = s => s.replace(/^\W*\d{1,2}\s*(?:[.,)](?!\d)|\/(?=\s))\s*/u, "");
/** Nhận tên mục ở đầu dòng. Không có dấu ngăn cách thì chỉ nhận khi phần sau bắt đầu bằng chữ hoa hoặc số, để không cắt nhầm câu văn. */
function labelOf(line) {
  const f = flat(line); let best = null;
  for (const l of LABEL_RE) { const m = l.re.exec(f); if (m && (!best || m[0].length > best.end)) best = { ...l, end: m[0].length, at: m[1].length }; }
  if (!best) return null;
  const rest = line.slice(best.end), cell = /^[^\t:：]{0,30}\t/.exec(rest); // ô bên trái của bảng ghi hai ý: "Ngành nghề, công việc"
  if (cell && !best.sep) return { key: best.key, name: best.name, label: tidy(line.slice(best.at, best.end)), value: tidy(rest.slice(cell[0].length)), strong: true };
  const sep = /^\s*(?:\([^)]*\)\s*)?(?:[:：=]|\t|\s{3,}|\s?[-–]\s)\s*/u.exec(rest);
  if (sep) return { key: best.key, name: best.name, label: tidy(line.slice(best.at, best.end)), value: tidy(`${(/\([^)]*\)/.exec(sep[0]) || [""])[0]} ${rest.slice(sep[0].length)}`), strong: true };
  if (best.sep) return null;
  if (!tidy(rest)) return { key: best.key, name: best.name, value: "", strong: true };
  if (/^\s+["“(]?[\p{Lu}\d≥>]/u.test(rest) || /^\s+(?:từ|dưới|trên|khoảng|không|theo|miễn phí|tự túc|bao)(?!\p{L})/iu.test(rest)) return { key: best.key, name: best.name, end: best.end, value: tidy(["interview", "overtime", "flight", "hours"].includes(best.key) ? line : rest), strong: false };
  return { key: best.key, name: best.name, value: tidy(line), strong: false, sentence: true };
}

/**
 * Bảng có cột số thứ tự mà ảnh đọc dính vào tên mục, kèm vạch kẻ đọc ra chữ I, l: "2 ILương cơ bản", "4 Nội dung công việc", "8 |Thời gian xuất cảnh". Bỏ số và vạch đó.
 * Chỉ làm khi từ ba dòng như vậy trở lên. "2 Nam", "10 Thợ hàn" không phải tên mục nên giữ nguyên số.
 */
const ROW_NO = /^[^\p{L}\d\n]*\d{1,2} +([|¦!\][/][ \t]?|[Il1](?=\p{Lu}))?(?=\p{Lu})/u;
function dropRowNo(text) {
  const lines = String(text).split("\n"), keys = new Set(), rows = lines.map(l => {
    const m = ROW_NO.exec(l); if (!m) return l; const rest = l.slice(m[0].length).replace(/^(\p{Lu}\p{Ll}+ )(\p{Ll}) (?=\2\p{Ll})/u, "$1"), k = labelOf(rest); // "Thời g gian"
    if (!k || k.key === "gender") return m[1] ? rest : l; keys.add(k.key);
    return k.strong || !/^\s+[\p{Lu}\d]/u.test(rest.slice(k.end)) ? rest : `${rest.slice(0, k.end)}: ${rest.slice(k.end).trim()}`;
  });
  return keys.size < 3 ? text : rows.join("\n");
}

/** Tiêu đề gộp nhiều mục, không mang nội dung: "1. Ngành nghề, số lượng, mức lương và yêu cầu:", "II. THÔNG TIN LƯƠNG VÀ CÁC CHẾ ĐỘ". */
const HEADING = new RegExp(`^${LEAD}(?:thong tin\\s+)?(?:${ANY})(?:[\\s,.&+/]*(?:va\\s+)?(?:cac\\s+)?(?:${ANY}))+[^a-z0-9]*(?:\\(?net\\)?)?[^a-z0-9]*$`), WELFARE_HEAD = /che do|quyen loi|phuc loi/;

/** Dòng tiêu đề giấy tờ hành chính, chữ ký, nơi nhận: không mang thông tin đơn. */
const PAPERWORK = /cong hoa xa hoi|doc lap\s*[-–]?\s*tu do|^\W*giay phep|thong bao tuyen|^\W*thong bao$|can cu (?:phieu|cong van|hop dong|luat)|cuc quan ly lao dong|^\W*(?:stt|tt)\b|noi nhan|tong giam doc|^\W*giam doc|ky ten|dong dau|^\W*lao dong di lam viec|^\W*(?:ha noi|tp|hcm)[^\n]{0,20}ngay\s*\d|^\W*trang \d|kinh gui|tran trong|cam on|^\W*(?:[ivx\d]{1,3}\W+)?(?:noi dung|chi tiet|thong tin)(?: (?:chi tiet|don hang|tuyen dung|tong quan))?\W*$|^\W*phap ly\b|\.(?:pdf|docx?|xlsx?|jpe?g|png)\b|^\W*tb chuong trinh|^\W*ngay \d{1,2} thang \d{1,2} nxm ?\d{4}|^\W*(?:phong )?doi ngoai chau au\W*$|^\W*hang muc\b|^\W*(?:\d\W+)?thong tin t\w{1,3} quan\W*$/;
/** Câu mời gọi, không phải điều kiện của đơn. */
const PROMO = /^\W*(?:tuyen gap|can gap|hot+|moi|co hoi|dang ky ngay|nhanh tay|inbox|ib|em can|ae|anh em|cac bac|ctv)\W*(?:[^:]{0,60})$/;
const DOC_WORD = /ho chieu|passport|ly lich tu phap|\blltp\b|kham suc khoe|so yeu ly lich|\bsyll\b|khai sinh|can cuoc|\bcccd\b|\bcmnd\b|(?:anh|hinh)(?: the)?\s*\d\s*[x,.]|anh the|ket hon|so ho khau|\bshk\b|xac nhan (?:thong tin )?cu tru|bang cap|bang lai|giay phep lai xe|chung chi|cong chung|ban sao|don xin|giay uy quyen/;
/** Dòng không có tên mục thì xếp theo từ khóa có trong dòng. */
const GUESS = [
  ["fee", /hoa hong|\bhh\b|\bctv\b|\bcoc\b|ky quy|(?:tong |chi )phi\b|(?<!mien )(?<!le )\bphi\b(?! (?:nha|an|ve))/], ["people", /\d{1,3}\s*(?:nam|nu|nguoi|lao dong|ld|cn|cong nhan|tho)(?![a-z])(?! kinh)|\d{2}\s*(?:-|–|den|toi)\s*\d{2}\s*(?:tuoi|t)\b|tuoi\s*:?\s*(?:tu |duoi |tren |toi da )?\d{2}|\d{2}\s*tuoi|\b1m\d|\d{2}\s*kg|^\W*(?:nam|nu)(?:\s*(?:,|\/|va|&)?\s*(?:nam|nu))?\W*$/],
  ["income", /thu nhap|thuc (?:linh|nhan)/], ["salary", /(?<!(?:tang|phieu|co|tra|bang) )\bluong\b|(?:\d|€)\s*(?:eur|euro|€|pln|zloty|huf|ron|lei|czk|usd)(?![a-z])/], ["hours", /\d\s*(?:h|tieng|gio)\s*(?:\/|moi|mot|1)\s*(?:1 )?ngay|\d\s*(?:ngay|buoi)\s*\/\s*tuan/], ["overtime", /tang ca|lam them/],
  ["meal", /(?:tu tuc|tu lo|ho tro|bao) (?:tien )?an(?! o)(?![a-z])|an (?:trua|uong|tu tuc|tu lo)|tien an/], ["housing", /(?:bao|cho|noi|nha|lo) (?:an )?(?:o|nha o)\b|ky tuc xa|\bktx\b|bao an o|mien phi (?:nha )?o\b|\bo mien phi/], ["flight", /ve may bay|luot (?:di|ve)/], ["depart", /(?<!cam )(?<!truoc khi )xuat canh|bay (?:sau|du kien)|du kien bay|thoi gian bay/],
  ["interview", /phong van|xet (?:duyet |tuyen )?ho so|thi tay nghe|khong (?:can )?thi\b/], ["language", /ngoai ngu|tieng anh|biet tieng/], ["contract", /hop dong|\bhd \d|\bthe cu tru|gia han/], ["require", /suc khoe|kinh nghiem|tien an|hinh xam|deo kinh|cham chi|tay nghe|uu tien|vo chong|bang lai/], ["welfare", /bao hiem|nghi (?:le|phep)|theo luat lao dong/]
];

/** Sửa các chỗ máy hay đọc sai khi lấy chữ từ ảnh. Chỉ sửa cụm chắc chắn, không động vào tên riêng và con số tiền. */
const OCR_FIX = [
  [/(?<!\p{L})tuyến(?=\s*(?:dụng|chọn|gấp|\t|\n|$)|\s*[:.])/giu, m => (m[0] === "T" ? (m === "TUYẾN" ? "TUYỂN" : "Tuyển") : "tuyển")], [/((?:Hình thức|Số\s*lượng|dự|trúng|thi)\s*)tuy[ếêế]n/giu, "$1tuyển"], [/tu(?:ố|õ|ó)i(?!\p{L})/gu, "tuổi"], [/(?<!\p{L})kế từ/gu, "kể từ"], [/ti[êe]n án/gu, "tiền án"], [/hợp đ[ôo]ng/giu, m => `${m.slice(0, -4)}đồng`], [/đ[ãẩậ]y đủ/gu, "đầy đủ"], [/yêu c[âãàạ]u/gu, "yêu cầu"], [/Yêu c[âãàạ]u/gu, "Yêu cầu"],
  [/(?<!\p{L})[l1|](?=erapetra)/giu, "I"], [/(?<!\p{L})Jias duyệt/gu, "Xét duyệt"], [/(?<!\d)1(0[1-9])(?=\s*tháng(?!\s*\d))/gu, "$1"], [/tối thi(?:ếu|êu|\s(?=\s*\d))/gu, "tối thiểu "], [/có thế gia/gu, "có thể gia"], [/(?<!\p{L})Về máy bay/gu, "Vé máy bay"], [/(?<!\p{L})về máy bay/gu, "vé máy bay"], [/lượt di(?!\p{L})/gu, "lượt đi"], [/lượt v[ẽê](?!\p{L})/gu, "lượt về"], [/tr[ốôõ]ng trọt/gu, "trồng trọt"], [/(nặng[^\d\n]{0,12}\d{2})\s*[6g9q](?=\s|$|[.,])/giu, "$1kg"], [/(\d)\s*(?:EUR|euro)[,.](?=tháng)/giu, "$1 EUR/"], [/HY\s*L(?:Ạ?\s*P|Ạ)?(?=\s*(?:\n|$|\t))/gu, "HY LẠP"], [/ngầy/gu, "ngày"]
];
const fixOcr = text => OCR_FIX.reduce((t, [re, to]) => t.replace(re, to), String(text || "").normalize("NFC")).replace(/^[ẼÊĒEFIĐØ=»«®©¢°]\s(?=\p{Lu}\p{Ll})/gmu, "- ").replace(/^TUYẾN(?=\s)/gmu, "TUYỂN");

// ---------- Bảng ----------
const isIndex = c => /^\W*(?:\d{0,3}|stt|tt)\W*$/i.test(normalizeVi(c));
const cellLabel = c => { const l = c && c.length <= 60 && labelOf(`${c}:`); return l && !l.value ? l : null; };
/** Bảng nhiều cột: mỗi hàng (hoặc mỗi cột) là một đơn. Bảng hai cột "mục – nội dung" thì là một đơn. Trả về các đoạn chữ; đoạn là đơn riêng thì order = true. */
function readTable(rows) {
  rows = rows.map(r => r.map(c => c.trim())); const width = Math.max(...rows.map(r => r.length)); let cols = [...Array(width).keys()];
  if (width > 2 && rows.filter(r => isIndex(r[0] || "")).length >= Math.max(1, rows.length - 1)) { cols = cols.slice(1); }
  rows = rows.map(r => cols.map(k => r[k] || ""));
  const trades = tradeHead(rows) && tradesOf(rows); if (trades) return [...rows.slice(0, tradeHead(rows).at).map(r => ({ text: r.filter(Boolean).join(" ") })), { trades }];
  const cut = headless(rows, isTrade); if (cut) return cut.map(text => ({ order: true, text }));
  const head = rows.findIndex(r => r.filter(cellLabel).length >= 3 && r.filter(Boolean).length >= 3), heads = head >= 0 ? rows[head] : [];
  if (head >= 0 && rows.slice(head + 1).some(r => r.filter(Boolean).length >= 3)) {
    const before = rows.slice(0, head).map(r => r.filter(Boolean).join(" ")).filter(Boolean).join("\n"), out = before ? [{ text: before }] : []; let prev = [];
    for (const r of rows.slice(head + 1)) {
      const n = r.filter(Boolean).length; if (!n) continue; if (n < 3) { out.push({ text: r.filter(Boolean).join(" ") }); continue; }
      // Ô gộp trong Excel chỉ có chữ ở hàng đầu: nước, nơi làm, chủ của hàng trên áp cho hàng dưới.
      prev = r.map((c, k) => c || (["country", "place", "employer", "docs", "contract"].includes((cellLabel(heads[k]) || {}).key) ? prev[k] || "" : "")); out.push({ order: true, text: prev.map((c, k) => (c ? (heads[k] ? `${heads[k]}: ${c}` : c) : "")).filter(Boolean).join("\n") });
    }
    return out;
  }
  const named = rows.filter(r => cellLabel(r[0])), values = cols.slice(1).filter((_, k) => new Set(named.filter(r => r[k + 1]).map(r => r[0])).size >= 4).map((_, k) => k + 1).filter(k => named.filter(r => r[k]).length >= 4);
  if (named.length >= 4 && new Set(values).size >= 2) return [...new Set(values)].map(k => ({ order: true, text: rows.filter(r => r[k]).map(r => (r[0] ? `${r[0]}: ${r[k]}` : r[k])).join("\n") }));
  // Ô tên mục gộp nhiều hàng, hoặc hàng nối tiếp không có tên mục: nội dung nối vào mục ở trên.
  const out = []; for (const r of rows) { const c = r.filter(Boolean), last = out[out.length - 1]; if (!c.length) continue; if (last && last.length > 1 && (!r[0] || r[0] === last[0]) && (r[0] ? c.length > 1 : true)) last.push(...(r[0] ? c.slice(1) : c)); else out.push(c); }
  return [{ text: out.map(c => (c.length > 1 ? `${c[0]}\t${c.slice(1).join("; ")}` : c[0])).join("\n") }];
}
const isTrade = c => /(?:^|[^a-z])(?:tho|cong nhan|nhan vien|lao dong|dau bep|phu bep|doc cong|tai xe|lai xe|phu ho|dieu duong)(?![a-z])/.test(flat(c)) || !!industryOf(c);
/** Gom các dòng có tab đứng liền nhau thành bảng. \f là chỗ sang trang. Trả về từng trang: chữ thường, các đơn đọc từ bảng mỗi hàng một đơn, và các nghề đọc từ bảng nghề của thông báo (trades). */
function pagesOf(text) {
  return String(text).split("\f").map(page => {
    const out = [], orders = [], trades = []; let table = null; const flush = () => { if (table) for (const b of readTable(table)) if (b.trades) trades.push(...b.trades); else (b.order ? orders : out).push(b.text); table = null; };
    for (const l of page.split(/\r?\n/)) { const cells = l.split("\t"); if (cells.filter(c => c.trim()).length > 1 || (table && cells.length > 2)) (table = table || []).push(cells); else { flush(); out.push(l.replace(/\t/g, " ")); } }
    flush(); return { raw: page, text: out.join("\n"), orders, trades };
  }).filter(p => p.text.trim() || p.orders.length || p.trades.length);
}

// ---------- Một tin có mấy đơn ----------
const SIGNALS = [/\bluong\b|thu nhap|\d\s*(?:eur|euro|€|pln|huf|ron|czk)(?![a-z])|€/, /so luong|\bsl\b|can tuyen|\btuyen\b|\d+\s*(?:nam|nu|nguoi|lao dong)\b/, /chu su dung|cong ty|nha may|trang trai|dia diem|noi lam/, /tuoi|chieu cao|can nang|1m\d/, /cong viec|nganh nghe|hop dong|lam viec|gio lam|don hang/, /cho o|an o|nha o|ve may bay|xuat canh|visa|ho so/];
const signals = t => { const n = normalizeVi(t); return SIGNALS.filter(r => r.test(n)).length; };
const nameWord = c => normalizeVi(c).replace(/\s+/g, "\\s+");
const COUNTRY_LINE = new RegExp(`^[^a-z0-9]*(?:\\d{1,2}\\s*[.)/:-]\\s*)?(?:don(?: hang)?\\s*|di\\s*|nuoc\\s*|thi truong\\s*)?(${Object.keys(COUNTRY_KEYS).map(nameWord).join("|")})(?![a-z])`);
const STARTERS = [
  l => /^[^a-z0-9]*(?:ms|ma(?: so| don)?)\s*[-:.]?\s*[a-z]{0,4}[-.]?\d{1,6}(?![a-z0-9])/.test(l), l => /^[^a-z0-9]*don\s*(?:hang\s*)?(?:so\s*)?\d{1,2}\s*[:.)\-–]/.test(l),
  l => /^[^a-z0-9]*(?:\d{1,2}\s*[.)|]?\s*)?(?:ten )?chu su dung/.test(l), l => COUNTRY_LINE.test(l) && l.length < 90, l => /^[^a-z0-9]*(?:\d{1,2}\s*[.)]\s*)?(?:ten don(?: hang)?|don hang|nganh nghe|vi tri(?: tuyen dung)?|cong viec)\s*[:\t]/.test(l)
];
/** Dòng đầu của một thông báo: "THÔNG BÁO TUYỂN DỤNG LAO ĐỘNG ĐI HY LẠP", "ĐƠN HÀNG BA LAN - chế biến thịt gà". */
const NOTICE = new RegExp(`^[^a-z0-9]*(?:thong bao|tin tuyen|can tuyen|tuyen|don hang)(?![a-z]).*?(?<![a-z])(?:${Object.values(COUNTRY_KEYS).flat().map(k => k.replace(/ /g, "\\s+")).join("|")})(?![a-z])`);
/** Vị trí các thông báo dán liền nhau. Hai dòng tiêu đề của cùng một thông báo thì gộp lại: phần nào chưa đủ nội dung thì thuộc về phần sau. */
function noticesIn(lines, f) {
  const at = []; let from = null; const found = f.map((l, i) => (l.length < 130 && NOTICE.test(l) ? i : -1)).filter(i => i >= 0);
  found.forEach((i, k) => { if (from === null) from = i; if (signals(lines.slice(from, found[k + 1] ?? lines.length).join("\n")) >= 4) { at.push(from); from = null; } }); return from === null ? at : [];
}
/** Dòng dùng chung cho mọi đơn trong tin, thường viết ở cuối: hồ sơ, phí, hạn nộp. */
const SHARED = ["docs", "deadline", "fee"];

function splitText(text) {
  const lines = text.split("\n"), f = lines.map(flat);
  const numbered = []; for (const [i, l] of f.entries()) { const m = /^[^a-z0-9]*(\d{1,2})\s*[.)/]\s*\S/.exec(l); if (m && Number(m[1]) === numbered.length + 1 && !DOC_WORD.test(l.slice(0, 24))) numbered.push(i); }
  // "1. Thông tin tổng quan", "2. Quyền lợi": số thứ tự của các mục, không phải của các đơn.
  if (numbered.filter(i => HEADING.test(f[i]) || PAPERWORK.test(f[i]) || (labelOf(lines[i]) || {}).value === "").length * 2 >= numbered.length) numbered.length = 0;
  const ways = [...STARTERS.map(t => f.map((l, i) => (t(l) ? i : -1)).filter(i => i >= 0)), noticesIn(lines, f), numbered];
  for (const at of ways) {
    if (at.length < 2) continue;
    const parts = at.map((s, k) => lines.slice(s, at[k + 1] ?? lines.length)), marks = parts.map(p => (p.join("\n").length >= 25 ? signals(p.join("\n")) : 0));
    if (marks.some(n => n < 2) || marks.filter(n => n >= 3).length * 2 < parts.length) continue;
    const labels = parts.map(p => p.map(l => (labelOf(l) || {}).key)), tail = parts[parts.length - 1], cutAt = labels[labels.length - 1].findIndex((k, i) => i > 0 && (/^[^a-z]*[a-z ]{4,30} chung\b/.test(flat(tail[i])) || (SHARED.includes(k) && !labels.slice(0, -1).some(o => o.includes(k)))));
    const shared = cutAt > 0 ? tail.splice(cutAt) : [];
    return { common: [...lines.slice(0, at[0]), ...shared].join("\n"), parts: parts.map(p => p.join("\n")) };
  }
  return { common: "", parts: [text] };
}

const tradeText = j => [`Ngành nghề: ${j.name}`, j.slots && `Số lượng: ${j.slots} ${j.gender}`, ...j.pay.map(p => `Lương: ${p.text}${p.extra ? ` (${p.extra})` : ""}`), j.income && `Thu nhập: ${j.income}`, j.age && `Độ tuổi: ${j.age}`, ...j.rest.map(x => `Yêu cầu: ${x}`)].filter(Boolean).join("\n");
/** Tách tin thành từng đơn. Trả về { orders: [chữ của từng đơn], common: phần chung }. Tin không phải đơn tuyển dụng thì orders rỗng. */
function splitEu(raw) {
  const text = dropRowNo(stripStickers(String(raw || "").normalize("NFC").replace(/\u00a0/g, " ").replace(/\u200b/g, ""))), pages = pagesOf(text), rows = pages.flatMap(p => p.orders);
  // Bảng nghề nằm trong một thông báo: cả thông báo là một đơn. Bảng nghề đứng một mình thì mỗi hàng là một đơn.
  if (!rows.length && pages.some(p => p.trades.length)) {
    const alone = pages.every(p => signals(p.text) < 2); if (alone) return { orders: pages.flatMap(p => p.trades.map(j => tradeText(j))), common: pages.map(p => p.text).filter(t => t.trim()).join("\n") };
    const sheets = []; for (const p of pages) { if (p.trades.length && (!sheets.length || pagesOf(sheets[sheets.length - 1])[0].trades.length)) sheets.push(p.raw); else if (sheets.length) sheets[sheets.length - 1] += `\n${p.raw}`; else sheets.push(p.raw); } return { orders: sheets, common: "" };
  }
  if (rows.length) return { orders: rows, common: pages.map(p => p.text).filter(t => t.trim()).join("\n") };
  // Mỗi trang là một thông báo riêng, hoặc cả tệp là một thông báo dài nhiều trang.
  const sheets = []; for (const p of pages) { const own = signals(p.text) >= 4 && /so luong|can tuyen|\btuyen\b/.test(normalizeVi(p.text)); if (own && sheets.length && signals(sheets[sheets.length - 1]) >= 3) sheets.push(p.text); else if (sheets.length) sheets[sheets.length - 1] += `\n${p.text}`; else sheets.push(p.text); }
  const orders = [], common = [];
  for (const p of sheets) { if (p.trim().length < 30 || signals(p) < 3) continue; const s = splitText(p); if (s.parts.length > 1) { orders.push(...s.parts); common.push(s.common); } else orders.push(...s.parts); }
  return { orders, common: orders.length > 1 && common.length === 1 ? common[0] : "" };
}

// ---------- Đọc một đơn ----------
/** Tin viết liền không dấu phẩy: "cần 10 thợ hàn lương 45.000 CZK bao ở hợp đồng 2 năm". Cắt trước mỗi ý mới. */
function ideas(part) {
  const f = flat(part), at = [...f.matchAll(/(?<=[a-z0-9)%€] )(?<!(?:khong|ko|co|va|duoc|muc|tong|theo|het|tien|gia han) )(?:(?:muc )?luong|tong thu nhap|thu nhap|tuoi (?:tu |duoi )?\d|hop dong \d|bao (?:an|o)(?![a-z])|tang ca|bay sau|phong van|thi tay nghe|phi \d)/g)].map(m => m.index);
  return at.length ? [0, ...at].map((s, k) => part.slice(s, at[k] ?? part.length)) : [part];
}
/** "Lương 700 EUR/tháng, làm 8 giờ/ngày, bao ở": các ý sau dấu phẩy thuộc ô khác thì chuyển sang ô đó. */
const SPREAD = ["hours", "overtime", "housing", "meal", "flight", "contract", "depart", "interview", "language", "people"];
function spread(list) {
  return list.flatMap(s => {
    if (!["salary", "contract", "hours"].includes(s.key) || !s.value) return [s]; const [first, ...more] = s.value.split(/,\s+|;\s*/), out = [{ ...s, value: first }]; let last = out[0];
    for (const part of more) { const g = GUESS.find(([, re]) => re.test(flat(part))); if (g && g[0] !== s.key && SPREAD.includes(g[0])) out.push(last = { key: g[0], name: "", value: tidy(part), items: [], guessed: true }); else last.value += `, ${part}`; }
    return out;
  });
}
/** Mục "Quyền lợi" gộp nhiều ý: chỗ ở, ăn uống, vé máy bay, làm thêm có ô riêng thì chuyển sang ô đó, còn lại là quyền lợi khác. */
const PERK_CUT = /\.\s+(?=\p{Lu})|;\s*|,\s+(?=(?:hỗ trợ|chủ (?:hỗ|cung|sử)|người lao động|được cấp|công nhân)(?!\p{L}))|\s+và\s+(?=(?:phiếu ăn|tiền ăn|bữa ăn))/iu;
const PERKS = [["welfare", /xe dap|phuong tien/], ["salary", /^(?!.*(?:phu cap|\bphi\b|phieu|tien an|thuong|\ban\b)).*\d\s*(?:euros?|eur|usd|pln)\s*\/\s*(?:thang|gio)/], ["flight", /ve may bay|ve (?:chieu|luot) ve/], ["overtime", /^\W*(?:lam them|tang ca)/], ["housing", /(?:cho|noi|nha) (?:an,? ?(?:va )?)?o(?![a-z])|\ban,? ?(?:\+|va)? ?o(?![a-z])|ky tuc|\bktx\b|\bo mien phi|dien,? ?nuoc/], ["meal", /(?:tu tuc|tu lo|ho tro|bao|phieu|tien|bua|cac bua|chi phi) (?:tien |chi phi |bua |phi )?an(?![a-z])|\ban (?:trua|uong|tu tuc|giua ca)/]];
/** Trong một mục đang mở, câu bắt đầu bằng tên mục nào thì được tách sang ô riêng. */
const OWN = { require: ["overtime", "interview", "language", "age", "body"], welfare: ["overtime", "meal", "housing", "flight", "income", "salary", "hours"], hours: ["overtime"], contract: ["overtime", "hours"], fee: [] };
function perks(s) {
  // "Chỗ ở miễn phí. Công nhân tự túc ăn uống", "8 giờ/ngày. Làm thêm theo luật": một mục mà gộp hai ý thì tách.
  if (["housing", "hours"].includes(s.key)) { const want = s.key === "housing" ? "meal" : "overtime", re = PERKS.find(([k]) => k === want)[1], out = []; for (const x of [s.value, ...s.items].filter(Boolean).flatMap(x => x.split(/\.\s+(?=\p{Lu})/u))) out.push([re.test(flat(x)) && !(want === "meal" && PERKS.find(([k]) => k === "housing")[1].test(flat(x))) ? want : s.key, x]); if (!out.some(([k]) => k === want) || out.every(([k]) => k === want)) return [s]; return [{ ...s, value: "", items: out.filter(([k]) => k === s.key).map(x => x[1]) }, { key: want, name: "", value: "", items: out.filter(([k]) => k === want).map(x => x[1]) }]; }
  if (s.key !== "welfare") return [s]; const keep = [], out = [];
  for (const item of [s.value, ...s.items].filter(Boolean)) for (const part of item.split(PERK_CUT).map(tidy).filter(Boolean)) { const f = flat(part), hit = PERKS.find(([, re]) => re.test(f)); if (hit && hit[0] !== "welfare") out.push({ key: hit[0], name: "", value: part, items: [], note: hit[0] === "salary" }); else keep.push(part); }
  return [...(keep.length ? [{ ...s, value: "", items: keep }] : []), ...out];
}
/** "Thị lực: tốt", "Trình độ học vấn: cấp 2", "Bảo hiểm: theo luật": bỏ tên mục đi thì câu mất nghĩa, nên giữ lại. */
const NAMED_ITEM = /^(?:suc khoe|thi luc|the luc|kinh nghiem|trinh do|hoc van|bang cap|bao hiem|thue)/;
const withLabel = l => (l.value && l.label && NAMED_ITEM.test(flat(l.label)) ? `${l.label}: ${l.value.charAt(0).toLowerCase()}${l.value.slice(1)}` : l.value);
function sections(text) {
  const out = [], left = []; let cur = null, docs = false, group = null, dotted = false, tail = ""; // group: mục đang mở, nội dung nằm ở các gạch đầu dòng bên dưới
  const lines = text.split("\n").flatMap(l => { const f = flat(l), at = []; for (const m of f.matchAll(INLINE)) at.push(m.index + m[0].length); return at.length ? [0, ...at].map((s, k) => l.slice(s, at[k] ?? l.length)) : [l]; });
  for (const raw of lines) {
    const line = raw.trim(), f = flat(line), bullet = /^\s*(?:[-–•+*✓✔►▪◦●·👉☑✅🔸🔹]|\d{1,2}\s*[.,)/])/u.test(line); if ((line.match(/[\p{L}\p{N}]/gu) || []).length < 3) { if (!line && !(cur && docs && !cur.items.length)) docs = false; continue; }
    if (HEADING.test(f) && !((labelOf(line) || {}).value === "")) { docs = false; cur = null; group = null; if (WELFARE_HEAD.test(f)) out.push(group = cur = { key: "welfare", name: "Chế độ", value: "", items: [], last: 0 }); continue; }
    if (!stripContacts(line) && !/^\W*\d/.test(line)) { cur = null; docs = false; continue; } // dòng liên hệ của người đăng
    const l = labelOf(raw.replace(/^ +/, "")), wrapped = cur && cur.value && cur.last >= 45 && !bullet && /^\p{Ll}/u.test(line) && !/^[^:：\t]{2,40}[:：\t]/.test(line); // có dấu tab là hàng mới của bảng, dù ảnh đọc sót chữ đầu
    if (wrapped) { cur.value += ` ${tidy(line)}`; cur.last = line.length; continue; } // câu dài bị xuống dòng
    const before = tail; tail = line;
    // Gạch đầu dòng dài bị gấp xuống dòng: dòng dưới không có gạch, không có tên mục.
    if (cur && !bullet && before.length >= 60 && !(l && l.strong) && !/^\s*\d{1,2}\s*[.)]\s/.test(line) && ((dotted && /^[^\p{L}]*\p{Ll}|^\d/u.test(line)) || /(?:[,(–-]|(?<!\p{L})(?:tiếng|và|của|hoặc|cho|với|tại|từ|có|theo|chương))\s*$/iu.test(before))) { const k = cur.items.length - 1; const glue = /[-–]\s*$/.test(before) && /^\d/.test(line) ? "-" : / ?[,(]\s*$/.test(before) ? `${before.trim().slice(-1)} ` : " ", more = line.replace(/[\s.]+$/, "").replace(/\.{2,}(?=\))/, ""); if (k >= 0) cur.items[k] += glue + more; else cur.value += glue + more; cur.last = line.length; continue; }
    dotted = bullet; const loose = group && !bullet && group.plain !== false && ["welfare", "require"].includes(group.key) && !/^\s*\d{1,2}\s*[.)]\s/.test(line); if (group && !group.items.length && group.plain === undefined) group.plain = !bullet;
    // Trong danh sách hồ sơ, "Giấy khám sức khỏe", "Bằng cấp" là một giấy tờ chứ không phải mục mới.
    if (docs && (bullet || DOC_WORD.test(f)) && !(l && l.strong && l.value && !DOC_WORD.test(f)) && !(l && ["deadline", "fee"].includes(l.key))) { cur.items.push(tidy(unNumber(line))); cur.last = line.length; continue; }
    // Câu trong mục đang mở chỉ tình cờ bắt đầu bằng một tên mục ("Tay nghề tốt", "Nghỉ phép có lương"): vẫn thuộc mục đó.
    if (group && bullet && l && l.strong && l.value && l.key === group.key && l.key !== "docs") { group.items.push(withLabel(l)); cur = group; cur.last = line.length; continue; }
    if (group && (bullet || loose) && l && !l.strong && (OWN[group.key] ? !OWN[group.key].includes(l.key) : true)) { group.items.push(tidy(line)); cur = group; cur.last = line.length; continue; }
    // Ô giờ làm có nhiều dòng: "08h/ngày", "05 ngày/tuần", "Làm theo ca".
    if (cur && cur.key === "hours" && !l && /^\W*\d{1,2} ?(?:h|gio|tieng|ngay|buoi) ?\/|^\W*(?:lam (?:viec )?theo ca|\d ca\b)/.test(f)) { cur.items.push(tidy(line)); cur.last = line.length; continue; }
    if (l && !(PAPERWORK.test(f) && !l.strong)) { cur = { key: l.key, name: l.name, value: withLabel(l), items: [], last: line.length }; docs = l.key === "docs"; if (!l.value || (l.key === "fee" && /:\s*$/.test(line))) group = cur; else if (!bullet && !loose) group = null; out.push(cur); continue; }
    if (PAPERWORK.test(f)) { cur = null; docs = false; group = null; continue; }
    if ((bullet || loose) && group && group.key !== "docs" && !(!["welfare", "require", "fee"].includes(group.key) && GUESS.some(([k, re]) => k !== group.key && ["fee", "interview", "depart"].includes(k) && re.test(f)))) { group.items.push(tidy(unNumber(line))); cur = group; cur.last = line.length; continue; }
    if (cur && (bullet || !cur.value) && !(cur.value && GUESS.some(([k, re]) => k !== cur.key && re.test(f)))) { cur.items.push(tidy(unNumber(line))); cur.last = line.length; continue; }
    if (bullet && DOC_WORD.test(f.replace(/^[^a-z]+/, "").slice(0, 26))) { cur = { key: "docs", name: "Hồ sơ", value: "", items: [tidy(line)] }; docs = true; out.push(cur); continue; }
    left.push(line);
  }
  for (const line of left.splice(0)) {
    // Dòng không có tên mục thường gộp nhiều ý: "15 nam, 22-48 tuổi, lương 1.400 EUR, bao ở". Tách theo dấu phẩy rồi xếp từng ý.
    // Một dòng nhiều mức lương ("6 tháng đầu 1.100 euro, sau 1 năm 1.300 euro") thì để nguyên cả câu.
    if ((flat(line).match(/\d\s*(?:euros?|eur|usd|pln|czk|huf|ron)(?![a-z])/g) || []).length >= 2 || /^[^:]{4,60}:[^:]*\d\s*(?:euros?|eur|usd|pln)\s*\/\s*thang\W*$/.test(flat(line))) { out.push({ key: "salary", name: "", value: tidy(line), items: [], guessed: true, note: true }); continue; }
    let last = null; const rest = [];
    for (const part of line.split(/\s*[;•|]\s*|\.\s+(?=\p{Lu})|\s[-–]\s(?=\p{Lu}|\p{L}+ )|,\s+|:\s+(?=\d)/u).flatMap(ideas).filter(x => tidy(x))) {
      const g = GUESS.find(([, re]) => re.test(flat(part)));
      if (g && last && last.key === g[0]) last.value += `, ${tidy(part)}`; else if (g) out.push(last = { key: g[0], name: "", value: tidy(part), items: [], guessed: true }); else if (last && /^\p{Ll}/u.test(part)) last.value += `, ${tidy(part)}`; else rest.push(part);
    }
    if (rest.length) left.push(last ? rest.join(", ") : line);
  }
  return { list: spread(out.flatMap(perks)), left: left.map(tidy).filter(Boolean) };
}
const textOf = s => [s.value, ...s.items].filter(Boolean).join("; ");

function countryIn(text) {
  const t = String(text || "").normalize("NFC"), n = normalizeVi(t), found = [];
  const accented = { "Đức": /(?<!đạo |\p{L})(?:ĐỨC|Đức)(?!\p{L})/u, "Séc": /(?<!\p{L})(?:SÉC|Séc)(?!\p{L})/u, "Ý": /(?<!\p{L})(?:nước|đi|tại|sang|ở)\s+Ý(?!\p{L})/iu, "Pháp": /(?<!(?:tư|hợp|luật|biện|phương|giải) |\p{L})(?:PHÁP|Pháp)(?!\p{L}| lý| luật)/u, "Bỉ": /(?<!\p{L})(?:BỈ|Bỉ)(?!\p{L})/u, "Nga": /(?<!\p{L})(?:nước|đi|tại|sang|ở|thị trường|liên bang|LB)\s+Nga(?!\p{L})|^[^\p{L}]*NGA(?!\p{L})/imu, "Áo": /(?<!\p{L})(?:nước|đi|tại|sang|ở)\s+Áo(?!\p{L})/iu };
  for (const [name, keys] of Object.entries(COUNTRY_KEYS)) { const at = accented[name] ? Math.min(...[t.search(accented[name]), ...keys.filter(k => k.length > 4 || k.includes(" ")).map(k => (hasWord(n, k) ? n.indexOf(k) : -1))].filter(i => i >= 0), 1e9) : Math.min(...keys.filter(k => hasWord(n, k)).map(k => n.indexOf(k)), 1e9); if (at < 1e9) found.push([name, at]); }
  if (!found.length) for (const [name, keys] of Object.entries(CITY_KEYS)) if (keys.some(k => hasWord(n, k))) found.push([name, 0]);
  return found.sort((a, b) => a[1] - b[1]).map(x => x[0]);
}
/** Tên thành phố có trong tin, giữ cách viết của người đăng. */
function citiesIn(text) { const f = flat(text), out = []; for (const keys of Object.values(CITY_KEYS)) for (const k of keys) { const m = new RegExp(`(?<![a-z0-9])${k}(?![a-z0-9])`).exec(f); if (m) out.push([m.index, text.slice(m.index, m.index + k.length)]); } return out.sort((a, b) => a[0] - b[0]).map(x => x[1]); }
function cityFrom(place, country) {
  if (!place) return "";
  const keys = country ? [country, ...(COUNTRY_KEYS[country] || [])] : [];
  const parts = place.replace(/\([^)]*\d{3,}[^)]*\)/g, " ").split(/\s*[,;]\s*|\s+[-–]\s+/).map(tidy).filter(p => p && !/^\d{4,6}$/.test(p) && !keys.some(k => normalizeVi(p).replace(/^(?:nuoc|dat nuoc|cong hoa|chlb|lien bang)\s+/, "") === normalizeVi(k) && !(CITY_KEYS[country] || []).includes(normalizeVi(p))) && !/^(?:chau au|eu)$/.test(normalizeVi(p)));
  return cut(parts.map(p => p.replace(new RegExp(`\\s+${country || "\u0000"}$`, "iu"), "")).join(", "), 120);
}
/** Xếp ngành theo tên việc trước, rồi mới tới cả tin. */
function industryOf(...texts) {
  for (const t of texts) { const n = normalizeVi(t); if (!n) continue; const hit = Object.entries(INDUSTRY_KEYS).find(([, keys]) => keys.some(k => hasWord(n, k))); if (hit) return hit[0]; }
  return null;
}

// ---------- Lương ----------
const MONEY = [["EUR", "eur|euros?|€|e(?= ?/ ?(?:thang|gio|h))"], ["PLN", "pln|zloty|zl|zt"], ["HUF", "huf|forints?|ft"], ["RON", "ron|leu|lei"], ["CZK", "czk|koruna|kc"], ["RSD", "rsd|dinar"], ["USD", "usd|\\$|do la|dollar"]];
const NUM = "\\d{1,3}(?:[.,\\s]\\d{3})+(?!\\d)|\\d{2,7}(?:[.,]\\d{1,2})?(?![\\d])|\\d{1,2}[.,]\\d{1,2}(?!\\d)", toNum = s => (/^\d{1,3}(?:[.,\s]\d{3})+$/.test(s.trim()) ? Number(s.replace(/\D/g, "")) : Number(s.replace(",", ".")));
function payIn(text) {
  const f = flat(text); let best = null;
  for (const [currency, word] of MONEY) {
    const m = new RegExp(`(${NUM})\\s*(?:${word})?\\s*(?:-|–|~|den|toi)\\s*(?:€\\s*)?(${NUM})\\s*(?:${word})(?![a-z])`).exec(f) || new RegExp(`(${NUM})()\\s*(?:${word})(?![a-z])`).exec(f) || (currency === "EUR" && new RegExp(`€\\s*(${NUM})(?:\\s*(?:-|–|~|den|toi)\\s*€\\s*(${NUM}))?`).exec(f)); if (!m) continue;
    const min = Math.round(toNum(m[1])), max = m[2] ? Math.round(toNum(m[2])) : null, after = f.slice(m.index + m[0].length, m.index + m[0].length + 14);
    if (best && best.from <= m.index) continue;
    best = { currency, min, max: max && max > min ? max : null, hourly: /^\W*(?:\/|mot|1|moi)?\W*(?:gio|h)\b/.test(after) || min < 60, from: m.index, end: m.index + m[0].length };
  }
  return best;
}
const bold = p => p && !p.hourly && p.min >= 100;
function readPay(list, trades = []) {
  const pays = [], incomes = list.filter(s => s.key === "income").map(textOf), out = { salary_min: null, salary_max: null, currency: "EUR", salary_note: "" }, notes = [], warn = [], levels = [];
  // "Lương cơ bản 320.000 HUF, thu nhập 900-1100 EUR": thu nhập là số cộng cả làm thêm, không phải lương.
  for (const s of list.filter(x => x.key === "salary")) { const t = textOf(s), at = flat(t).search(/(?:tong )?thu nhap|thuc (?:linh|nhan)/); if (at >= 0) { incomes.push(tidy(t.slice(at)).replace(/^(?:tổng )?thu nhập\s*:?\s*/iu, "")); if (tidy(t.slice(0, at))) pays.push({ t: tidy(t.slice(0, at)), guessed: s.guessed, note: s.note }); } else pays.push({ t, guessed: s.guessed, note: s.note }); }
  for (const s of pays) {
    const t = s.t, p = payIn(t);
    // Câu kể nhiều bậc lương: giữ nguyên câu, mức thấp nhất và cao nhất của các bậc chỉ dùng khi tin không ghi lương ở chỗ khác.
    if (s.note) { notes.push(t); for (const part of t.split(/;\s*|,\s+|\s(?=sau \d)/u)) { const q = payIn(part); if (bold(q)) levels.push(q); } continue; }
    if (bold(p) && out.salary_min === null) {
      Object.assign(out, { salary_min: p.min, salary_max: p.max, currency: p.currency });
      const tail = t.slice(p.end).replace(/^\s*(?:\/|mỗi|một|1)?\s*(?:tháng|thg|month)(?!\p{L})/iu, ""), rest = (/^\s*\+/.test(tail) ? "cộng thêm " : "") + tidy(tail).replace(/^\(([^()]*)\)$/, "$1"), before = tidy(t.slice(0, p.from).replace(/^.*?(?:lương|LƯƠNG)(?:\s*cơ bản)?|từ|khoảng|:/giu, "")); if (rest && rest !== "cộng thêm ") notes.push(rest); if (before.length > 5 && !s.guessed) notes.unshift(before);
    } else { notes.push(t); if (p && p.hourly && out.salary_min === null) out.currency = p.currency; }
  }
  if (out.salary_min === null && levels.length) { const lo = Math.min(...levels.map(q => q.min)), hi = Math.max(...levels.map(q => q.max || q.min)); Object.assign(out, { salary_min: lo, salary_max: hi > lo ? hi : null, currency: levels[0].currency }); }
  // Nhiều nghề: khoảng lương lấy từ nghề thấp nhất tới nghề cao nhất, theo cột lương tháng đầu tiên; từng mức nằm trong ô "Các nghề tuyển".
  if (trades.length && out.salary_min === null) {
    const base = trades.map(j => j.pay.map(x => payIn(x.text)).find(bold)).filter(Boolean), same = base.filter(q => q.currency === (base[0] || {}).currency);
    if (same.length) { const lo = Math.min(...same.map(q => q.min)), hi = Math.max(...same.map(q => q.max || q.min)); Object.assign(out, { salary_min: lo, salary_max: hi > lo ? hi : null, currency: same[0].currency }); }
  }
  // Lương ghi theo giờ, thu nhập ghi theo tháng: lấy khoảng thu nhập làm số hiện trên thẻ và nói rõ đó là thu nhập.
  let taken = "", hourly = notes.find(t => (payIn(t) || {}).hourly) || trades.flatMap(j => j.pay.map(x => x.text)).find(t => (payIn(t) || {}).hourly) || "";
  const earn = [...incomes, ...trades.map(j => j.income).filter(Boolean)]; if (out.salary_min === null && hourly) { const found = earn.map(payIn).filter(bold); if (found.length) { const lo = Math.min(...found.map(q => q.min)), hi = Math.max(...found.map(q => q.max || q.min)); Object.assign(out, { salary_min: lo, salary_max: hi > lo ? hi : null, currency: found[0].currency }); taken = "mức trên là thu nhập dự kiến một tháng"; if (!notes.length) notes.push(hourly); } }
  if (taken) notes.push(taken); for (const t of incomes) if (!(taken && bold(payIn(t)) && t.length < 40)) notes.push(`${/^thu nhập/iu.test(t) || t.length > 45 ? "" : "thu nhập "}${t.replace(/^[~≈=]\s*/, "khoảng ")}`);
  if (out.salary_min === null) { if (hourly) warn.push("Tin chỉ ghi lương theo giờ. Có thể đăng luôn, khách thấy mức theo giờ."); else if (incomes.length) warn.push("Tin chỉ ghi thu nhập, chưa ghi lương cơ bản."); }
  out.salary_note = cut([...new Set(notes.map(tidy).filter(Boolean))].map(t => thousands(say.phrase(t)).replace(/\.$/, "")).map((t, k) => (k ? t.charAt(0).toLowerCase() + t.slice(1) : t)).join("; "), 400); return { ...out, warn };
}

/** Danh sách giấy tờ: mỗi thứ một mục, bỏ số thứ tự và câu dẫn. */
function docList(list) {
  const seen = new Set(), out = [], NEXT = /\s*[;•\n]\s*|\s+(?=\d{1,2}\s*[.)]\s*\p{Lu})/u;
  // Viết liền một dòng thì cắt theo dấu phẩy. Đã đánh số hoặc xuống dòng thì dấu phẩy nằm trong tên giấy tờ: "có xác nhận địa phương, đóng dấu giáp lai ảnh".
  const line = t => { const parts = String(t || "").split(NEXT); return parts.length > 1 ? parts : parts[0].split(/\s*,\s+(?=(?:\d{1,2}\s+)?\p{L})(?![^()]*\))/u); };
  for (const part of list.filter(s => s.key === "docs").flatMap(s => [...line(s.value), ...s.items.flatMap(t => t.split(NEXT))])) {
    const t = up(tidy(part.replace(/^\W*\d{1,2}\s*[.)]\s*/, "").replace(/^\s*(?:bao gồm|gồm có|gồm|yêu cầu|cần có|và)\s*:?\s*/iu, ""))), n = normalizeVi(t);
    if (n.replace(/[^a-z]/g, "").length < 3 || seen.has(n)) continue; seen.add(n); out.push(t);
  }
  return out;
}

/** Yêu cầu: mỗi ý một dòng, đúng thứ tự trong tin. Câu chỉ ghi giới tính, tuổi, chiều cao, cân nặng thì bỏ vì đã có ô riêng. */
const ONLY_PEOPLE = /(?:nam|nu|trong|do tuoi|tuoi|tu|den|toi|duoi|tren|khoang|tro len|toi thieu|toi da|chieu|cao|can|nang|kg|cm|va|hoac|nguoi|lao dong|cong nhan|tuyen|so luong)(?![a-z])|\d+|m(?=\d)|[^a-z]+/g;
function needs(list) {
  const seen = new Set(), out = [];
  for (const item of list.flatMap(s => [s.value, ...s.items]).flatMap(x => String(x || "").split(/;\s+|\.\s+(?=[\p{Lu}\d])/u))) {
    let t = tidy(item); const paren = /^[^(]*\d[^(]*\(\s*(có thể[^)]*)\)?$/iu.exec(t); if (paren && !flat(t.slice(0, t.indexOf("("))).replace(ONLY_PEOPLE, "")) t = paren[1];
    const f = flat(t); if (!t || !f.replace(ONLY_PEOPLE, "") || seen.has(f)) continue; seen.add(f); out.push(say.phrase(t).replace(/\.$/, ""));
  }
  return out;
}

/** Chữ của một ô là câu ngắn: bỏ số 0 đứng trước ("08 giờ"), bỏ dấu chấm cuối ý. */
const neat = t => up(say.term(String(t).replace(/^[~≈=]\s*/, "")).replace(/(?<![\d.,/:h-])0(\d)(?=h\b|\s*(?:-\s*\d+\s*)?(?:h|giờ|ngày|buổi)(?!\p{L}))/gu, "$1").replace(/\.\s+(?=\d)/g, ", ").replace(/\.(?=;|$)/g, ""));

/** "Cung cấp chỗ ở miễn phí" và "Chủ sử dụng cung cấp nhà ở miễn phí" là một ý nói hai lần. */
const gist = t => flat(t).replace(/chu su dung|nguoi lao dong|lao dong|\bchu\b|duoc|cung cap|(?:cho|noi|nha) o|lam them(?: gio)?|huong|hien hanh|cua|quy dinh|[^a-z0-9]+/g, "").replace(/luat(?=[a-z])/, "luat");
const once = list => list.filter((x, i) => !list.slice(0, i).some(y => gist(y) === gist(x)));

/**
 * Tin chữ liệt kê nhiều nghề, mỗi nghề một dòng: "1. Thợ hàn MIG: 5 người, lương 1.200 EUR/tháng". Từ hai dòng như vậy trở lên thì coi như bảng nghề, vẫn là một đơn.
 * Trả về { jobs, text: phần chữ còn lại } hoặc null. Dòng có tên nước, tên chủ riêng thì không phải bảng nghề.
 */
function listedTrades(text) {
  const jobs = [], rest = [], SLOTS = /^(?:số lượng\s*:?\s*|sl\s*:?\s*|cần\s+|tuyển\s+)?(\d{1,3}\s*(?:người|nam|nữ|lao động|lđ|bạn|vị trí)(?:[\s,/+]*(?:và\s+)?\d{1,3}\s*(?:nam|nữ))?)$/iu;
  for (const l of String(text).split("\n")) {
    const line = tidy(l.replace(/^\s*(?:[-–•+*]|\d{1,2}\s*[.)])\s*/, "")), front = /^(\d{1,3}\s*(?:nam|nữ|người|lao động))\s+(\p{L}[^:,;]{3,60}?)(?=\s*(?:[:,;]|\s[-–]\s|$))/iu.exec(line), m = front ? null : /^(\p{L}[^:;]{2,70}?)\s*(?::|\s[-–]\s|\s(?=\(?\d{1,3}\s*(?:người|nam|nữ)(?!\p{L})))\s*(.+)$/u.exec(line);
    const name = tidy(front ? front[2] : m ? m[1] : ""), more = front ? `${front[1]}, ${line.slice(front[0].length).replace(/^[\s:,;–-]+/, "")}` : m ? m[2] : "", own = labelOf(`${name}:`);
    if (!name || (own && own.strong) || !isTrade(name) || countryIn(name).length) { rest.push(l); continue; }
    const job = { name, slots: "", pay: [], income: "", gender: "", age: "", rest: [] };
    for (const part of more.replace(/[()]/g, ", ").split(/\s*[;,]\s+|\s+[-–]\s+/).map(tidy).filter(Boolean)) {
      const n = SLOTS.exec(part), pay = payIn(part); if (n && !job.slots) job.slots = n[1]; else if (pay && /thu nhập/iu.test(part)) job.income = part.replace(/^.*?thu nhập\s*:?\s*/iu, ""); else if (pay) job.pay.push({ text: part.replace(/^(?:mức\s+)?lương(?:\s+cơ bản)?\s*:?\s*/iu, ""), extra: "" }); else if (/tuổi/iu.test(part)) job.age = part; else job.rest.push(part);
    }
    if (!job.slots && !job.pay.length) { rest.push(l); continue; } jobs.push(job);
  }
  return jobs.length >= 2 && new Set(jobs.map(j => normalizeVi(j.name))).size === jobs.length ? { jobs, text: rest.join("\n") } : null;
}

const FACTS = ["hours", "overtime", "housing", "meal", "flight", "contract", "language", "interview", "depart"];
/** Chữ của một đơn thành các ô. common: phần chung của tin gộp, chỉ dùng cho ô đơn này chưa ghi. */
function parseEu(raw, { refTs = Date.now(), common = "", ocr = false } = {}) {
  const whole = dropRowNo(stripStickers(String(raw || "").normalize("NFC").replace(/\u00a0/g, " ").replace(/[—―]/g, "–"))), pages = pagesOf(whole), said = pages.map(p => p.text).join("\n"), inline = pages.some(p => p.trades.length) ? null : listedTrades(said), own = sections(inline ? inline.text : said), shared = common ? sections(common) : { list: [], left: [] }, warn = []; let trades = inline ? inline.jobs : pages.flatMap(p => p.trades), many = [];
  // Bảng nghề: một nghề thì đưa vào các ô như thường, nhiều nghề thì ghi thành danh sách đúng thứ tự.
  if (trades.length === 1) {
    const j = trades[0], add = (key, value) => { if (value) own.list.unshift({ key, name: "", value, items: [], table: true }); }, steps = j.pay.map(x => x.text.split(/;\s*(?=[-–•+*]?\s*\p{L})/u).map(tidy)).find(x => x.filter(y => /^[^:]{3,40}:.*\d/u.test(y)).length >= 2);
    if (steps) { many = steps.reduce((l, x) => (/^[^:]{3,40}:.*\d/u.test(x) || !l.length ? [...l, x] : [...l.slice(0, -1), `${l[l.length - 1]}; ${x}`]), []).map(x => thousands(say.phrase(x))); trades = many.map(x => ({ pay: [{ text: x }], rest: [], income: "" })); if (j.pay[0].extra) own.list.push({ key: "salary", name: "", value: j.pay[0].extra, items: [], extra: true }); }
    else { add("income", j.income); for (const x of [...j.pay].reverse()) add("salary", `${x.text}${x.extra ? ` (${x.extra})` : ""}`); trades = []; }
    own.list.unshift(...j.rest.flatMap(x => x.split(/;\s*/)).map(tidy).filter(Boolean).flatMap(x => { const f = flat(x), hit = PERKS.find(([k, re]) => k !== "salary" && k !== "welfare" && re.test(f)); return [{ key: hit ? hit[0] : "require", name: "", value: x, items: [] }]; })); add("slots", [j.slots, j.gender].filter(Boolean).join(" ")); add("age", j.age); add("trade", j.name);
  } else if (trades.length) {
    const same = [...new Set(trades.flatMap(j => j.pay.flatMap(x => x.extra.split(/,\s*/))))].filter(x => x && trades.every(j => j.pay.length && j.pay.filter(y => !/\/\s*giờ/iu.test(y.text)).every(y => y.extra.split(/,\s*/).includes(x)))); many = trades.map(j => tradeLine(j, same));
    const first = trades.map(j => (j.pay.find(y => !/\/\s*giờ/iu.test(y.text)) || {}).extra || ""), shown = first[0] && first.every(x => x === first[0]) ? first[0] : same.join(", "); if (shown) own.list.push({ key: "salary", name: "", value: shown, items: [], extra: true });
    const n = trades.map(j => Number((/\d{1,3}/.exec(j.slots) || [])[0]) || 0), two = trades.map(j => [...j.slots.matchAll(/(\d{1,3})\s*(nam|nữ)/giu)].reduce((t, m) => t + Number(m[1]), 0)), total = n.reduce((t, x, k) => t + Math.max(x, two[k]), 0), who = flat(trades.map(j => `${j.slots} ${j.gender}`).join(" ")), nam = /\bnam\b/.test(who), nu = /\bnu\b/.test(who);
    own.list.unshift({ key: "trade", name: "", value: trades.map(j => j.name).join(", "), items: [], table: true }, ...(total ? [{ key: "slots", name: "", value: `${total} ${nam || nu ? [nam && "nam", nu && "nữ"].filter(Boolean).join(" ") : "người"}`, items: [], table: true, total }] : []));
  }
  const has = new Set(own.list.map(s => s.key)), list = [...own.list, ...shared.list.filter(s => !has.has(s.key) && !["slots", "employer"].includes(s.key))], all = k => list.filter(s => s.key === k), one = (k, sep = "; ") => tidy(all(k).map(textOf).filter(Boolean).join(sep));
  const open = s => stripContacts(s).replace(/\n/g, "; ");

  // --- Nước, nơi làm, chủ, việc ---
  const heading = [...own.left, ...shared.left], placeText = one("place") || citiesIn(own.left.join("\n") || whole)[0] || citiesIn(whole)[0] || "", places = citiesIn(whole), codes = whole.match(/\d{4}\s*[-–]\s*\d{3,6}\s*\/\s*QLL[ĐD]NN(?:\s*[-–]\s*[A-ZĐ]{2,6})*/iu) || common.match(/\d{4}\s*[-–]\s*\d{3,6}\s*\/\s*QLL[ĐD]NN(?:\s*[-–]\s*[A-ZĐ]{2,6})*/iu);
  const named = [one("country"), placeText, own.left.join("\n"), own.list.filter(s => ["trade", "job", "employer"].includes(s.key)).map(textOf).join("\n"), whole, common].map(countryIn), countries = named.find(x => x.length) || [], country = countries[0] || null;
  if (countries.length > 1) warn.push(`Tin nhắc tới nhiều nước: ${countries.join(", ")}. Hãy kiểm tra lại ô Nước.`);
  const plain = s => tidy(String(s).replace(new RegExp(`(?:đi|tại|ở|sang)?\\s*(?:CHLB|cộng hòa(?: liên bang)?|liên bang|nước)?\\s*(?<!\\p{L})(?:${[country, ...places].filter(Boolean).join("|") || "\u0000"})(?!\\p{L})`, "giu"), " ").replace(/^(?:(?:tuyển(?: dụng| gấp)?|cần(?: tuyển| gấp)?|đơn(?: hàng)?|gấp)\s+)+/iu, ""));
  const listed = trades.length > 1 && trades[0].name ? trades.map(j => shortName(j.name)) : null, joined = listed && listed.reduce((t, x, k) => (t === null ? x : t.length + x.length < 70 && !/ và \d+ nghề/.test(t) ? `${t}, ${x.charAt(0).toLowerCase()}${x.slice(1)}` : / và \d+ nghề/.test(t) ? t : `${t} và ${listed.length - k} nghề khác`), null);
  const both = /^([^:：]{4,60})[:：]\s*(.{10,})$/u.exec(one("trade")), trade = both ? tidy(both[1]) : one("trade"), job = one("job") || (both ? tidy(both[2]) : ""), crowd = tidy(plain(one("people").replace(/\d{1,3}\s*(?:nam|nữ|người|lao động|lđ)(?!\p{L})/giu, " ").replace(/(?:tuổi|từ)\s*\d.*$/iu, "")).replace(/^\d{1,3}\s+/, "")), headline = heading.find(l => industryOf(l)) || heading.find(l => plain(l).length > 5 && !PROMO.test(flat(l)) && !/^\W*(?:tong hop|danh sach|don hang|cap nhat)/.test(flat(l))) || (industryOf(crowd) ? crowd : ""), work = job || trade || headline, votes = {}, industry = (listed && (trades.forEach(j => { const k = industryOf(j.name); if (k) votes[k] = (votes[k] || 0) + 1; }), Object.entries(votes).sort((a, b) => b[1] - a[1])[0] || [])[0]) || industryOf(trade, job, heading.join("\n"), one("employer")) || null;
  const name = (jobName(plain(trade && flat(trade).length >= 6 ? trade : work)) || "").replace(/^(Nhà máy|Xưởng|Công xưởng|Trang trại)(?!\p{L})/u, m => `Công nhân ${m.toLowerCase()}`), title = cut((joined || (name && say.phrase(name)) || industry || "").replace(/(?<=\p{L}\s)(?:Nhà hàng|Nhà máy|Khách sạn|Trang trại|Xưởng|Công xưởng)(?!\p{L}|\s+\p{Lu})/gu, m => m.toLowerCase()), 140);
  // "Chế biến thực phẩm (làm trong nhà máy pha lọc thịt gà)": phần trong ngoặc là việc cụ thể, tên đơn không chứa thì đưa vào nội dung.
  const inside = !listed && trade ? tidy((/\(([^()]{14,})\)?/.exec(trade) || [])[1] || "") : "", detail = [inside && !countryIn(inside).length && inside, job || (!listed && trade && normalizeVi(plain(trade.replace(/\([^()]*\)?/g, " "))) !== normalizeVi(title) ? trade : "")].filter(Boolean).filter((x, i, a) => a.indexOf(x) === i && !a.some((y, j) => j !== i && y.includes(x))).join(". ");

  // --- Số lượng, giới tính, tuổi, ngoại hình: dùng chung bộ đọc với bên Đài Loan, đưa vào phần đã xếp mục ---
  const people = ["slots", "people", "gender", "age", "body", "require"].flatMap(k => all(k).map(s => `${{ slots: "Số lượng", people: "Số lượng", gender: "Giới tính", age: "Tuổi", body: "Ngoại hình", require: "Yêu cầu" }[k]}: ${textOf(s)}`)), days = [["deadline", "Hạn nộp hồ sơ"], ["interviewDate", "Ngày phỏng vấn"]].flatMap(([k, l]) => (one(k) ? [`${l}: ${one(k)}`] : []));
  const total = (own.list.find(x => x.total) || {}).total || null, p = parseOrder([...people, ...(has.has("slots") || has.has("people") ? [] : own.left), ...days].join("\n").replace(/(?<!\d)(\d{1,2})\s*(?:và|,|&|-)\s*\d{1,2}([./]\d{1,2}[./]\d{4})/gu, "$1$2"), { refTs }), interviewText = one("interview"), later = !p.interview_date && interviewText ? parseOrder(`Phỏng vấn: ${interviewText.replace(/(?<!\d)(\d{1,2})\s*(?:và|,|&|-)\s*\d{1,2}([./]\d{1,2}[./]\d{4})/gu, "$1$2")}`, { refTs }).interview_date : p.interview_date;

  if (total) p.total_slots = total;
  if (!p.age_max) { const m = /tuoi (?:den|toi)(?: het)? (\d{2})(?!\d)/.exec(flat(people.join("\n"))); if (m && Number(m[1]) >= 20 && Number(m[1]) <= 65) p.age_max = Number(m[1]); }
  const pay = readPay(list, many.length ? trades : []), facts = Object.fromEntries(FACTS.map(k => { const t = once(all(k).flatMap(x => [x.value, ...x.items]).filter(Boolean).map(x => neat(open(x))).filter(Boolean)).map((x, i) => (i && !/^\p{Lu}{2}/u.test(x) ? x.charAt(0).toLowerCase() + x.slice(1) : x)).join("; "); return [k, up(t)]; })), docs = docList(list), fees = [...all("fee").map(s => `${s.guessed ? "" : `${s.name}: `}${textOf(s)}`)], req = open(needs(list.filter(s => ["require", "body", "age"].includes(s.key))).join("\n")).replace(/; /g, "\n"), welfare = needs(all("welfare")).map(open).filter(Boolean).join("\n"), skill = own.list.concat(shared.list).filter(x => x.key === "require").flatMap(x => [x.value, ...x.items]).filter(x => /kinh nghiem|tay nghe/.test(flat(x || "")));
  // "Có kinh nghiệm là lợi thế", "chưa có tay nghề sẽ được đào tạo" không phải là điều kiện bắt buộc.
  if (skill.length && skill.every(x => /uu tien|loi the|chua co|khong (?:yeu cau|can)|dao tao/.test(flat(x)))) p.experience_required = skill.some(x => /chua co|khong (?:yeu cau|can)/.test(flat(x))) ? false : null;
  // "Ăn ở miễn phí", "cung cấp chỗ ăn, ở miễn phí": bữa ăn cũng nằm trong câu đó.
  if (!facts.meal && /(?:bao|mien phi).{0,12}\ban,? ?(?:va |\+ ?)?o\b|\ban,? ?(?:va |\+ ?)?o\b.{0,24}mien phi/.test(flat(facts.housing))) facts.meal = "Miễn phí cùng chỗ ở";
  warn.push(...pay.warn);
  const months = /(\d{1,3})\s*thang/.exec(flat(facts.contract)); if (months && Number(months[1]) > 60) warn.push(`Hợp đồng ghi ${months[1]} tháng, có thể máy đọc sai số.`);
  if (/tien an/.test(flat(facts.housing)) && !facts.meal) { const m = /[^.;]*tiền ăn[^.;]*/iu.exec(facts.housing); if (m && m[0].length < facts.housing.length - 3) { facts.meal = up(tidy(m[0])); facts.housing = tidy(facts.housing.replace(m[0], "").replace(/[.;,]\s*$/, "")); } }
  if (whole.length > 80 && whole === whole.normalize("NFD").replace(/[\u0300-\u036fđĐ]/g, "")) warn.push("Tin viết không dấu, hãy gõ lại cho có dấu trước khi đăng.");
  if (ocr) warn.unshift("Đơn đọc từ ảnh: hãy so lại các con số với ảnh gốc trước khi đăng.");

  if (one("deadline") && !p.deadline) own.left.push(`Hạn nhận hồ sơ: ${one("deadline")}`);
  // "Nơi làm việc: Trang trại ông A, Ierapetra, đảo Crete": phần đầu là chủ, không phải tên thành phố.
  const boss = /^\s*((?:trang trại|nông trại|nhà máy|công ty|cty|xưởng|nhà hàng|khách sạn)(?!\p{L})[^,;]{3,60})[,;]\s*(?=\p{L})/iu.exec(placeText);
  const extra = [...all("note").map(s => `Ghi chú: ${open(textOf(s))}`)].filter(l => l.split(": ")[1]);
  if (p.total_slots === null && one("slots")) own.left.push(`Số lượng: ${one("slots")}`);
  const used = new Set([headline, ...(country ? [country] : [])].map(normalizeVi)), leftover = own.left.map(l => stripContacts(l)).filter(l => l && !PAPERWORK.test(flat(l)) && !PROMO.test(flat(l)) && plain(l).replace(/(?<!\p{L})(?:tuyển|dụng|đơn|hàng|gấp|bay|nhanh|ngay|mới|hot|visa)(?!\p{L})/giu, "").replace(/[^\p{L}]/gu, "").length > 3 && !used.has(normalizeVi(l)) && !/^\W*(?:v\W?v\b|cong ty tran trong|chuong trinh(?! \d)|trinh \d)/.test(flat(l)) && !(job === "" && l === headline) && !/^\W*(?:cong ty (?:co phan|tnhh|cp|cổ phần))/.test(flat(l))).slice(0, 20);
  return {
    order: {
      title, jobs_text: cut(many.map(open).join("\n"), 3000), welfare_text: cut(welfare, 1200), country, city: say.calm(cityFrom(boss ? placeText.slice(boss[0].length) : placeText, country), { name: true }), industry, employer: cut(open(one("employer") || (boss ? tidy(boss[1]) : "")), 160), gender: p.gender, total_slots: p.total_slots, age_min: p.age_min, age_max: p.age_max, height_male: p.height_male, height_female: p.height_female, weight_male: p.weight_male, weight_female: p.weight_female,
      experience_required: /(?:khong|ko) (?:can|yeu cau|thi) (?:co )?(?:tay nghe|kinh nghiem)/.test(flat(own.list.map(textOf).join("\n"))) ? false : p.experience_required, couple_friendly: p.couple_friendly, salary_min: pay.salary_min, salary_max: pay.salary_max, currency: pay.currency, salary_note: open(pay.salary_note),
      hours_text: cut(facts.hours, 200), overtime_text: cut(facts.overtime, 200), housing_text: cut(facts.housing, 300), meal_text: cut(facts.meal, 200), flight_text: cut(facts.flight, 200), contract_text: cut(facts.contract, 160), language_text: cut(facts.language, 160), interview_type: cut(facts.interview, 160), depart_text: cut(facts.depart, 160),
      docs_text: cut(docs.map(d => open(say.punct(d).replace(/\.$/, ""))).filter(Boolean).join("; "), 1500), approval_no: codes ? codes[0].replace(/\s+/g, "").replace(/QLLDNN/i, "QLLĐNN").replace(/DKHD$/i, "ĐKHĐ") : cut(one("approval"), 80), interview_date: later, deadline: p.deadline, requirements: cut(up(req), 1500), summary: cut(up(say.phrase(open(detail))), 2000),
      urgent: p.urgent || /tuyen gap|can gap|don gap|bay (?:ngay|nhanh)/.test(normalizeVi(whole)), ctv_note: cut(extra.join("\n"), 3000), // Phí, hoa hồng trong tin chưa đưa ra cho khách. Dài quá ô phí nội bộ thì bản đầy đủ nằm ở ghi chú nội bộ.
      fee_internal: cut(fees.join("; ").replace(/\s*\n\s*/g, "; "), 300), internal_note: fees.join("; ").length > 300 ? cut(`Phí, hoa hồng ghi trong tin (chưa đưa ra cho khách):\n${fees.join("\n")}`, 3000) : ""
    },
    docs, warnings: warn, leftover
  };
}

/** Thị trường khác lọt vào nhóm châu Âu. */
const otherMarket = text => { const n = normalizeVi(text); if (countryIn(text).length || /chau au|\beuro?\b|€/.test(n)) return ""; const m = /(dai loan|nhat ban|han quoc|singapore|malaysia|trung dong|dubai|canada|dai te|\byen\b)/.exec(n); return m ? m[1] : ""; };
/** Giấy tờ cá nhân của người lao động gửi trong nhóm: không được giữ. */
const personalPaper = text => { const n = normalizeVi(text); return /can cuoc cong dan|citizen identity|identity card|p<vnm|passport no|so ho chieu|ngay sinh|date of birth|place of birth|que quan/.test(n) && signals(text) < 4; };

module.exports = { parseEu, splitEu, fixOcr, signals, otherMarket, personalPaper, countryIn, industryOf, DOC_WORD, flat };
