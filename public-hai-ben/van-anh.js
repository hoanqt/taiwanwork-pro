/**
 * Vân tay ảnh, phần chạy trên máy của khách và cán bộ. Chỉ có ở web hai tab. Cách tính phải giống hệt printOf ở server/pic-print.js (có ca thử so hai bên).
 * Tính xong chỉ gửi vân tay lên máy chủ: ảnh đã có trên web thì ra đơn ngay, không phải tải ảnh lên và chờ đọc chữ. Không nhận ra thì nơi gọi gửi ảnh lên đọc như thường.
 */
(function (root, make) { if (typeof module === "object" && module.exports) module.exports = make(); else root.VAN = make(); })(typeof self !== "undefined" ? self : this, function () {
  const W = 32, H = 64, WIDE = 1080, DARK = 40, GAP = 0.015;
  /** Một vùng ảnh (x, y, w, h trong tấm rộng full điểm) thành vân tay. */
  function printOf(data, full, { x = 0, y = 0, w, h }) {
    if (w < W || h < H) return null; const d = new Uint8Array(W * H);
    for (let j = 0; j < H; j++) {
      const y0 = Math.floor(j * h / H), y1 = Math.max(y0 + 1, Math.floor((j + 1) * h / H));
      for (let i = 0; i < W; i++) {
        const x0 = Math.floor(i * w / W), x1 = Math.max(x0 + 1, Math.floor((i + 1) * w / W)); let sum = 0;
        for (let r = y0; r < y1; r++) for (let p = ((y + r) * full + x + x0) * 4, end = ((y + r) * full + x + x1) * 4; p < end; p += 4) sum += data[p] * 77 + data[p + 1] * 151 + data[p + 2] * 28;
        d[j * W + i] = Math.round(sum / 256 / ((y1 - y0) * (x1 - x0)));
      }
    }
    return { r: w / h, d };
  }
  /** Ảnh chụp màn hình lúc đang xem ảnh: tấm ảnh nằm giữa, trên dưới là nền đen. Cắt bỏ nền đen, giữ khoảng cao nhất. Không có nền đen thì trả null. */
  function trim(data, w, h) {
    const light = (at, step, n) => { let m = 0; for (let k = 0; k < n; k++) { const p = (at + k * step) * 4; if (data[p] * 77 + data[p + 1] * 151 + data[p + 2] * 28 > DARK * 256) m++; } return m / n > 0.3; };
    const longest = (n, on, least) => { let best = [0, 0], from = -1, dark = 0; for (let i = 0; i <= n; i++) { const yes = i < n && on(i); if (yes) { if (from < 0) from = i; dark = 0; } else if (from >= 0 && (++dark >= least || i === n)) { const end = i - dark + 1; if (end - from > best[1] - best[0]) best = [from, end]; from = -1; dark = 0; } } return best; };
    const [y0, y1] = longest(h, i => light(i * w, 1, w), Math.max(3, Math.round(h * GAP))); if (y1 - y0 < H) return null;
    const [x0, x1] = longest(w, i => light(y0 * w + i, w, y1 - y0), Math.max(3, Math.round(w * GAP))), box = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    return box.w < W || (box.w > w * 0.985 && box.h > h * 0.985) ? null : box;
  }
  const pack = p => { let s = ""; for (const v of p.d) s += String.fromCharCode(v); return { r: p.r, d: btoa(s) }; };
  /** Vân tay của một tệp ảnh: cả tấm, và phần giữa nếu có nền đen quanh. Không mở được (tệp Word, PDF, ảnh lạ) thì trả mảng trống. */
  async function prints(file) {
    try {
      if (!self.createImageBitmap || (file.type && !/^image\//.test(file.type))) return []; const b = await createImageBitmap(file, { imageOrientation: "from-image" }), k = Math.min(1, WIDE / b.width), c = document.createElement("canvas"), w = c.width = Math.round(b.width * k), h = c.height = Math.round(b.height * k);
      if (w * h > 12e6) { b.close(); return []; } const g = c.getContext("2d", { willReadFrequently: true }); g.fillStyle = "#fff"; g.fillRect(0, 0, w, h); g.imageSmoothingQuality = "high"; g.drawImage(b, 0, 0, w, h); b.close();
      const data = g.getImageData(0, 0, w, h).data, box = trim(data, w, h); c.width = c.height = 0; return [{ w, h }, box].flatMap(x => { const p = x && printOf(data, w, x); return p ? [pack(p)] : []; });
    } catch { return []; }
  }
  return { prints, printOf, trim };
});
