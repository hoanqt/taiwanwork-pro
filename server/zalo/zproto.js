/**
 * Bộ giải mã tin cũ do điện thoại gửi sang (libzproto của Zalo Web).
 *
 * Viết lại từ zca-js 2.4.0 (giấy phép MIT, RFS-ADRENO và cộng sự) vì tháng 12/2026 Zalo đổi bản mới:
 * thêm hàm __wbindgen_error_new, đổi số thứ tự các hàm cấp phát bộ nhớ, thêm tham số cho hàm giải mã.
 * Khác bản gốc: nhận hàm cấp phát theo số tham số thay vì theo số thứ tự, nên Zalo đánh số lại cũng không hỏng.
 * Tệp giải mã được tải từ chính chat.zalo.me, không kèm trong mã nguồn.
 */
const path = require("path");
const nodeCrypto = require("crypto");
const lib = f => require(path.join(path.dirname(require.resolve("zca-js")), f));

const WEB = "https://chat.zalo.me/";
const NEED = ["memory", "__wbindgen_add_to_stack_pointer", "zprotoEd25519GenerateKeyPair", "zprotoed25519keypair_publicKey", "zprotoed25519keypair_privateKey", "zprotoSync2DecryptMetadata", "zprotosyncmetadatadecrypted_plaintext", "zprotosyncmetadatadecrypted_sessionRecord", "zprotoSync2DecryptMessage", "zprotosyncmessagedecrypted_plaintext"];
const bad = detail => Object.assign(new Error(`libzproto is not compatible: ${detail}`), { code: "ZPROTO" });

/** Nạp tệp giải mã. Chỉ phụ thuộc vào WebAssembly nên thử được cả trong trình duyệt. */
function instantiate(bytes, crypto) {
  // Mã máy của Zalo coi ô 128 đến 131 luôn là undefined, null, true, false.
  const heap = [...Array(128).fill(undefined), undefined, null, true, false], free = [], BASE = heap.length;
  const get = i => heap[i], add = v => { const i = free.length ? free.pop() : heap.length; heap[i] = v; return i; };
  const take = i => { const v = heap[i]; if (i >= BASE) { heap[i] = undefined; free.push(i); } return v; };
  const dec = new TextDecoder("utf-8", { ignoreBOM: true, fatal: true }), enc = new TextEncoder();
  let wasm, alloc, dead = false;
  const mem = () => new Uint8Array(wasm.memory.buffer), view = () => new DataView(wasm.memory.buffer);
  const str = (p, n) => dec.decode(mem().subarray(p >>> 0, (p >>> 0) + n));
  const pass = data => { const p = alloc.malloc(data.length, 1) >>> 0; mem().set(data, p); return [p, data.length]; };
  const ret2 = (at, text) => { const [p, n] = pass(enc.encode(text)); view().setInt32(at + 4, n, true); view().setInt32(at, p, true); };
  const guard = fn => { try { return fn(); } catch (e) { alloc.store(add(e)); return undefined; } };

  // Các hàm Zalo gọi ngược lại. Tên có thể kèm mã băm ở cuối, ví dụ __wbg_new_405e22f390576ce2.
  const exact = {
    __wbg_new_405e22f390576ce2: () => add({}), __wbg_new_78feb108b6472713: () => add([]), __wbg_new_8a6f238a6ece86ea: () => add(new Error()), __wbg_new_a12002a7f91c75be: a => add(new Uint8Array(get(a))),
    __wbg_set_3f1d0b984ed272ed: (a, b, c) => { get(a)[take(b)] = take(c); }, __wbg_set_65595bdd868b3009: (a, b, c) => { get(a).set(get(b), c >>> 0); }
  };
  const named = {
    __wbg_call: (a, b, c) => guard(() => add(Reflect.apply(get(a), get(b), c === undefined ? [] : [get(c)]))),
    __wbg_apply: (a, b, c) => guard(() => add(Reflect.apply(get(a), get(b), get(c)))),
    __wbg_buffer: a => add(get(a).buffer), __wbg_crypto: a => add(get(a).crypto), __wbg_msCrypto: a => add(get(a).msCrypto), __wbg_node: a => add(get(a).node), __wbg_process: a => add(get(a).process), __wbg_versions: a => add(get(a).versions),
    __wbg_error: (p, n) => { alloc.free(p, n, 1); },
    __wbg_getRandomValues: (a, b) => guard(() => { get(a).getRandomValues(get(b)); }), __wbg_randomFillSync: (a, b) => guard(() => { get(a).randomFillSync(take(b)); }),
    __wbg_newnoargs: (p, n) => { if (str(p, n) !== "return this") throw new Error("unexpected code"); return add(() => globalThis); },
    __wbg_newwithbyteoffsetandlength: (a, b, c) => add(new Uint8Array(get(a), b >>> 0, c >>> 0)), __wbg_newwithlength: a => add(new Uint8Array(a >>> 0)),
    __wbg_push: (a, b) => get(a).push(get(b)), __wbg_subarray: (a, b, c) => add(get(a).subarray(b >>> 0, c >>> 0)),
    __wbg_require: () => guard(() => add(() => crypto)), // chỉ gọi để lấy "crypto"
    __wbg_stack: (at, a) => ret2(at, String(get(a).stack)),
    __wbg_static_accessor_GLOBAL: () => (typeof global === "undefined" ? 0 : add(global)), __wbg_static_accessor_GLOBAL_THIS: () => add(globalThis), __wbg_static_accessor_SELF: () => 0, __wbg_static_accessor_WINDOW: () => 0,
    __wbindgen_is_function: a => typeof get(a) === "function", __wbindgen_is_object: a => typeof get(a) === "object" && get(a) !== null, __wbindgen_is_string: a => typeof get(a) === "string", __wbindgen_is_undefined: a => get(a) === undefined, __wbindgen_is_null: a => get(a) === null,
    __wbindgen_memory: () => add(wasm.memory), __wbindgen_number_new: a => add(a), __wbindgen_string_new: (p, n) => add(str(p, n)), __wbindgen_error_new: (p, n) => add(new Error(str(p, n))),
    __wbindgen_object_clone_ref: a => add(get(a)), __wbindgen_object_drop_ref: a => { take(a); }, __wbindgen_debug_string: (at, a) => ret2(at, String(get(a))),
    __wbindgen_throw: (p, n) => { throw new Error(str(p, n)); }, __wbindgen_rethrow: a => { throw take(a); }
  };

  const module = new WebAssembly.Module(bytes), imports = {};
  for (const e of WebAssembly.Module.imports(module)) {
    const fn = e.kind === "function" && (exact[e.name] || named[e.name] || named[e.name.replace(/_[0-9a-f]{16}$/, "")]);
    if (!fn) throw bad(`unknown import ${e.name}`);
    (imports[e.module] ||= {})[e.name] = fn;
  }
  wasm = new WebAssembly.Instance(module, imports).exports;
  for (const n of NEED) if (!(n in wasm)) throw bad(`missing export ${n}`);
  // Bốn hàm bộ nhớ đã bị Zalo rút tên thành số: 1 tham số là ghi lỗi, 2 là xin, 3 là trả, 4 là nới bộ nhớ.
  const small = Object.keys(wasm).filter(k => /^__wbindgen_export_\d+$/.test(k)).map(k => wasm[k]), one = n => { const f = small.filter(x => x.length === n); if (f.length !== 1) throw bad(`cannot tell the ${n}-argument allocator`); return f[0]; };
  alloc = { store: wasm.__wbindgen_exn_store || one(1), malloc: wasm.__wbindgen_malloc || one(2), free: wasm.__wbindgen_free || one(3) };

  /** Gọi hàm trả về kết quả hoặc lỗi. Hàm nào Zalo thêm tham số tùy chọn ở cuối thì điền "không có". */
  const call = (name, ...args) => {
    if (dead) throw bad("crashed earlier");
    const at = wasm.__wbindgen_add_to_stack_pointer(-16);
    try {
      const flat = [at, ...args.flatMap(pass)], fn = wasm[name]; if (fn.length < flat.length || (fn.length - flat.length) % 2) throw bad(`${name} takes ${fn.length} values`);
      try { fn(...flat, ...Array(fn.length - flat.length).fill(0)); } catch (e) { dead = true; throw bad(`${name} crashed: ${e.message}`); }
      const v = view(), value = v.getInt32(at, true), err = v.getInt32(at + 4, true);
      if (v.getInt32(at + 8, true)) { const e = take(err); throw new Error(`libzproto error: ${e instanceof Error ? e.message : typeof e === "object" ? JSON.stringify(e) : String(e)}`); }
      return value >>> 0;
    } finally { if (!dead) wasm.__wbindgen_add_to_stack_pointer(16); }
  };
  const read = (type, fields, p) => { try { return Object.fromEntries(fields.map(f => [f, take(wasm[`${type}_${f}`](p)).slice()])); } finally { wasm[`__wbg_${type}_free`](p, 0); } };
  return {
    call, read,
    generateKeyPair: () => read("zprotoed25519keypair", ["publicKey", "privateKey"], call("zprotoEd25519GenerateKeyPair")),
    decryptMetadata: (data, identity, ephemeralPrivateKey) => read("zprotosyncmetadatadecrypted", ["plaintext", "sessionRecord"], call("zprotoSync2DecryptMetadata", data, identity.publicKey, identity.privateKey, ephemeralPrivateKey)),
    decryptMessage: (data, sessionRecord) => read("zprotosyncmessagedecrypted", ["plaintext"], call("zprotoSync2DecryptMessage", data, sessionRecord))
  };
}

/** Thử nhanh không cần điện thoại: tạo khóa, rồi đưa dữ liệu rác vào. Đúng là báo lỗi êm, hỏng là sập. */
function selfTest(z) {
  const a = z.generateKeyPair(), b = z.generateKeyPair();
  if (a.publicKey.length < 32 || a.privateKey.length < 32 || Buffer.from(a.publicKey).equals(Buffer.from(b.publicKey))) throw bad("bad key pair");
  for (const f of [() => z.decryptMetadata(new Uint8Array(200).fill(7), a, b.privateKey), () => z.decryptMessage(new Uint8Array(200).fill(7), new Uint8Array(64).fill(9))]) {
    try { f(); } catch (e) { if (e.code === "ZPROTO") throw e; }
  }
}

const HEAD = { accept: "*/*", "sec-fetch-dest": "script", "sec-fetch-mode": "no-cors", "sec-fetch-site": "same-origin" };
async function download(ctx) {
  const { request } = lib("utils.cjs"), get = async (url, headers) => { const r = await request(ctx, url, { method: "GET", headers }); if (!r.ok) throw new Error(`Failed to load ${url}: ${r.status}`); return r; };
  const worker = (await (await get(WEB, { accept: "text/html" })).text()).match(/sync-v2-worker\.[0-9a-f]+\.js/); if (!worker) throw bad("cannot find the sync worker");
  const file = (await (await get(WEB + worker[0], HEAD)).text()).match(/libs\/libzproto_wasm_bg\.[0-9a-f]+\.wasm/); if (!file) throw bad("cannot find the module");
  return { name: file[0], bytes: new Uint8Array(await (await get(WEB + file[0], { accept: "*/*" })).arrayBuffer()) };
}

let kept = null;
/** Tải một lần rồi giữ tệp trong bộ nhớ; mỗi lần đồng bộ dùng một bản mới để lần trước có sập cũng không ảnh hưởng. */
async function loadZProto(ctx) {
  kept ||= await download(ctx);
  try { const z = instantiate(kept.bytes, nodeCrypto); selfTest(z); return Object.assign(z, { name: kept.name }); } catch (e) { kept = null; throw e; }
}

module.exports = { loadZProto, instantiate, selfTest };
