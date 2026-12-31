/**
 * Tệp và ảnh đính kèm trong tin nhóm Zalo. Tin chỉ chứa đường dẫn tới kho tệp của Zalo; ở đây nhận ra đường dẫn đó và tải về.
 * Chỉ tải từ tên miền của Zalo, qua https, không gửi kèm cookie: người trong nhóm gửi link lạ thì web không mở.
 */
const HOSTS = ["zdn.vn", "zadn.vn", "dlfl.vn", "dlfl.me", "zalo.me", "zaloapp.com"];
const READABLE = /^(?:jpe?g|png|webp|bmp|pdf|docx?|xlsx?|txt)$/i, MAX_REDIRECTS = 3;

function zaloUrl(raw) {
  let u; try { u = new URL(String(raw || "")); } catch { return null; }
  return u.protocol === "https:" && !u.port && !u.username && HOSTS.some(h => u.hostname === h || u.hostname.endsWith(`.${h}`)) ? u : null;
}
const json = v => { if (v && typeof v === "object") return v; try { const o = JSON.parse(v); return o && typeof o === "object" ? o : {}; } catch { return {}; } };
const extOf = name => (/\.([a-z0-9]{2,5})$/i.exec(String(name || "").trim()) || [])[1] || "";

/** a: phần đính kèm của tin (title, href, params). photo: tin này là ảnh. Trả null nếu không phải ảnh hay tệp đọc được. */
function attachmentOf(a, photo = false) {
  if (!a || typeof a !== "object") return null;
  const p = json(a.params), url = [photo && p.hd, a.href, photo && a.thumb].find(x => zaloUrl(x)); if (!url) return null;
  if (photo) return { url, name: "", size: null };
  const ext = extOf(a.title) || String(p.fileExt || ""), size = Number(p.fileSize) || null; if (!READABLE.test(ext)) return null;
  const name = String(a.title || "").trim().slice(0, 200); return { url, name: extOf(name) ? name : `${name || "tệp"}.${ext}`, size };
}

/** Tải một tệp, dừng ngay khi vượt quá max byte. */
async function download(raw, { max, timeout = 60e3, get = fetch } = {}) {
  const stop = AbortSignal.timeout(timeout);
  for (let url = zaloUrl(raw), hops = 0; ; hops++) {
    if (!url) throw new Error("Đường dẫn không thuộc kho tệp của Zalo"); if (hops > MAX_REDIRECTS) throw new Error("Chuyển hướng quá nhiều lần");
    const r = await get(url.href, { redirect: "manual", signal: stop, headers: { accept: "*/*" } });
    if (r.status >= 300 && r.status < 400) { const to = r.headers.get("location"); if (r.body) await r.body.cancel(); url = to ? zaloUrl(new URL(to, url).href) : null; continue; }
    if (!r.ok || !r.body) throw new Error(`Kho tệp của Zalo trả mã ${r.status}`);
    const parts = []; let n = 0;
    for await (const part of r.body) { n += part.length; if (n > max) throw Object.assign(new Error("Tệp quá lớn"), { code: "TOO_BIG" }); parts.push(part); }
    return Buffer.concat(parts);
  }
}

module.exports = { attachmentOf, download, zaloUrl };
