/**
 * Ảnh, tệp gửi trong nhóm Zalo, cách gom dùng chung cho hai bên. Người đăng hay gửi tin chữ kèm mấy ảnh nhà máy, chỗ ở, phiếu đơn:
 * ảnh liền nhau là một bộ, ảnh gửi sát một tin tuyển dụng của cùng người đó là ảnh của đơn ấy.
 */
const ALBUM_MS = 90e3, NEAR_MS = 5 * 60e3;
/** Ảnh vừa gửi mà chưa thấy tin chữ đi kèm thì chờ chừng này rồi mới đọc. */
const HOLD_MS = 2 * 60e3, MAX_SCAN_FILES = 80, MAX_TRIES = 3;

/** Mấy ảnh liền nhau của cùng một người trong 90 giây là một thông báo nhiều trang. Tin chữ xen giữa thì ngắt ra. */
function albums(rows) {
  const out = []; for (const m of rows) { const last = out[out.length - 1], p = last && last[last.length - 1]; if (p && p.kind === "image" && m.kind === "image" && p.file_url && m.file_url && p.sender_uid === m.sender_uid && !m.text && m.ts - p.ts <= ALBUM_MS && last.length < 10) last.push(m); else out.push([m]); } return out;
}

/** Tin chữ của cùng người gửi, sát trước hoặc sau bộ ảnh này. Gần nhất đứng đầu; ảnh thường gửi sau chữ nên tin phía sau phải gần hơn hẳn mới được chọn. */
function nearMessages(db, table, unit) {
  const a = unit[0], b = unit[unit.length - 1], own = new Set(unit.map(m => m.msg_id)), gap = m => (m.ts <= a.ts ? a.ts - m.ts : (m.ts - b.ts) * 2); if (!a.sender_uid) return [];
  return db.all(`SELECT * FROM ${table} WHERE group_id=? AND sender_uid=? AND ts BETWEEN ? AND ?`, a.group_id, a.sender_uid, a.ts - NEAR_MS, b.ts + NEAR_MS).filter(m => !own.has(m.msg_id) && m.text.trim()).sort((x, y) => gap(x) - gap(y));
}

module.exports = { albums, nearMessages, HOLD_MS, MAX_SCAN_FILES, MAX_TRIES };
