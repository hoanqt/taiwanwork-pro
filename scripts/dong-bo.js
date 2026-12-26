/**
 * Giữ thư mục này và GitHub khớp nhau, để sửa ở máy nào cũng ra cùng một web. Không bao giờ ghi đè phần đang sửa dở.
 *   lay: lấy bản mới nhất về   |   len-web "mô tả": kiểm thử, đưa bản sửa lên GitHub, chờ web thật chạy bản đó
 *   luu: lưu lại bản web thật đang chạy   |   ds: xem các bản lưu   |   quay-ve TÊN hoặc 7 ký tự của bản: đưa web về bản đó   |   kiem: có gì đang kẹt không
 * Chạy tự động trên máy Windows: scripts/tu-dong-bo.js.
 */
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, ".."), BRANCH = "claude/he-thong-that", WEB = process.env.TW_WEB || "https://donhangxkld.dpdns.org";
const wait = ms => new Promise(r => setTimeout(r, ms));
/** Kho GitHub ai cũng xem được. Tệp mới chỉ được đưa lên khi nằm trong các thư mục code và đúng loại; tệp Word, Excel, ảnh chụp để nhầm chỗ thì ở lại máy. */
const NEW_OK = /^(server|public|public-hai-ben|docs|scripts|tests|\.github|\.claude)\/.+\.(js|css|html|md|json|webmanifest|svg|png|ico|sh|bat|ps1|yml)$|^[^/]+\.bat$|^(public|public-hai-ben|docs)\/chu-[a-z]+\.woff2$/; // woff2: tệp chữ của giao diện
const SECRETS = [
  [/(?<!\d)(?:0|\+?84)[ .]?[35789]\d(?:[ .]?\d){7}(?!\d)/, "số điện thoại"],
  [/sk-[\w-]{20,}|AIza[\w-]{30,}|gh[pousr]_\w{30,}|github_pat_\w{20,}|-----BEGIN [A-Z ]*PRIVATE KEY/, "khóa bí mật"]
];
const FAKE_PHONE = /0900000\d{3}/g;

/** Dừng có lý do. code: mang (thử lại sau), dang-sua, xung-dot, kiem-thu, bi-mat, dang-nhap, khac. */
class Stop extends Error { constructor(message, code = "khac") { super(message); this.code = code; } }
function repo(root) {
  const raw = (args, o = {}) => spawnSync("git", ["-c", "core.quotepath=off", ...args], { cwd: root, encoding: "utf8", windowsHide: true, timeout: 120000, maxBuffer: 1 << 27, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0" }, ...o });
  const git = (...args) => { const r = raw(args); if (r.status !== 0) throw new Error(`git ${args[0]}: ${(r.stderr || r.error || "").toString().trim()}`); return r.stdout.replace(/\s+$/, ""); };
  const lines = (...args) => git(...args).split("\n").filter(Boolean);
  return { raw, git, lines, ok: (...args) => raw(args).status === 0, count: range => Number(git("rev-list", "--count", range)) };
}
const short = sha => sha.slice(0, 7);

function open(root, branch) {
  const g = repo(root);
  if (!fs.existsSync(path.join(root, ".git"))) throw new Stop("Thư mục này chưa nối với GitHub.");
  const at = g.raw(["symbolic-ref", "--short", "-q", "HEAD"]).stdout.trim();
  if (at !== branch) throw new Stop(`Thư mục đang ở nhánh "${at || "không rõ"}", không phải ${branch}, nên không tự đồng bộ.`);
  if (g.ok("rev-parse", "-q", "--verify", "MERGE_HEAD")) throw new Stop("Đang có một lần ghép hai bản sửa làm dở. Cần xem lại trước khi đồng bộ.");
  return g;
}
function fetchNew(g, branch) { if (g.raw(["fetch", "-q", "origin", branch], { timeout: 45000 }).status !== 0) throw new Stop("Chưa hỏi được GitHub, có thể do mất mạng. Chưa thay đổi gì.", "mang"); return g.git("rev-parse", "FETCH_HEAD"); }
const dirty = g => g.lines("status", "--porcelain", "-uall").map(l => l.slice(3).replace(/^"|"$/g, "").split(" -> ").pop());

/** Lấy bản mới nhất. Chỉ tiến thẳng: có phần sửa dở đụng cùng tệp thì git từ chối và mọi thứ giữ nguyên. */
function pull({ root = ROOT, branch = BRANCH } = {}) {
  const g = open(root, branch), next = fetchNew(g, branch), old = g.git("rev-parse", "HEAD"), mine = dirty(g), ahead = g.count(`${next}..HEAD`), behind = g.count(`HEAD..${next}`), notes = [];
  if (behind && ahead) notes.push(`Máy này có ${ahead} bản sửa chưa đưa lên, GitHub có ${behind} bản mới. Chưa đổi gì; khi đưa lên web, hai bên sẽ được ghép lại.`);
  else if (behind) {
    if (g.ok("merge", "-q", "--ff-only", next)) { notes.push(`Đã lấy bản mới nhất ${short(next)} (${behind} thay đổi).`); if (g.lines("diff", "--name-only", old, next, "--", "package-lock.json").length) notes.push("Thư viện đã đổi, cần chạy: npm ci"); }
    else { const both = g.lines("diff", "--name-only", old, next).filter(f => mine.includes(f)); throw new Stop(`GitHub có bản mới nhưng máy này đang sửa dở cùng tệp: ${both.join(", ") || "xem git status"}. Chưa đổi gì để không mất phần đang sửa.`, "dang-sua"); }
  } else notes.push(`Đang có bản mới nhất ${short(old)}.`);
  if (ahead && !behind) notes.push(`Có ${ahead} bản sửa đã lưu trên máy này nhưng chưa đưa lên web.`);
  if (mine.length) notes.push(`Đang sửa dở: ${mine.slice(0, 8).join(", ")}${mine.length > 8 ? ` và ${mine.length - 8} tệp nữa` : ""}.`);
  return notes.join("\n");
}

/** Tìm số điện thoại, khóa trong những dòng sắp thêm. Chỉ báo tệp và số dòng, không in ra nội dung. */
function findSecrets(g, cmd, ...range) {
  const out = []; let file = "", n = 0;
  for (const l of g.git(cmd, "--no-color", "--no-ext-diff", "-U0", ...range).split("\n")) {
    if (l.startsWith("+++ ")) file = l.slice(4).replace(/^b\//, "").trim();
    else if (l.startsWith("@@")) n = Number(/\+(\d+)/.exec(l)[1]);
    else if (l.startsWith("+")) { const t = l.replace(FAKE_PHONE, ""); for (const [re, what] of SECRETS) if (re.test(t)) out.push(`${file} dòng ${n} (${what})`); n++; }
  }
  return out;
}
/** Soi lần cuối mọi thứ sắp đẩy. Bản sửa có thể đã được lưu bằng lệnh git thường, không qua save(). Soi cả lịch sử, vì tệp thêm rồi xóa vẫn đọc lại được trên kho công khai. */
function leaks(g, next) {
  const added = g.lines("log", "--no-renames", "--diff-filter=A", "--name-only", "--format=", `${next}..HEAD`).filter(f => !NEW_OK.test(f) && !g.git("log", "-1", "--format=%h", next, "--", f));
  return [...new Set([...added.map(f => `${f} (loại tệp chỉ để trên máy)`), ...findSecrets(g, "diff", `${next}...HEAD`), ...findSecrets(g, "log", "-p", "--format=", `${next}..HEAD`)])];
}

const NAME = ["-c", "user.name=TaiwanWork", "-c", "user.email=taiwanwork@users.noreply.github.com"];
const identity = g => g.raw(["config", "user.email"]).stdout.trim() ? [] : NAME;
function commit(g, root, message) {
  const file = path.join(root, ".git", "TW_MO_TA"); fs.writeFileSync(file, `${message}\n`);
  try { g.git(...identity(g), "commit", "-q", "-F", file); } finally { fs.rmSync(file, { force: true }); }
}
function save(g, root, message, say) {
  const run = f => fs.existsSync(path.join(root, f)) && spawnSync(process.execPath, [path.join(root, f)], { cwd: root, windowsHide: true });
  run("scripts/sync-docs.js");
  g.git("reset", "-q"); // bỏ những gì đã "git add" sẵn để mọi tệp mới đều qua bước chọn lọc dưới đây
  const fresh = g.lines("ls-files", "--others", "--exclude-standard"), left = fresh.filter(f => !NEW_OK.test(f)), add = fresh.filter(f => NEW_OK.test(f));
  g.git("add", "-u"); if (add.length) g.git("add", "--", ...add);
  if (left.length) say(`Để lại trên máy, không đưa lên GitHub: ${left.join(", ")}`);
  if (g.ok("diff", "--cached", "--quiet")) return;
  const bad = findSecrets(g, "diff", "--cached");
  if (bad.length) { g.git("reset", "-q"); throw new Stop(`Dừng lại, chưa đưa gì lên. Kho GitHub ai cũng xem được, mà trong bản sửa có: ${bad.slice(0, 5).join("; ")}.`, "bi-mat"); }
  commit(g, root, message);
}

/** Ghép với bản mới trên GitHub rồi kiểm thử và đẩy lên. Hai bên sửa cùng một chỗ thì bỏ lần ghép, giữ nguyên cả hai. */
async function send({ g, root, branch, test, say, before = async () => {} }) {
  for (let turn = 0; ; turn++) {
    const next = fetchNew(g, branch);
    if (g.count(`HEAD..${next}`)) {
      const r = g.raw([...identity(g), "merge", "-q", "--no-edit", next]);
      if (r.status !== 0) {
        const both = g.lines("diff", "--name-only", "--diff-filter=U"); g.raw(["merge", "--abort"]);
        throw new Stop(`Bản sửa ở máy này và bản trên GitHub cùng sửa một chỗ: ${both.join(", ") || r.stderr.trim()}. Chưa đưa gì lên, cả hai bản còn nguyên. Cần chọn giữ phần nào.`, "xung-dot");
      }
      say("Đã ghép với bản mới trên GitHub.");
    }
    if (!g.count(`${next}..HEAD`)) return null;
    const bad = leaks(g, next); if (bad.length) throw new Stop(`Dừng lại, chưa đưa gì lên. Trong bản sửa đã lưu có: ${bad.slice(0, 5).join("; ")}. Cách gỡ, không mất tệp nào: git reset --soft ${short(next)}, bỏ số điện thoại hay khóa nếu có, rồi len-web lại.`, "bi-mat");
    say("Đang kiểm thử, khoảng một phút..."); if (!(await test())) throw new Stop("Bản sửa chưa đạt kiểm thử nên chưa đưa lên. Web thật không bị ảnh hưởng.", "kiem-thu");
    await before();
    const p = g.raw(["push", "-q", "origin", `HEAD:refs/heads/${branch}`], { timeout: 180000 }); if (p.status === 0) return g.git("rev-parse", "HEAD");
    if (/rejected|fetch first|non-fast-forward/.test(p.stderr) && turn < 2) continue;
    if (/auth|credential|username|403|denied/i.test(p.stderr)) throw new Stop("GitHub chưa cho máy này đẩy bản sửa lên, cần đăng nhập GitHub trên máy này. Bản sửa vẫn được lưu trên máy.", "dang-nhap");
    throw new Stop(`Chưa đẩy lên được: ${p.stderr.trim().slice(-300)}. Bản sửa vẫn được lưu trên máy.`, "mang");
  }
}

const json = async (url, headers = {}) => { try { const r = await fetch(url, { headers, signal: AbortSignal.timeout(12000) }); return r.ok ? await r.json() : null; } catch { return null; } };
const liveVersion = async () => { const h = await json(`${WEB}/api/health`); return (h && h.version) || ""; };
/** Chờ web thật chạy đúng bản vừa đẩy. Kiểm thử trên GitHub hỏng thì báo ngay, không chờ hết giờ. */
async function waitLive(sha, { minutes = 10, every = 10000, version = liveVersion, checks } = {}) {
  checks = checks || (async () => { const d = await json(`https://api.github.com/repos/hoanqt/taiwanwork-pro/commits/${sha}/check-runs`, { "user-agent": "taiwanwork" }); return d ? d.check_runs.filter(x => /^test /.test(x.name)).map(x => x.conclusion) : []; });
  const end = Date.now() + minutes * 60e3;
  for (let i = 0; Date.now() < end; i++) {
    if ((await version()) === short(sha)) return "da-len";
    if (i % 6 === 5 && (await checks()).some(c => c && c !== "success")) return "hong-kiem-thu";
    await wait(every);
  }
  return "chua-thay";
}
const LIVE = { "da-len": v => `XONG. Web thật đang chạy bản ${v}.`, "hong-kiem-thu": v => `Bản ${v} đã lên GitHub nhưng chưa đạt kiểm thử ở đó, nên web thật vẫn chạy bản cũ.`, "chua-thay": v => `Bản ${v} đã lên GitHub nhưng web thật chưa chạy bản này. Kiểm tra điện thoại đang giữ web, hoặc bản này đã bị tự quay về.` };
/** Thư viện đổi thì cài lại trước khi kiểm thử. Dấu .tw-lock dùng chung với scripts/chuan-bi.bat. */
function ensureDeps(root) {
  const want = path.join(root, "package-lock.json"), mark = path.join(root, "node_modules", ".tw-lock"), have = fs.existsSync(path.join(root, "node_modules"));
  if (!fs.existsSync(want) || (have && (!fs.existsSync(mark) || fs.readFileSync(mark).equals(fs.readFileSync(want))))) return;
  const x = spawnSync("npm", ["ci", "--omit=dev", "--no-audit", "--no-fund", "--loglevel=error"], { cwd: root, windowsHide: true, encoding: "utf8", timeout: 600000, shell: process.platform === "win32" });
  if (x.status !== 0) throw new Stop("Chưa cài được thư viện mới, có thể do mất mạng.", "mang"); fs.copyFileSync(want, mark);
}
const runTests = root => spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", "--test", "--test-force-exit", "--test-concurrency=1", "tests/*.test.js"], { cwd: root, windowsHide: true, encoding: "utf8", maxBuffer: 1 << 27, timeout: 900000 });
const defaultTest = (root, say) => async () => { ensureDeps(root); const r = runTests(root); if (r.status !== 0) say((r.stdout.match(/^\s*not ok .*$/gm) || [String(r.stderr || r.error).slice(-500)]).slice(0, 10).join("\n")); return r.status === 0; };

async function deploy({ root = ROOT, branch = BRANCH, message = "", say = console.log, test = defaultTest(root, say), live = waitLive, version = liveVersion, release = () => {} } = {}) {
  const g = open(root, branch); fetchNew(g, branch);
  save(g, root, message.trim() || "Sửa từ máy tính", say);
  // Mỗi ngày, trước lần đưa lên đầu tiên, giữ lại bản đang chạy tốt. Không lưu được thì vẫn đưa lên, vì bản nào cũng còn trong lịch sử.
  const spare = async () => { try { if (g.count("FETCH_HEAD..HEAD") && !saved(g).some(x => x.name.startsWith(`ban-luu-${today()}`))) say(await keep({ root, version })); } catch (e) { if (!(e instanceof Stop)) throw e; } };
  const sha = await send({ g, root, branch, test, say, before: spare }); if (!sha) return "Không có gì mới để đưa lên web.";
  release();
  say(`Đã đưa bản ${short(sha)} lên GitHub. Chờ web thật cập nhật, khoảng 2 đến 5 phút...`);
  const s = await live(sha); return LIVE[s](short(sha));
}

const SAVED = "claude/ban-luu-", savedName = ref => ref.replace(/^.*(?=ban-luu-)/, "");
const today = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
/** Các bản lưu đang có trên GitHub: [{ name, sha, subject }], mới nhất trước. */
function saved(g) {
  if (!g.ok("fetch", "-q", "--prune", "origin", `+refs/heads/${SAVED}*:refs/remotes/origin/${SAVED}*`)) throw new Stop("Chưa hỏi được GitHub, có thể do mất mạng.");
  return g.lines("for-each-ref", "--sort=-refname", "--format=%(refname) %(objectname) %(contents:subject)", `refs/remotes/origin/${SAVED}*`).map(l => { const [ref, sha, ...t] = l.split(" "); return { name: savedName(ref), sha, subject: t.join(" ") }; });
}
/** Bản có trước phần tự đồng bộ thì không cho quay về, vì sẽ làm mất chính phần này. */
const usable = (g, sha) => g.ok("cat-file", "-e", `${sha}:scripts/tu-dong-bo.js`);
const listText = all => all.map(x => `${x.name}  (bản ${short(x.sha)}: ${x.subject})`).join("\n") || "Chưa có bản lưu nào.";
function list({ root = ROOT, branch = BRANCH } = {}) {
  const g = repo(root), all = saved(g).filter(x => usable(g, x.sha)); fetchNew(g, branch);
  const near = g.lines("log", "-15", "--first-parent", "--format=%H %ct %s", "FETCH_HEAD").map(l => { const [sha, at, ...t] = l.split(" "); return { sha, at: new Date(at * 1000).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }), t: t.join(" ") }; }).filter(x => usable(g, x.sha));
  return `Bản lưu:\n${listText(all)}\n\nNhững bản gần đây, quay về bản nào cũng được:\n${near.map(x => `${short(x.sha)}  ${x.at}  ${x.t}`).join("\n")}`;
}
/** Bản lưu là một nhánh riêng trên GitHub, trỏ vào đúng bản web thật đang chạy, tạo xong thì không ai sửa vào đó. */
async function keep({ root = ROOT, version = liveVersion } = {}) {
  const g = repo(root), all = saved(g), v = await version(); if (!v) throw new Stop("Chưa hỏi được web thật đang chạy bản nào, nên chưa lưu.");
  const sha = g.raw(["rev-parse", "-q", "--verify", `${v}^{commit}`]).stdout.trim(); if (!sha) throw new Stop(`Máy này chưa có bản ${v}. Lấy bản mới nhất rồi thử lại.`);
  const had = all.find(x => x.sha === sha); if (had) return `Bản đang chạy ${v} đã được lưu từ trước: ${had.name}`;
  let day = today(), n = 1; const name = () => `ban-luu-${day}${n > 1 ? `-${n}` : ""}`; while (all.some(x => x.name === name())) n++;
  // Phần "=...:" trống nghĩa là chỉ tạo khi trên GitHub chưa có tên này, không bao giờ đè lên bản lưu cũ.
  const ref = `refs/heads/claude/${name()}`, p = g.raw(["push", "-q", `--force-with-lease=${ref}:`, "origin", `${sha}:${ref}`]);
  if (p.status !== 0) throw new Stop(`GitHub chưa nhận bản lưu: ${p.stderr.trim().slice(-300)}`);
  return `Đã lưu bản đang chạy ${v} với tên ${name()}`;
}

const steps = text => (/const MIGRATIONS = \[([\s\S]*?)\n\];/.exec(text) || ["", ""])[1];
/** Bản cũ mở được dữ liệu mới khi các bước nâng cấp nó biết còn nguyên, và server/db.js bản mới nói bản có từng ấy bước vẫn chạy được (SAFE_FROM). */
function opens(oldDb, newDb) {
  const [a, b] = [oldDb, newDb].map(t => steps(t).trimEnd()); if (a === b) return true;
  const count = (a.match(/^ {2}`,?$/gm) || []).length / 2, safe = Number((/const SAFE_FROM = (\d+);/.exec(newDb) || [])[1]);
  return !!a && b.startsWith(a) && safe > 0 && count >= safe;
}
/** Quay về bằng một bản sửa mới có nội dung y như bản lưu, nên lịch sử còn đủ và vẫn đi qua kiểm thử. Dữ liệu trên web không bị đụng tới. */
async function back({ root = ROOT, branch = BRANCH, name = "", say = console.log, test = defaultTest(root, say), live = waitLive } = {}) {
  const g = open(root, branch), next = fetchNew(g, branch), all = saved(g);
  let old = all.find(x => x.name === savedName(name));
  if (!old && /^[0-9a-f]{7,40}$/.test(name) && g.ok("merge-base", "--is-ancestor", name, next)) old = { name: `bản ${short(name)}`, sha: g.git("rev-parse", name) };
  if (!old) throw new Stop(`Không có bản lưu "${name}". Các bản đang có:\n${listText(all)}`);
  if (!usable(g, old.sha)) throw new Stop(`${old.name} có trước phần tự đồng bộ nên không tự quay về được, vì sẽ làm mất phần này.`);
  if (dirty(g).length || g.count(`${next}..HEAD`)) throw new Stop("Máy này còn phần sửa chưa đưa lên, chưa quay về để không làm mất.");
  if (g.count(`HEAD..${next}`)) g.git("merge", "-q", "--ff-only", next);
  const db = ref => g.raw(["show", `${ref}:server/db.js`]).stdout || "";
  if (!opens(db(old.sha), db("HEAD"))) throw new Stop("Từ bản lưu đó đến nay cách cất dữ liệu đã đổi, bản cũ không mở được dữ liệu mới. Cần sửa lỗi trên bản hiện tại thay vì quay về.");
  g.git("read-tree", "-m", "-u", "HEAD", `${old.sha}^{tree}`);
  if (g.ok("diff", "--cached", "--quiet")) return `Web đang giống hệt ${old.name}, không cần quay về.`;
  commit(g, root, `Quay về ${old.name}`);
  let sha; try { sha = await send({ g, root, branch, test, say }); } catch (e) { g.git("reset", "-q", "--keep", next); throw e; }
  say(`Đã đưa bản ${short(sha)} lên GitHub, nội dung như ${old.name}. Chờ web thật cập nhật...`);
  return LIVE[await live(sha)](short(sha));
}

const STUCK = "claude/cho-xu-ly-";
/** Bản sửa bị kẹt (không đạt kiểm thử, hai bên cùng sửa một chỗ) được gửi sang nhánh riêng để Claude ở nơi khác xử lý tiếp, không cần mở máy này. */
function park({ root = ROOT, branch = BRANCH } = {}) {
  const g = open(root, branch), next = fetchNew(g, branch); if (!g.count(`${next}..HEAD`)) return "";
  if (leaks(g, next).length) return "";
  const name = `${STUCK}${short(g.git("rev-parse", "HEAD"))}`; return g.ok("push", "-q", "origin", `HEAD:refs/heads/${name}`) ? name : "";
}
/** Việc còn kẹt: nhánh chờ xử lý chưa được ghép, và bản mới nhất chưa lên web thật. */
async function check({ root = ROOT, branch = BRANCH, version = liveVersion, now = Date.now() } = {}) {
  const g = repo(root), next = fetchNew(g, branch), out = [];
  if (!g.ok("fetch", "-q", "--prune", "origin", `+refs/heads/${STUCK}*:refs/remotes/origin/${STUCK}*`)) throw new Stop("Chưa hỏi được GitHub, có thể do mất mạng.", "mang");
  for (const l of g.lines("for-each-ref", "--format=%(refname:lstrip=3) %(objectname)", `refs/remotes/origin/${STUCK}*`)) { const [ref, sha] = l.split(" "); if (!g.ok("merge-base", "--is-ancestor", sha, next)) out.push(`Nhánh ${ref} có bản sửa từ máy tính chưa ghép được vào ${branch}.`); }
  const v = await version(), age = now / 1000 - Number(g.git("log", "-1", "--format=%ct", next));
  if (v !== short(next) && age > 20 * 60) out.push(v ? `Web thật chạy bản ${v}, bản mới nhất trên GitHub là ${short(next)} mà quá 20 phút chưa lên.` : "Không hỏi được web thật.");
  return `${out.join("\n")}\nKET_QUA: ${out.length ? "KET" : "TOT"}`.trim();
}

/** Một lúc chỉ một lệnh được đụng vào thư mục, vì trợ lý và phần tự đồng bộ có thể chạy cùng lúc. */
async function withLock(root, fn, { waitMs = 600000, every = 500 } = {}) {
  const file = path.join(root, ".git", "tw-dong-bo.lock"), end = Date.now() + waitMs; let mine = false;
  const dead = () => { try { const pid = Number(fs.readFileSync(file, "utf8")); if (Date.now() - fs.statSync(file).mtimeMs > 30 * 60e3) return true; if (!pid) return false; try { process.kill(pid, 0); return false; } catch (e) { return e.code !== "EPERM"; } } catch { return false; } };
  if (!fs.existsSync(path.join(root, ".git"))) return fn(() => {});
  for (;;) {
    try { fs.writeFileSync(file, String(process.pid), { flag: "wx" }); mine = true; break; } catch (e) { if (e.code !== "EEXIST") throw e; }
    if (dead()) { fs.rmSync(file, { force: true }); continue; }
    if (Date.now() > end) throw new Stop("Thư mục đang được đồng bộ ở chỗ khác, thử lại sau ít phút.", "mang");
    await wait(every);
  }
  const release = () => { if (mine) { mine = false; fs.rmSync(file, { force: true }); } };
  try { return await fn(release); } finally { release(); }
}

async function main([cmd = "", ...rest]) {
  const message = rest.join(" ");
  if (cmd === "lay") {
    let text; try { text = await withLock(ROOT, () => pull(), { waitMs: 20000 }); } catch (e) { if (!(e instanceof Stop)) throw e; text = e.message; }
    return [text, process.platform === "win32" ? await require("./tu-dong-bo").ensure() : ""].filter(Boolean).join("\n");
  }
  if (cmd === "len-web") return withLock(ROOT, release => deploy({ message, release }));
  if (cmd === "kiem") return check();
  if (cmd === "luu") return withLock(ROOT, () => keep());
  if (cmd === "ds") return list();
  if (cmd === "quay-ve") return withLock(ROOT, () => back({ name: rest[0] }));
  throw new Stop('Lệnh có: lay | len-web "mô tả" | luu | ds | quay-ve TÊN | kiem');
}
module.exports = { pull, deploy, keep, list, back, opens, park, check, withLock, waitLive, repo, open, NEW_OK, Stop, ROOT, BRANCH, WEB };
// Lệnh "lay" chạy tự động khi mở Claude Code, nên có vướng gì cũng chỉ báo, không coi là lỗi.
if (require.main === module) main(process.argv.slice(2)).then(t => console.log(t), e => { console.log(e instanceof Stop ? e.message : `Lỗi: ${e.message}`); if (process.argv[2] !== "lay") process.exitCode = 1; });
