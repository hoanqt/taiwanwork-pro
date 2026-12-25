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

    // 3. Login as Default Admin by Phone (0968267813 / Dailoan@123)
    const login = await request(baseUrl, "/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ phone: "0968267813", password: "Dailoan@123" })
    });
    if (login.status !== 200 || !login.json.token) {
      throw new Error("Admin phone login failed: " + JSON.stringify(login));
    }
    const token = login.json.token;
    console.log(`✓ [3] Admin Phone Login OK (${login.json.user.name} • ${login.json.user.phone_raw})`);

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

    // 6. Mandatory Officer Zalo Login & Group Selection Flow (using phone login 0985412668)
    const offLogin = await request(baseUrl, "/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ phone: "0985412668", password: "Canbo@123" })
    });
    if (offLogin.status !== 200 || !offLogin.json.token) throw new Error("Officer phone login failed");
    const offToken = offLogin.json.token;

    // Reset Zalo state first so test is idempotent on existing SQLite file
    await request(baseUrl, "/api/zalo-auth/logout", {
      method: "POST",
      headers: { Authorization: `Bearer ${offToken}` }
    });

    // 6a. Officer must be blocked (HTTP 428) before Zalo login & group selection
    const blockedPost = await request(baseUrl, "/api/orders", {
      method: "POST",
      headers: { Authorization: `Bearer ${offToken}` },
      body: JSON.stringify({ title: "Should fail without Zalo", region: "Đài Bắc", county: "Đào Viên", industry: "CNC" })
    });
    if (blockedPost.status !== 428 || blockedPost.json.code !== "ZALO_SETUP_REQUIRED") {
      throw new Error("Expected 428 ZALO_SETUP_REQUIRED before Zalo login, got: " + JSON.stringify(blockedPost));
    }

    // 6b. Step 1: Zalo QR Start & Confirm
    const qrStart = await request(baseUrl, "/api/zalo-auth/qr/start", {
      method: "POST",
      headers: { Authorization: `Bearer ${offToken}` }
    });
    if (qrStart.status !== 200 || !qrStart.json.session_id) throw new Error("QR start failed");
    const qrConfirm = await request(baseUrl, "/api/zalo-auth/qr/confirm", {
      method: "POST",
      headers: { Authorization: `Bearer ${offToken}` },
      body: JSON.stringify({ session_id: qrStart.json.session_id, zalo_name: "Nguyễn Văn Hùng Zalo", zalo_phone: "0985412668" })
    });
    if (qrConfirm.status !== 200 || !qrConfirm.json.connection?.connected) throw new Error("QR confirm failed");

    // 6c. Still blocked if logged into Zalo but 0 groups selected
    const blockedNoGroup = await request(baseUrl, "/api/watch-sources/scan", {
      method: "POST",
      headers: { Authorization: `Bearer ${offToken}` },
      body: JSON.stringify({})
    });
    if (blockedNoGroup.status !== 428 || blockedNoGroup.json.code !== "ZALO_SETUP_REQUIRED") {
      throw new Error("Expected 428 ZALO_SETUP_REQUIRED with 0 selected groups, got: " + JSON.stringify(blockedNoGroup));
    }

    // 6d. Reject empty group selection
    const emptyGroups = await request(baseUrl, "/api/zalo-auth/select-groups", {
      method: "POST",
      headers: { Authorization: `Bearer ${offToken}` },
      body: JSON.stringify({ groups: [] })
    });
    if (emptyGroups.status !== 400) throw new Error("Expected 400 for empty Zalo group selection");

    // 6e. Fetch discovered groups & select 2 groups -> triggers automatic 3-day history scan
    const grpList = await request(baseUrl, "/api/zalo-auth/groups", {
      headers: { Authorization: `Bearer ${offToken}` }
    });
    if (grpList.status !== 200 || !Array.isArray(grpList.json.groups) || grpList.json.groups.length < 2) {
      throw new Error("Expected discovered Zalo groups list");
    }
    const selRes = await request(baseUrl, "/api/zalo-auth/select-groups", {
      method: "POST",
      headers: { Authorization: `Bearer ${offToken}` },
      body: JSON.stringify({
        groups: grpList.json.groups.slice(0, 2).map(g => ({ group_id: g.group_id, name: g.name, default_status: g.default_status }))
      })
    });
    if (selRes.status !== 200 || !selRes.json.zalo_setup?.ready || selRes.json.zalo_setup.selected_count !== 2) {
      throw new Error("Group selection failed: " + JSON.stringify(selRes));
    }
    if (!selRes.json.history_scan || selRes.json.history_scan.days !== 3 || selRes.json.history_scan.scannedMessages < 1) {
      throw new Error("Expected 3-day history scan on select-groups, got: " + JSON.stringify(selRes.json.history_scan));
    }
    // Clean up any orders published by the 3-day scan during smoke test so DB stays clean
    for (const po of (selRes.json.history_scan.publishedOrders || [])) {
      if (po.action === "created") {
        await request(baseUrl, `/api/orders/${encodeURIComponent(po.id)}`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` }
        });
      }
    }

    // 6f. Officer can now create & delete order
    const okPost = await request(baseUrl, "/api/orders", {
      method: "POST",
      headers: { Authorization: `Bearer ${offToken}` },
      body: JSON.stringify({ title: "Test Zalo Ready CNC", region: "Đài Bắc", county: "Đào Viên", industry: "CNC", base_salary_ntd: 29000 })
    });
    if (okPost.status !== 201) throw new Error("Officer order creation failed after Zalo setup: " + JSON.stringify(okPost));
    await request(baseUrl, `/api/orders/${encodeURIComponent(okPost.json.order.id)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${offToken}` }
    });

    // 6g. Also verify Zalo connection OTP login & clean up logout
    const otpReq = await request(baseUrl, "/api/zalo-auth/otp/request", {
      method: "POST",
      headers: { Authorization: `Bearer ${offToken}` },
      body: JSON.stringify({ zalo_phone: "0985412668", zalo_name: "Nguyễn Văn Hùng OTP" })
    });
    if (otpReq.status !== 200 || !otpReq.json.demo_otp) throw new Error("OTP request failed");
    const otpVer = await request(baseUrl, "/api/zalo-auth/otp/verify", {
      method: "POST",
      headers: { Authorization: `Bearer ${offToken}` },
      body: JSON.stringify({ zalo_phone: "0985412668", otp: otpReq.json.demo_otp })
    });
    if (otpVer.status !== 200 || !otpVer.json.connection?.connected) throw new Error("OTP verify failed");
    await request(baseUrl, "/api/zalo-auth/logout", {
      method: "POST",
      headers: { Authorization: `Bearer ${offToken}` }
    });
    console.log(`✓ [6] Officer Mandatory Zalo Login & Group Selection + 3-day History Scan OK (${selRes.json.history_scan.scannedMessages} msgs scanned, ${selRes.json.history_scan.olderSkipped} >3d skipped)`);

    // 7. Officer Registration Request -> Pending Gate -> Admin Approval -> Phone Password & Phone-Zalo OTP Login
    const rndPhone = "09" + String(Math.floor(10000000 + Math.random() * 89999999));
    const appSubmit = await request(baseUrl, "/api/officer-applications", {
      method: "POST",
      body: JSON.stringify({
        name: "Nguyễn Thị Kiểm Thử",
        phone: rndPhone,
        zalo_name: "Kiểm Thử XKLĐ",
        password: "TestPass@123",
        title: "Cán bộ tuyển dụng thử nghiệm",
        regions: ["Đài Bắc", "Đài Trung"],
        bio: "Test smoke application"
      })
    });
    if (appSubmit.status !== 201 || !appSubmit.json.application?.id) {
      throw new Error("Officer application submit failed: " + JSON.stringify(appSubmit));
    }
    const appId = appSubmit.json.application.id;

    // 7a. Pending applicant must be blocked with 403 APPLICATION_PENDING
    const pendingLogin = await request(baseUrl, "/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ phone: rndPhone, password: "TestPass@123" })
    });
    if (pendingLogin.status !== 403 || pendingLogin.json.code !== "APPLICATION_PENDING") {
      throw new Error("Expected 403 APPLICATION_PENDING, got: " + JSON.stringify(pendingLogin));
    }

    // 7b. Public status check returns pending
    const chkPending = await request(baseUrl, `/api/officer-applications/check?phone=${rndPhone}`);
    if (chkPending.status !== 200 || chkPending.json.status !== "pending") {
      throw new Error("Expected pending status check, got: " + JSON.stringify(chkPending));
    }

    // 7c. Admin lists & approves application
    const adminApps = await request(baseUrl, "/api/officer-applications?status=pending", {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (adminApps.status !== 200 || !adminApps.json.applications.some(a => a.id === appId)) {
      throw new Error("Admin list pending applications missing new app");
    }
    const approveRes = await request(baseUrl, `/api/officer-applications/${encodeURIComponent(appId)}/approve`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` }
    });
    if (approveRes.status !== 200 || !approveRes.json.officer?.id) {
      throw new Error("Admin approve application failed: " + JSON.stringify(approveRes));
    }

    // 7d. Approved officer logs in with phone + password
    const approvedLogin = await request(baseUrl, "/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ phone: rndPhone, password: "TestPass@123" })
    });
    if (approvedLogin.status !== 200 || !approvedLogin.json.token) {
      throw new Error("Approved officer phone+password login failed: " + JSON.stringify(approvedLogin));
    }

    // 7e. Approved officer logs in via Phone-Zalo OTP
    const pOtpReq = await request(baseUrl, "/api/auth/phone-zalo/request-otp", {
      method: "POST",
      body: JSON.stringify({ phone: rndPhone })
    });
    if (pOtpReq.status !== 200 || !pOtpReq.json.demo_otp) {
      throw new Error("Phone-Zalo login OTP request failed: " + JSON.stringify(pOtpReq));
    }
    const pOtpVer = await request(baseUrl, "/api/auth/phone-zalo/verify-otp", {
      method: "POST",
      body: JSON.stringify({ phone: rndPhone, otp: pOtpReq.json.demo_otp })
    });
    if (pOtpVer.status !== 200 || !pOtpVer.json.token) {
      throw new Error("Phone-Zalo login OTP verify failed: " + JSON.stringify(pOtpVer));
    }

    // 7f. Reject flow check
    const rejPhone = "09" + String(Math.floor(10000000 + Math.random() * 89999999));
    const rejSubmit = await request(baseUrl, "/api/officer-applications", {
      method: "POST",
      body: JSON.stringify({ name: "Test Reject", phone: rejPhone, password: "TestPass@123" })
    });
    const rejRes = await request(baseUrl, `/api/officer-applications/${encodeURIComponent(rejSubmit.json.application.id)}/reject`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ reason: "Thiếu thông tin xác minh Zalo" })
    });
    if (rejRes.status !== 200 || rejRes.json.application?.status !== "rejected") {
      throw new Error("Reject application failed: " + JSON.stringify(rejRes));
    }
    const rejLogin = await request(baseUrl, "/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ phone: rejPhone, password: "TestPass@123" })
    });
    if (rejLogin.status !== 403 || rejLogin.json.code !== "APPLICATION_REJECTED") {
      throw new Error("Expected 403 APPLICATION_REJECTED, got: " + JSON.stringify(rejLogin));
    }
    console.log("✓ [7] Officer Registration, Pending Gate, Admin Approve/Reject & Phone-Zalo OTP Login OK");

    // 8. Adding a new Zalo group via POST /api/watch-sources scans last 3 days and publishes open orders directly to website
    const customTarget = "zalo-smoke-" + Date.now().toString(36);
    const addGrpRes = await request(baseUrl, "/api/watch-sources", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        source_type: "zalo",
        name: "Nhóm Test Quét 3 Ngày Đài Trung",
        target: customTarget
      })
    });
    if (addGrpRes.status !== 201 || !addGrpRes.json.history_scan) {
      throw new Error("Add Zalo watch source did not return history_scan: " + JSON.stringify(addGrpRes));
    }
    const hs = addGrpRes.json.history_scan;
    if (hs.days !== 3 || hs.created < 1 || hs.olderSkipped < 1) {
      throw new Error("Expected 3-day scan to create >=1 open order and skip >=1 old order (>3d): " + JSON.stringify(hs));
    }
    const pubOrderId = hs.publishedOrders[0]?.id;
    const publicOrdersCheck = await request(baseUrl, "/api/orders");
    if (!publicOrdersCheck.json.orders.some(o => o.id === pubOrderId && (o.status === "open" || o.status === "urgent"))) {
      throw new Error("Order from 3-day Zalo scan was not published directly to public website: " + pubOrderId);
    }
    // Clean up test source and test orders
    for (const po of hs.publishedOrders) {
      await request(baseUrl, `/api/orders/${encodeURIComponent(po.id)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` }
      });
    }
    await request(baseUrl, `/api/watch-sources/${encodeURIComponent(addGrpRes.json.source.id)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` }
    });
    console.log(`✓ [8] Add Zalo Group -> 3-Day History Scan & Direct Website Publish OK (${hs.created} open orders published, ${hs.olderSkipped} >3d skipped)`);
  } finally {
    server.close();
  }
}

run().catch(err => {
  console.error("SMOKE TEST FAILED:", err);
  process.exit(1);
});
