/**
 * Đưa web đang chạy trên máy này ra internet qua Cloudflare Tunnel.
 * - Chưa khai báo tên miền: dùng Quick Tunnel, không cần tài khoản, mỗi lần mở lại là một link mới.
 * - Đã chạy KET-NOI-TEN-MIEN.bat (có TEN_MIEN trong .env và data/cloudflare/config.yml): luôn dùng đúng tên miền đó.
 * Link chỉ sống khi cửa sổ này còn mở và máy không ngủ.
 */
const fs = require("fs");
const path = require("path");
const http = require("http");
const https = require("https");
const crypto = require("crypto");
const { Resolver } = require("dns").promises;
const { spawn } = require("child_process");
const { loadConfig, ROOT } = require("../server/config");
const { MOVED, HANDOVER } = require("../server/move");

const VERSION = "2026.10.4";
// Mã SHA-256 do Cloudflare công bố cùng bản phát hành. Tệp tải về sai mã thì không được chạy.
const TOOLS = {
  "win32-x64": ["cloudflared-windows-amd64.exe", "411b16d40c8d872243efeb52c550053d00af0a8a97fbb32e730fb8aba429eaa8"],
  "win32-arm64": ["cloudflared-windows-amd64.exe", "411b16d40c8d872243efeb52c550053d00af0a8a97fbb32e730fb8aba429eaa8"],
  "win32-ia32": ["cloudflared-windows-386.exe", "6d38146a071184959adde89c299e87132d89777ee5318dcb066e6fac861ec63c"],
  "linux-arm64": ["cloudflared-linux-arm64", "2b7203b4fb0ba28a0c1e12f8855ce2c25f76d266a8d5edafac5540b6812acff6"],
  "linux-x64": ["cloudflared-linux-amd64", "ae5e8add7884b0531d66bbca4570d1de491ff6da51e4ebe7eb160cdf241d9e42"]
};
const LINK_FILE = path.join(ROOT, "LINK-NHAN-VIEN.txt");
const quiet = process.argv.includes("khong-mo-trinh-duyet");
const wait = ms => new Promise(r => setTimeout(r, ms));
const sha256 = buf => crypto.createHash("sha256").update(buf).digest("hex");

/** Lấy link từ nhật ký của cloudflared, bỏ qua địa chỉ dịch vụ của chính Cloudflare. */
function findLink(text) {
  const m = /https:\/\/(?!api\.)([a-z0-9]+(?:-[a-z0-9]+)+)\.trycloudflare\.com/.exec(text);
  return m ? m[0] : "";
}

/** Trên Android, cloudflared dùng danh sách chứng chỉ do Termux cập nhật: danh sách của điện thoại cũ có thể thiếu hoặc hết hạn. */
function toolEnv(env = process.env, platform = process.platform) {
  const cert = platform === "android" ? path.join(env.PREFIX || "", "etc", "tls", "cert.pem") : "";
  return cert && !env.SSL_CERT_FILE && fs.existsSync(cert) ? { ...env, SSL_CERT_FILE: cert } : env;
}

/** Dòng lỗi của cloudflared; nó tắt ngay mà không ghi ERR thì lấy mấy dòng cuối, nếu không sẽ không biết vì sao. */
function toolError(log) { const all = log.split("\n").filter(l => l.trim()), err = all.filter(l => / ERR /.test(l)); return (err.length ? err : all).slice(-3).join("\n"); }

async function getTool(dir = path.join(ROOT, "cong-cu"), fetchImpl = fetch, key = `${process.platform}-${process.arch}`) {
  // Trên điện thoại (Termux) dùng bản cloudflared của kho Termux: bản cho Linux không phân giải được tên miền trên Android.
  if (key.startsWith("android-")) { const f = path.join(process.env.PREFIX || "", "bin", "cloudflared"); if (fs.existsSync(f)) return f; throw new Error("Thiếu công cụ mở link. Trong Termux gõ: pkg install cloudflared"); }
  const t = TOOLS[key];
  if (!t) throw new Error("Máy này chưa được hỗ trợ mở link tự động (cần Windows hoặc Linux 64-bit).");
  const [name, hash] = t, file = path.join(dir, `${VERSION}-${name}`);
  if (fs.existsSync(file) && sha256(fs.readFileSync(file)) === hash) return file;
  console.log("Đang tải công cụ mở link của Cloudflare (chỉ lần đầu, khoảng 50 MB)...");
  const res = await fetchImpl(`https://github.com/cloudflare/cloudflared/releases/download/${VERSION}/${name}`);
  if (!res.ok) throw new Error(`Không tải được công cụ (mã ${res.status}). Kiểm tra mạng rồi chạy lại.`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (sha256(buf) !== hash) throw new Error("Tệp tải về không đúng bản gốc của Cloudflare nên đã bị bỏ. Hãy thử mạng khác.");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, buf, { mode: 0o755 });
  return file;
}

function get(url, { lookup } = {}) {
  return new Promise(ok => {
    const req = (url.startsWith("https:") ? https : http).get(url, { timeout: 8000, ...(lookup ? { lookup } : {}) }, res => {
      let s = ""; res.setEncoding("utf8"); res.on("data", d => { s += d; }); res.on("end", () => { try { ok({ status: res.statusCode, data: JSON.parse(s) }); } catch { ok({ status: res.statusCode, data: null }); } });
    });
    req.on("timeout", () => req.destroy()); req.on("error", () => ok({ status: 0, data: null }));
  });
}
/** Hỏi thẳng máy chủ tên miền công cộng: hỏi quá sớm qua mạng nhà dễ bị nhớ nhầm là "không tồn tại". */
const publicDns = new Resolver({ timeout: 3000, tries: 2 }); publicDns.setServers(["1.1.1.1", "8.8.8.8"]);
const lookup = (host, opt, cb) => publicDns.resolve4(host).then(a => (opt && opt.all ? cb(null, a.map(address => ({ address, family: 4 }))) : cb(null, a[0], 4)), cb);
async function reachable(link) {
  for (const o of [{ lookup }, {}]) { const r = await get(`${link}/api/health`, o); if (r.status === 200 && r.data && r.data.ok) return true; }
  return false;
}

/**
 * Máy này vừa nhường chỗ cho máy mới. Máy mới lên web thật thì nghỉ hẳn (true); hết giờ mà web vẫn chết thì tự chạy lại ở đây (false).
 * Chỉ đếm giờ khi mạng của máy này còn sống, để rút dây mạng không bị hiểu nhầm là máy mới hỏng.
 */
async function yieldTo(url, { check = reachable, online = async () => (await get("https://www.cloudflare.com/cdn-cgi/trace")).status === 200, minutes = 10, every = 10000 } = {}) {
  for (let good = 0, dead = 0; ;) {
    if (url && (await check(url))) { if (++good >= 3) return true; }
    else { good = 0; if (!url || (await online())) dead += every; if (dead >= minutes * 60e3) return false; }
    await wait(every);
  }
}

const messageFor = (link, fixed = false) => `Mời mọi người dùng thử web tuyển dụng Đài Loan (bản thử nghiệm):

Trang cho người lao động, cộng tác viên:
${link}

Trang cho cán bộ:
${link}/admin.html
Chưa có tài khoản thì bấm "Đăng ký làm cán bộ", quản trị viên duyệt xong là đăng nhập được.

Lưu ý: đây là bản thử${fixed ? "" : ", link có thể đổi"}. Đừng nhập số giấy tờ của khách. Thấy lỗi thì chụp màn hình gửi lại.
`;

async function main() {
  if (fs.existsSync(path.join(ROOT, ".env"))) process.loadEnvFile(path.join(ROOT, ".env"));
  const { port, dataDir } = loadConfig(), local = `http://127.0.0.1:${port}`;
  const tunnelConfig = path.join(dataDir, "cloudflare", "config.yml"), fixed = process.env.TEN_MIEN && fs.existsSync(tunnelConfig) ? `https://${process.env.TEN_MIEN}` : "";
  let server = null, tunnel = null, stopping = false;
  const handover = path.join(dataDir, HANDOVER);
  if (fs.existsSync(handover)) {
    let url = ""; try { url = JSON.parse(fs.readFileSync(handover, "utf8")).url; } catch { /* tệp hỏng thì coi như không có địa chỉ */ }
    console.log("Đã nhường cho máy mới, đang chờ máy mới lên web...");
    if (process.send) { process.on("message", m => { if (m === "dung") process.exit(0); }); process.on("disconnect", () => process.exit(0)); }
    const moved = await yieldTo(url);
    if (moved) fs.writeFileSync(path.join(dataDir, MOVED), "Web đã được chuyển sang máy khác và đang chạy ở đó. Muốn chạy lại trên máy này thì tắt web ở máy kia trước rồi xóa tệp này.\r\n");
    else console.log("Máy mới không lên được web sau 10 phút. Chạy lại web ở máy này.");
    fs.rmSync(handover, { force: true });
  }
  if (fs.existsSync(path.join(dataDir, MOVED))) { console.log("Web đã được chuyển lên máy chủ nên không chạy ở máy này nữa, để dữ liệu không bị tách làm hai.\nMuốn chạy lại ở đây: tắt máy chủ trước, rồi xóa tệp data\\DA-CHUYEN-MAY-CHU.txt"); process.exit(3); }
  fs.rmSync(LINK_FILE, { force: true });
  const stop = code => {
    if (stopping) return; stopping = true; fs.rmSync(LINK_FILE, { force: true });
    if (tunnel) tunnel.kill(); if (server && server.exitCode === null) { server.once("exit", () => process.exit(code)); if (server.connected) server.send("dung"); else server.kill("SIGTERM"); setTimeout(() => process.exit(code), 8000); } else process.exit(code);
  };
  for (const s of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(s, () => stop(0));
  if (process.send) { process.on("message", m => { if (m === "dung") stop(0); }); process.on("disconnect", () => stop(0)); }
  // Khi chạy ngầm: có tệp này nghĩa là vừa chép bản mới vào, dừng an toàn để tiến trình giám sát mở lại bằng bản mới.
  const again = path.join(dataDir, "KHOI-DONG-LAI.txt"); fs.rmSync(again, { force: true });
  if (process.send) setInterval(() => { if (!stopping && fs.existsSync(again)) { fs.rmSync(again, { force: true }); console.log("Có bản mới, đang khởi động lại..."); stop(0); } }, 2000).unref();
  const openUrl = u => { if (!quiet && process.platform === "win32") spawn("cmd", ["/c", "start", "", u], { stdio: "ignore", detached: true }).unref(); };
  const healthy = async () => { const r = await get(`${local}/api/health`); return r.status === 200 && !!(r.data && r.data.ok); };

  try {
    if (!(await healthy())) {
      server = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", path.join(ROOT, "server", "index.js")], { cwd: ROOT, windowsHide: quiet, stdio: ["inherit", "inherit", "inherit", "ipc"] });
      server.once("exit", c => { if (!stopping) { console.error("Web đã dừng nên link cũng tắt."); stop(c || 1); } });
      for (let i = 0; !(await healthy()); i++) { if (i > 60) throw new Error("Web không khởi động được."); await wait(500); }
    }
    const needsSetup = async () => { const r = await get(`${local}/api/auth/state`); return !r.data || r.data.needs_setup !== false; };
    if (await needsSetup()) {
      console.log("\nHãy tạo tài khoản Super Admin trước (trình duyệt đang mở). Tạo xong, link sẽ tự hiện ở đây.\n");
      openUrl(`http://localhost:${port}/admin.html`);
      while (await needsSetup()) await wait(1500);
    }
    const tool = await getTool();

    for (let round = 0; !stopping; round++) {
      if (round) { console.log("\nLink cũ đã mất kết nối, đang mở link mới..."); fs.rmSync(LINK_FILE, { force: true }); await wait(Math.min(60, 5 * round) * 1000); }
      let log = "", exited = false;
      tunnel = spawn(tool, fixed ? ["tunnel", "--no-autoupdate", "--config", tunnelConfig, "run"] : ["tunnel", "--no-autoupdate", "--url", local], { env: toolEnv(), stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
      tunnel.once("exit", () => { exited = true; }); tunnel.once("error", () => { exited = true; });
      const read = d => { log = (log + d).slice(-20000); }; tunnel.stdout.on("data", read); tunnel.stderr.on("data", read);
      console.log(fixed ? `Đang nối ${fixed} vào máy này...` : "Đang mở link ra internet...");
      let link = fixed;
      for (let i = 0; i < 60 && !exited && !stopping; i++) { link = link || findLink(log); if (link && /Registered tunnel connection/.test(log)) break; await wait(500); }
      let ok = false;
      for (let i = 0; link && i < 30 && !exited && !stopping; i++) { if ((ok = await reachable(link))) break; await wait(2000); }
      if (!ok) { if (!stopping) console.error((fixed ? "Chưa vào được tên miền. Kiểm tra trên Cloudflare tên miền đã Active chưa. Nếu rồi, chạy lại KET-NOI-TEN-MIEN.bat.\n" : "Chưa mở được link. Kiểm tra mạng, sẽ thử lại.\n") + toolError(log)); tunnel.kill(); if (round >= 5) throw new Error("Đã thử nhiều lần không được. Mạng này có thể chặn Cloudflare, hãy thử mạng khác (ví dụ phát 4G)."); continue; }
      round = 0;
      fs.writeFileSync(LINK_FILE, "\ufeff" + messageFor(link, !!fixed).replace(/\n/g, "\r\n"));
      console.log(`\n${"=".repeat(64)}\n  LINK CHO NHÂN VIÊN:  ${link}\n  LINK CHO CÁN BỘ:     ${link}/admin.html\n${"=".repeat(64)}\nTin nhắn soạn sẵn nằm trong tệp LINK-NHAN-VIEN.txt, chép gửi vào nhóm Zalo.\nGIỮ CỬA SỔ NÀY MỞ, đóng là web tắt. Muốn chạy không cần cửa sổ: bấm đúp CHAY-NGAM.bat\n`);
      if (!quiet && process.platform === "win32") spawn("notepad", [LINK_FILE], { stdio: "ignore", detached: true }).unref();
      for (let bad = 0; !exited && !stopping && bad < 5;) { await wait(30000); if (exited || stopping) break; if (!(await healthy()) && !(await healthy())) throw new Error("Web trên máy này đã dừng."); bad = (await reachable(link)) ? 0 : bad + 1; if (bad === 2) console.log("Link đang chập chờn, kiểm tra mạng của máy này."); }
      if (!stopping) tunnel.kill();
    }
  } catch (err) { console.error("\n" + err.message); stop(1); }
}

if (require.main === module) main();
module.exports = { findLink, toolError, toolEnv, getTool, messageFor, reachable, yieldTo, TOOLS };
