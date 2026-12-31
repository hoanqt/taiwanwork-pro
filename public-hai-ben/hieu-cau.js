/**
 * Hiểu câu nói thường của người lao động: gõ tắt, không dấu, sai chính tả, số đọc bằng chữ, từ địa phương.
 * Dùng chung cho ô tìm kiếm (chạy ngay trên máy khách, không gửi gì đi) và trợ lý của web hai tab (server/plain-talk.js).
 * Câu nào có hai nghĩa thì trả về hoi để hỏi lại, không đoán. Không dùng (?<=...) vì iPhone cũ không chạy được.
 */
(function (root, make) { if (typeof module === "object" && module.exports) module.exports = make(); else root.HIEU = make(); })(typeof self !== "undefined" ? self : this, function () {
  const bo = s => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");

  // ===== Số đọc bằng chữ =====
  const SO = { "không": 0, "một": 1, "mốt": 1, "hai": 2, "ba": 3, "bốn": 4, "tư": 4, "năm": 5, "lăm": 5, "nhăm": 5, "sáu": 6, "bảy": 7, "bẩy": 7, "tám": 8, "chín": 9 };
  const SO_K = { mot: 1, hai: 2, ba: 3, bon: 4, nam: 5, lam: 5, sau: 6, bay: 7, tam: 8, chin: 9 };
  const DON_VI = /^(tuoi|tui|tuoy|tuoj|ky|ki|kg|kilo|kilogam|can|nghin|ngan|trieu|cu|euro|oro|te|phan)$/, LE = /^(lam|nham|mot)$/;
  /** Đọc một số bắt đầu ở từ thứ i: [giá trị, số từ đã dùng] hoặc null. "hai lăm" là 25, "ba mươi lăm" là 35, "trăm sáu lăm" là 165. */
  function docSo(w, i, dau) {
    const d = j => { const x = w[j]; if (x === undefined) return null; const v = dau || x !== bo(x) ? SO[x] : SO_K[x]; return v === undefined ? null : v; };
    const f = j => (w[j] === undefined ? "" : bo(w[j])), chuc = j => /^(muoi|chuc)$/.test(f(j)), tens = j => { // đọc phần từ 1 tới 99
      if (f(j) === "muoi" && d(j - 1) === null) { const e = d(j + 1); return e !== null && e > 0 && (LE.test(f(j + 1)) || DON_VI.test(f(j + 2))) ? [10 + e, 2] : [10, 1]; }
      if ((w[j] === "hăm" || w[j] === "băm") && d(j + 1) > 0) return [(w[j] === "hăm" ? 20 : 30) + d(j + 1), 2];
      const a = d(j); if (!a) return null;
      if (chuc(j + 1)) { const e = d(j + 2); return e !== null && e > 0 && !(f(j + 3) === "muoi") && (LE.test(f(j + 2)) || f(j + 2) !== "nam" || DON_VI.test(f(j + 3))) ? [a * 10 + e, 3] : [a * 10, 2]; }
      const e = d(j + 1); if (e !== null && e > 0 && !chuc(j + 2) && f(j + 2) !== "tram" && (w[j + 1] === "lăm" || w[j + 1] === "mốt" || w[j + 1] === "nhăm" || DON_VI.test(f(j + 2)))) return [a * 10 + e, 2];
      return null;
    };
    const k = d(i) > 0 && f(i + 1) === "tram" ? 2 : f(i) === "tram" ? 1 : 0;
    if (k) { const base = (k === 2 ? d(i) : 1) * 100, r = f(i + k) === "ruoi" ? [50, 1] : tens(i + k) || (d(i + k) > 0 ? [d(i + k) * 10, 1] : [0, 0]); return base + r[0] >= 100 && (r[1] || k === 2) ? [base + r[0], k + r[1]] : null; }
    return tens(i) || (d(i) > 0 && DON_VI.test(f(i + 1)) && !/^(can|cu|te|phan|ky|ki)$/.test(f(i + 1)) ? [d(i), 1] : null);
  }
  /** Đổi số chữ thành số, "mét sáu lăm" thành 1m65. Giữ nguyên các chữ khác. */
  function doiSo(text) {
    const t = String(text || "").normalize("NFC").toLowerCase().replace(/(\d)\s*(met|mét|thước)\b/gu, "$1 mét"), w = t.split(/\s+/).filter(Boolean).map(x => x.replace(/^[("'“]+|[)"'”.,;:!?]+$/gu, "")), raw = t.split(/\s+/).filter(Boolean), dau = t !== bo(t), out = [];
    const so = j => { const x = w[j]; return x === undefined ? null : dau ? SO[x] ?? null : SO_K[x] ?? null; };
    for (let i = 0; i < w.length;) {
      const one = /^(1|một|mot)$/.test(w[i]) && /^(mét|met|thước|thuoc)$/.test(w[i + 1] || ""), m = one ? i + 2 : /^(mét|met|thước)$/.test(w[i]) || (w[i] === "m" && /^(cao|khoảng|tầm)$/.test(w[i - 1] || "")) ? i + 1 : 0;
      if (m) {
        const n = w[m] || "", a = so(m), b = so(m + 1);
        if (/^(rưỡi|rưởi|ruoi)$/.test(n)) { out.push("1m50"); i = m + 1; continue; }
        if (/^\d{1,2}$/.test(n)) { out.push(`1m${n.length === 1 ? `${n}0` : n}`); i = m + 1; continue; }
        if (a) { const c = /^(mươi|muoi|chục)$/.test(w[m + 1] || ""), e = c ? so(m + 2) : b, use = e !== null && e > 0 && !DON_VI.test(bo(w[m + (c ? 3 : 2)] || "")); out.push(`1m${a}${use ? e : 0}`); i = m + 1 + (c ? 1 : 0) + (use ? 1 : 0); continue; }
      }
      const r = docSo(w, i, dau); if (r) { out.push(String(r[0]) + (/[.,;]$/.test(raw[i + r[1] - 1]) ? "," : "")); i += r[1]; } else { out.push(raw[i]); i++; }
    }
    return out.join(" ");
  }

  // ===== Đưa về cách nói chuẩn =====
  const KHONG = "(?:khong|chua|chang|kh|ko|k|hok|hong|hem|hog|khg)", NHIEU = [
    [/\b(?:kn|kinh nghiem|kinh nghiep|kinh ngiem)\b/g, "kinh nghiem"], [/\b(\d{2}) ?(?:tui|tuoj|tuoy|tuoii|tuoir|tu0i)\b/g, "$1 tuoi"], [/\btui (\d{2})\b/g, "tuoi $1"],
    [/\b(?:dl|tw)\b/g, "dai loan"], [/\bvk ck\b|\bck vk\b|\b(?:2|hai) (?:vc|vo chong)\b|\bvo chong (?:son|tre)\b/g, "vo chong"],
    [/\b(?:em|anh|con|be|chau|nguoi) trai\b|\btrai (?=\d\d(?!\d))|\bdan ong\b|\bthanh nien\b|\bnam gioi\b|\bnam thanh nien\b/g, "nam "], [/\b(?:em|chi|con|be|chau|nguoi) gai\b|\bgai (?=\d\d(?!\d))|\bdan ba\b|\bphu nu\b|\bnu gioi\b/g, "nu "],
    // "sinh năm" không dấu thành "sinh nam": không phải giới tính
    [/\b(?:sinh nam|sinh|sn) (?=\d)/g, "sinh nien "],
    [new RegExp(`\\b${KHONG} (?:(?:yeu cau|can|doi hoi|doi|bat buoc|bat|phai|co|biet|tung) ){0,3}(?:co |biet )?(?:kinh nghiem|tay nghe|nghe ngong|nghe|gi ve nghe)\\b(?! (?:thay|noi|ro))`, "g"), "khong kinh nghiem"], [/\bchua (?:lam|di lam) (?:bao gio|lan nao)\b|\b(?:viec|lao dong) pho thong\b|\bmoi toanh\b|\btay ngang\b/g, "khong kinh nghiem"],
    [/\b(?:luong|thu nhap|tien luong) (?:(?:phai|that|cang|duoc|kha|rat|hoi) )?(?:cao|kha|ngon|on|tot|nhieu|hap dan|xin|khung|ok)\b(?! (?:(?:khong|ko|k|hong)(?:$|,| a$| vay| nhi)|the nao|nhu))(?: (?:hon|nhat|mot chut|chut|xiu|ti))?|\b(?:nhieu tien|kiem (?:duoc )?nhieu(?: tien)?|duoc nhieu tien|kiem kha)\b/g, "luong cao nhat"],
    [/\b(?:phi|chi phi) (?:(?:phai|cang|that) )?(?:it|re|thap|nhe|mem)\b|\bit (?:phi|tien phi|von|chi phi)\b|\b(?:re|it ton) tien\b|\bkhong (?:co|du|nhieu) (?:tien|von)\b|\bnha ngheo\b/g, "phi thap"],
    [/\b(?:bay|di|xuat canh) (?:som|nhanh|gap|lien|ngay|luon|le)(?: (?:duoc|nhat|luon|cang tot))?\b|\bmuon di (?:cang som|nhanh)\b/g, "bay nhanh"],
    [/\btang ca (?:kha|deu|tot|manh|du|thoai mai)\b|\b(?:nhieu|co) tang ca\b|\btang ca cang nhieu\b/g, "tang ca nhieu"],
    [/\b(?:o )?(?:mo|dau|vung nao|cho nao|noi nao|tinh nao|mien nao) (?:cung|cug) (?:duoc|dc|ok|xong)\b/g, "dau cung duoc"], [/\b(?:viec|lam) (?:gi|chi|nao) (?:cung|cug) (?:duoc|dc|ok|lam)\b/g, "viec gi cung duoc"],
    // Tên việc theo cách gọi ở quê
    [/\b(?:lam|nghe|viec|dan|nha|di) (?:nong|ruong|ray|vuon|ray bai)\b|\bdong ang\b|\btrong trot\b|\btrong (?:hoa|rau cu|cay)\b|\bhai (?:rau|hoa|trai cay|hoa qua|qua|che|dau|nho|tao)\b/g, "nong nghiep"],
    [/\b(?:chan|cham|nuoi) (?:bo|heo|lon|ga|vit|trau|de|ca|tom|gia suc)\b|\btrai (?:bo|heo|lon|ga|vit|chan nuoi)\b|\bvat sua\b/g, "chan nuoi"],
    [/\b(?:tho|phu|lam) (?:ho|xay|ne)\b|\bphu xay\b|\blam cong trinh\b/g, "xay dung"], [/\b(?:tho|nghe|lam|biet|hoc|bang) han\b(?! quoc)|\bhan (?:xi|co2|tig|mig|dien|que|hoi|6g|3g|4g)\b/g, "tho han"],
    [/\b(?:tho|nghe|biet|hoc|cong nhan) may\b(?! (?:moc|tien|phay|bay|tinh|cnc))|\bmay (?:vay|do|quan ao|ao|cong nghiep|mac)\b/g, "may mac"], [/\b(?:lam|nau|phu) (?:bep|nha bep)\b|\brua (?:chen|bat)\b|\bboi ban\b|\bphuc vu(?: ban| nha hang)\b|\bchay ban\b/g, "phu bep nha hang"],
    [/\b(?:cham|trong|coi|cham soc|nuoi|giu) (?:nguoi gia|ong ba|ong cu|ba cu|cu gia|cac cu|nguoi cao tuoi|nguoi benh)\b/g, "cham soc nguoi gia"], [/\b(?:lai|chay) (?:xe|container|xe tai)\b|\btai xe\b/g, "lai xe"], [/\bcong nhan(?: nha may| xuong)?\b(?= *$|,)|\blam (?:hang|cong ty|xi nghiep)\b|\blam xuong\b/g, "nha may"], [/\bdien tu\b|\blinh kien dien\b|\bcong nghe cao\b/g, "dien tu"]
  ];
  /** Tên nơi gõ sai một chữ: "đào viêm", "cao hunh". Chỉ nhận tên dài, tránh nhầm với chữ thường. */
  const GAN = ["dao vien", "cao hung", "dai trung", "tan truc", "chuong hoa", "mieu lat", "gia nghia", "hy lap", "rumani", "hungary", "bulgaria", "croatia", "slovakia"], KHAC = new Set(["binh duong", "ho lap", "dai truong", "tan trao", "cao bang", "dao hien", "hy lac"]);
  const lech1 = (a, b) => { if (Math.abs(a.length - b.length) > 1) return false; let i = 0; while (i < a.length && a[i] === b[i]) i++; let x = a.length - 1, y = b.length - 1; while (x >= i && y >= i && a[x] === b[y]) { x--; y--; } return x - i < 1 && y - i < 1; };
  function suaNoi(f) {
    const w = f.split(" ");
    for (const n of GAN) { if (f.includes(n)) continue; const k = n.split(" ").length; if (n.length < 6) continue; for (let i = 0; i + k <= w.length; i++) { const g = w.slice(i, i + k).join(" "); if (g[0] === n[0] && !KHAC.has(g) && lech1(g, n)) { w.splice(i, k, ...n.split(" ")); break; } } }
    return w.join(" ");
  }
  /** Câu ở dạng chuẩn, không dấu. Trợ lý đọc câu này để lấy điều kiện, còn câu gốc vẫn dùng để trả lời. */
  function chuan(text) {
    const s = doiSo(String(text || "").slice(0, 600)), kieuMay = /(?:^|\s)(?:làm|đi|việc|nghề|thợ|học|biết|đơn|xưởng)\s+may(?=$|[\s,.])/u.test(s); // có dấu thì "may" khác "máy"
    let f = bo(s.replace(/(^|[^\p{L}])mần(?=$|[^\p{L}])/gu, "$1làm").replace(/(^|[^\p{L}])năm(?=$|[^\p{L}])/giu, "$1nien")).replace(/[“”"'!?;]/g, " ").replace(/\s+/g, " ").trim();
    f = f.replace(/(\d+) nam (kinh nghiem|nua|roi|truoc|hop dong)/g, "$1 nien $2");
    for (const [re, to] of NHIEU) f = f.replace(re, to);
    if (kieuMay) f += " may mac";
    return suaNoi(f.replace(/\s+/g, " ").trim());
  }
  /** Chữ có hai nghĩa: hỏi lại một câu. "đi hàn" là nghề hàn hay nước Hàn. */
  function haiNghia(text) {
    const f = chuan(text), goc = bo(text);
    if (/\b(?:di|sang|qua|muon|lam viec o|ben) han\b(?! (?:quoc|xi|co2|tig|mig|dien|que))/.test(goc) && !/\b(?:tho han|han quoc|nuoc han)\b/.test(f)) return { khoa: "han", cau: "Anh/chị muốn làm thợ hàn, hay muốn đi Hàn Quốc?", chon: [["Làm thợ hàn", "thợ hàn"], ["Đi Hàn Quốc", "Hàn Quốc"]] };
    return null;
  }

  // ===== Lấy điều kiện, dùng ở ô tìm kiếm =====
  const NGHE = [ // chữ trong câu chuẩn, tên nhóm bên Đài Loan, tên nhóm bên Châu Âu
    [/\b(?:giup viec|khan ho cong|viec nha)\b/, "Giúp việc gia đình", "Chăm sóc người già"], [/\b(?:ho ly|duong lao|vien duong|dieu duong|cham soc nguoi gia)\b/, "Hộ lý", "Chăm sóc người già"], [/\b(?:cnc|may phay|may tien)\b/, "CNC", "Cơ khí, thợ hàn"],
    [/\b(?:tho han|co khi|tho nguoi|ket cau thep)\b/, "Cơ khí, thợ hàn", "Cơ khí, thợ hàn"], [/\b(?:xay dung|cop pha|be tong|op lat|dien nuoc|lap dat|son nha)\b/, "Xây dựng, lắp đặt", "Xây dựng"], [/\b(?:may mac|det may|det|det vai|det nhuom)\b/, "Dệt may", "May mặc"],
    [/\bchan nuoi\b/, "Chăn nuôi", "Chăn nuôi"], [/\b(?:nong nghiep|nha kinh|nong trai)\b/, "Nông nghiệp", "Nông nghiệp"], [/\b(?:nha hang|nau an|dau bep|khach san|buong phong)\b/, "Nấu ăn", "Nhà hàng, khách sạn"], [/\b(?:dien tu|phong sach|ban dan|bo mach)\b/, "Điện tử", "Công xưởng"],
    [/\b(?:lai xe|kho van|xe nang|boc xep)\b/, "", "Lái xe, kho vận"], [/\b(?:che bien (?:thuc pham|thit|ca|thuy san)|thuc pham|xuc xich|banh keo|banh mi|dong hop|loc thit|giet mo|lo mo)\b/, "Công xưởng", "Chế biến thực phẩm"], [/\b(?:nha may|cong xuong|dong goi|lap rap|dung may|van hanh may|cong nhan)\b/, "Công xưởng", "Công xưởng"]
  ];
  const NUOC = [["Hy Lạp", /\b(?:hy lap|hi lap|greece)\b/], ["Ba Lan", /\b(?:ba lan|balan|poland)\b/], ["Hungary", /\b(?:hungary|hungari|hung ga ri|(?:di|sang|nuoc|o) hung)\b/], ["Romania", /\b(?:romania|rumani|ru ma ni|rumania)\b/], ["Đức", /\b(?:nuoc|di|sang|qua|o|ben|cong hoa lien bang) duc\b/], ["Séc", /\b(?:nuoc|di|sang|qua|o|ben|cong hoa) (?:sec|tiep)\b/], ["Slovakia", /\b(?:slovakia|slovakya|xlo va ki a)\b/], ["Bulgaria", /\b(?:bulgaria|bungari|bun ga ri)\b/], ["Croatia", /\b(?:croatia|cro a ti a)\b/], ["Serbia", /\b(?:serbia|xec bi)\b/], ["Litva", /\b(?:litva|lithuania|lit va)\b/], ["Bồ Đào Nha", /\bbo dao nha\b/], ["Tây Ban Nha", /\btay ban nha\b/], ["Síp", /\b(?:dao sip|di sip|sang sip|cyprus)\b/], ["Malta", /\bmalta\b/], ["Nhật Bản", /\b(?:nhat ban|di nhat|sang nhat|nuoc nhat)\b/], ["Hàn Quốc", /\b(?:han quoc|nuoc han)\b/], ["Úc", /\b(?:nuoc|di|sang) uc\b/], ["Canada", /\bcanada\b/], ["Pháp", /\b(?:nuoc|di|sang|o|ben) phap\b/], ["Ý", /\b(?:nuoc y|di y|sang y|italia|italy)\b/], ["Bỉ", /\b(?:nuoc|sang) bi\b/], ["Áo", /\bnuoc ao\b/], ["Nga", /\b(?:nuoc|di|sang) nga\b/], ["Anh", /\bnuoc anh\b/], ["Mỹ", /\b(?:nuoc|di|sang) my\b/], ["New Zealand", /\b(?:new zealand|niu di lan)\b/]];
  const HOC = ["Không yêu cầu", "Tiểu học", "Cấp 2", "Cấp 3", "Trung cấp", "Cao đẳng", "Đại học"];
  /** Chữ nối, chữ xưng hô, chữ đã hiểu ở trên: không đem đi tìm trong đơn. */
  const THUA = new Set("toi em anh chi minh tui chau con co chu bac ong ba me chong vo nguoi nha be ban tim kiem viec don hang di lam muon can thich mong cho o tai ben den toi voi va hay hoac thi la ma nhung nay do kia nao gi sao the vay a ah nhe nha ha oi vang duoc dc khong ko hong chua co con cua mot cac nhung may bao nhieu luong thu nhap thang ngay tren duoi tu khoang tam hon it nhat phi thap cao nang tuoi nam nu nien sinh kinh nghiem hinh xam bay nhanh dau cung tang ca nhieu so nuoc mien loan dai chau au sap thi tuyen roi ve qua sang nghe giup hoi nua luon rat hop nhau dung nhang nhe quen phong tro dinh phu vua dang ra vao len xuong chung mot lan bi neu khi de tot nghiep hoc cap het bang quoc han lai theo ca minh tuan nhan vo lay thay biet noi xin chao trong ngoai cong ty".split(" "));
  /** "chị 40 tuổi", "anh 35 tuổi": người nói tự xưng, chỉ nhận khi viết đủ dấu và số tuổi đi liền sau. "Đi Anh 30 tuổi" là nước Anh. */
  const XUNG = /(?<!(?:đi|sang|nước|qua|ở|bên|làm))\s(?:(anh|chú)|chị|cô|dì)\s(?:năm nay\s)?\d{2}\s?tuổi/u;
  const co = (f, n) => { const k = bo(n).replace(/^tp\. /, ""); return k.length > 1 && (` ${f} `).replace(/[,.]/g, " ").includes(` ${k} `); };
  /**
   * bang: { eu, mien: {tên miền: [huyện]}, nuoc: [...], nganh: [...], rate, nam }. Trả về null khi câu không có điều kiện nào.
   * ai: điều về người tìm việc; loc: điều kiện của đơn; moi: các ý đã hiểu, để hiện cho khách xem và bỏ từng ý.
   */
  function hieu(text, bang) {
    const f = chuan(text), g = f.replace(/\b(?:dai|viet|mien|phia|ho|quang|ha) nam\b|\bnam dau\b/g, " "), ai = {}, loc = {}, moi = [], ghi = (nhom, k, v, t) => { nhom[k] = v; moi.push([nhom === ai ? "ai" : "loc", k, t]); };
    if (/\bvo chong\b/.test(f)) ghi(ai, "who", "couple", "Vợ chồng"); else { const nam = /\bnam\b/.test(g), nu = /\bnu\b/.test(g); const x = nam || nu ? null : XUNG.exec(` ${String(text).normalize("NFC").toLowerCase()}`); if (nam !== nu || x) ghi(ai, "who", nam || (x && x[1]) ? "Nam" : "Nữ", nam || (x && x[1]) ? "Nam" : "Nữ"); }
    const y = /\bsinh (?:nien )?(19[5-9]\d|20[01]\d)\b/.exec(f) || /\bsinh nien (\d{2})\b/.exec(f), a = /\b(\d{2}) ?(?:tuoi|t)\b/.exec(f.replace(/\b(?:cu|ba|ong) (?:\w+ )?\d{2} tuoi\b/g, " ")) || /\btuoi (?:la )?(\d{2})\b/.exec(f) || /\b(?:nam|nu|em|toi|minh|chau|nien nay) (\d{2})\b(?! ?(?:kg|ky|ki|can|cm|trieu|tr|k|nghin|ngan|nguoi|gio|thang|ngay|nien|[.,]\d))/.exec(f);
    const n = Number(y ? y[1] : 0), age = a ? Number(a[1]) : y ? bang.nam - (n < 100 ? (n > 30 ? 1900 + n : 2000 + n) : n) : 0; if (age >= 16 && age <= 65) ghi(ai, "age", age, `${age} tuổi`);
    const h = /\b1? ?m ?(\d{2})\b/.exec(f) || /\b1[.,](\d{2}) ?m?\b(?! ?(?:trieu|tr|euro|k))/.exec(f), h1 = /\b1m(\d)\b/.exec(f) || /\bcao (?:khoang |tam )?m ?(\d)\b/.exec(f), hc = /\b(1[3-9]\d) ?(?:cm|phan)\b/.exec(f) || /\bcao (?:khoang |tam )?(1[3-9]\d)\b/.exec(f), cao = h ? 100 + Number(h[1]) : h1 ? 100 + Number(h1[1]) * 10 : hc ? Number(hc[1]) : 0; if (cao >= 130 && cao <= 200) ghi(ai, "height", cao, `Cao ${cao} cm`);
    const w = /\b(\d{2,3}) ?(?:kg|ky|ki|kilo|can)\b/.exec(f) || /\bnang (?:khoang |tam )?(\d{2,3})\b(?! ?(?:trieu|k|nghin))/.exec(f); if (w && w[1] >= 35 && w[1] <= 130) ghi(ai, "weight", Number(w[1]), `${w[1]} kg`);
    if (/\bkhong kinh nghiem\b/.test(f)) ghi(ai, "noExp", true, "Chưa có kinh nghiệm");
    if (!bang.eu) { if (/\b(?:hinh )?xam\b/.test(f) && !/\bkhong (?:co )?(?:hinh )?xam\b/.test(f)) ghi(ai, "tattoo", true, "Có hình xăm"); if (/\b(?:di (?:dai loan |dai )?ve roi|ve nuoc roi|tung (?:di|lam) (?:o )?dai(?: loan)?|di dai (?:loan )?roi|di roi|tai xuat|dvr)\b/.test(f)) ghi(ai, "returnee", true, "Từng đi Đài Loan"); }
    if (bang.eu) { const c = (bang.nuoc || []).find(x => co(f, x) && (x.length > 4 || (NUOC.find(z => z[0] === x) || [, /$^/])[1].test(f))) || (NUOC.find(([, re]) => re.test(f)) || [])[0]; if (c) ghi(loc, "country", c, c); }
    else { const all = Object.entries(bang.mien || {}); let r = "", c = ""; for (const [m, hs] of all) for (const x of hs) if (!c && co(f, x) && !(m === x.replace("TP. ", "") && !/\b(?:tp|thanh pho)\b/.test(f))) { c = x; r = m; } if (!c) for (const [m] of all) if (!r && co(f, m)) r = m; const mien = /\bmien (bac|trung|nam|dong)\b/.exec(f); if (!r && mien) r = { bac: "Đài Bắc", trung: "Đài Trung", nam: "Đài Nam", dong: "Đông Đài Loan" }[mien[1]]; if (c) { loc.region = r; ghi(loc, "county", c, c); } else if (r) ghi(loc, "region", r, (bang.tenMien || (x => x))(r)); }
    const j = NGHE.find(([re]) => re.test(f)), nghe = j && j[bang.eu ? 2 : 1]; if (nghe && (!bang.nganh || bang.nganh.includes(nghe))) ghi(loc, "industry", nghe, nghe);
    const m = /\b(?:luong|thu nhap|kiem|muc|tren|tu|hon|it nhat)[^\d]{0,22}(\d{1,3})(?:[.,]?(\d{3}))? ?(k|nghin|ngan|trieu|tr|cu|dai te|te|nt|euro|eur|e)?\b(?! ?(?:tuoi|kg|ky|can|cm|m\b|nguoi|gio|thang|nien|ngay))/.exec(f);
    if (m) { const u = m[3] || "", vnd = /^(trieu|tr|cu)$/.test(u); let v = Number(m[2] ? m[1] + m[2] : m[1]); if (!m[2] && /^(k|nghin|ngan|dai te|te|nt)$/.test(u)) v *= 1000; if (vnd) v = bang.rate ? Math.round((v * 1e6) / bang.rate / 100) * 100 : 0; const [lo, hi] = bang.eu ? [300, 9000] : [15000, 200000]; if ((m[2] || u) && v >= lo && v <= hi) ghi(loc, "pay", v, `Lương, thu nhập từ ${vnd ? `${m[1]} triệu` : `${v.toLocaleString("vi-VN")} ${bang.eu ? "euro" : "NT$"}`}`); }
    if (!loc.pay && /\bluong cao nhat\b/.test(f)) ghi(loc, "sort", "pay", "Lương cao xếp trước"); else if (/\btang ca nhieu\b/.test(f)) ghi(loc, "sort", "ot", "Tăng ca nhiều xếp trước");
    if (/\bphi thap\b/.test(f)) ghi(loc, "lowFee", true, "Phí thấp"); if (/\bbay nhanh\b/.test(f)) ghi(loc, "fastFlight", true, "Bay nhanh"); if (/\b(?:sap thi|thi (?:som|tuan nay|thang nay)|sap phong van|phong van som)\b/.test(f)) ghi(loc, "soon", true, "Sắp thi tuyển");
    const hv = /\b(?:hoc het|tot nghiep|hoc|bang|trinh do|hoc xong) (?:lop )?(cap (?:1|2|3)|thcs|thpt|trung cap|cao dang|dai hoc|9|12)\b/.exec(f); if (hv) { const n = { "cap 1": 1, "cap 2": 2, thcs: 2, 9: 2, "cap 3": 3, thpt: 3, 12: 3, "trung cap": 4, "cao dang": 5, "dai hoc": 6 }[hv[1]]; ghi(loc, "edu", n, `Học ${HOC[n].toLowerCase()}`); }
    const sang = bang.eu ? (/\bdai loan\b/.test(f) && !loc.country ? "Đài Loan" : "") : (NUOC.find(([, re]) => re.test(f)) || [""])[0];
    // Chữ chưa hiểu, chia theo cụm liền nhau: có trong đơn thì lọc theo, không có thì nói thật là chưa hiểu.
    let con = f; for (const re of [j && j[0], loc.country && (NUOC.find(([n]) => n === loc.country) || [])[1], loc.country && new RegExp(`\\b${bo(loc.country)}\\b`), loc.county && new RegExp(`\\b(?:tp )?${bo(loc.county).replace("tp. ", "")}\\b`), loc.region && new RegExp(`\\b${bo(loc.region)}\\b`), hv && new RegExp(hv[0])]) if (re) con = con.replace(new RegExp(re.source, "g"), " | ");
    con = con.replace(/\b1m\d*\b|\b\d+(?:[.,]\d+)* ?(?:tuoi|t|kg|ky|ki|kilo|can|cm|phan|m|k|nghin|ngan|trieu|tr|cu|euro|eur|dai te|te|nt)?\b/g, " | ").split("|").map(x => x.replace(/[^a-z0-9 ]/g, " ").split(/\s+/).map(w => (THUA.has(w) || w.length < 2 ? "|" : w)).join(" ")).join("|").split("|").map(x => x.trim()).filter(x => x.includes(" ") || x.length > 5);
    const goc = doiSo(text).split(/\s+/).map(x => x.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")); con = con.map(x => { const n = x.split(" ").length; for (let i = 0; i + n <= goc.length; i++) { const g = goc.slice(i, i + n).join(" "); if (bo(g) === x) return g; } return x; }); // trả lại chữ có dấu như khách gõ
    const hoi = haiNghia(text); return moi.length || hoi || sang ? { cau: f, ai, loc, moi, hoi, sang, con } : null;
  }

  // ===== Đọc thêm từ chữ trong đơn, để lọc. Đơn không ghi thì trả về null, không đoán =====
  const gop = o => bo([o.requirements, o.summary, o.jobs_text, o.interview_type].filter(Boolean).join(" . "));
  /** Học vấn đơn đòi: 0 không yêu cầu, 1 tiểu học, 2 cấp 2, 3 cấp 3, 4 trung cấp, 5 cao đẳng, 6 đại học. */
  function hocVan(o) {
    const t = gop(o); if (/\bkhong (?:yeu cau|can|doi hoi) (?:ve )?(?:hoc van|hoc luc|trinh do|bang cap)|(?:hoc van|hoc luc|trinh do(?: hoc van)?|bang cap) ?:? ?khong (?:yeu cau|can|gioi han)/.test(t)) return 0;
    const lv = [[1, /\btieu hoc\b|\bcap (?:1|i)\b(?!\/)/], [2, /\bthcs\b|\bcap (?:2|ii)\b|\b9\/12\b/], [3, /\bthpt\b|\bcap (?:3|iii)\b|\b12\/12\b/], [4, /\btrung cap\b/], [5, /\bcao dang\b/], [6, /\bdai hoc\b/]].filter(([, re]) => re.test(t)).map(([n]) => n);
    return lv.length ? lv[0] : null;
  }
  /** Bao lâu thì bay, tính bằng tháng, lấy mức lâu hơn: "4-6 tháng" là 6. */
  function baoLau(o) {
    const d = bo(o.depart_text), m = /(\d{1,2})(?: ?(?:-|–|den|toi) ?(\d{1,2}))? ?(thang|tuan|ngay)\b(?!\/)/.exec(d); if (m && !/\/ ?gio/.test(d)) { const v = Number(m[2] || m[1]) / { thang: 1, tuan: 4.3, ngay: 30 }[m[3]]; if (v > 0 && v <= 24) return v; }
    return o.is_fast_flight || /\bbay (?:ngay|luon|nhanh)\b|\bdong visa luon\b/.test(gop(o)) ? 1 : null;
  }
  /** Phí ghi bằng triệu đồng. Tiền ăn ở, tiền trừ hằng tháng không phải phí đi. */
  function phi(o) { const m = /(\d{1,3}(?:[.,]\d)?) ?(?:trieu|tr)\b/.exec(bo(o.fee_text)); return m && !/an o|moi thang|\/ ?thang/.test(bo(o.fee_text)) ? Number(m[1].replace(",", ".")) : null; }
  return { bo, doiSo, chuan, haiNghia, hieu, hocVan, baoLau, phi, HOC };
});
