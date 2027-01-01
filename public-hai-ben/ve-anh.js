/**
 * Vẽ ảnh giới thiệu đơn ngay trên máy cán bộ bằng canvas: vuông 1:1, dọc 9:16, ngang 16:9. Chỉ web hai tab. Không gửi gì ra ngoài, không dùng AI.
 * Chữ, số lấy nguyên từ máy chủ (phần "image" ở server/posts.js). Chữ dài thì thu nhỏ, xuống dòng; ô vẫn không vừa thì ghi "Xem trong đơn", không cắt giữa chừng.
 * Bản đồ đọc từ chính tệp bản đồ của trang khách (ban-do.js, ban-do-au.js).
 */
window.TWVeAnh = (() => {
  const SIZES = { vuong: [1080, 1080, "Vuông 1:1"], doc: [1080, 1920, "Dọc 9:16"], ngang: [1920, 1080, "Ngang 16:9"] };
  const FONT = '"Signika Anh", "Segoe UI", Roboto, sans-serif', ROOT = new URL(".", document.currentScript.src).href, maps = {}; let fonts = null;

  // ---------- Màu ----------
  const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), hex = a => `#${a.map(x => Math.round(x).toString(16).padStart(2, "0")).join("")}`, mix = (a, b, t) => { const x = rgb(a), y = rgb(b); return hex(x.map((v, i) => v + (y[i] - v) * t)); };
  const lum = h => { const [r, g, b] = rgb(h).map(v => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; }, gap = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const ink = bg => (gap("#ffffff", bg) >= 4.5 ? "#ffffff" : "#0a1f26");
  /** Giữ màu công ty nhưng đẩy sáng hoặc tối tới khi đọc được trên nền đó. */
  const clear = (c, bg, need = 4.5) => { const to = lum(bg) > 0.3 ? "#000000" : "#ffffff"; for (let t = 0; t <= 1; t += 0.1) { const x = mix(c, to, t); if (gap(x, bg) >= need) return x; } return ink(bg); };

  // ---------- Chữ ----------
  async function ready() {
    if (!fonts) fonts = (async () => { for (const [f, r] of [["chu-latin.woff2", undefined], ["chu-viet.woff2", "U+0102-0103, U+0110-0111, U+0128-0129, U+0168-0169, U+01A0-01A1, U+01AF-01B0, U+1EA0-1EF9, U+20AB"]]) { const x = new FontFace("Signika Anh", `url(${ROOT}${f})`, { weight: "400 700", ...(r ? { unicodeRange: r } : {}) }); document.fonts.add(await x.load()); } await document.fonts.load('700 40px "Signika Anh"', "Đơn hàng ằ ơ ư"); })().catch(() => { fonts = null; });
    return fonts;
  }
  const set = (g, size, weight) => { g.font = `${weight} ${size}px ${FONT}`; };
  function wrap(g, text, w) {
    const rows = []; for (const part of String(text).split("\n")) { let row = ""; for (const word of part.split(/\s+/).filter(Boolean)) { const next = row ? `${row} ${word}` : word; if (!row || g.measureText(next).width <= w) row = next; else { rows.push(row); row = word; } } if (row) rows.push(row); } return rows;
  }
  /** Cỡ chữ lớn nhất mà vẫn vừa khung. ok = false: cỡ nhỏ nhất vẫn không vừa. */
  function fit(g, text, { w, h = 1e4, max, min, weight = 600, lead = 1.14, rows: most = 99 }) {
    let last = null;
    for (let size = max; size >= min; size -= size > 60 ? 4 : 2) { set(g, size, weight); const rows = wrap(g, text, w), wide = Math.max(0, ...rows.map(r => g.measureText(r).width)); last = { size, rows, weight, lead, wide, h: rows.length * size * lead, ok: wide <= w + 0.5 && rows.length <= most && rows.length * size * lead <= h + 0.5 }; if (last.ok) return last; }
    return last;
  }
  /** Tên đơn quá dài: bớt chữ cuối, thêm dấu ba chấm. */
  function cutTo(g, f, { w, h, rows: most = 99 }) { set(g, f.size, f.weight); const n = Math.max(1, Math.min(most, Math.floor(h / (f.size * f.lead)))), rows = f.rows.slice(0, n); let s = rows[n - 1] || rows[rows.length - 1]; while (s && g.measureText(`${s}…`).width > w) s = s.includes(" ") ? s.replace(/\s+\S+$/, "") : s.slice(0, -1); rows[rows.length - 1] = `${s.replace(/[\s,;.–-]+$/, "")}…`; return { ...f, rows, h: rows.length * f.size * f.lead, cut: true }; }
  function put(g, f, x, y, color, align = "left") { set(g, f.size, f.weight); g.fillStyle = color; g.textAlign = align; g.textBaseline = "alphabetic"; f.rows.forEach((r, i) => g.fillText(r, x, y + f.size * (0.82 + (f.lead - 1) / 2) + i * f.size * f.lead)); g.textAlign = "left"; return y + f.h; }

  // ---------- Bản đồ ----------
  async function mapOf(data) {
    const file = data.nuoc === "Đài Loan" ? "ban-do.js" : "ban-do-au.js"; if (!maps[file]) maps[file] = fetch(`${ROOT}${file}`).then(r => (r.ok ? r.text() : Promise.reject(new Error("map")))).then(readMap).catch(() => { delete maps[file]; return null; });
    const m = await maps[file]; if (!m) return null; const on = data.nuoc === "Đài Loan" ? (m.land[data.tinh] ? [data.tinh] : Object.keys(m.land).filter(k => m.land[k].r === data.vung)) : m.land[data.nuoc] ? [data.nuoc] : []; return on.length ? { ...m, on, tw: data.nuoc === "Đài Loan" } : null;
  }
  const readMap = s => { const land = {}; for (const [, q, n, r, c, b, d] of s.matchAll(/^\s*(?:"([^"]+)"|([^\s":]+)): \{ r: "([^"]*)", c: \[([^\]]*)\], b: \[([^\]]*)\], d: "([^"]*)" \}/gm)) land[q || n] = { r, c: c.split(",").map(Number), b: b.split(",").map(Number), d }; const back = /const NEN = "([^"]*)"/.exec(s); return { land, back: back ? back[1] : "" }; };
  /** Vẽ bản đồ vào khung; nơi làm tô màu nổi bật. Đài Loan: thấy cả đảo. Châu Âu: phóng vừa đủ thấy nước đó và các nước quanh. */
  function drawMap(g, m, [x, y, w, h], { land, line, hot, over }) {
    if (!m.tw && over) { const [x2, y2, w2, h2] = over; drawMap(g, m, over, { land, line, hot }); const s = g.createLinearGradient(x2, 0, x2 + w2 * 0.42, 0); s.addColorStop(0, line); s.addColorStop(0.25, line); s.addColorStop(1, `${line}00`); g.fillStyle = s; g.fillRect(x2 - 2, y2, w2 + 2, h2); if (y2 > 0) { const t = g.createLinearGradient(0, y2, 0, y2 + 130); t.addColorStop(0, line); t.addColorStop(1, `${line}00`); g.fillStyle = t; g.fillRect(x2 - 2, y2 - 2, w2 + 2, 140); } return; }
    const bs = (m.tw ? Object.keys(m.land).filter(k => k !== "Bành Hồ") : m.on).map(k => m.land[k].b), b = [Math.min(...bs.map(v => v[0])), Math.min(...bs.map(v => v[1])), Math.max(...bs.map(v => v[2])), Math.max(...bs.map(v => v[3]))];
    let bw = b[2] - b[0], bh = b[3] - b[1]; const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2; if (!m.tw) { bw = Math.max(bw * 1.9, 130); bh = Math.max(bh * 1.9, 130); } const k = m.tw ? Math.min(w / bw, h / bh) : Math.min(w / bw, h / bh) * 1.25;
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); const px = m.tw ? 0.5 : 0.62; g.translate(x + w * px, y + h / 2); g.scale(k, k); g.translate(-cx, -cy); g.lineJoin = "round"; g.lineWidth = 1.4 / k; g.strokeStyle = line;
    if (m.back) { g.fillStyle = land; g.globalAlpha = 0.45; g.fill(new Path2D(m.back)); g.globalAlpha = 1; } for (const [n, v] of Object.entries(m.land)) { const p = new Path2D(v.d); g.fillStyle = m.on.includes(n) ? hot : land; g.fill(p); g.stroke(p); } g.restore();
  }

  // ---------- Các khối dùng chung ----------
  const box = (g, x, y, w, h, r, color) => { g.fillStyle = color; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); };
  /** Mã QR trên nền trắng, lề bốn ô như chuẩn yêu cầu, mỗi ô là số điểm ảnh nguyên để máy ảnh đọc rõ. */
  function qr(g, rows, x, y, size) { const n = rows.length + 8, c = Math.floor(size / n), all = c * n, ox = x + (size - all) / 2, oy = y + (size - all) / 2; box(g, x, y, size, size, 18, "#ffffff"); g.fillStyle = "#000000"; rows.forEach((r, i) => { for (let j = 0; j < r.length; j++) if (r[j] === "1") g.fillRect(Math.round(ox + (j + 4) * c), Math.round(oy + (i + 4) * c), c, c); }); }
  /** Logo đã tải lên, trên nền đậm thì đặt trên miếng nền trắng cho rõ; chưa có thì ghi tên công ty bằng chữ thường, không tự vẽ logo. */
  function brand(g, c, x, y, w, h, color) { const im = c.logo; if (im) { const plate = color === "#ffffff" ? 10 : 0, k = Math.min((w - plate * 2) / im.width, (h + 12 - plate * 2) / im.height), iw = im.width * k, ih = im.height * k; if (plate) box(g, x, y - 6, iw + plate * 2, ih + plate * 2, 12, "#ffffff"); g.drawImage(im, x + plate, y - 6 + plate, iw, ih); return; } if (c.short) put(g, fit(g, c.short, { w, h, max: 50, min: 26, weight: 700, rows: 1 }), x, y, color); }
  /** Tên đơn. Chừa khoảng cho dấu mũ, dấu hỏi của chữ hoa ở dòng đầu. */
  function title(g, c, x, y, w, h, max, color, min = 34) { const room = h - Math.round(max * 0.13); let f = fit(g, c.ten, { w, h: room, max, min, weight: 700, lead: 1.1 }); if (!f.ok) { f = cutTo(g, f, { w, h: room }); c.out.cut.push("Tên đơn"); } return put(g, f, x, y + Math.round(f.size * 0.13), color); }
  /** Lương: nhãn, số lớn, câu ghi chú (chữ tạm ghi luôn có). */
  function pay(g, c, x, y, w, h, { max, label, num, note }) {
    const p = c.d.luong, nh = 40, a = fit(g, p.nhan, { w, max: 34, min: 24, weight: 500, rows: 1 }); put(g, a, x, y, label); let gh = p.ghi ? fit(g, p.ghi, { w, h: 84, max: 30, min: 24, weight: 500, rows: 2 }) : null; if (gh && !gh.ok) gh = p.tam ? cutTo(g, gh, { w, h: 84 }) : null;
    const f = fit(g, p.so, { w, h: h - nh - (gh ? gh.h + 8 : 0), max: p.co ? max : Math.min(max, 64), min: 34, weight: 700, rows: w > 700 ? 1 : 2, lead: 1.04 }); let yy = put(g, f.ok ? f : fit(g, "Xem trong đơn", { w, max: 60, min: 30, weight: 700, rows: 1 }), x, y + nh, num); if (!f.ok) c.out.see.push("Lương"); if (gh) yy = put(g, gh, x, yy + 6, note); return yy;
  }
  /** Các dòng thông tin. cols: số cột. Nhiều dòng quá thì bớt từ dòng ít quan trọng nhất ở cuối. */
  function facts(g, c, x, y, w, h, { cols = 1, label, value, line, side = 0, min = 62, size = 36 }) {
    let list = c.d.dong.filter(([k, v]) => k !== "Ăn ở" || v.length <= 70); const fits = Math.max(1, Math.floor(h / min)) * cols; list = list.slice(0, fits); const rows = Math.ceil(list.length / cols), rh = Math.min(h / rows, side ? 86 : 112), gapX = 36, cw = (w - gapX * (cols - 1)) / cols;
    list.forEach(([k, v], i) => {
      const cx = x + (i % cols) * (cw + gapX), cy = y + Math.floor(i / cols) * rh, vx = side ? cx + side : cx, vw = side ? cw - side : cw, lh = side ? 0 : 34, room = rh - lh - 12; let f = fit(g, v, { w: vw, h: room, max: size, min: 25, weight: 600, lead: 1.1, rows: 2 }); if (!f.ok && k === "Ăn ở") return; if (!f.ok) { f = fit(g, "Xem trong đơn", { w: vw, h: room, max: size, min: 20, weight: 600, rows: 1 }); c.out.see.push(k); }
      if (line) { g.fillStyle = line; g.fillRect(cx, cy, cw, 2); } const a = fit(g, k, { w: side ? side - 16 : cw, max: 28, min: 20, weight: 500, rows: 1 }); if (side) { put(g, a, cx, cy + (rh - a.h) / 2 + 2, label); put(g, f, vx, cy + (rh - f.h) / 2 + 2, value); } else { put(g, a, cx, cy + 8, label); put(g, f, vx, cy + 8 + lh, value); }
    });
  }
  /** Cuối ảnh: mã QR, cách liên hệ, tên công ty và giấy phép. tall: xếp dọc. */
  function foot(g, c, x, y, w, h, { color, soft, tall = false, q = 220 }) {
    const d = c.d, tx = tall ? x : x + q + 30, tw = tall ? w : w - q - 30, big = tall ? 1.2 : 1; qr(g, c.qr, x, y + (tall ? 0 : (h - q) / 2), q); set(g, 22, 500); const link = g.measureText(c.link).width <= tw ? c.link : c.link.replace("/", "/\n");
    const items = [["Câu mời", "Quét mã hoặc mở đường dẫn để xem đơn, để lại số", 34, 700, color, 24, 3], ["Đường dẫn", link, 26, 500, soft, 16, 2], ...(d.so_zalo ? [["Zalo", `Zalo ${d.so_zalo}${d.can_bo ? ` (${d.can_bo})` : ""}`, 34, 700, color, 22, 2]] : []), ...(d.cong_ty ? [["Tên công ty", d.cong_ty, 24, 500, soft, 16, 4]] : []), ...(d.giay_phep ? [["Giấy phép", `Giấy phép ${d.giay_phep}`, 24, 500, soft, 16, 1]] : [])];
    const room = tall ? h - q - 24 : h; let k = 1, fs; do { fs = items.map(([, t, max, weight, , min, rows]) => fit(g, t, { w: tw, max: Math.max(min, Math.round(max * big * k)), min, weight, rows, lead: 1.14 })); k -= 0.06; } while (k > 0.45 && fs.reduce((n, f) => n + f.h + 9, -9) > room); let yy = tall ? y + q + 24 : y + Math.max(0, (h - fs.reduce((n, f) => n + f.h + 9, -9)) / 2);
    fs.forEach((f, i) => { if (!f.ok || yy + f.h > y + h + 2) c.out.cut.push(items[i][0]); yy = put(g, f, tx, yy, items[i][4]) + 9; });
  }

  // ---------- Bốn cách bố trí ----------
  const LAYOUT = {
    /** Nền đậm, bản đồ bên phải, nơi làm tô màu nổi bật. */
    ban_do(g, c, W, H) {
      const bg = c.main, t = ink(bg), soft = mix(bg, t, 0.74), hot = clear(c.accent, bg, 3), panel = mix(bg, t === "#ffffff" ? "#000000" : "#ffffff", 0.26); box(g, 0, 0, W, H, 0, bg); const land = mix(bg, t, 0.15), line = bg, m = c.map;
      const head = (x, y, w) => put(g, fit(g, c.headline, { w, max: 44, min: 28, weight: 600, rows: 2 }), x, y, hot), P = { label: soft, num: t, note: c.d.luong.tam ? hot : soft }, F = { label: soft, value: t, line: mix(bg, t, 0.2) };
      if (W > H) {
        if (m) drawMap(g, m, [820, 40, 620, 1000], { land, line, hot, over: [700, 0, 770, H] }); box(g, 1470, 0, 450, H, 0, panel); brand(g, c, 84, 64, 420, 74, t); let y = head(84, 176, 760) + 12; y = title(g, c, 84, y, m ? 820 : 1290, 250, 84, t) + 26; if (c.pay) y = pay(g, c, 84, y, m ? 760 : 1290, 210, { max: 92, ...P }) + 26; facts(g, c, 84, y, m ? 760 : 1290, 1020 - y, { cols: 2, ...F }); foot(g, c, 1515, 130, 360, 840, { color: ink(panel), soft: mix(panel, ink(panel), 0.74), tall: true, q: 360 });
      } else if (H > W) {
        brand(g, c, 72, 140, 420, 78, t); let y = head(72, 262, 936) + 12; y = title(g, c, 72, y, 936, 290, 88, t) + 20; if (m) drawMap(g, m, [500, y + 10, 560, 1390 - y], { land, line, hot, over: [330, y, 750, 1420 - y] }); const w = m ? 440 : 936; if (c.pay) y = pay(g, c, 72, y + 24, w, 300, { max: m ? 84 : 110, ...P }) + 30; facts(g, c, 72, y + 10, w, 1390 - y, { cols: m ? 1 : 2, ...F, min: 84 }); box(g, 0, 1420, W, 500, 0, panel); foot(g, c, 72, 1452, 936, 268, { color: ink(panel), soft: mix(panel, ink(panel), 0.74), q: 268 });
      } else {
        if (m) drawMap(g, m, [620, 24, 440, 780], { land, line, hot, over: [430, 0, 650, 824] }); const w = m ? 590 : 952; brand(g, c, 64, 52, 380, 62, t); let y = head(64, 140, w) + 8; y = title(g, c, 64, y, w, 200, 64, t, 30) + 16; if (c.pay) y = pay(g, c, 64, y, w, 160, { max: 70, ...P }) + 14; facts(g, c, 64, y, w, 808 - y, { ...F, side: m ? 140 : 200, size: 30, min: 40 }); box(g, 0, 824, W, 256, 0, panel); foot(g, c, 64, 846, 952, 212, { color: ink(panel), soft: mix(panel, ink(panel), 0.74), q: 212 });
      }
    },
    /** Nền sáng, số lương chiếm chỗ lớn nhất. */
    luong(g, c, W, H) {
      const bg = mix(c.main, "#ffffff", 0.93), t = clear(mix(c.main, "#000000", 0.35), bg, 10), soft = clear(mix(t, bg, 0.3), bg), band = c.accent, bi = ink(band); box(g, 0, 0, W, H, 0, bg); const num = clear(c.main, bg), P = { label: soft, num, note: c.d.luong.tam ? clear(c.accent, bg) : soft }, F = { label: soft, value: t, line: mix(bg, t, 0.2) }, tag = (x, y, w, h) => { box(g, x, y, w, h, 0, band); };
      if (W > H) { tag(0, 0, W, 24); brand(g, c, 84, 66, 420, 74, num); let y = put(g, fit(g, c.headline, { w: 1240, max: 42, min: 28, weight: 600, rows: 1 }), 84, 172, soft) + 8; y = title(g, c, 84, y, 1270, 190, 76, t) + 30; if (c.pay) y = pay(g, c, 84, y, 1270, 290, { max: 190, ...P }) + 34; facts(g, c, 84, y, 1270, 1024 - y, { cols: 3, ...F }); foot(g, c, 1470, 110, 370, 880, { color: t, soft, tall: true, q: 370 }); }
      else if (H > W) { tag(0, 0, W, 30); brand(g, c, 72, 140, 420, 80, num); let y = put(g, fit(g, c.headline, { w: 936, max: 44, min: 28, weight: 600, rows: 2 }), 72, 270, soft) + 10; y = title(g, c, 72, y, 936, 290, 88, t) + 40; if (c.pay) y = pay(g, c, 72, y, 936, 330, { max: 170, ...P }) + 44; facts(g, c, 72, y, 936, 1400 - y, { cols: 2, ...F, size: 40 }); box(g, 0, 1420, W, 500, 0, band); foot(g, c, 72, 1452, 936, 268, { color: bi, soft: mix(band, bi, 0.82), q: 268 }); }
      else { tag(0, 0, W, 20); brand(g, c, 64, 52, 380, 62, num); let y = put(g, fit(g, c.headline, { w: 952, max: 36, min: 26, weight: 600, rows: 1 }), 64, 138, soft) + 6; y = title(g, c, 64, y, 952, 150, 62, t, 30) + 20; if (c.pay) y = pay(g, c, 64, y, 952, 224, { max: 138, ...P }) + 22; facts(g, c, 64, y, 952, 806 - y, { cols: 3, ...F, size: 32, min: 88 }); box(g, 0, 824, W, 256, 0, band); foot(g, c, 64, 846, 952, 212, { color: bi, soft: mix(band, bi, 0.82), q: 212 }); }
    },
    /** Đầu màu đậm, dưới là bảng hai cột như tờ thông báo. */
    bang(g, c, W, H) {
      const top = c.main, ti = ink(top), bg = "#ffffff", t = "#10242b", soft = "#4c626a", F = { label: soft, value: t, line: "#d3dde0", side: 210, min: 52, size: 36 }, rows = c.pay ? [[c.d.luong.nhan, [c.d.luong.so, c.d.luong.tam ? "(tạm ghi)" : ""].filter(Boolean).join(" ")], ...c.d.dong] : c.d.dong, cc = { ...c, d: { ...c.d, dong: rows } }, hot = clear(c.accent, top, 3); box(g, 0, 0, W, H, 0, bg);
      const head = (x, y, w, h, hh, max) => { box(g, 0, 0, W > H ? 1440 : W, hh, 0, top); brand(g, c, x, y, 400, 64, ti); const yy = put(g, fit(g, c.headline, { w, max: 40, min: 26, weight: 600, rows: 1 }), x, y + 84, hot) + 6; title(g, c, x, yy, w, h, max, ti, 30); };
      if (W > H) { head(84, 52, 1270, 190, 400, 76); facts(g, cc, 84, 430, 1270, 610, F); box(g, 1440, 0, 480, H, 0, mix(c.main, "#ffffff", 0.9)); foot(g, c, 1490, 110, 380, 880, { color: t, soft, tall: true, q: 380 }); }
      else if (H > W) { head(72, 140, 936, 300, 610, 88); facts(g, cc, 72, 650, 936, 740, { ...F, side: 250, size: 42 }); box(g, 0, 1420, W, 500, 0, mix(c.main, "#ffffff", 0.9)); foot(g, c, 72, 1452, 936, 268, { color: t, soft, q: 268 }); }
      else { head(64, 42, 952, 150, 346, 62); facts(g, cc, 64, 362, 952, 450, { ...F, side: 200, size: 34 }); box(g, 0, 824, W, 256, 0, mix(c.main, "#ffffff", 0.9)); foot(g, c, 64, 846, 952, 212, { color: t, soft, q: 212 }); }
    },
    /** Hai mảng màu: câu hỏi và tên đơn ở mảng nổi bật, số liệu ở mảng đậm. */
    chia(g, c, W, H) {
      const a = c.accent, b = c.main, ai = ink(a), bi = ink(b), soft = mix(b, bi, 0.74), P = { label: soft, num: bi, note: c.d.luong.tam ? clear(a, b, 3) : soft }, F = { label: soft, value: bi, line: mix(b, bi, 0.22) }; box(g, 0, 0, W, H, 0, b);
      if (W > H) { box(g, 0, 0, 760, H, 0, a); brand(g, c, 84, 64, 420, 74, ai); let y = put(g, fit(g, c.headline, { w: 600, max: 56, min: 30, weight: 600, rows: 2 }), 84, 180, ai) + 14; title(g, c, 84, y, 600, 340, 80, ai); foot(g, c, 84, 730, 610, 280, { color: ai, soft: mix(a, ai, 0.82), q: 280 }); y = 110; if (c.pay) y = pay(g, c, 850, y, 980, 290, { max: 150, ...P }) + 44; facts(g, c, 850, y, 980, 990 - y, { cols: 2, ...F, size: 42 }); }
      else if (H > W) { box(g, 0, 0, W, 720, 0, a); brand(g, c, 72, 140, 420, 80, ai); let y = put(g, fit(g, c.headline, { w: 936, max: 56, min: 30, weight: 600, rows: 2 }), 72, 262, ai) + 12; title(g, c, 72, y, 936, 690 - y, 92, ai); y = 764; if (c.pay) y = pay(g, c, 72, y, 936, 260, { max: 128, ...P }) + 34; facts(g, c, 72, y, 936, 1400 - y, { cols: 2, ...F, size: 40 }); box(g, 0, 1420, W, 500, 0, mix(b, "#000000", 0.24)); foot(g, c, 72, 1452, 936, 268, { color: bi, soft, q: 268 }); }
      else { box(g, 0, 0, W, 366, 0, a); brand(g, c, 64, 44, 380, 62, ai); let y = put(g, fit(g, c.headline, { w: 952, max: 42, min: 28, weight: 600, rows: 1 }), 64, 126, ai) + 6; title(g, c, 64, y, 952, 350 - y, 66, ai, 30); y = 390; if (c.pay) y = pay(g, c, 64, y, 952, 184, { max: 104, ...P }) + 18; facts(g, c, 64, y, 952, 806 - y, { cols: 3, ...F, size: 32, min: 84 }); box(g, 0, 824, W, 256, 0, mix(b, "#000000", 0.24)); foot(g, c, 64, 846, 952, 212, { color: bi, soft, q: 212 }); }
    }
  };

  const logos = new Map();
  const logoOf = src => { if (!src) return null; if (!logos.has(src)) { logos.clear(); logos.set(src, new Promise(ok => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => ok(null); im.src = src; })); } return logos.get(src); };
  /**
   * Vẽ một ảnh vào canvas. r: câu trả lời của máy chủ (image, qr, brand, order.url); style: một mẫu ảnh; size: vuong, doc, ngang.
   * ten, headline: chữ người dùng sửa; luong = false: bỏ dòng lương. Trả về { cut, see }: phần bị bớt chữ, phần ghi "Xem trong đơn".
   */
  async function draw(canvas, r, style, size, { ten = r.image.ten, headline = style.headline, luong = true } = {}) {
    await ready(); const [W, H] = SIZES[size], d = r.image, [map, logo] = await Promise.all([style.kind === "ban_do" ? mapOf(d) : null, logoOf(r.brand.logo)]), out = { cut: [], see: [] }; canvas.width = W; canvas.height = H; const g = canvas.getContext("2d"); g.textRendering = "geometricPrecision";
    LAYOUT[style.kind](g, { d, ten, headline, pay: luong, map, logo, short: r.brand.short || "", link: String(r.order.url).replace(/^https?:\/\//, ""), qr: r.qr, main: style.main || r.brand.main, accent: r.brand.accent, out }, W, H); return { cut: [...new Set(out.cut)], see: [...new Set(out.see)], map: !!map };
  }
  return { draw, SIZES, readMap };
})();
