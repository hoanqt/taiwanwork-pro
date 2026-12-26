const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const nf = n => Number(n).toLocaleString("vi-VN");

/** Dòng tóm tắt hiện dưới tên đơn khi gửi đường dẫn qua Zalo, Facebook. Chỉ ghi điều có trong đơn. */
function summaryLine(o) {
  const age = o.age_min && o.age_max ? `${o.age_min} đến ${o.age_max} tuổi` : o.age_min ? `từ ${o.age_min} tuổi` : o.age_max ? `đến ${o.age_max} tuổi` : "";
  return [
    o.status === "closed" ? (o.closed_as || "Hết hạn") : "", o.base_salary_ntd ? `Lương cơ bản ${nf(o.base_salary_ntd)} Đài tệ${o.salary_assumed ? " (tạm ghi, hỏi cán bộ)" : ""}` : "",
    o.total_slots ? `tuyển ${o.total_slots} ${o.gender ? o.gender.toLowerCase() : "người"}` : o.gender ? `tuyển ${o.gender.toLowerCase()}` : "", age, [o.county, o.region].filter(Boolean)[0] ? `làm tại ${[o.county, o.region].filter(Boolean)[0]}, Đài Loan` : "làm tại Đài Loan"
  ].filter(Boolean).join(", ").replace(/^\p{L}/u, c => c.toUpperCase()) + ".";
}

/** Trang khách có sẵn tên đơn trong phần đầu, để Zalo, Facebook hiện đúng đơn khi gửi đường dẫn. o phải là bản dành cho khách. */
function orderPage(html, o, { origin, company = {}, path = "/don/", line = summaryLine(o) }) {
  const title = `${o.title}${company.short || company.name ? ` | ${company.short || company.name}` : ""}`, url = `${origin}${path}${o.id}`;
  const tags = [["og:type", "website"], ["og:title", o.title], ["og:description", line], ["og:url", url], ["og:image", `${origin}/app-512.png`], ["og:locale", "vi_VN"]].map(([k, v]) => `<meta property="${k}" content="${esc(v)}" />`).join("\n  ");
  return html.replace(/<title>[^<]*<\/title>/, () => `<title>${esc(title)}</title>\n  ${tags}\n  <link rel="canonical" href="${esc(url)}" />`).replace(/<meta name="description" content="[^"]*" \/>/, () => `<meta name="description" content="${esc(line)}" />`);
}

module.exports = { orderPage, summaryLine };
