/**
 * Lấy bản mới từ GitHub cho máy không phải Ubuntu (điện thoại Android, máy Windows). Máy chủ Ubuntu dùng scripts/may-chu/cap-nhat.sh.
 * Chỉ chạy khi có tệp cờ data/tu-cap-nhat.txt (trong ghi tên nhánh). Chỉ nhận bản đã đạt kiểm thử; bản mới không chạy được thì tự quay về bản cũ.
 */
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { loadConfig, ROOT } = require("../server/config");
const { FLAG, UPDATE_LOG } = require("../server/machine");
const { twoDir } = require("../server/webs");

const REPO = "hoanqt/taiwanwork-pro", wait = ms => new Promise(r => setTimeout(r, ms));

/** GitHub Actions phải đạt hết các mục kiểm thử của đúng bản này. */
async function passed(sha, fetchImpl = fetch) {
  try {
    const r = await fetchImpl(`https://api.github.com/repos/${REPO}/commits/${sha}/check-runs`, { headers: { accept: "application/vnd.github+json", "user-agent": "taiwanwork" }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) return false;
    const runs = (await r.json()).check_runs.filter(x => /^test /.test(x.name));
    return runs.length > 0 && runs.every(x => x.status === "completed" && x.conclusion === "success");
  } catch { return false; }
}

async function update({ root, dataDir, branch, isPassed = passed, backup = () => {}, install, restart, note = () => {} }) {
  const git = (...a) => { const r = spawnSync("git", a, { cwd: root, encoding: "utf8", windowsHide: true, timeout: 180000 }); if (r.status !== 0) throw new Error(`git ${a[0]}: ${r.stderr || r.error}`); return r.stdout.trim(); };
  const badFile = path.join(dataDir, "ban-loi.txt"), bad = fs.existsSync(badFile) ? fs.readFileSync(badFile, "utf8").trim() : "";
  if (git("status", "--porcelain", "--untracked-files=no")) return "co-sua-tay";
  try { git("fetch", "-q", "origin", branch); } catch { return "chua-lay-duoc"; }
  const old = git("rev-parse", "HEAD"), next = git("rev-parse", "FETCH_HEAD"), s = x => x.slice(0, 7);
  if (old === next) return "moi-nhat";
  if (bad === next) return "ban-loi";
  if (!(await isPassed(next))) return "cho-kiem-thu";
  try { await backup(); } catch (err) { note(`Chưa sao lưu được nên chưa cập nhật: ${err.message}`); return "chua-sao-luu"; }
  const go = async (to, from) => {
    try { git("reset", "-q", "--hard", to); if (git("diff", "--name-only", from, to, "--", "package-lock.json")) await install(); return await restart(s(to)); }
    catch (err) { note(`Lỗi khi đổi sang bản ${s(to)}: ${err.message}`); return false; }
  };
  if (await go(next, old)) { note(`Đã cập nhật ${s(old)} -> ${s(next)}`); return "da-cap-nhat"; }
  fs.writeFileSync(badFile, next); note(`Bản ${s(next)} không chạy được, quay về ${s(old)}`);
  if (await go(old, next)) return "quay-ve";
  note("Quay về bản cũ cũng lỗi, cần xem máy đang chạy web"); return "hong";
}

async function main() {
  const { port, dataDir } = loadConfig(), flag = path.join(dataDir, FLAG); if (!fs.existsSync(flag)) return;
  const branch = fs.readFileSync(flag, "utf8").trim() || "claude/he-thong-that", quick = !!process.env.BO_QUA_KIEM_THU;
  const run = (cmd, args) => { const r = spawnSync(cmd, args, { cwd: ROOT, windowsHide: true, encoding: "utf8", timeout: 600000, shell: process.platform === "win32" }); if (r.status !== 0) throw new Error(String(r.stderr || r.error).slice(-300)); };
  const health = async () => { try { return await (await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(3000) })).json(); } catch { return {}; } };
  // Web hai tab đang chạy mà bản mới làm nó không mở được thì cũng coi là bản hỏng. Nó đã hỏng từ trước thì không chặn bản sửa.
  const needTwo = (await health()).hai_ben === true;
  const out = await update({
    root: ROOT, dataDir, branch, ...(quick ? { isPassed: async () => true } : {}),
    note: t => { console.log(t); fs.appendFileSync(path.join(dataDir, UPDATE_LOG), `${new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })} ${t}\n`); },
    backup: async () => { const { backupNow } = require("./quan-tri"), other = twoDir(dataDir); console.log(backupNow({ dataDir })); if (fs.existsSync(path.join(other, "taiwanwork.sqlite"))) console.log(backupNow({ dataDir: other })); },
    install: async () => run("npm", ["ci", "--omit=dev", "--no-audit", "--no-fund", "--loglevel=error"]),
    // Báo tiến trình giám sát mở lại web, rồi chờ đúng bản mới trả lời.
    restart: async want => { fs.writeFileSync(path.join(dataDir, "KHOI-DONG-LAI.txt"), "1"); for (let i = 0; i < 75; i++) { await wait(2000); const h = await health(); if (h.version === want && (!needTwo || h.hai_ben === true || h.hai_ben === undefined)) return true; } return false; }
  });
  console.log(out);
}
if (require.main === module) main().catch(e => { console.error(e.message); process.exit(1); });
module.exports = { update, passed };
