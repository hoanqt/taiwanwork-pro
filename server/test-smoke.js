const http = require("http");
const { createApp } = require("./app");
const { initDb } = require("./db");

async function request(baseUrl, path, options = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) }
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

async function run() {
  await initDb();
  const app = createApp();
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Health check
    const h = await request(baseUrl, "/api/health");
    if (!h.json.ok) throw new Error("Health failed");
    console.log("✓ [1] Health OK");

    // 2. Public orders & MS 0053 check
    const orders = await request(baseUrl, "/api/orders");
    if (!orders.json.orders.some(o => o.id === "MS 0053")) throw new Error("Seed order MS 0053 missing");
    console.log(`✓ [2] Public Orders OK (${orders.json.count} orders, includes MS 0053)`);

    // 3. Login as Admin
    const login = await request(baseUrl, "/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: "admin@taiwanwork.vn", password: "Admin@123" })
    });
    if (login.status !== 200 || !login.json.token) throw new Error("Admin login failed");
    const token = login.json.token;
    console.log(`✓ [3] Admin Login OK (${login.json.user.name})`);

    // 4. Create & Delete test order
    const created = await request(baseUrl, "/api/orders", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        title: "Test Công xưởng Đài Trung",
        region: "Đài Trung",
        county: "TP. Đài Trung",
        industry: "Công xưởng",
        base_salary_ntd: 28590
      })
    });
    if (created.status !== 201) throw new Error("Create order failed");
    const del = await request(baseUrl, `/api/orders/${encodeURIComponent(created.json.order.id)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` }
    });
    if (del.status !== 200) throw new Error("Delete order failed");
    console.log("✓ [4] Orders CRUD OK (Create & Delete verified)");

    // 5. Module 4 AI Chat natural-language filter test
    const chat = await request(baseUrl, "/api/chat", {
      method: "POST",
      body: JSON.stringify({
        message: "Nam 28 tuổi, cao 1m65, không có kinh nghiệm muốn tìm đơn Đài Trung lương trên 28.000 đài tệ"
      })
    });
    if (chat.status !== 200 || !Array.isArray(chat.json.orders) || chat.json.orders.length === 0) {
      throw new Error("AI chat filter returned 0 orders: " + JSON.stringify(chat.json));
    }
    console.log(`✓ [5] AI Chat Tool-Use Filter OK (${chat.json.orders.length} Đài Trung orders matched, filters=${JSON.stringify(chat.json.appliedFilters)})`);
  } finally {
    server.close();
  }
}

run().catch(err => {
  console.error("SMOKE TEST FAILED:", err);
  process.exit(1);
});
