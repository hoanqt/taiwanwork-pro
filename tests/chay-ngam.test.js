const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path"), net = require("net");
const { spawn } = require("child_process");
const { startupText, startupFile } = require("../scripts/chay-ngam");
const SCRIPT = path.join(__dirname, "..", "scripts", "chay-ngam.js"), wait = ms => new Promise(r => setTimeout(r, ms));

test("Chạy ngầm: tệp tự chạy giữ đúng đường dẫn có dấu, không hỏi gì khi mở máy", () => {
  const t = startupText("C:\\Program Files\\nodejs\\node.exe", "C:\\06 Lập trình\\chay-ngam.js");
  assert.match(t, /chcp 65001[\s\S]*"C:\\Program Files\\nodejs\\node\.exe" "C:\\06 Lập trình\\chay-ngam\.js" tu-dong\r\n$/);
  assert.equal(startupFile({}), ""); assert.match(startupFile({ APPDATA: "X" }), /Startup.TaiwanWork-tu-chay\.bat$/);
});

test("Chạy ngầm: web sống sau khi lệnh khởi động kết thúc, số tiến trình cũ không gây nhầm, tắt thì sạch", { timeout: 110000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tw-ngam-")), port = await new Promise(r => { const s = net.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => r(p)); }); });
  const env = { ...process.env, DATA_DIR: dir, PORT: String(port), APPDATA: "" };
  const run = cmd => new Promise(r => { const p = spawn(process.execPath, [SCRIPT, cmd], { env }); let o = ""; p.stdout.on("data", d => { o += d; }); p.once("close", () => r(o)); });
  const up = async () => { try { return (await fetch(`http://127.0.0.1:${port}/api/health`)).ok; } catch { return false; } };
  const until = async (want, s) => { for (let i = 0; i < s * 4; i++) { if ((await up()) === want) return true; await wait(250); } return false; };
  const pid = path.join(dir, "chay-ngam.pid"); fs.writeFileSync(pid, String(process.pid)); fs.utimesSync(pid, new Date(0), new Date(0));
  await run("tu-dong"); assert.ok(await until(true, 20), "web phải tự chạy trong nền");
  const first = fs.readFileSync(pid, "utf8"); assert.notEqual(first, String(process.pid));
  await run("tu-dong"); assert.equal(fs.readFileSync(pid, "utf8"), first, "gọi hai lần không tạo hai bản");
  fs.writeFileSync(path.join(dir, "cai-dat-cho.json"), JSON.stringify({ hotline_phone: "0900000009", hotline_phone_2: "0900000008" })); fs.writeFileSync(path.join(dir, "KHOI-DONG-LAI.txt"), "1");
  assert.ok(await until(false, 15), "có yêu cầu khởi động lại thì web dừng"); assert.ok(await until(true, 25), "rồi tự mở lại"); assert.equal(fs.readFileSync(pid, "utf8"), first, "vẫn cùng tiến trình giám sát");
  assert.deepEqual((await (await fetch(`http://127.0.0.1:${port}/api/public/meta`)).json()).hotlines, ["0900000009", "0900000008"]); assert.ok(!fs.existsSync(path.join(dir, "cai-dat-cho.json")) && !fs.existsSync(path.join(dir, "KHOI-DONG-LAI.txt")));
  // Bấm lại CHAY-NGAM.bat khi web đang chạy là khởi động lại: tắt tiến trình cũ rồi mở tiến trình mới. Lệnh "bat" chờ link internet nên không đợi nó xong.
  const again = spawn(process.execPath, [SCRIPT, "bat"], { env, stdio: "ignore" }); assert.ok(await until(false, 20), "tắt bản cũ"); assert.ok(await until(true, 25), "mở bản mới"); again.kill();
  assert.notEqual(fs.readFileSync(pid, "utf8"), first, "là tiến trình mới");
  assert.match(await run("dung"), /Đã tắt web/); assert.ok(await until(false, 10), "web phải tắt");
  assert.ok(!fs.existsSync(path.join(dir, "taiwanwork.sqlite-wal")), "dữ liệu được đóng an toàn");
  assert.match(await run("dung"), /không chạy/); fs.rmSync(dir, { recursive: true, force: true });
});
