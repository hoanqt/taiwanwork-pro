/** Khóa nguồn đơn theo cán bộ, web hai tab (server/source-lock.js). Dữ liệu ở ba-can-bo.js: nguồn của ai mang dấu của người đó, nên chỉ cần tìm dấu trong mọi câu trả lời của máy chủ. */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path"), zlib = require("zlib");
const { FakeZalo } = require("./zalo-gia");
const { docx, ocr } = require("./tep-mau");
const { createSystem } = require("../server/system");
const { createApp } = require("../server/app");
const { loadConfig } = require("../server/config");

const { PASS, KEYS, SIDES, mark, lock, ok, boot } = require("./ba-can-bo");

/** Chữ của mọi tệp con trong tệp Excel, đọc theo mục lục cuối tệp nén. Không gọi chương trình unzip vì Windows không có. */
function unzip(b) {
  const end = b.lastIndexOf("PK\x05\x06", undefined, "latin1"), out = []; let at = b.readUInt32LE(end + 16);
  for (let i = b.readUInt16LE(end + 10); i > 0; i--) {
    const how = b.readUInt16LE(at + 10), size = b.readUInt32LE(at + 20), name = b.readUInt16LE(at + 28), more = b.readUInt16LE(at + 30), note = b.readUInt16LE(at + 32), head = b.readUInt32LE(at + 42), from = head + 30 + b.readUInt16LE(head + 26) + b.readUInt16LE(head + 28), raw = b.subarray(from, from + size);
    out.push((how ? zlib.inflateRawSync(raw) : raw).toString()); at += 46 + name + more + note;
  }
  assert.ok(out.length > 3); return out.join("\n");
}
/** Gọi mọi đường dẫn đọc của trang quản trị thay mặt một người, trả về { đường dẫn: nội dung }. Tệp Excel thì đọc chữ bên trong. */
async function sweep(w, x, as) {
  const eu = x.side === "chau_au", out = {}, orders = [...Object.values(x.hand), ...Object.values(x.read), ...Object.values(x.zalo), ...(x.more || [])], files = Object.values(x.file), dup = ok(await w.call("GET", `${x.at}/duplicates?all=1`, { as: "sa" })).items.map(i => i.key);
  for (const r of w.routes) {
    const u = r.url.replace(/^\/api/, ""); if (u.startsWith("/admin/eu/") !== eu && r.side !== "both") continue; if (/backups|system|\/zalo\/qr/.test(u)) continue;
    const vals = !/:/.test(u) ? [""] : /duplicates\/:key/.test(u) ? dup : /\/files\/:id/.test(u) ? files : /scans\/:id/.test(u) ? x.scans : /orders\/:id/.test(u) ? orders : [];
    for (const v of vals) { const url = u.replace(/:id|:key/, v).replace(/:n|:file/g, "1"), full = url + (/orders$/.test(url) ? "?status=all&size=100" : /files$/.test(url) ? "?size=50" : /audit$/.test(url) ? `?market=${x.side}` : "");
      const y = await w.call("GET", full, { as }); let text = Buffer.isBuffer(y.data) ? y.data.toString("latin1") : JSON.stringify(y.data);
      if (/xlsx/.test(url) && y.status === 200) text = unzip(y.data);
      if (/\/content$/.test(url)) text = y.status === 200 ? `TEPGOC_${KEYS.find(k => x.file[k] === Number(v))}` : text;
      out[full] = { status: y.status, text }; }
  }
  return out;
}
const words = (got, k) => new Set(Object.values(got).flatMap(y => [...y.text.matchAll(new RegExp(mark(k).source, "gi"))].map(m => m[1].toUpperCase())));
const leaks = (got, k) => Object.entries(got).filter(([, y]) => mark(k).test(y.text)).map(([u, y]) => `${u}: ${mark(k).exec(y.text)[0]}`);

for (const side of Object.keys(SIDES)) {
  const NAME = side === "dai_loan" ? "Đài Loan" : "Châu Âu";
  test(`${NAME}: mỗi cán bộ chỉ thấy nguồn đơn của mình, ở mọi trang, mọi đường dẫn, tệp gốc và tệp xuất`, async t => {
    const w = await boot(t, [side]), x = w.x[side]; w.routes = createApp(w.sys).locals.routes.filter(r => r.method === "GET" && r.url.startsWith("/api/admin/"));
    // Khóa tắt: như trước nay, ai cũng thấy.
    const before = await sweep(w, x, x.as("A")); assert.ok(leaks(before, "B").length > 8, "khóa tắt thì A vẫn thấy nguồn của B");
    await lock(w, true);
    // 1, 2, 3, 4, 7, 8: A chỉ thấy của A, B chỉ thấy của B, C chỉ thấy của C.
    for (const k of KEYS) { const got = await sweep(w, x, x.as(k)); for (const other of KEYS.filter(y => y !== k)) assert.deepEqual(leaks(got, other), [], `${k} thấy nguồn của ${other}`);
      const own = words(got, k); for (const m of ["NHOMKIN", "NGUOIGUI", "TINGOC", "TEPGOC", "NGUONTAY", "DAUMOI", "PHINOIBO"]) assert.ok(own.has(m), `${k} vẫn thấy ${m} của mình`);
      const other = KEYS.find(y => y !== k); assert.equal(got[`${x.at}/files/${x.file[other]}/content`].status, 403); assert.equal(got[`${x.at}/files/${x.file[k]}/content`].status, 200); }
    // 11, 12: biên tập, người chỉ xem và cả quản lý chưa được cấp quyền thì không thấy nguồn của ai; Super Admin thấy hết.
    for (const as of [x.editor, x.viewer, x.boss]) { const got = await sweep(w, x, as); for (const k of KEYS) assert.deepEqual(leaks(got, k), [], `${as} thấy nguồn của ${k}`); }
    const all = await sweep(w, x, "sa"); for (const k of KEYS) assert.ok(leaks(all, k).length > 8, "Super Admin thấy hết");
    // Đơn của người khác vẫn thấy phần tuyển dụng, mã đơn và người phụ trách.
    const o = ok(await w.call("GET", `${x.at}/orders/${x.hand.B}`, { as: x.as("A") })).order; assert.ok(o.code && o.title && o.officer_name); assert.equal(o.source_hidden, "Thuộc cán bộ khác"); assert.equal(o.origin.source_name, "Thuộc cán bộ khác"); assert.equal(o.origin.poster, "");
    // Tìm theo tên nhóm, người gửi của người khác không ra đơn nào; tìm của mình thì ra.
    for (const q of ["nhomkin_b", "nguoigui_b", "nguontay_b", "daumoi_b"]) assert.equal(ok(await w.call("GET", `${x.at}/orders?status=all&q=${q}`, { as: x.as("A") })).orders.length, 0, q);
    assert.equal(ok(await w.call("GET", `${x.at}/orders?status=all&q=nhomkin_a`, { as: x.as("A") })).orders.length, 1); assert.equal(ok(await w.call("GET", `${x.at}/orders?status=all&source=g:${x.group.B}`, { as: x.as("A") })).orders.length, 0);
    // Trang khách và trang đơn mở bằng địa chỉ, kể cả khi đang đăng nhập, không có nguồn nào.
    ok(await w.call("POST", `${x.at}/orders/${x.hand.B}/publish`, { as: "sa" })); const eu = side === "chau_au";
    for (const url of [eu ? "/api/public/eu/orders" : "/api/public/orders", eu ? `/chau-au/don/${x.hand.B}` : `/don/${x.hand.B}`, "/admin.html"]) { const text = await (await fetch(w.root + url, { headers: { authorization: `Bearer ${w.tk[x.as("A")]}` } })).text(); for (const k of KEYS) assert.doesNotMatch(text, mark(k), url); }
  });

  test(`${NAME}: gọi thẳng máy chủ để sửa, đọc lại, gỡ tệp, nhận đơn của người khác đều bị từ chối và ghi nhật ký`, async t => {
    const w = await boot(t, [side]), x = w.x[side], A = x.as("A"), no = (r, why) => { assert.equal(r.status, 403, `${why}: ${JSON.stringify(r.data).slice(0, 200)}`); for (const k of ["B", "C"]) assert.doesNotMatch(JSON.stringify(r.data), mark(k)); };
    for (const on of [false, true]) {
      await lock(w, on); const say = s => `${s}, khóa ${on ? "bật" : "tắt"}`;
      // Khóa tắt hay bật thì cũng không tự nhận đơn, không sửa đơn chờ duyệt, không gỡ tệp của người khác.
      for (const id of [x.hand.B, x.zalo.B, x.read.B]) { no(await w.call("PATCH", `${x.at}/orders/${id}`, { as: A, body: { officer_id: w.u[A].id } }), say("tự nhận đơn")); no(await w.call("PATCH", `${x.at}/orders/${id}`, { as: A, body: { title: "Sửa chơi" } }), say("sửa đơn")); }
      no(await w.call("DELETE", `${x.at}/orders/${x.read.B}/files/${x.file.B}`, { as: A }), say("gỡ tệp gốc"));
      const many = ok(await w.call("POST", `${x.at}/orders/bulk-edit`, { as: A, body: { ids: [x.hand.B, x.zalo.B], patch: { officer_id: w.u[A].id } } })); assert.equal(many.ok, 0, say("nhận nhiều đơn một lúc"));
      no(await w.call("PATCH", `${x.at}/orders/${x.zalo.B}`, { as: x.editor, body: { officer_id: w.u[x.editor].id } }), say("biên tập tự nhận đơn"));
    }
    assert.equal(ok(await w.call("GET", `${x.at}/orders/${x.hand.B}`, { as: "sa" })).order.officer_id, w.u[x.as("B")].id); assert.equal((await w.call("GET", `${x.at}/files/${x.file.B}/content`, { as: x.as("B") })).status, 200, "tệp gốc của B còn nguyên");
    // Khóa đang bật.
    no(await w.call("POST", `${x.at}/orders/${x.read.B}/reread`, { as: A }), "đọc lại tệp của người khác"); no(await w.call("GET", `${x.at}/orders/${x.read.B}/files`, { as: A }), "danh sách tệp"); no(await w.call("PATCH", `${x.at}/orders/${x.hand.B}`, { as: x.editor, body: { source_name: "Đổi nguồn" } }), "biên tập ghi đè nguồn");
    no(await w.call("PATCH", `${x.at}/groups/${x.group.B}`, { as: x.boss, body: { officer_id: null } }), "quản lý chưa được cấp quyền sửa nhóm của người khác"); no(await w.call("GET", `${x.at}/groups/available`, { as: x.boss }), "xem danh sách nhóm của nick");
    const pre = await w.call("POST", `${x.at}/orders/preview`, { as: A, body: { id: x.hand.B } }); assert.doesNotMatch(JSON.stringify(pre.data), mark("B"));
    // Tải lên đúng tệp người khác đã nạp: chỉ báo có khả năng trùng.
    const same = await w.call("POST", `${x.at}/files?name=khac.docx`, { as: A, raw: docx(SIDES[side].doc("B", 1)) }); assert.doesNotMatch(JSON.stringify(same.data), mark("B")); assert.equal(ok(same).file, null); assert.match(same.data.message, /trùng/);
    for (const q of ["có gì cần xử lý", "kết quả quét gần nhất", "đơn chờ duyệt"]) { const r = await w.call("POST", "/agent", { as: A, body: { market: side, message: q } }); for (const k of ["B", "C"]) assert.doesNotMatch(JSON.stringify(r.data), mark(k), q); }
    // Của mình thì làm được như thường.
    ok(await w.call("PATCH", `${x.at}/orders/${x.hand.A}`, { as: A, body: { title: "Đơn của tôi" } })); ok(await w.call("PATCH", `${x.at}/orders/${x.hand.A}`, { as: A, body: { source_name: "NGUONTAY_A hai" } })); ok(await w.call("DELETE", `${x.at}/orders/${x.read.A}/files/${x.file.A}`, { as: A }));
    // Nhật ký: ai bị từ chối, ai xem nguồn, ai mở và tải tệp của người khác.
    ok(await w.call("GET", `${x.at}/orders/${x.hand.B}`, { as: "sa" })); await w.call("GET", `${x.at}/files/${x.file.B}/view`, { as: "sa" }); await w.call("GET", `${x.at}/files/${x.file.B}/content`, { as: "sa" });
    const log = ok(await w.call("GET", `/admin/audit?market=${side}`, { as: "sa" })).rows, did = (who, what) => log.some(r => r.user_name === who && r.action === what); const nameA = `Người Thử A${x.n}`;
    assert.ok(did(nameA, "Bị từ chối xem nguồn đơn")); assert.ok(did(nameA, "Bị từ chối sửa đơn của người khác")); for (const what of ["Xem nguồn đơn", "Mở tệp gốc", "Tải tệp gốc"]) assert.ok(did("Giám Đốc Thử", what), what);
    assert.ok(log.filter(r => r.user_name === nameA && r.action === "Bị từ chối xem nguồn đơn").length < 6, "bấm lại nhiều lần không làm đầy nhật ký");
  });

  test(`${NAME}: đơn trùng với người khác vẫn bị phát hiện, không nói nguồn; người phụ trách đơn mới tự quyết đơn của mình; cấp quyền thì xem được, thu quyền thì mất ngay`, async t => {
    const w = await boot(t, [side]), x = w.x[side], A = x.as("A"); await lock(w, true);
    // 9: C đăng lại đúng nội dung đơn của A, đổi vài chữ. Máy vẫn so với mọi đơn.
    x.say("C", SIDES[side].text("A", 0).replace("TINGOC_A", "TINGOC_C").replace("20-40", "20-45").replace("900 EUR", "905 EUR"), 0.1); x.scans.push(await x.scan("sa"));
    // Đăng lại y nguyên đơn của A: C được hỏi muốn liên hệ A hay đăng đơn của mình; lịch sử quét của C không nói đơn cũ ở nhóm nào.
    x.say("C", SIDES[side].text("A", 0).replace("TINGOC_A", "TINGOC_C hai"), 0.05); x.scans.push(await x.scan("sa")); const at = `/admin/${side === "chau_au" ? "eu/" : ""}scans`;
    for (const id of x.scans.slice(-2)) for (const url of [`${at}/${id}`, ...(side === "chau_au" ? [] : [`${at}/${id}/items`])]) { const r = JSON.stringify(ok(await w.call("GET", url, { as: x.as("C") }))); assert.doesNotMatch(r, mark("A"), url); assert.match(r, mark("C"), url); }
    const all = ok(await w.call("GET", `${x.at}/duplicates?all=1`, { as: "sa" })).items; assert.equal(all.length, 2, "máy vẫn thấy cặp trùng A và C"); assert.ok(all.every(p => !p.locked && p.can)); const key = all[0].key;
    // 10: C, A chỉ được báo có khả năng trùng, không có nguồn của nhau. Chỉ C, người phụ trách đơn mới, quyết định được; A thì không.
    for (const [me, other] of [["C", "A"], ["A", "C"]]) { const mine = ok(await w.call("GET", `${x.at}/duplicates?all=1`, { as: x.as(me) })).items; assert.equal(mine.length, 2); assert.ok(mine.every(p => p.locked && p.can === (me === "C"))); const one = ok(await w.call("GET", `${x.at}/duplicates/${key}`, { as: x.as(me) })); assert.equal(one.locked, true); assert.doesNotMatch(JSON.stringify([mine, one]), mark(other)); assert.match(JSON.stringify(one), mark(me)); }
    assert.equal(ok(await w.call("GET", `${x.at}/duplicates?all=1`, { as: x.as("B") })).items.length, 0, "B không liên quan thì không thấy cặp này");
    for (const as of [x.boss, x.as("A"), x.as("B")]) assert.ok([403, 404].includes((await w.call("POST", `${x.at}/duplicates/${key}`, { as, body: { action: "keep" } })).status), "chưa được cấp quyền và không phụ trách đơn mới thì không quyết định");
    // 11: cấp quyền Xem nguồn cho quản lý thì thấy và quyết định được, phiên đang mở có hiệu lực ngay.
    const boss = w.u[x.boss].id, read = async () => JSON.stringify([(await w.call("GET", `${x.at}/orders/${x.zalo.A}`, { as: x.boss })).data, (await w.call("GET", `${x.at}/groups`, { as: x.boss })).data]), file = () => w.call("GET", `${x.at}/files/${x.file.A}/content`, { as: x.boss });
    assert.doesNotMatch(await read(), mark("A")); assert.equal((await file()).status, 403); assert.equal(ok(await w.call("PATCH", `/admin/users/${boss}`, { as: "sa", body: { see_sources: true } })).user.see_sources, true); assert.match(await read(), mark("A")); assert.equal((await file()).status, 200);
    // 13: thu quyền thì mất ngay, kể cả địa chỉ tệp đã chép từ trước.
    ok(await w.call("PATCH", `/admin/users/${boss}`, { as: "sa", body: { see_sources: false } })); assert.doesNotMatch(await read(), mark("A")); assert.equal((await file()).status, 403);
    ok(await w.call("PATCH", `/admin/users/${boss}`, { as: "sa", body: { see_sources: true } })); ok(await w.call("PATCH", `/admin/users/${boss}`, { as: "sa", body: { role: "editor" } })); assert.equal((await file()).status, 403, "đổi vai trò thì quyền riêng bị thu lại");
    ok(await w.call("PATCH", `/admin/users/${w.u[A].id}`, { as: "sa", body: { status: "locked" } })); assert.equal((await w.call("GET", `${x.at}/files/${x.file.A}/content`, { as: A })).status, 401, "tài khoản bị khóa thì địa chỉ tệp cũ không mở được");
    // Không ai tự cấp quyền cho mình được.
    ok(await w.call("PATCH", "/auth/me", { as: x.as("C"), body: { see_sources: true, see_personal: true, bio: "x" } })); assert.doesNotMatch(JSON.stringify((await w.call("GET", `${x.at}/orders/${x.hand.B}`, { as: x.as("C") })).data), mark("B")); assert.equal((await w.call("PATCH", `/admin/users/${boss}`, { as: x.as("C"), body: { see_sources: true } })).status, 403);
    assert.ok(ok(await w.call("GET", "/admin/audit", { as: "sa" })).rows.some(r => /Đổi quyền/.test(r.action)), "cấp, thu quyền có ghi nhật ký");
  });
}

test("Đơn chưa có chủ: chỉ người xem được mọi nguồn mới thấy; Super Admin giao nhóm, giao đơn một lượt", async t => {
  const w = await boot(t), D = w.x.dai_loan, E = w.x.chau_au; await lock(w, true);
  ok(await w.call("PATCH", `/admin/groups/${D.group.B}`, { as: "sa", body: { officer_id: null } })); ok(await w.call("PATCH", `/admin/orders/${D.zalo.B}`, { as: "sa", body: { officer_id: null } })); ok(await w.call("PATCH", `/admin/eu/groups/${E.group.C}`, { as: "sa", body: { officer_id: null } })); ok(await w.call("PATCH", `/admin/eu/orders/${E.zalo.C}`, { as: "sa", body: { officer_id: null } }));
  for (const as of [D.as("A"), D.as("B"), "ql"]) { const o = ok(await w.call("GET", `/admin/orders/${D.zalo.B}`, { as })).order; assert.equal(o.source_hidden, "Chưa giao cho ai"); assert.doesNotMatch(JSON.stringify(o), mark("B")); }
  // Đơn gõ tay, đọc từ tệp mà chưa giao ai thì thuộc người đã nhập, không tính là chưa có chủ.
  ok(await w.call("PATCH", `/admin/orders/${D.hand.B}`, { as: "sa", body: { officer_id: null } })); assert.match(JSON.stringify(ok(await w.call("GET", `/admin/orders/${D.hand.B}`, { as: D.as("B") }))), mark("B")); assert.equal(ok(await w.call("GET", `/admin/orders/${D.hand.B}`, { as: D.as("A") })).order.source_hidden, "Thuộc cán bộ khác");
  for (const as of ["ql", D.as("A")]) assert.equal((await w.call("GET", "/admin/orphans", { as })).status, 403);
  const r = ok(await w.call("GET", "/admin/orphans", { as: "sa" })), [dl, eu] = r.sides; assert.equal(r.on, true); assert.deepEqual(r.open, ["Giám Đốc Thử"]); assert.ok(r.limited > 10); assert.equal(dl.total, 1); assert.deepEqual(dl.groups.map(g => [g.name, g.orders]), [["NHOMKIN_B", 1]]); assert.deepEqual(dl.orders, []); assert.equal(eu.total, 1);
  // Giao nhóm thì đơn cũ của nhóm thành của người đó, trên trang khách không đổi.
  const give = body => w.call("POST", "/admin/orphans", { as: "sa", body }); assert.equal((await give({ side: "dai_loan", groups: [D.group.B], officer_id: w.u[E.as("A")].id })).status, 400, "người bên kia không nhận được"); assert.equal((await give({ side: "dai_loan", officer_id: w.u[D.as("C")].id })).status, 400);
  const g = ok(await give({ side: "dai_loan", groups: [D.group.B], officer_id: w.u[D.as("C")].id })); assert.equal(g.done, 1); assert.equal(g.side.total, 0); assert.match(JSON.stringify(ok(await w.call("GET", `/admin/orders/${D.zalo.B}`, { as: D.as("C") }))), mark("B")); assert.equal(ok(await w.call("GET", `/admin/orders/${D.zalo.B}`, { as: "sa" })).order.officer_id, null);
  const e = ok(await give({ side: "chau_au", orders: [E.zalo.C, 99999], officer_id: w.u[E.as("A")].id })); assert.equal(e.done, 1); assert.equal(e.failed, 1); assert.equal(ok(await w.call("GET", `/admin/eu/orders/${E.zalo.C}`, { as: E.as("A") })).order.officer_id, w.u[E.as("A")].id);
});

test("Tên, số điện thoại khách của cán bộ khác: quản lý cần quyền Xem dữ liệu cá nhân", async t => {
  const w = await boot(t, ["dai_loan"]), x = w.x.dai_loan, A = x.as("A"); ok(await w.call("PATCH", "/admin/settings", { as: "sa", body: { lead_form_enabled: true } })); ok(await w.call("POST", `/admin/orders/${x.hand.A}/publish`, { as: "sa" }));
  const c = ok(await w.call("GET", "/public/meta")).lead_form.consent; const s = await w.call("POST", "/public/leads", { body: { name: "Khách Kín", phone: "0900000777", consent: true, consent_version: c.version, order_id: x.hand.A } }); assert.ok(s.status < 300, JSON.stringify(s.data));
  const list = async (as, q = "") => ok(await w.call("GET", `/admin/leads?status=all&q=${q}`, { as })).leads, id = (await list("sa"))[0].id; assert.equal((await list("ql"))[0].name, "Khách Kín", "khóa tắt thì quản lý thấy như trước");
  await lock(w, true); const row = (await list("ql"))[0]; assert.equal(row.locked, true); assert.doesNotMatch(JSON.stringify(row), /Khách Kín|777/); assert.equal((await list("ql", "777")).length, 0); assert.equal((await w.call("GET", `/admin/leads/${id}`, { as: "ql" })).status, 403);
  assert.equal((await list(A))[0].name, "Khách Kín", "người chăm sóc vẫn thấy khách của mình"); assert.equal((await list("sa"))[0].name, "Khách Kín");
  ok(await w.call("PATCH", `/admin/users/${w.u.ql.id}`, { as: "sa", body: { see_personal: true } })); assert.equal((await list("ql"))[0].name, "Khách Kín"); ok(await w.call("GET", `/admin/leads/${id}`, { as: "ql" }));
});

test("Khung khóa nằm ngay dưới tựa đề của Tổng quan hai bên và Cài đặt, trước mọi phần khác", () => {
  const read = f => fs.readFileSync(path.join(__dirname, "../public-hai-ben", f), "utf8"), admin = read("admin.js"), au = read("quan-ly-au.js");
  const page = (src, title) => src.split("\n").find(l => l.includes("m.innerHTML") && l.includes(`<h1>${title}</h1>`));
  assert.match(page(admin, "Tổng quan"), /<\/div>\$\{lockTop\(khoa\)\}/); assert.match(page(au, "Tổng quan"), /<\/div>\$\{T\.lockTop\(khoa\)\}/); assert.match(page(admin, "Cài đặt"), /<h1>Cài đặt<\/h1><\/div>\$\{lockTop\(khoa\)\}/);
  assert.match(admin, /lockInfo = \(\) => \(meta\.lock && may\("lock\.manage"\)/, "chỉ người bật tắt được mới thấy khung"); assert.match(admin, /source_lock: !r\.on/);
});

test("Web chính không có khóa nguồn đơn: không công tắc, không quyền mới, cán bộ làm việc như trước", async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tw-khoa-")), sys = createSystem({ ...loadConfig({}), dataDir: dir }, { adapter: new FakeZalo(), model: null, ocr, env: {}, log: () => {} }), server = createApp(sys).listen(0, "127.0.0.1"); await new Promise(r => server.once("listening", r));
  t.after(async () => { server.close(); server.closeAllConnections(); await sys.stop(); fs.rmSync(dir, { recursive: true, force: true }); });
  const call = async (method, url, token, body) => { const r = await fetch(`http://127.0.0.1:${server.address().port}/api${url}`, { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: body && JSON.stringify(body) }); return { status: r.status, data: await r.json().catch(() => ({})) }; };
  const sa = (await call("POST", "/auth/setup", "", { code: sys.setup.code, name: "Giám Đốc Thử", phone: "0900000001", password: PASS })).data.token, tk = [], u = [];
  for (const n of [1, 2]) { u.push((await call("POST", "/admin/users", sa, { name: `Cán Bộ ${n}`, phone: `090000060${n}`, role: "recruiter", password: PASS, see_sources: true })).data.user); tk.push((await call("POST", "/auth/login", "", { phone: `090000060${n}`, password: PASS })).data.token); await call("POST", "/auth/password", tk[n - 1], { current: PASS, next: `${PASS}x` }); }
  assert.ok(!("see_sources" in u[0])); assert.equal((await call("GET", "/admin/orphans", sa)).status, 404); assert.ok(!("source_lock" in (await call("GET", "/admin/settings", sa)).data.settings)); assert.ok(!("lock" in (await call("GET", "/admin/meta", sa)).data));
  assert.ok(!("source_lock" in (await call("PATCH", "/admin/settings", sa, { source_lock: true })).data.settings)); assert.equal(sys.settings.get("source_lock"), false); assert.equal(sys.lock.active, false);
  const o = (await call("POST", "/admin/orders", tk[0], { ...SIDES.dai_loan.hand("A", 0), source_name: "NGUONTAY_A", officer_id: u[0].id })).data.order; const seen = (await call("GET", `/admin/orders/${o.id}`, tk[1])).data.order; assert.equal(seen.source_name, "NGUONTAY_A"); assert.ok(!("source_hidden" in seen) && !("not_mine" in seen));
  assert.equal((await call("PATCH", `/admin/orders/${o.id}`, tk[1], { officer_id: u[1].id })).status, 200, "web chính giữ nguyên cách làm cũ");
});
