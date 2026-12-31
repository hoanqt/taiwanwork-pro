/**
 * Dữ liệu dùng chung để thử khóa nguồn đơn: mỗi bên có ba cán bộ A, B, C, mỗi người một nhóm Zalo, một đơn gõ tay, một đơn đọc từ tệp.
 * Mọi thứ thuộc nguồn của người nào đều mang dấu riêng của người đó (NHOMKIN_A, TINGOC_B...). Tên, số tự đặt.
 */
const assert = require("node:assert/strict");
const { moWeb } = require("./mo-web");
const { msg } = require("./zalo-gia");
const { docx } = require("./tep-mau");

const PASS = "mat-ma-thu-8642", KEYS = ["A", "B", "C"];
const mark = k => new RegExp(`(NHOMKIN|NGUOIGUI|TINGOC|TEPGOC|NGUONTAY|DAUMOI|PHINOIBO|GHICHU)[_ ]${k}`, "i");
const TW = (name, job, place, k, more = "") => `Công ty: ${name}\nCông việc: ${job}\nĐịa điểm: ${place}\nSố lượng: 3 nam\nĐộ tuổi: 20-40\nLương cơ bản: 30.900\nLưu ý TINGOC_${k} gửi sớm${more}`;
const AU = (head, name, job, k, pay) => `ĐƠN HÀNG ${head}\nChủ sử dụng: ${name}\nCông việc: ${job}\nSố lượng: 04 người\nĐộ tuổi: 20 - 50 tuổi\nLương cơ bản: ${pay} EUR/tháng\nEm TINGOC_${k} nhận hồ sơ cả nhà nhé`;
const SIDES = {
  dai_loan: { at: "/admin", boss: "ql", n: 1, done: w => w.sys.scanner.promise,
    text: (k, i) => TW(["Xưởng Mai", "Xưởng Lan", "Xưởng Cúc"][i], ["đứng máy ép nhựa, đóng gói", "tiện CNC, lắp ráp linh kiện", "may công nghiệp, là ủi"][i], ["Đài Trung", "Đào Viên", "Cao Hùng"][i], k),
    doc: (k, i) => TW(["Trại Sen", "Xưởng Hồng", "Xưởng Huệ"][i], ["nuôi gà, thu trứng", "hàn khung sắt", "giặt là khách sạn"][i], ["Đài Nam", "Tân Trúc", "Đài Bắc"][i], k),
    hand: (k, i) => ({ title: `Đơn tay ${k}`, company_name: `Xưởng Tay ${i}`, industry: "Công xưởng", region: "Đài Nam", total_slots: 3 + i, base_salary_ntd: 31000 + i }) },
  chau_au: { at: "/admin/eu", boss: "auQL", n: 2, done: w => w.sys.euIntake.promise,
    text: (k, i) => AU(["HY LẠP", "BA LAN", "ROMANIA"][i], ["Trại Mai", "Xưởng Lan", "Đội Cúc"][i], ["hái cà chua trong nhà kính", "đóng gói thịt", "thợ xây"][i], k, 900 + i * 50),
    doc: (k, i) => AU(["SÍP", "HUNGARY", "CROATIA"][i], ["Bếp Sen", "Xưởng Hồng", "Hãng Huệ"][i], ["phụ bếp nhà hàng", "lắp ráp điện tử", "lái xe tải"][i], k, 1100 + i * 50),
    hand: (k, i) => ({ title: `Đơn tay Âu ${k}`, country: ["Đức", "Ý", "Litva"][i], industry: "Nông nghiệp", employer: `Nhà Kính ${i}`, total_slots: 5 + i, salary_min: 950 + i, internal_note: `GHICHU_${k}` }) }
};
const lock = (w, on) => w.call("PATCH", "/admin/settings", { as: "sa", body: { source_lock: on } }).then(r => assert.equal(r.status, 200));
const ok = r => { assert.ok(r.status < 300, `${r.status} ${JSON.stringify(r.data).slice(0, 300)}`); return r.data; };

/** Dựng dữ liệu một bên: ai có đơn nào, tệp nào, nhóm nào. */
async function fill(w, side) {
  const S = SIDES[side], as = k => `${side}_${k}`, zid = k => `${S.n}${k}`, x = { ...S, side, hand: {}, file: {}, read: {}, group: {}, zalo: {}, as, editor: as("bt"), viewer: as("xem") };
  const add = async (key, name, phone, role) => { w.u[key] = ok(await w.call("POST", "/admin/users", { as: "sa", body: { name, phone, role, market: side, password: PASS } })).user; w.tk[key] = (await w.call("POST", "/auth/login", { body: { phone, password: PASS } })).data.token; await w.call("POST", "/auth/password", { as: key, body: { current: PASS, next: `${PASS}x` } }); };
  for (const [i, k] of KEYS.entries()) await add(as(k), `Người Thử ${k}${S.n}`, `09000005${S.n}${i}`, "recruiter");
  await add(x.editor, `Biên Tập ${S.n}`, `09000005${S.n}8`, "editor"); await add(x.viewer, `Người Xem ${S.n}`, `09000005${S.n}9`, "viewer");
  w.zalo.joined = [...w.zalo.joined, ...KEYS.map(k => ({ id: zid(k), name: `NHOMKIN_${k}`, member_count: 5 }))];
  await w.call("GET", `${S.at}/groups/available?refresh=1`, { as: "sa" });
  for (const k of KEYS) ok(await w.call("POST", `${S.at}/groups`, { as: S.boss, body: { ids: [zid(k)], officer_id: w.u[as(k)].id } }));
  x.scan = async (as = S.boss) => { const v = ok(await w.call("POST", `${S.at}/scans`, { as, body: {} })); await S.done(w); return v.id; }; x.say = (k, text, ago = 1) => w.zalo.messages.push(msg(zid(k), text, ago, { sender_name: `NGUOIGUI_${k}` }));
  for (const [i, k] of KEYS.entries()) x.say(k, S.text(k, i), 5 - i); x.scans = [await x.scan()];
  for (const g of (await w.call("GET", `${S.at}/groups`, { as: "sa" })).data.groups) x.group[g.name.slice(-1)] = g.id;
  for (const [i, k] of KEYS.entries()) {
    x.file[k] = ok(await w.call("POST", `${S.at}/files?${new URLSearchParams({ name: `TEPGOC_${k}.docx`, source_name: `NGUONTAY_${k}`, source_officer: `DAUMOI_${k}` })}`, { as: as(k), raw: docx(S.doc(k, i)) })).file.id;
    x.hand[k] = ok(await w.call("POST", `${S.at}/orders`, { as: as(k), body: { ...S.hand(k, i), source_name: `NGUONTAY_${k}`, source_officer: `DAUMOI_${k}`, fee_internal: `PHINOIBO_${k}`, officer_id: w.u[as(k)].id } })).order.id;
  }
  for (const f of await w.wait(Object.values(x.file).join(","), "sa", S.at)) { const k = KEYS.find(y => x.file[y] === f.id); assert.equal(f.items.length, 1, `tệp của ${k} ra một đơn: ${f.note}`); x.read[k] = f.items[0].order.id; }
  for (const o of (await w.call("GET", `${S.at}/orders?status=all`, { as: "sa" })).data.orders) { const k = KEYS.find(y => o.origin.source_name === `NHOMKIN_${y}`); if (k) x.zalo[k] = o.id; }
  assert.equal(Object.keys(x.zalo).length, 3, "ba tin trong nhóm ra ba đơn"); return x;
}
async function boot(t, sides = Object.keys(SIDES)) {
  const w = await moWeb(t); ok(await w.call("PATCH", "/admin/settings", { as: "sa", body: { eu_enabled: true, hotline_phone: "0900000009" } })); w.zalo.joined = []; await w.login(); w.x = {};
  for (const s of sides) w.x[s] = await fill(w, s); return w;
}

module.exports = { PASS, KEYS, SIDES, mark, lock, ok, boot };
