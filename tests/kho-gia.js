const assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path");
const { spawnSync } = require("child_process");

const git = (cwd, ...a) => { const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "init.defaultBranch=n", ...a], { cwd, encoding: "utf8" }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
/** Một kho GitHub giả, một máy tính và một phiên Claude trên điện thoại cùng nối vào đó. */
function world() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tw-db-")), far = path.join(root, "xa.git"), pc = path.join(root, "may tinh"), phone = path.join(root, "dt");
  git(root, "init", "-q", "--bare", far); git(root, "clone", "-q", far, phone); git(phone, "checkout", "-qb", "n");
  const w = { root, far, pc, phone, said: [], live: "", tests: 0 };
  w.write = (at, f, t) => { fs.mkdirSync(path.dirname(path.join(at, f)), { recursive: true }); fs.writeFileSync(path.join(at, f), t); };
  w.read = (at, f) => fs.readFileSync(path.join(at, f), "utf8");
  w.fromPhone = (f, t) => { git(phone, "pull", "-q", "--ff-only", "origin", "n"); w.write(phone, f, t); git(phone, "add", "."); git(phone, "commit", "-qm", "dt"); git(phone, "push", "-q", "origin", "n"); return git(phone, "rev-parse", "HEAD"); };
  w.write(phone, "server/a.js", "1\n2\n3\n4\n5\n6\n7\n8\n9\n"); w.write(phone, "server/db.js", "const MIGRATIONS = [\n  `A`\n];\n"); w.write(phone, ".gitignore", "data/\n"); w.write(phone, "scripts/tu-dong-bo.js", "");  w.write(phone, ".gitattributes", "* text=auto eol=lf\n"); git(phone, "add", "."); git(phone, "commit", "-qm", "đầu"); git(phone, "push", "-q", "origin", "n");
  git(root, "clone", "-q", "-b", "n", far, pc);
  w.o = { root: pc, branch: "n", say: t => w.said.push(t), test: async () => { w.tests++; return true; }, live: async sha => { w.live = sha.slice(0, 7); return "da-len"; }, version: async () => w.live };
  w.top = () => git(far, "rev-parse", "n"); w.end = () => fs.rmSync(root, { recursive: true, force: true });
  return w;
}

module.exports = { git, world };
