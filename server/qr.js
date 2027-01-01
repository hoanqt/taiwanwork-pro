/**
 * Vẽ mã QR ngay trên máy, không gửi nội dung ra dịch vụ nào và không thêm thư viện. Dùng cho khóa của mã 6 số (totp.js) và đường dẫn đơn trong ảnh giới thiệu (posts.js).
 * Kiểu byte, mức sửa lỗi M, phiên bản 1 đến 10 (tối đa 213 ký tự). Theo ISO/IEC 18004.
 */
const EC = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26]; // số byte sửa lỗi mỗi khối
const BLOCKS = [null, [[1, 16]], [[1, 28]], [[1, 44]], [[2, 32]], [[2, 43]], [[4, 27]], [[4, 31]], [[2, 38], [2, 39]], [[3, 36], [2, 37]], [[4, 43], [1, 44]]];
const ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
const dataSize = v => BLOCKS[v].reduce((n, [k, d]) => n + k * d, 0);

const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = EXP[i + 255] = x; LOG[x] = i; x = x & 128 ? (x << 1) ^ 0x11d : x << 1; }
const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
function generator(n) { let g = [1]; for (let i = 0; i < n; i++) { const next = new Array(g.length + 1).fill(0); g.forEach((c, j) => { next[j] ^= c; next[j + 1] ^= mul(c, EXP[i]); }); g = next; } return g; }
function fix(data, n) { const g = generator(n), r = new Array(n).fill(0); for (const b of data) { const f = b ^ r.shift(); r.push(0); if (f) for (let i = 0; i < n; i++) r[i] ^= mul(g[i + 1], f); } return r; }

function codewords(bytes, v) {
  const bits = [], put = (x, n) => { for (let i = n - 1; i >= 0; i--) bits.push((x >> i) & 1); }, total = dataSize(v) * 8;
  put(4, 4); put(bytes.length, v < 10 ? 8 : 16); for (const b of bytes) put(b, 8);
  put(0, Math.min(4, total - bits.length)); while (bits.length % 8) bits.push(0);
  const data = []; for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(""), 2)); for (let i = 0; data.length < total / 8; i++) data.push(i % 2 ? 0x11 : 0xec);
  const parts = []; let at = 0; for (const [k, d] of BLOCKS[v]) for (let i = 0; i < k; i++) { parts.push(data.slice(at, at + d)); at += d; }
  const ec = parts.map(p => fix(p, EC[v])), out = [];
  for (let i = 0; i < Math.max(...parts.map(p => p.length)); i++) for (const p of parts) if (i < p.length) out.push(p[i]);
  for (let i = 0; i < EC[v]; i++) for (const e of ec) out.push(e[i]);
  return out;
}

const MASKS = [(r, c) => (r + c) % 2 === 0, r => r % 2 === 0, (_r, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0, (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0, (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0, (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0];
function bch(value, poly, len) { let x = value << len; const top = Math.floor(Math.log2(poly)); while (x && Math.floor(Math.log2(x)) >= top) x ^= poly << (Math.floor(Math.log2(x)) - top); return (value << len) | x; }

function matrix(text) {
  const bytes = [...Buffer.from(text, "utf8")]; let v = 1; while (v <= 10 && dataSize(v) * 8 < 4 + (v < 10 ? 8 : 16) + bytes.length * 8) v++;
  if (v > 10) throw new Error("Nội dung quá dài cho mã QR.");
  const n = 17 + 4 * v, m = Array.from({ length: n }, () => new Array(n).fill(null)), set = (r, c, x) => { if (r >= 0 && c >= 0 && r < n && c < n) m[r][c] = x ? 1 : 0; };
  for (const [r0, c0] of [[0, 0], [0, n - 7], [n - 7, 0]]) for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) { const e = Math.max(Math.abs(r - 3), Math.abs(c - 3)); set(r0 + r, c0 + c, e !== 2 && e !== 4); }
  for (const r of ALIGN[v]) for (const c of ALIGN[v]) if (m[r][c] === null) for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) set(r + y, c + x, Math.max(Math.abs(y), Math.abs(x)) !== 1);
  for (let i = 8; i < n - 8; i++) { if (m[6][i] === null) m[6][i] = i % 2 ? 0 : 1; if (m[i][6] === null) m[i][6] = i % 2 ? 0 : 1; }
  const format = bits => { for (let i = 0; i < 15; i++) { const b = (bits >> i) & 1; if (i < 6) m[i][8] = b; else if (i < 8) m[i + 1][8] = b; else m[n - 15 + i][8] = b; if (i < 8) m[8][n - 1 - i] = b; else if (i < 9) m[8][7] = b; else m[8][14 - i] = b; } m[n - 8][8] = 1; };
  format(0);
  if (v >= 7) { const bits = bch(v, 0x1f25, 12); for (let i = 0; i < 18; i++) { const b = (bits >> i) & 1, a = Math.floor(i / 3), z = n - 11 + (i % 3); m[a][z] = b; m[z][a] = b; } }
  const free = m.map(row => row.map(x => x === null)), words = codewords(bytes, v); let k = 0;
  for (let c = n - 1, up = true; c > 0; c -= 2, up = !up) { if (c === 6) c--; for (let i = 0; i < n; i++) { const r = up ? n - 1 - i : i; for (const x of [c, c - 1]) if (free[r][x]) { m[r][x] = ((words[k >> 3] || 0) >> (7 - (k & 7))) & 1; k++; } } }
  let best = null;
  for (let mask = 0; mask < 8; mask++) {
    const flip = () => { for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (free[r][c] && MASKS[mask](r, c)) m[r][c] ^= 1; };
    flip(); format(bch(mask, 0x537, 10) ^ 0x5412); const p = penalty(m); if (!best || p < best.p) best = { p, m: m.map(r => [...r]) }; flip(); // mức sửa lỗi M có hai bit 00
  }
  return best.m;
}
function penalty(m) {
  const n = m.length; let p = 0, dark = 0; const lines = [...m, ...m[0].map((_x, c) => m.map(r => r[c]))];
  for (const l of lines) { let run = 1; for (let i = 1; i <= n; i++) if (i < n && l[i] === l[i - 1]) run++; else { if (run >= 5) p += run - 2; run = 1; } p += 40 * (l.join("").match(/(?=10111010000|00001011101)/g) || []).length; }
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) { dark += m[r][c]; if (r && c && m[r][c] === m[r - 1][c] && m[r][c] === m[r][c - 1] && m[r][c] === m[r - 1][c - 1]) p += 3; }
  return p + 10 * Math.floor(Math.abs((dark * 20) / (n * n) - 10));
}

/** Ảnh SVG dạng data:, nền trắng có lề đủ rộng để máy ảnh nhận. */
function qrImage(text) {
  const m = matrix(text), n = m.length + 8, d = m.flatMap((row, r) => row.map((x, c) => (x ? `M${c + 4} ${r + 4}h1v1h-1z` : ""))).join("");
  return `data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${n}v${n}H0z"/><path d="${d}"/></svg>`).toString("base64")}`;
}
module.exports = { matrix, qrImage };
