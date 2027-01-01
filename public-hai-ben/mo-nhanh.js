/**
 * Mở trang quản trị nhanh hơn: người đã đăng nhập thì hỏi máy chủ ngay từ lúc trang vừa mở, không chờ tải xong các tệp và không hỏi lần lượt từng câu.
 * Máy này nhớ địa chỉ các câu hỏi của lần mở trước (chỉ địa chỉ, không nhớ nội dung), lần sau hỏi cùng một lượt. admin.js cần câu nào thì lấy câu đó; không có sẵn thì tự hỏi như thường.
 * Mỗi câu trả lời dùng đúng một lần và chỉ trong lúc mở trang, nên số liệu luôn là số vừa hỏi. Quyền vẫn do máy chủ kiểm tra từng câu.
 */
(() => {
  const API = "/hai-ben/api", NOTE = "hb_mo_nhanh", FRESH = 15e3, MOST = 12, PAGES = 8, ready = new Map();
  const hash = location.hash.slice(1), page = /^[a-z-]{0,16}$/.test(hash) ? hash : null; // link đặt mật khẩu có mã bí mật sau dấu #: không hỏi trước, không ghi gì
  const read = k => { try { return localStorage.getItem(k) || ""; } catch { return ""; } };
  let notes = {}; try { notes = JSON.parse(read(NOTE)) || {}; } catch { /* chưa có hoặc hỏng thì ghi lại */ }
  let seen = [], watching = page !== null, quiet = null;
  /** Chỉ nhớ câu hỏi chung của trang. Có chữ người dùng gõ để tìm thì không ghi vào máy. */
  const plain = u => u.length < 160 && u.startsWith("/admin/") && !/[?&](q|name|tu)=/.test(u) && !/\d{6}/.test(u);
  const ask = (url, token) => { const p = fetch(API + url, { headers: { Authorization: `Bearer ${token}` } }); p.catch(() => { /* mất mạng thì admin.js hỏi lại và tự báo */ }); ready.set(url, { token, at: Date.now(), p }); };
  const fire = (token, more = []) => { if (token) for (const u of [...more, "/admin/meta", ...(Array.isArray(notes[page]) ? notes[page].filter(x => typeof x === "string" && plain(x)).slice(0, MOST) : [])]) if (!ready.has(u)) ask(u, token); };
  /** Trang mở xong hoặc người dùng đã bấm gì đó thì thôi ghi. Lần sau mở đúng trang này sẽ hỏi trước các câu vừa ghi. */
  const close = () => {
    if (!watching) return; watching = false; if (!seen.length) return; delete notes[page]; notes = Object.fromEntries([...Object.entries(notes).slice(1 - PAGES), [page, seen.slice(0, MOST)]]);
    try { localStorage.setItem(NOTE, JSON.stringify(notes)); } catch { /* máy chặn lưu thì mở như cũ */ }
  };
  for (const e of ["pointerdown", "keydown", "hashchange", "pagehide"]) addEventListener(e, close, { capture: true });
  window.TWAhead = {
    /** Câu trả lời đã hỏi sẵn, hoặc null. */
    take(url, token) { const x = ready.get(url); ready.delete(url); return x && x.token === token && Date.now() - x.at < FRESH ? x.p : null; },
    saw(url) { if (watching && plain(url) && url !== "/admin/meta" && !seen.includes(url)) { seen.push(url); clearTimeout(quiet); quiet = setTimeout(close, 1500); } },
    /** Vừa đăng nhập xong: hỏi luôn các câu của trang đầu tiên. */
    entered(token) { if (page === null) return; seen = []; watching = true; fire(token); },
    /** Đăng xuất: người đăng nhập sau có thể có quyền khác, nên bỏ hết. */
    forget() { watching = false; ready.clear(); notes = {}; try { localStorage.removeItem(NOTE); } catch { /* máy chặn lưu */ } }
  };
  if (page !== null) fire(read("hb_phien"), ["/auth/me"]);
})();
