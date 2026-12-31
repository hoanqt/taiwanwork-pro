/**
 * Để Google tìm thấy từng đơn, chỉ có ở web hai tab: bản đồ trang (/hai-ben/sitemap.xml) và trang danh sách toàn chữ (/hai-ben/danh-sach, /hai-ben/chau-au/danh-sach).
 * Chỉ nhận đơn đã qua guestView, publicView, đang tuyển. Không có mã đơn, số điện thoại, nguồn đơn.
 */
const { summaryLine } = require("./order-page");

const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const day = t => (/^\d{4}-\d\d-\d\d/.test(String(t || "")) ? new Date(Date.parse(t) + 7 * 3600e3).toISOString().slice(0, 10) : "");
const openOnes = list => list.filter(o => o.status !== "closed");

/** sides: [{ path: "/hai-ben", list }]. Mỗi bên có trang chính, trang danh sách và từng đơn. */
function sitemap(origin, sides) {
  const row = (url, at) => `<url><loc>${esc(origin + url)}</loc>${at ? `<lastmod>${at}</lastmod>` : ""}</url>`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sides.flatMap(({ path, list }) => {
    const l = openOnes(list), last = l.map(o => day(o.published_at)).sort().pop() || ""; return [row(path, last), row(`${path}/danh-sach`, last), ...l.map(o => row(`${path}/don/${o.id}`, day(o.published_at)))];
  }).join("\n")}\n</urlset>\n`;
}

/** Trang danh sách: không cần JavaScript, nhẹ, máy yếu hay Google đều đọc được. groups: cách chia nhóm của từng bên. */
function listPage({ origin, path, list, title, intro, other, group, line = summaryLine, company = {}, css }) {
  const l = openOnes(list), by = new Map(); for (const o of l) { const k = group(o) || "Nơi khác, hỏi cán bộ"; by.set(k, [...(by.get(k) || []), o]); }
  const url = `${origin}${path}/danh-sach`, name = company.short || company.name;
  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${esc(title)}${name ? ` | ${esc(name)}` : ""}</title>
  <meta name="description" content="${esc(`${l.length} đơn đang tuyển. ${intro}`)}" />
  <link rel="canonical" href="${esc(url)}" />
  <link rel="stylesheet" href="${esc(css)}" />
</head>
<body class="ds-trang">
  <header><a href="${esc(path)}">← Về trang tìm việc</a><h1>${esc(title)}</h1><p>${l.length.toLocaleString("vi-VN")} đơn đang tuyển. ${esc(intro)}</p></header>
  <main>
${[...by].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], "vi")).map(([k, rows]) => `    <section><h2>${esc(k)}</h2><ul>${rows.map(o => `<li><a href="${esc(`${path}/don/${o.id}`)}">${esc(o.title)}</a><p>${esc(line(o))}</p></li>`).join("")}</ul></section>`).join("\n") || "    <p>Hiện chưa có đơn nào.</p>"}
  </main>
  <footer>${other ? `<p><a href="${esc(other[0])}">${esc(other[1])}</a></p>` : ""}${company.name ? `<p>${esc([company.name, company.license_no && `giấy phép số ${company.license_no}`, company.address].filter(Boolean).join(", "))}</p>` : ""}</footer>
</body>
</html>
`;
}

module.exports = { sitemap, listPage };
