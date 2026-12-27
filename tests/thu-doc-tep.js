/** Chạy bằng tay hoặc từ tests/thu-dien-thoai.sh: máy này có đọc được chữ trong PDF và trong ảnh, làm được bản ảnh cho khách xem không, mất bao lâu. Tệp mẫu tự vẽ, không có dữ liệu thật. */
const jpeg = require("jpeg-js");
const { FileReader } = require("../server/europe/reader");
const { makePics } = require("../server/europe/guest-pic");

/** PDF một trang, chữ to. Ít hơn 40 chữ cái thì phần đọc PDF coi là trang ảnh và phải đọc bằng mắt, nên thử được cả bộ đọc ảnh. */
function pdf(lines) {
  const body = `BT /F1 40 Tf 60 700 Td 60 TL ${lines.map(l => `(${l}) Tj T*`).join(" ")} ET`;
  const obj = ["<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[3 0 R]/Count 1>>", "<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Resources<</Font<</F1 4 0 R>>>>/Contents 5 0 R>>", "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>", `<</Length ${body.length}>>stream\n${body}\nendstream`];
  let out = "%PDF-1.4\n"; const at = obj.map((o, i) => { const p = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return p; }), x = out.length;
  return Buffer.from(`${out}xref\n0 6\n0000000000 65535 f \n${at.map(p => `${String(p).padStart(10, "0")} 00000 n \n`).join("")}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`, "latin1");
}

(async () => {
  const r = new FileReader({ log: console.error }), run = async (name, buf, want, ocr) => {
    const t = Date.now(), out = await r.read(buf, "thu.pdf"); if (!!out.ocr !== ocr || !want.test(out.text)) throw new Error(`${name}: đọc ra "${out.text}"`);
    console.log(`${name}: đúng, ${((Date.now() - t) / 1000).toFixed(1)} giây`);
  };
  await run("Chữ trong PDF", pdf(["Tuyen 4 nam nu di Hy Lap", "Luong co ban 920 EUR mot thang", "Nong nghiep, 20 den 50 tuoi"]), /920 EUR/, false);
  await run("Chữ trong ảnh", pdf(["Hy Lap 920 EUR", "20 - 50"]), /920 EUR/, true);
  await r.stop();
  // Ảnh cỡ chụp từ điện thoại, 3000 x 4000: làm bản thu gọn cho khách xem ở luồng phụ.
  const t = Date.now(), W = 3000, H = 4000, buf = jpeg.encode({ data: Buffer.alloc(W * H * 4, 210), width: W, height: H }, 70).data, p = await makePics({ kind: "jpg", buf, small: true }); if (!(p.w <= 1600 && p.h <= 4000 && p.data.length && p.small)) throw new Error(`Ảnh cho khách: ra ${p.w}x${p.h}`);
  console.log(`Ảnh cho khách: ${p.w}x${p.h}, ${((Date.now() - t) / 1000).toFixed(1)} giây`);
})().catch(e => { console.error(e); process.exit(1); });
