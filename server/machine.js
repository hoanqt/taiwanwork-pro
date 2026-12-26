/** Tình trạng máy đang chạy web, để xem từ xa trên điện thoại và gửi cho người sửa lỗi. */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { lastCopy } = require("./offsite");

const FLAG = "tu-cap-nhat.txt", RUN_LOG = "nhat-ky-chay-ngam.txt", UPDATE_LOG = "nhat-ky-cap-nhat.txt";
const NAMES = { android: "Điện thoại Android", win32: "Máy tính Windows", linux: "Máy chủ Linux", darwin: "Máy Mac" };

function tail(file, lines, max = 60000) {
  try {
    const size = fs.statSync(file).size, fd = fs.openSync(file, "r"), buf = Buffer.alloc(Math.min(size, max));
    try { fs.readSync(fd, buf, 0, buf.length, size - buf.length); } finally { fs.closeSync(fd); }
    return buf.toString("utf8").split(/\r?\n/).filter(l => l.trim()).slice(-lines);
  } catch { return []; }
}
/** Nhật ký sẽ được dán ra ngoài nên che số điện thoại, email và chuỗi giống khóa. */
const mask = s => s.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[email]").replace(/(?:\+?\d[\s.-]?){9,}/g, "[số] ").replace(/[A-Za-z0-9_\-+/=]{32,}/g, "[chuỗi dài]");

/** Máy chủ Ubuntu tự cập nhật bằng dịch vụ hệ thống, các máy khác bằng tệp cờ trong thư mục dữ liệu. */
const autoUpdate = dataDir => fs.existsSync(path.join(dataDir, FLAG)) || fs.existsSync("/etc/systemd/system/taiwanwork-cap-nhat.timer");

function machineInfo(config) {
  let free = null; try { const s = fs.statfsSync(config.dataDir); free = Math.round(s.bavail * s.bsize / 1e6); } catch { /* hệ điều hành không cho xem */ }
  return { machine: NAMES[process.platform] || process.platform, version: config.version, started_at: new Date(Date.now() - process.uptime() * 1000).toISOString(), free_disk_mb: free, free_ram_mb: Math.round(os.freemem() / 1e6), auto_update: autoUpdate(config.dataDir), updates: tail(path.join(config.dataDir, UPDATE_LOG), 3).reverse(), offsite_at: lastCopy(config.dataDir) };
}
function supportLog(config, zalo) {
  const i = machineInfo(config);
  return mask([`Máy: ${i.machine}, Node ${process.versions.node}, còn ${i.free_disk_mb} MB ổ đĩa, ${i.free_ram_mb} MB bộ nhớ`, `Bản: ${i.version || "không rõ"}, chạy từ ${i.started_at}, tự cập nhật: ${i.auto_update ? "có" : "không"}`, `Zalo: ${zalo.state} ${zalo.message || ""}`, "", "--- Cập nhật ---", ...tail(path.join(config.dataDir, UPDATE_LOG), 15), "", "--- Nhật ký ---", ...tail(path.join(config.dataDir, RUN_LOG), 120)].join("\n"));
}
module.exports = { machineInfo, supportLog, mask, FLAG, RUN_LOG, UPDATE_LOG };
