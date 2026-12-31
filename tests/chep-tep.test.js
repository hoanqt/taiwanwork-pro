/** Máy tính Windows tự chép ảnh, tệp gốc của đơn ở web hai tab (nâng cấp lần 6). */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path");
const express = require("express");
const { moWeb } = require("./mo-web");
const { docx } = require("./tep-mau");
const { ask } = require("../server/offsite");
const { copyFiles, FileCopy } = require("../scripts/tu-dong-bo");
const { MOVED } = require("../server/move");
const { twoDir } = require("../server/webs");

const TIN = i => `Công ty: Xưởng Thử ${i}\nCông việc: ${["đứng máy ép nhựa", "tiện CNC", "may công nghiệp"][i]}\nĐịa điểm: ${["Đài Trung", "Đào Viên", "Cao Hùng"][i]}\nSố lượng: ${3 + i} nam\nĐộ tuổi: 20-40\nLương cơ bản: 30.900`;

test("Tệp gốc tự chép về máy tính: đúng khóa mới lấy được, chỉ tệp mới, web xóa thì xóa theo, giấy tờ cá nhân không bao giờ có", async t => {
  const w = await moWeb(t), pc = fs.mkdtempSync(path.join(os.tmpdir(), "tw-pc3-")), two = twoDir(pc); t.after(() => fs.rmSync(pc, { recursive: true, force: true }));
  // Web chính trên máy thật chuyển /hai-ben sang web hai tab; ở đây chỉ cần thêm đường /api/health của web chính.
  const front = express(); front.get("/api/health", (req, res) => res.json({ version: "x" })); front.use(async (req, res) => { const chunks = []; for await (const c of req) chunks.push(c); const r = await fetch(w.root.replace("/hai-ben", "") + req.originalUrl, { method: req.method, headers: { "content-type": "application/json" }, body: Buffer.concat(chunks) }); res.status(r.status).send(Buffer.from(await r.arrayBuffer())); });
  const server = front.listen(0, "127.0.0.1"); await new Promise(r => server.once("listening", r)); t.after(() => { server.close(); server.closeAllConnections(); }); const web = `http://127.0.0.1:${server.address().port}`, go = more => copyFiles({ dataDir: pc, web, gap: 0, ...more });
  const up = async (name, raw) => { const id = (await w.send("ql", name, raw)).data.file.id; await w.wait([id]); return id; }, ids = []; for (const i of [0, 1, 2]) ids.push(await up(`don-${i}.docx`, docx(TIN(i))));
  const paper = await up("ho-so.docx", docx("CĂN CƯỚC CÔNG DÂN\nHọ và tên: Người Thử\nNgày sinh: 01/01/1995\nQuê quán: Hà Nội\nSố: 001095000000")), none = await up("thuc-don.docx", docx("Thực đơn trưa thứ hai\nCơm gà, canh rau, trái cây tráng miệng\nMời cả nhà ăn cơm"));
  assert.equal(await go(), null, "chưa phải máy đã nhường web thì không chép"); const keyFile = path.join(w.dir, "secret.key"), key = Buffer.from(fs.readFileSync(keyFile, "utf8").trim(), "hex"); fs.copyFileSync(keyFile, path.join(pc, "secret.key")); fs.writeFileSync(path.join(pc, MOVED), "x");

  const post = b => fetch(`${web}/hai-ben/api/public/offsite/files`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }), q = ask(key, Date.now(), undefined, "ds");
  for (const b of [{}, ask(key), ask(Buffer.alloc(32), Date.now(), undefined, "ds"), { ...q, what: `tep:dai_loan:${ids[0]}` }, { ...q, proof: "x" }]) assert.ok([400, 403].includes((await post(b)).status)); const r = await post(q), blob = Buffer.from(await r.arrayBuffer()); assert.equal(r.status, 200); assert.ok(!blob.includes("dai_loan"), "danh sách cũng được mã hóa"); assert.equal((await post(q)).status, 403, "gửi lại y nguyên thì từ chối");
  for (const [what, code] of [[`tep:dai_loan:${paper}`, 404], [`tep:dai_loan:${none}`, 404], ["tep:khac:1", 400], ["tep:dai_loan:999", 404]]) assert.equal((await post(ask(key, Date.now(), undefined, what))).status, code, what);

  const one = await go({ max: 2 }); assert.deepEqual([one.n, one.left], [2, 1]); assert.deepEqual((await w.call("GET", "/admin/system", { as: "sa" })).data.offsite_files.left, 1); const rest = await go(); assert.deepEqual([rest.n, rest.left, rest.total], [1, 0, 3]); assert.equal((await go()).n, 0, "tệp đã có thì không chép lại");
  const here = () => fs.readdirSync(path.join(two, "tep-dai-loan")).sort(); assert.deepEqual(here(), ids.map(i => `${i}.docx`).sort()); for (const i of ids) assert.deepEqual(fs.readFileSync(path.join(two, "tep-dai-loan", `${i}.docx`)), fs.readFileSync(path.join(w.dir, "tep-dai-loan", `${i}.docx`)));
  fs.rmSync(path.join(two, "tep-dai-loan", `${ids[1]}.docx`)); assert.equal((await go()).n, 1, "mất ở máy tính thì chép lại");
  w.sys.intake._drop(w.sys.intake._file(ids[0])); await go(); assert.deepEqual(here(), ids.slice(1).map(i => `${i}.docx`).sort(), "web xóa thì máy tính xóa theo");
  fs.rmSync(path.join(w.dir, "tep-dai-loan", `${ids[1]}.docx`)); const kept = await go(); assert.equal(kept.n, 0); assert.equal(here().length, 2, "tệp hỏng trên máy giữ web thì bản ở máy tính vẫn còn");
  assert.deepEqual(w.sys.db.all("SELECT DISTINCT action FROM audit_logs WHERE user_name='Máy tính'").map(x => x.action), ["Tự chép ảnh, tệp gốc về máy tính"]);

  // Web bỗng mất quá nửa số tệp: giữ lại 3 ngày.
  const index = path.join(two, "tep-goc-da-chep.json"), have = JSON.parse(fs.readFileSync(index, "utf8")); for (let i = 0; i < 30; i++) { have.files[`tep-chau-au/${900 + i}.jpg`] = "x"; fs.mkdirSync(path.join(two, "tep-chau-au"), { recursive: true }); fs.writeFileSync(path.join(two, "tep-chau-au", `${900 + i}.jpg`), "x"); } fs.writeFileSync(index, JSON.stringify(have));
  const eu = () => fs.readdirSync(path.join(two, "tep-chau-au")).length; assert.equal((await go()).kept, 30); assert.equal(eu(), 30); await go({ now: () => Date.now() + 4 * 86400e3 }); assert.equal(eu(), 0);
});

test("Lịch chép tệp: 6 giờ một lần, còn dở thì chép tiếp sau 20 phút, lỗi chỉ báo một lần", async () => {
  let t = 1e12, out = { n: 2, left: 5, total: 2 }, calls = 0; const notes = [], f = new FileCopy({ dataDir: "x", now: () => t, note: x => notes.push(x), copy: async () => { calls++; if (out instanceof Error) throw out; return out; } });
  await f.step(); await f.step(); assert.equal(calls, 1); assert.match(notes[0], /Đã chép 2 ảnh.*còn 5/); t += 21 * 60e3; out = { n: 0, left: 0, total: 7 }; await f.step(); assert.equal(calls, 2); assert.equal(notes.length, 1); t += 5 * 3600e3; await f.step(); assert.equal(calls, 2);
  t += 2 * 3600e3; out = new Error("mạng"); await f.step(); t += 2 * 3600e3; await f.step(); assert.equal(calls, 4); assert.equal(notes.filter(x => /mạng/.test(x)).length, 1); t += 2 * 3600e3; out = null; await f.step(); assert.equal(notes.length, 2);
});
