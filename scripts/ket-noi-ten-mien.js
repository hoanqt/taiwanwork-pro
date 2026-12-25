/**
 * Nối tên miền cố định vào web trên máy này. Người dùng chỉ cần đăng nhập Cloudflare và bấm Authorize,
 * phần tạo đường hầm, trỏ tên miền và lưu cấu hình đều tự làm. Khóa kết nối nằm trong data/cloudflare, không lên GitHub.
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const readline = require("readline/promises");
const { Resolver } = require("dns").promises;
const { spawn } = require("child_process");
const { loadConfig, ROOT } = require("../server/config");
const { getTool } = require("./mo-link");

const DEFAULT_DOMAIN = "donhangxkld.dpdns.org";
const CERT = path.join(os.homedir(), ".cloudflared", "cert.pem");

/** Nhận cả khi người dùng dán nguyên đường link. */
function cleanDomain(v) {
  const d = String(v || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/[/?#].*$/, "").replace(/\.$/, "");
  return /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(d) ? d : "";
}
function setEnv(text, values) {
  let out = String(text || "").replace(/\r\n/g, "\n");
  for (const [k, v] of Object.entries(values)) {
    const line = `${k}=${v}`, re = new RegExp(`^${k}=.*$`, "m");
    out = re.test(out) ? out.replace(re, () => line) : `${out}${out && !out.endsWith("\n") ? "\n" : ""}${line}\n`;
  }
  return out;
}

/** Tên miền đang ở bước nào: chưa đăng ký, đã đăng ký nhưng chưa trỏ về Cloudflare, hay đã sẵn sàng. Tên miền phụ thì xét tên miền cha. */
async function domainState(domain, resolveNs) {
  const labels = domain.split(".");
  for (let i = 0; i <= labels.length - 2; i++) {
    let ns = [];
    try { ns = await resolveNs(labels.slice(i).join(".")); } catch (err) { if (!["ENOTFOUND", "ENODATA"].includes(err.code)) return { state: "khong_tra_duoc" }; }
    if (!ns.length) continue;
    const zone = labels.slice(i).join(".");
    if (zone === "dpdns.org") return { state: "chua_dang_ky", zone };
    return ns.every(n => /\.ns\.cloudflare\.com\.?$/i.test(n)) ? { state: "san_sang", zone } : { state: "chua_tro", zone, ns };
  }
  return { state: "chua_dang_ky" };
}
const HELP = {
  chua_dang_ky: d => `Chưa thấy ${d} trên internet. Có thể chưa đăng ký xong, hoặc vừa đăng ký và cần chờ vài phút.\n  1. Cloudflare: Add a domain, nhập ${d}, chọn gói Free, chép hai địa chỉ nameserver.\n  2. DigitalPlat: Register, nhập tên, chọn .dpdns.org, dán hai địa chỉ đó vào NS1 và NS2.`,
  chua_tro: (d, s) => `${s.zone} đã có nhưng nameserver chưa trỏ về Cloudflare (đang là ${s.ns.join(", ")}).\n  Vào nơi đăng ký tên miền, thay bằng hai địa chỉ Cloudflare đưa ra (dạng ten.ns.cloudflare.com).`,
  khong_tra_duoc: () => "Không tra được tên miền, kiểm tra mạng của máy này."
};

const cloudflared = tool => (args, { show = false } = {}) => new Promise(done => {
  const p = spawn(tool, args, { stdio: ["ignore", "pipe", "pipe"] }); let out = "";
  for (const s of [p.stdout, p.stderr]) s.on("data", d => { out += d; if (show) process.stdout.write(d); });
  p.once("error", e => done({ code: 1, out: out + e.message })); p.once("close", code => done({ code, out }));
});

/** Tạo đường hầm và trỏ tên miền. Chạy lại nhiều lần vẫn an toàn: đường hầm đã có thì dùng tiếp. */
async function connect({ domain, dir, port, run, confirm, hasCert }) {
  if (!hasCert()) {
    console.log("\nTrình duyệt sẽ mở trang Cloudflare. Đăng nhập, bấm vào đúng tên miền rồi bấm Authorize.\nNếu trình duyệt không tự mở, chép đường link hiện bên dưới.\n");
    const r = await run(["tunnel", "login"], { show: true });
    if (r.code !== 0 || !hasCert()) throw new Error("Chưa đăng nhập được Cloudflare. Chạy lại tệp này để thử lại.");
  }
  fs.mkdirSync(dir, { recursive: true });
  const cred = path.join(dir, "duong-ham.json"), conf = path.join(dir, "config.yml");
  let id = "";
  try { id = JSON.parse(fs.readFileSync(cred, "utf8")).TunnelID || ""; } catch { /* chưa có đường hầm */ }
  if (!id) {
    fs.rmSync(cred, { force: true });
    const r = await run(["tunnel", "create", "--credentials-file", cred, `taiwanwork-${crypto.randomBytes(3).toString("hex")}`]);
    id = (/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/.exec(r.out) || [""])[0];
    if (r.code !== 0 || !id || !fs.existsSync(cred)) throw new Error("Không tạo được đường hầm:\n" + r.out.trim());
  }
  let r = await run(["tunnel", "route", "dns", id, domain]);
  if (r.code !== 0 && /already exists/i.test(r.out)) {
    if (!(await confirm(`${domain} đang trỏ tới nơi khác. Thay bằng web này? Gõ DONG Y: `))) throw new Error("Đã dừng, chưa thay đổi gì ở tên miền.");
    r = await run(["tunnel", "route", "dns", "--overwrite-dns", id, domain]);
  }
  if (r.code !== 0) throw new Error("Không trỏ được tên miền:\n" + r.out.trim());
  // Chọn nhầm tên miền lúc Authorize thì Cloudflare vẫn báo thành công nhưng tạo ra tên lạ, dạng ten-can-dung.ten-khac.
  const made = (/(?:Added CNAME|INF)\s+(\S+\.\S+)\s+(?:which will route|is already configured)/i.exec(r.out) || [])[1];
  if (made && made.toLowerCase().replace(/\.$/, "") !== domain) { throw new Error(`Lúc Authorize đã chọn nhầm tên miền (Cloudflare tạo ra ${made}).\nXóa tệp ${CERT} rồi chạy lại và chọn đúng tên miền. Bản ghi thừa ${made} có thể xóa trong mục DNS của Cloudflare.`); }
  fs.writeFileSync(conf, `tunnel: ${id}\ncredentials-file: ${JSON.stringify(cred)}\nurl: http://127.0.0.1:${port}\n`, { mode: 0o600 });
  return { id, conf };
}

async function main() {
  const envFile = path.join(ROOT, ".env");
  if (fs.existsSync(envFile)) process.loadEnvFile(envFile);
  const config = loadConfig(), rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const cur = process.env.TEN_MIEN || DEFAULT_DOMAIN;
    // Ghi tên miền ngay sau tên tệp lệnh thì không hỏi nữa.
    const raw = process.argv[2] || (await rl.question(`\nTên miền (Enter để dùng ${cur}, gõ 0 để quay về link tạm): `)).trim();
    const save = v => fs.writeFileSync(envFile, setEnv(fs.existsSync(envFile) ? fs.readFileSync(envFile, "utf8") : "", v), { mode: 0o600 });
    if (raw === "0") { save({ TEN_MIEN: "" }); process.exitCode = 2; return console.log("Đã quay về dùng link tạm."); }
    const domain = cleanDomain(raw || cur); if (!domain) { process.exitCode = 1; return console.log("Tên miền chưa đúng. Ví dụ đúng: donhangxkld.dpdns.org"); }
    const dns = new Resolver({ timeout: 4000, tries: 2 }); dns.setServers(["1.1.1.1", "8.8.8.8"]);
    for (;;) {
      const s = await domainState(domain, n => dns.resolveNs(n));
      if (s.state === "san_sang") { console.log(`Tên miền đã trỏ về Cloudflare.`); break; }
      console.log("\n" + HELP[s.state](domain, s));
      if ((await rl.question("\nLàm xong bấm Enter để kiểm tra lại, gõ 0 để thoát: ")).trim() === "0") { process.exitCode = 1; return; }
    }
    const tool = await getTool();
    await connect({ domain, dir: path.join(config.dataDir, "cloudflare"), port: config.port, run: cloudflared(tool), hasCert: () => fs.existsSync(CERT), confirm: async q => (await rl.question(q)).trim().toUpperCase() === "DONG Y" });
    save({ TEN_MIEN: domain });
    console.log(`\nĐã nối xong https://${domain}. Các lần sau chỉ cần bấm đúp MO-LINK-INTERNET.bat.`);
  } catch (err) { console.error("\n" + err.message); process.exitCode = 1; } finally { rl.close(); }
}
if (require.main === module) main();
module.exports = { cleanDomain, setEnv, domainState, connect };
