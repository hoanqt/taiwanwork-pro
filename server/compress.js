const zlib = require("zlib"), fs = require("fs"), path = require("path");

const TEXT = /json|text\/|javascript|svg|manifest/, MIN = 1400, takes = req => /\bgzip\b/.test(String(req.headers["accept-encoding"] || ""));

/**
 * Nén câu trả lời trước khi gửi: điện thoại giữ web gửi lên bằng mạng nhà, danh sách đơn nén còn khoảng một phần năm.
 * Không nén phần đăng nhập, vì độ dài sau khi nén có thể làm lộ nội dung bí mật.
 */
function compress(req, res, next) {
  if (!takes(req) || req.path.startsWith("/api/auth")) return next();
  const send = res.send.bind(res);
  res.send = body => {
    if ((typeof body !== "string" && !Buffer.isBuffer(body)) || body.length < MIN || res.get("Content-Encoding")) return send(body);
    if (!res.get("Content-Type") && typeof body === "string") res.type("html");
    if (!TEXT.test(res.get("Content-Type") || "")) return send(body);
    res.vary("Accept-Encoding"); res.set("Content-Encoding", "gzip");
    return send(zlib.gzipSync(body, { level: 6 }));
  };
  next();
}

/** Tệp .js, .css của giao diện: nén một lần rồi giữ lại, tệp đổi thì nén lại. */
function compressedFiles(dir) {
  const kept = new Map();
  return (req, res, next) => {
    const m = /^\/([\w-]+\.(?:js|css))$/.exec(req.path); if (!m || !takes(req)) return next();
    const f = path.join(dir, m[1]); let at; try { at = fs.statSync(f).mtimeMs; } catch { return next(); }
    if (kept.get(f)?.at !== at) kept.set(f, { at, body: zlib.gzipSync(fs.readFileSync(f), { level: 9 }) });
    res.vary("Accept-Encoding"); res.set({ "Cache-Control": res.locals.keep || "no-cache", "Content-Encoding": "gzip" }).type(m[1].endsWith(".css") ? "css" : "js").send(kept.get(f).body);
  };
}

module.exports = { compress, compressedFiles };
