const fs = require("fs");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");

/** Mỗi phần tử là một phiên bản cấu trúc. Chỉ THÊM vào cuối, không sửa phần đã phát hành. */
const MIGRATIONS = [
  `
  CREATE TABLE users (
    id TEXT PRIMARY KEY,
    phone TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('super_admin','manager','recruiter','editor','viewer')),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','locked')),
    password_hash TEXT NOT NULL,
    must_change_password INTEGER NOT NULL DEFAULT 0,
    title TEXT NOT NULL DEFAULT '',
    facebook_url TEXT NOT NULL DEFAULT '',
    regions_json TEXT NOT NULL DEFAULT '[]',
    bio TEXT NOT NULL DEFAULT '',
    working_hours TEXT NOT NULL DEFAULT '',
    show_public INTEGER NOT NULL DEFAULT 0,
    last_login_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    ip TEXT NOT NULL DEFAULT '',
    user_agent TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX idx_sessions_user ON sessions(user_id);

  CREATE TABLE applications (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    regions_json TEXT NOT NULL DEFAULT '[]',
    note TEXT NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
    reject_reason TEXT NOT NULL DEFAULT '',
    reviewed_by TEXT,
    reviewed_at TEXT,
    created_at TEXT NOT NULL
  );
  CREATE UNIQUE INDEX idx_app_pending ON applications(phone) WHERE status = 'pending';

  CREATE TABLE zalo_groups (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','removed')),
    officer_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    member_count INTEGER,
    added_by TEXT,
    added_at TEXT NOT NULL,
    last_scan_at TEXT,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE zalo_messages (
    group_id TEXT NOT NULL REFERENCES zalo_groups(id) ON DELETE CASCADE,
    msg_id TEXT NOT NULL,
    ts INTEGER NOT NULL,
    sender_uid TEXT NOT NULL DEFAULT '',
    sender_name TEXT NOT NULL DEFAULT '',
    kind TEXT NOT NULL DEFAULT 'text',
    text TEXT NOT NULL DEFAULT '',
    received_at TEXT NOT NULL,
    processed_at TEXT,
    PRIMARY KEY (group_id, msg_id)
  );
  CREATE INDEX idx_msg_todo ON zalo_messages(group_id, processed_at, ts);

  CREATE TABLE scans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    status TEXT NOT NULL CHECK (status IN ('running','done','cancelled','error','interrupted')),
    trigger TEXT NOT NULL DEFAULT 'manual',
    window TEXT NOT NULL,
    auto_publish INTEGER NOT NULL DEFAULT 0,
    user_id TEXT,
    user_name TEXT NOT NULL DEFAULT '',
    started_at TEXT NOT NULL,
    finished_at TEXT,
    estimated_ms INTEGER,
    fetch_ms INTEGER NOT NULL DEFAULT 0,
    process_ms INTEGER NOT NULL DEFAULT 0,
    message TEXT NOT NULL DEFAULT ''
  );
  CREATE UNIQUE INDEX idx_scan_one_running ON scans(status) WHERE status = 'running';

  CREATE TABLE scan_groups (
    scan_id INTEGER NOT NULL REFERENCES scans(id) ON DELETE CASCADE,
    group_id TEXT NOT NULL,
    group_name TEXT NOT NULL,
    position INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'waiting',
    note TEXT NOT NULL DEFAULT '',
    messages INTEGER NOT NULL DEFAULT 0,
    ignored INTEGER NOT NULL DEFAULT 0,
    images INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (scan_id, group_id)
  );

  CREATE TABLE orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL,
    code_auto INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL CHECK (status IN ('published','pending','closed','archived')),
    urgent INTEGER NOT NULL DEFAULT 0,
    title TEXT NOT NULL,
    company_name TEXT NOT NULL DEFAULT '',
    region TEXT,
    county TEXT,
    location_detail TEXT NOT NULL DEFAULT '',
    industry TEXT,
    gender TEXT,
    total_slots INTEGER,
    age_min INTEGER,
    age_max INTEGER,
    height_male INTEGER,
    height_female INTEGER,
    weight_male INTEGER,
    weight_female INTEGER,
    accepts_tattoo INTEGER,
    accepts_short INTEGER,
    couple_friendly INTEGER,
    accepts_returnee INTEGER,
    experience_required INTEGER,
    base_salary_ntd INTEGER,
    total_income_min_ntd INTEGER,
    total_income_max_ntd INTEGER,
    overtime_hours INTEGER,
    overtime_text TEXT NOT NULL DEFAULT '',
    housing_text TEXT NOT NULL DEFAULT '',
    fee_text TEXT NOT NULL DEFAULT '',
    contract_text TEXT NOT NULL DEFAULT '',
    interview_type TEXT NOT NULL DEFAULT '',
    interview_date TEXT,
    deadline TEXT,
    approval_no TEXT NOT NULL DEFAULT '',
    fast_visa INTEGER NOT NULL DEFAULT 0,
    requirements TEXT NOT NULL DEFAULT '',
    summary TEXT NOT NULL DEFAULT '',
    officer_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    source TEXT NOT NULL CHECK (source IN ('zalo','manual')),
    group_id TEXT,
    group_name TEXT NOT NULL DEFAULT '',
    msg_id TEXT,
    item_index INTEGER,
    msg_ts INTEGER,
    sender_name TEXT NOT NULL DEFAULT '',
    raw_text TEXT NOT NULL DEFAULT '',
    content_key TEXT NOT NULL,
    pending_reasons_json TEXT NOT NULL DEFAULT '[]',
    similar_order_id INTEGER,
    similar_score INTEGER,
    archived_reason TEXT NOT NULL DEFAULT '',
    status_before_archive TEXT,
    created_by TEXT,
    published_by TEXT,
    published_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1
  );
  CREATE UNIQUE INDEX idx_order_message ON orders(group_id, msg_id, item_index) WHERE source = 'zalo';
  CREATE UNIQUE INDEX idx_order_content ON orders(content_key) WHERE status <> 'archived';
  CREATE INDEX idx_order_status ON orders(status, updated_at);
  CREATE INDEX idx_order_code ON orders(code);

  CREATE TABLE scan_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    scan_id INTEGER NOT NULL REFERENCES scans(id) ON DELETE CASCADE,
    group_id TEXT NOT NULL,
    msg_id TEXT NOT NULL,
    item_index INTEGER NOT NULL DEFAULT 0,
    result TEXT NOT NULL CHECK (result IN ('published','duplicate','pending','expired','error')),
    title TEXT NOT NULL DEFAULT '',
    reason TEXT NOT NULL DEFAULT '',
    order_id INTEGER,
    duplicate_of INTEGER,
    sender_name TEXT NOT NULL DEFAULT '',
    msg_ts INTEGER,
    excerpt TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX idx_scan_items ON scan_items(scan_id, group_id, result);

  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);

  CREATE TABLE audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT NOT NULL,
    user_id TEXT,
    user_name TEXT NOT NULL DEFAULT '',
    action TEXT NOT NULL,
    target TEXT NOT NULL DEFAULT '',
    before_json TEXT,
    after_json TEXT,
    ip TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX idx_audit_at ON audit_logs(id DESC);
  CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit_logs BEGIN SELECT RAISE(ABORT, 'audit_logs chỉ được thêm'); END;
  CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit_logs BEGIN SELECT RAISE(ABORT, 'audit_logs chỉ được thêm'); END;
  `,
  // 2: nguồn lấy đơn, chỉ nội bộ thấy. Đơn quét từ Zalo lấy sẵn tên nhóm và người đăng tin.
  `
  ALTER TABLE orders ADD COLUMN source_name TEXT NOT NULL DEFAULT '';
  ALTER TABLE orders ADD COLUMN source_officer TEXT NOT NULL DEFAULT '';
  UPDATE orders SET source_name = group_name, source_officer = sender_name WHERE source = 'zalo';
  `,
  // 3: thời hạn riêng của từng phiên, để app trên điện thoại được giữ đăng nhập lâu hơn trình duyệt.
  `
  ALTER TABLE sessions ADD COLUMN hours INTEGER NOT NULL DEFAULT 12;
  `,
  // 4: đơn do công ty trực tiếp tuyển hay của đơn vị khác. Chọn theo nhóm Zalo, từng đơn có thể chọn riêng. Rỗng là chưa ai xác nhận.
  `
  ALTER TABLE zalo_groups ADD COLUMN supplier TEXT NOT NULL DEFAULT '' CHECK (supplier IN ('','company','other'));
  ALTER TABLE orders ADD COLUMN supplier TEXT NOT NULL DEFAULT '' CHECK (supplier IN ('','company','other'));
  `,
  // 5: nhóm "Xây dựng" đổi tên thành "Xây dựng, lắp đặt". Tin không ghi lương cơ bản thì đơn lấy mức mặc định trong Cài đặt. Đánh dấu để khách và cán bộ biết đó là mức tạm ghi.
  `
  ALTER TABLE orders ADD COLUMN salary_assumed INTEGER NOT NULL DEFAULT 0;
  UPDATE orders SET industry = 'Xây dựng, lắp đặt' WHERE industry = 'Xây dựng';
  -- posted_at: ngày tính "đơn đăng quá N ngày thì hết hạn", là lúc tin được đăng gần nhất trong nhóm Zalo; đơn do người bấm đăng thì từ lúc bấm. closed_reason: '' người đóng, 'deadline' quá hạn nộp, 'old' đăng quá lâu.
  ALTER TABLE orders ADD COLUMN posted_at TEXT;
  ALTER TABLE orders ADD COLUMN closed_reason TEXT NOT NULL DEFAULT '';
  UPDATE orders SET closed_reason = 'deadline' WHERE status = 'closed' AND deadline < date(updated_at, '+7 hours');
  UPDATE orders SET posted_at = CASE WHEN source = 'zalo' AND msg_ts IS NOT NULL AND COALESCE(published_by, 'Tự động đăng') = 'Tự động đăng' THEN strftime('%Y-%m-%dT%H:%M:%fZ', msg_ts / 1000.0, 'unixepoch') ELSE COALESCE(published_at, created_at) END;
  UPDATE orders SET posted_at = MAX(posted_at, (SELECT strftime('%Y-%m-%dT%H:%M:%fZ', MAX(i.msg_ts) / 1000.0, 'unixepoch') FROM scan_items i WHERE i.duplicate_of = orders.id AND i.msg_ts IS NOT NULL)) WHERE id IN (SELECT duplicate_of FROM scan_items WHERE duplicate_of IS NOT NULL AND msg_ts IS NOT NULL);
  `,
  // 6: ai lấy đơn về web, ghi thẳng vào đơn để xem và tìm theo người lấy. Đơn cũ lấy theo người bấm lần quét đã tạo ra đơn.
  `
  ALTER TABLE orders ADD COLUMN imported_by TEXT NOT NULL DEFAULT '';
  CREATE INDEX idx_scan_items_order ON scan_items(order_id);
  CREATE INDEX idx_scan_items_dup ON scan_items(duplicate_of);
  UPDATE orders SET imported_by = COALESCE(created_by, '') WHERE source = 'manual';
  UPDATE orders SET imported_by = COALESCE((SELECT CASE WHEN s.user_id IS NULL THEN 'Tự động quét' ELSE s.user_name END FROM scan_items i JOIN scans s ON s.id = i.scan_id WHERE i.order_id = orders.id ORDER BY i.id LIMIT 1), '') WHERE source = 'zalo';
  `,
  // 7: khách để lại số trên web. Tên, số điện thoại và ghi chú đã mã hóa, xem server/leads.js.
  `
  ALTER TABLE users ADD COLUMN takes_leads INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE users ADD COLUMN last_lead_at TEXT;
  UPDATE users SET takes_leads = 1 WHERE role = 'recruiter';

  CREATE TABLE leads (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    version INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL CHECK (status IN ('new','called','appointment','applied','passed','stopped')),
    name_enc TEXT NOT NULL,
    phone_enc TEXT NOT NULL,
    phone_key TEXT NOT NULL,
    phone_tail TEXT NOT NULL DEFAULT '',
    call_slot TEXT NOT NULL DEFAULT 'asap',
    order_id INTEGER,
    order_title TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT 'page',
    who TEXT NOT NULL DEFAULT 'lao_dong',
    want_news INTEGER NOT NULL DEFAULT 0,
    consent_version INTEGER NOT NULL,
    consent_text TEXT NOT NULL,
    consent_at TEXT NOT NULL,
    keep_months INTEGER NOT NULL,
    officer_id TEXT,
    due_at TEXT,
    first_due_at TEXT,
    first_call_at TEXT,
    last_contact_at TEXT,
    erased_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX idx_leads_officer ON leads(officer_id, status);
  CREATE INDEX idx_leads_phone ON leads(phone_key);

  CREATE TABLE lead_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lead_id INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
    at TEXT NOT NULL,
    user_id TEXT,
    user_name TEXT NOT NULL DEFAULT '',
    kind TEXT NOT NULL,
    text_enc TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX idx_lead_events ON lead_events(lead_id, id);
  `,

  // 8: khách hỏi gì. Chỉ có chủ đề và kết quả, không có nội dung câu hỏi (để ở data/cau-hoi, xem server/insight.js), không có gì nối về người hỏi.
  `
  CREATE TABLE agent_questions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    day TEXT NOT NULL,
    face TEXT NOT NULL,
    topic TEXT NOT NULL,
    outcome TEXT NOT NULL,
    order_id INTEGER,
    industry TEXT NOT NULL DEFAULT '',
    region TEXT NOT NULL DEFAULT '',
    missing TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX idx_agent_questions_day ON agent_questions(day);

  CREATE TABLE daily_counts (
    day TEXT NOT NULL,
    name TEXT NOT NULL,
    n INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (day, name)
  );

  CREATE TABLE suggestions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    key TEXT NOT NULL UNIQUE,
    kind TEXT NOT NULL,
    topic TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL,
    detail TEXT NOT NULL DEFAULT '',
    draft TEXT NOT NULL DEFAULT '',
    source_url TEXT NOT NULL DEFAULT '',
    origin TEXT NOT NULL DEFAULT 'web',
    status TEXT NOT NULL DEFAULT 'new',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    decided_at TEXT,
    decided_by TEXT NOT NULL DEFAULT ''
  );
  `,

  // 9: tách hai bên Đài Loan và Châu Âu. Tài khoản, khách, nhật ký đang có đều thuộc bên Đài Loan. Đơn châu Âu nằm ở bảng riêng, không chung với orders.
  `
  ALTER TABLE users ADD COLUMN market TEXT NOT NULL DEFAULT 'dai_loan' CHECK (market IN ('dai_loan','chau_au','all'));
  ALTER TABLE leads ADD COLUMN market TEXT NOT NULL DEFAULT 'dai_loan';
  ALTER TABLE audit_logs ADD COLUMN market TEXT NOT NULL DEFAULT 'dai_loan';

  -- Quy trình đóng phí, chỉ nội bộ bên Châu Âu. steps_json: các đợt [{name, when, amount, how, refund}]. version tăng mỗi lần sửa để biết ai chưa đọc bản mới.
  CREATE TABLE eu_fee_plans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    country TEXT,
    notice TEXT NOT NULL DEFAULT '',
    steps_json TEXT NOT NULL DEFAULT '[]',
    archived INTEGER NOT NULL DEFAULT 0,
    version INTEGER NOT NULL DEFAULT 1,
    updated_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE eu_fee_reads (
    plan_id INTEGER NOT NULL REFERENCES eu_fee_plans(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    at TEXT NOT NULL,
    PRIMARY KEY (plan_id, user_id)
  );

  -- ctv_note: nội dung gửi cộng tác viên, trợ lý dùng để trả lời. internal_note: chỉ nội bộ, trợ lý và khách không thấy.
  CREATE TABLE eu_orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL CHECK (status IN ('published','pending','closed','archived')),
    urgent INTEGER NOT NULL DEFAULT 0,
    title TEXT NOT NULL,
    country TEXT,
    city TEXT NOT NULL DEFAULT '',
    industry TEXT,
    employer TEXT NOT NULL DEFAULT '',
    gender TEXT,
    total_slots INTEGER,
    age_min INTEGER,
    age_max INTEGER,
    height_male INTEGER,
    height_female INTEGER,
    weight_male INTEGER,
    weight_female INTEGER,
    experience_required INTEGER,
    couple_friendly INTEGER,
    salary_min INTEGER,
    salary_max INTEGER,
    currency TEXT NOT NULL DEFAULT 'EUR',
    salary_note TEXT NOT NULL DEFAULT '',
    hours_text TEXT NOT NULL DEFAULT '',
    overtime_text TEXT NOT NULL DEFAULT '',
    housing_text TEXT NOT NULL DEFAULT '',
    meal_text TEXT NOT NULL DEFAULT '',
    flight_text TEXT NOT NULL DEFAULT '',
    contract_text TEXT NOT NULL DEFAULT '',
    language_text TEXT NOT NULL DEFAULT '',
    interview_type TEXT NOT NULL DEFAULT '',
    depart_text TEXT NOT NULL DEFAULT '',
    docs_text TEXT NOT NULL DEFAULT '',
    fee_text TEXT NOT NULL DEFAULT '',
    approval_no TEXT NOT NULL DEFAULT '',
    interview_date TEXT,
    deadline TEXT,
    requirements TEXT NOT NULL DEFAULT '',
    summary TEXT NOT NULL DEFAULT '',
    supplier TEXT NOT NULL DEFAULT '' CHECK (supplier IN ('','company','other')),
    ctv_note TEXT NOT NULL DEFAULT '',
    internal_note TEXT NOT NULL DEFAULT '',
    fee_plan_id INTEGER REFERENCES eu_fee_plans(id) ON DELETE SET NULL,
    officer_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    content_key TEXT NOT NULL,
    closed_reason TEXT NOT NULL DEFAULT '',
    created_by TEXT NOT NULL DEFAULT '',
    published_by TEXT NOT NULL DEFAULT '',
    published_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1
  );
  CREATE UNIQUE INDEX idx_eu_order_content ON eu_orders(content_key) WHERE status <> 'archived';
  CREATE INDEX idx_eu_order_status ON eu_orders(status, updated_at);
  `,
  // 10. Nạp đơn châu Âu từ tệp và nhóm Zalo. Nhóm, tin, tệp để ở bảng riêng: hai bên không đọc được của nhau, bản cũ khi quay về cũng không quét nhầm.
  `
  ALTER TABLE eu_orders ADD COLUMN source TEXT NOT NULL DEFAULT 'manual';
  ALTER TABLE eu_orders ADD COLUMN group_id TEXT NOT NULL DEFAULT '';
  ALTER TABLE eu_orders ADD COLUMN sender_name TEXT NOT NULL DEFAULT '';
  ALTER TABLE eu_orders ADD COLUMN posted_at TEXT;
  ALTER TABLE eu_orders ADD COLUMN raw_text TEXT NOT NULL DEFAULT '';
  ALTER TABLE eu_orders ADD COLUMN read_json TEXT NOT NULL DEFAULT '';
  CREATE TABLE eu_groups (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','removed')),
    officer_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    supplier TEXT NOT NULL DEFAULT '',
    member_count INTEGER,
    last_scan_at TEXT,
    added_by TEXT NOT NULL DEFAULT '',
    added_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE eu_messages (
    group_id TEXT NOT NULL REFERENCES eu_groups(id),
    msg_id TEXT NOT NULL,
    ts INTEGER NOT NULL,
    sender_uid TEXT NOT NULL DEFAULT '',
    sender_name TEXT NOT NULL DEFAULT '',
    kind TEXT NOT NULL DEFAULT 'text',
    text TEXT NOT NULL DEFAULT '',
    file_url TEXT NOT NULL DEFAULT '',
    file_name TEXT NOT NULL DEFAULT '',
    file_size INTEGER,
    tries INTEGER NOT NULL DEFAULT 0,
    received_at TEXT NOT NULL,
    processed_at TEXT,
    PRIMARY KEY (group_id, msg_id)
  );
  CREATE INDEX idx_eu_messages_ts ON eu_messages(group_id, ts);
  CREATE TABLE eu_files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT '',
    mime TEXT NOT NULL DEFAULT '',
    size INTEGER NOT NULL,
    sha TEXT NOT NULL,
    source TEXT NOT NULL CHECK (source IN ('upload','zalo')),
    group_id TEXT NOT NULL DEFAULT '',
    sender_name TEXT NOT NULL DEFAULT '',
    posted_at TEXT,
    status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','reading','done','none','error')),
    note TEXT NOT NULL DEFAULT '',
    ocr INTEGER NOT NULL DEFAULT 0,
    on_disk INTEGER NOT NULL DEFAULT 1,
    user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX idx_eu_files_sha ON eu_files(sha);
  CREATE TABLE eu_order_files (
    file_id INTEGER NOT NULL REFERENCES eu_files(id) ON DELETE CASCADE,
    order_id INTEGER NOT NULL REFERENCES eu_orders(id) ON DELETE CASCADE,
    result TEXT NOT NULL CHECK (result IN ('pending','duplicate')),
    PRIMARY KEY (file_id, order_id)
  );
  CREATE INDEX idx_eu_order_files_order ON eu_order_files(order_id);
  CREATE TABLE eu_scans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    status TEXT NOT NULL CHECK (status IN ('running','done','cancelled','interrupted','error')),
    window TEXT NOT NULL DEFAULT 'new',
    user_name TEXT NOT NULL DEFAULT '',
    message TEXT NOT NULL DEFAULT '',
    report_json TEXT NOT NULL DEFAULT '',
    started_at TEXT NOT NULL,
    finished_at TEXT
  );
  `,
  // 11. Phí nội bộ tách khỏi phí khách thấy; nguồn đơn bên Châu Âu; bên Đài Loan nạp đơn từ tệp như bên Châu Âu.
  `
  ALTER TABLE orders ADD COLUMN fee_internal TEXT NOT NULL DEFAULT '';
  ALTER TABLE orders ADD COLUMN intake TEXT NOT NULL DEFAULT '';
  ALTER TABLE eu_orders ADD COLUMN fee_internal TEXT NOT NULL DEFAULT '';
  ALTER TABLE eu_orders ADD COLUMN source_name TEXT NOT NULL DEFAULT '';
  ALTER TABLE eu_orders ADD COLUMN source_officer TEXT NOT NULL DEFAULT '';
  ALTER TABLE eu_files ADD COLUMN meta_json TEXT NOT NULL DEFAULT '';
  CREATE TABLE tw_files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT '',
    mime TEXT NOT NULL DEFAULT '',
    size INTEGER NOT NULL,
    sha TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'upload' CHECK (source IN ('upload','zalo')),
    group_id TEXT NOT NULL DEFAULT '',
    sender_name TEXT NOT NULL DEFAULT '',
    posted_at TEXT,
    status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','reading','done','none','error')),
    note TEXT NOT NULL DEFAULT '',
    ocr INTEGER NOT NULL DEFAULT 0,
    on_disk INTEGER NOT NULL DEFAULT 1,
    meta_json TEXT NOT NULL DEFAULT '',
    user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX idx_tw_files_sha ON tw_files(sha);
  CREATE TABLE tw_order_files (
    file_id INTEGER NOT NULL REFERENCES tw_files(id) ON DELETE CASCADE,
    order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    result TEXT NOT NULL CHECK (result IN ('pending','duplicate')),
    PRIMARY KEY (file_id, order_id)
  );
  CREATE INDEX idx_tw_order_files_order ON tw_order_files(order_id);
  `,
  // Đơn châu Âu nhiều nghề vẫn là một đơn, mỗi nghề một dòng. Quyền lợi ngoài chỗ ở, ăn uống, vé máy bay có ô riêng.
  // Đơn trùng đọc được khi quét: ghi đã có người xem hay chưa, để nằm trong mục chờ duyệt của báo cáo quét.
  `
  ALTER TABLE eu_orders ADD COLUMN jobs_text TEXT NOT NULL DEFAULT '';
  ALTER TABLE eu_orders ADD COLUMN welfare_text TEXT NOT NULL DEFAULT '';
  ALTER TABLE scan_items ADD COLUMN review TEXT NOT NULL DEFAULT '';
  CREATE INDEX idx_scan_items_review ON scan_items(review) WHERE review<>'';
  `,
  // Ảnh, PDF đơn châu Âu hiện cho khách. guest_json: kết quả soi tệp và cỡ từng trang của bản ảnh dành cho khách. guest: cán bộ cho xem (1), ẩn (0), để trống là web tự quyết.
  `
  ALTER TABLE eu_files ADD COLUMN guest_json TEXT NOT NULL DEFAULT '';
  ALTER TABLE eu_order_files ADD COLUMN guest INTEGER;
  `,
  // Đổi tài khoản Zalo mà giữ nguyên nhóm: zalo_id là mã nhóm theo tài khoản đang nối (trống là giống id), global_id là mã chung của nhóm, last_error là lỗi ở lần lấy tin gần nhất.
  // Bên Đài Loan đọc cả ảnh, tệp trong nhóm và cho khách xem ảnh đơn như bên Châu Âu.
  `
  ALTER TABLE zalo_groups ADD COLUMN zalo_id TEXT NOT NULL DEFAULT '';
  ALTER TABLE zalo_groups ADD COLUMN global_id TEXT NOT NULL DEFAULT '';
  ALTER TABLE zalo_groups ADD COLUMN last_error TEXT NOT NULL DEFAULT '';
  ALTER TABLE eu_groups ADD COLUMN zalo_id TEXT NOT NULL DEFAULT '';
  ALTER TABLE eu_groups ADD COLUMN global_id TEXT NOT NULL DEFAULT '';
  ALTER TABLE eu_groups ADD COLUMN last_error TEXT NOT NULL DEFAULT '';
  ALTER TABLE zalo_messages ADD COLUMN file_url TEXT NOT NULL DEFAULT '';
  ALTER TABLE zalo_messages ADD COLUMN file_name TEXT NOT NULL DEFAULT '';
  ALTER TABLE zalo_messages ADD COLUMN file_size INTEGER;
  ALTER TABLE zalo_messages ADD COLUMN tries INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE tw_files ADD COLUMN guest_json TEXT NOT NULL DEFAULT '';
  ALTER TABLE tw_order_files ADD COLUMN guest INTEGER;
  `,
  // Nhiều nick Zalo cùng lúc: mỗi nick có thể thấy cùng một nhóm bằng mã riêng. nick là mã nội bộ của nick (zalo/nicks.js), ở bảng tin là nick đã nghe được tin đó.
  `
  CREATE TABLE zalo_links (side TEXT NOT NULL, group_id TEXT NOT NULL, nick TEXT NOT NULL, zalo_id TEXT NOT NULL, PRIMARY KEY (side, group_id, nick));
  CREATE INDEX idx_zalo_links_code ON zalo_links(side, nick, zalo_id);
  ALTER TABLE zalo_messages ADD COLUMN nick TEXT NOT NULL DEFAULT '';
  ALTER TABLE eu_messages ADD COLUMN nick TEXT NOT NULL DEFAULT '';
  CREATE INDEX idx_zalo_messages_ts ON zalo_messages(group_id, ts);
  `,
  // Khóa nguồn đơn theo cán bộ (source-lock.js). created_id: tài khoản đã nhập tay, dán hay tải tệp ra đơn. Đơn cũ chỉ có tên nên chỉ nối khi tên đó khớp đúng một tài khoản đã có từ trước đơn; còn lại để trống, không đoán.
  // see_sources: được xem nguồn của mọi đơn; see_personal: được xem đủ tên, số điện thoại khách của cán bộ khác. Super Admin cấp cho từng người.
  `
  ALTER TABLE users ADD COLUMN see_sources INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE users ADD COLUMN see_personal INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE orders ADD COLUMN created_id TEXT NOT NULL DEFAULT '';
  ALTER TABLE eu_orders ADD COLUMN created_id TEXT NOT NULL DEFAULT '';
  UPDATE orders SET created_id=(SELECT MIN(id) FROM users u WHERE u.name=orders.created_by AND u.created_at<=orders.created_at)
    WHERE source<>'zalo' AND created_by<>'' AND (SELECT COUNT(*) FROM users u WHERE u.name=orders.created_by)=1 AND EXISTS (SELECT 1 FROM users u WHERE u.name=orders.created_by AND u.created_at<=orders.created_at);
  UPDATE eu_orders SET created_id=(SELECT MIN(id) FROM users u WHERE u.name=eu_orders.created_by AND u.created_at<=eu_orders.created_at)
    WHERE source<>'zalo' AND created_by<>'' AND (SELECT COUNT(*) FROM users u WHERE u.name=eu_orders.created_by)=1 AND EXISTS (SELECT 1 FROM users u WHERE u.name=eu_orders.created_by AND u.created_at<=eu_orders.created_at);
  `,
  // Tài khoản, quyền riêng, đăng nhập của web hai tab (permissions.js, sign-in.js). duty: vai trò thêm mới, trống là dùng role. perms_json: các quyền khác mặc định của vai trò.
  // sessions.device: máy đang giữ phiên đó; "cu" là phiên có từ trước bước này, coi là máy quen.
  // user_links: link đặt mật khẩu, chỉ lưu mã băm. user_codes: mã 6 số, khóa bí mật có mã hóa. login_alerts: lần đăng nhập từ máy lạ, chờ Super Admin xem.
  `
  ALTER TABLE users ADD COLUMN duty TEXT NOT NULL DEFAULT '';
  ALTER TABLE users ADD COLUMN perms_json TEXT NOT NULL DEFAULT '';
  ALTER TABLE sessions ADD COLUMN device TEXT NOT NULL DEFAULT 'cu';
  CREATE TABLE user_links (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_by TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, expires_at TEXT NOT NULL);
  CREATE TABLE user_devices (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, device TEXT NOT NULL, label TEXT NOT NULL DEFAULT '', first_seen_at TEXT NOT NULL, last_seen_at TEXT NOT NULL, PRIMARY KEY (user_id, device));
  CREATE TABLE login_alerts (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, device TEXT NOT NULL DEFAULT '', label TEXT NOT NULL DEFAULT '', ip TEXT NOT NULL DEFAULT '', answer TEXT NOT NULL DEFAULT '', done_by TEXT NOT NULL DEFAULT '', done_at TEXT);
  CREATE INDEX idx_login_alerts_open ON login_alerts(answer, id);
  CREATE TABLE user_codes (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, secret_enc TEXT NOT NULL, spare_json TEXT NOT NULL DEFAULT '[]', last_step INTEGER NOT NULL DEFAULT 0, on_at TEXT);
  `,
  // Yêu cầu phối hợp giữa các cán bộ ở web hai tab (requests.js). pool trống: câu hỏi đang ở người phụ trách đơn; "manager": đã chuyển cho quản lý. Câu hỏi, lời nhắn, câu trả lời có mã hóa.
  `
  CREATE TABLE order_asks (id INTEGER PRIMARY KEY AUTOINCREMENT, side TEXT NOT NULL, order_id INTEGER NOT NULL, from_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, urgent INTEGER NOT NULL DEFAULT 0, question_enc TEXT NOT NULL,
    pool TEXT NOT NULL DEFAULT '', passed_by TEXT NOT NULL DEFAULT '', note_enc TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open', answer_enc TEXT NOT NULL DEFAULT '', done_by TEXT NOT NULL DEFAULT '', done_as TEXT NOT NULL DEFAULT '', done_at TEXT, seen_at TEXT, created_at TEXT NOT NULL);
  CREATE INDEX idx_order_asks_open ON order_asks(status, side);
  CREATE INDEX idx_order_asks_from ON order_asks(from_id, side, status);
  CREATE UNIQUE INDEX idx_order_asks_one ON order_asks(side, order_id, from_id) WHERE status='open';
  `,
  // Nick Zalo của cán bộ nào, chỉ web hai tab dùng (zalo/owners.js). locked_by: ai khóa nick. off_for: tài khoản đã khóa mà nick đã khóa theo.
  `
  CREATE TABLE nick_owners (nick TEXT PRIMARY KEY, user_id TEXT NOT NULL DEFAULT '', locked_by TEXT NOT NULL DEFAULT '', off_for TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL);
  CREATE INDEX idx_nick_owners_user ON nick_owners(user_id);
  `,
  // Ô Sức khỏe của đơn và bảng phí báo cho khách, chỉ web hai tab dùng (health.js, fee-rates.js). industry, contract trống là áp cho mọi ngành, mọi hợp đồng.
  `
  ALTER TABLE orders ADD COLUMN health_text TEXT NOT NULL DEFAULT '';
  ALTER TABLE eu_orders ADD COLUMN health_text TEXT NOT NULL DEFAULT '';
  CREATE TABLE fee_rates (
    id INTEGER PRIMARY KEY AUTOINCREMENT, side TEXT NOT NULL, country TEXT NOT NULL, industry TEXT NOT NULL DEFAULT '', contract TEXT NOT NULL DEFAULT '', fee_text TEXT NOT NULL, from_date TEXT NOT NULL,
    created_by TEXT NOT NULL DEFAULT '', updated_by TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  );
  CREATE INDEX idx_fee_rates_side ON fee_rates(side, country);
  `,
  // Lịch sử từng đơn, chỗ lệch giữa chữ và ảnh, kết quả xử lý đơn trùng, chỉ web hai tab dùng (order-history.js, clashes.js, twin-kinds.js).
  // order_versions: bản số 1 là bản đọc đầu tiên, chỉ thêm, không sửa không xóa được. rebuilt=1: bản này dựng lại từ nhật ký cũ vì đơn có trước khi web biết ghi lịch sử.
  // order_sources: đơn đọc ra từ những tệp nào, mỗi dòng của tin gốc nằm ở tệp nào.
  `
  CREATE TABLE order_versions (
    id INTEGER PRIMARY KEY AUTOINCREMENT, side TEXT NOT NULL, order_id INTEGER NOT NULL, no INTEGER NOT NULL, at TEXT NOT NULL, user_id TEXT NOT NULL DEFAULT '', user_name TEXT NOT NULL DEFAULT '',
    action TEXT NOT NULL, before_json TEXT NOT NULL DEFAULT '{}', after_json TEXT NOT NULL DEFAULT '{}', rebuilt INTEGER NOT NULL DEFAULT 0
  );
  CREATE UNIQUE INDEX idx_order_versions_no ON order_versions(side, order_id, no);
  CREATE TRIGGER order_versions_no_update BEFORE UPDATE ON order_versions BEGIN SELECT RAISE(ABORT, 'order_versions chỉ được thêm'); END;
  CREATE TRIGGER order_versions_no_delete BEFORE DELETE ON order_versions BEGIN SELECT RAISE(ABORT, 'order_versions chỉ được thêm'); END;
  CREATE TABLE order_clashes (
    id INTEGER PRIMARY KEY AUTOINCREMENT, side TEXT NOT NULL, order_id INTEGER NOT NULL, file_id INTEGER NOT NULL, field TEXT NOT NULL, value_json TEXT NOT NULL, line TEXT NOT NULL DEFAULT '', at TEXT NOT NULL,
    answer TEXT NOT NULL DEFAULT '', answered_by TEXT NOT NULL DEFAULT '', answered_at TEXT
  );
  CREATE UNIQUE INDEX idx_order_clashes_one ON order_clashes(side, order_id, file_id, field);
  CREATE TABLE twin_decisions (
    id INTEGER PRIMARY KEY AUTOINCREMENT, side TEXT NOT NULL, order_id INTEGER NOT NULL DEFAULT 0, other_id INTEGER NOT NULL DEFAULT 0, title TEXT NOT NULL DEFAULT '', score INTEGER NOT NULL DEFAULT 0, kind TEXT NOT NULL DEFAULT '',
    action TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '', user_id TEXT NOT NULL DEFAULT '', user_name TEXT NOT NULL DEFAULT '', at TEXT NOT NULL
  );
  CREATE INDEX idx_twin_decisions_side ON twin_decisions(side, id DESC);
  CREATE TABLE order_sources (side TEXT NOT NULL, order_id INTEGER NOT NULL, map_json TEXT NOT NULL DEFAULT '[]', PRIMARY KEY (side, order_id));
  `,
  // Đếm lượt xem, lượt bấm theo ngày, không ghi ai (visits.js); phiếu hỗ trợ và phản ánh (tickets.js). Chỉ web hai tab dùng.
  `
  CREATE TABLE guest_counts (day TEXT NOT NULL, side TEXT NOT NULL, key TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, side, key));
  CREATE TABLE tickets (
    id INTEGER PRIMARY KEY AUTOINCREMENT, version INTEGER NOT NULL DEFAULT 1, code TEXT NOT NULL UNIQUE, side TEXT NOT NULL, kind TEXT NOT NULL, topic TEXT NOT NULL DEFAULT '', level TEXT NOT NULL DEFAULT 'normal', status TEXT NOT NULL DEFAULT 'new', source TEXT NOT NULL DEFAULT 'staff',
    name_enc TEXT NOT NULL DEFAULT '', phone_enc TEXT NOT NULL DEFAULT '', phone_tail TEXT NOT NULL DEFAULT '', text_enc TEXT NOT NULL DEFAULT '', result_enc TEXT NOT NULL DEFAULT '', order_id INTEGER, order_title TEXT NOT NULL DEFAULT '', lead_id INTEGER,
    officer_id TEXT, created_id TEXT NOT NULL DEFAULT '', created_by TEXT NOT NULL DEFAULT '', consent_version INTEGER NOT NULL DEFAULT 0, consent_text TEXT NOT NULL DEFAULT '', consent_at TEXT, due_at TEXT, done_at TEXT, erased_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  );
  CREATE INDEX idx_tickets_side ON tickets(side, status, due_at);
  CREATE TABLE ticket_events (id INTEGER PRIMARY KEY AUTOINCREMENT, ticket_id INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE, at TEXT NOT NULL, user_id TEXT NOT NULL DEFAULT '', user_name TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL, text_enc TEXT NOT NULL DEFAULT '');
  CREATE INDEX idx_ticket_events ON ticket_events(ticket_id);
  `,
  // Chăm sóc khách ở web hai tab (lần 8): khách muốn liên hệ bằng gì, ai nhập thay, nhắc việc, máy nhận báo. told_for: đã báo cho hạn nào rồi, để không báo hai lần.
  `
  ALTER TABLE leads ADD COLUMN has_zalo INTEGER NOT NULL DEFAULT -1;
  ALTER TABLE leads ADD COLUMN contact_by TEXT NOT NULL DEFAULT '';
  ALTER TABLE leads ADD COLUMN entered_by TEXT NOT NULL DEFAULT '';
  ALTER TABLE leads ADD COLUMN consent_how TEXT NOT NULL DEFAULT '';
  ALTER TABLE leads ADD COLUMN told_for TEXT NOT NULL DEFAULT '';
  ALTER TABLE tickets ADD COLUMN told_for TEXT NOT NULL DEFAULT '';
  CREATE TABLE staff_tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT, version INTEGER NOT NULL DEFAULT 1, side TEXT NOT NULL, user_id TEXT NOT NULL, by_id TEXT NOT NULL DEFAULT '', by_name TEXT NOT NULL DEFAULT '', text_enc TEXT NOT NULL DEFAULT '', lead_id INTEGER, ticket_id INTEGER,
    due_at TEXT NOT NULL, done_at TEXT, told_for TEXT NOT NULL DEFAULT '', erased_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  );
  CREATE INDEX idx_staff_tasks ON staff_tasks(user_id, done_at, due_at);
  CREATE TABLE push_devices (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, mark TEXT NOT NULL UNIQUE, data_enc TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, ok_at TEXT);
  `,
  // Hồ sơ người lao động, chỉ web hai tab dùng (workers.js, lần 9). consent_at trống: đang chờ người đó đồng ý, chưa chép tên hay số. worker_steps không có thông tin riêng, giữ lại sau khi xóa hồ sơ để đếm tỷ lệ chốt.
  `
  CREATE TABLE workers (
    id INTEGER PRIMARY KEY AUTOINCREMENT, version INTEGER NOT NULL DEFAULT 1, side TEXT NOT NULL, lead_id INTEGER, officer_id TEXT, name_enc TEXT NOT NULL DEFAULT '', phone_enc TEXT NOT NULL DEFAULT '', phone_key TEXT NOT NULL DEFAULT '', phone_tail TEXT NOT NULL DEFAULT '', info_enc TEXT NOT NULL DEFAULT '',
    order_id INTEGER, order_title TEXT NOT NULL DEFAULT '', step TEXT NOT NULL, step_at TEXT NOT NULL, consent_version INTEGER NOT NULL DEFAULT 0, consent_text TEXT NOT NULL DEFAULT '', consent_at TEXT, consent_how TEXT NOT NULL DEFAULT '', keep_months INTEGER NOT NULL DEFAULT 60, touched_at TEXT NOT NULL,
    link_hash TEXT NOT NULL DEFAULT '', link_until TEXT, link_tries INTEGER NOT NULL DEFAULT 0, refer_on INTEGER NOT NULL DEFAULT 0, refer_hash TEXT NOT NULL DEFAULT '', refer_enc TEXT NOT NULL DEFAULT '', refer_text TEXT NOT NULL DEFAULT '', refer_at TEXT,
    created_by TEXT NOT NULL DEFAULT '', erased_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  );
  CREATE INDEX idx_workers_side ON workers(side, officer_id);
  CREATE INDEX idx_workers_phone ON workers(phone_key);
  CREATE TABLE worker_steps (id INTEGER PRIMARY KEY AUTOINCREMENT, worker_id INTEGER NOT NULL, side TEXT NOT NULL, step TEXT NOT NULL, order_id INTEGER, order_title TEXT NOT NULL DEFAULT '', officer_id TEXT, at TEXT NOT NULL);
  CREATE INDEX idx_worker_steps ON worker_steps(worker_id);
  CREATE TABLE worker_events (id INTEGER PRIMARY KEY AUTOINCREMENT, worker_id INTEGER NOT NULL, at TEXT NOT NULL, user_id TEXT NOT NULL DEFAULT '', user_name TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL, step TEXT NOT NULL DEFAULT '', text_enc TEXT NOT NULL DEFAULT '');
  CREATE INDEX idx_worker_events ON worker_events(worker_id);
  CREATE TABLE worker_papers (id INTEGER PRIMARY KEY AUTOINCREMENT, worker_id INTEGER NOT NULL, kind TEXT NOT NULL, label_enc TEXT NOT NULL DEFAULT '', have INTEGER NOT NULL DEFAULT 0, expires_on TEXT NOT NULL DEFAULT '', told_for TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL);
  CREATE INDEX idx_worker_papers ON worker_papers(worker_id);
  CREATE TABLE worker_dates (id INTEGER PRIMARY KEY AUTOINCREMENT, worker_id INTEGER NOT NULL, kind TEXT NOT NULL, at TEXT NOT NULL, place_enc TEXT NOT NULL DEFAULT '', done_at TEXT, told_for TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL);
  CREATE INDEX idx_worker_dates ON worker_dates(worker_id, at);
  CREATE TABLE worker_sessions (token_hash TEXT PRIMARY KEY, worker_id INTEGER NOT NULL, created_at TEXT NOT NULL, last_seen_at TEXT NOT NULL, expires_at TEXT NOT NULL);
  ALTER TABLE tickets ADD COLUMN worker_id INTEGER;
  `,
  // Số liệu, tự cải tiến, hỏi đầu mối, bộ lọc hay dùng, chỉ web hai tab dùng (lần 11). week_scores giữ điểm từng tuần kèm đủ tử số, mẫu số để tính lại bằng tay được.
  `
  ALTER TABLE agent_questions ADD COLUMN side TEXT NOT NULL DEFAULT 'dai_loan';
  ALTER TABLE suggestions ADD COLUMN side TEXT NOT NULL DEFAULT 'dai_loan';
  ALTER TABLE suggestions ADD COLUMN cycle TEXT NOT NULL DEFAULT '';
  ALTER TABLE suggestions ADD COLUMN by_id TEXT NOT NULL DEFAULT '';
  ALTER TABLE suggestions ADD COLUMN by_role TEXT NOT NULL DEFAULT '';
  ALTER TABLE suggestions ADD COLUMN note TEXT NOT NULL DEFAULT '';
  CREATE TABLE week_scores (week TEXT PRIMARY KEY, data_json TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE TABLE source_asks (
    id INTEGER PRIMARY KEY AUTOINCREMENT, side TEXT NOT NULL, order_id INTEGER NOT NULL, fields_json TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL DEFAULT 'asked', asked_by TEXT NOT NULL DEFAULT '', asked_name TEXT NOT NULL DEFAULT '', asked_at TEXT NOT NULL,
    answer_enc TEXT NOT NULL DEFAULT '', answered_name TEXT NOT NULL DEFAULT '', answered_at TEXT
  );
  CREATE INDEX idx_source_asks ON source_asks(side, order_id);
  CREATE TABLE saved_views (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, page TEXT NOT NULL, name TEXT NOT NULL, query_json TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE INDEX idx_saved_views ON saved_views(user_id);
  `,
  // Ảnh web tự chụp từ tin chữ (server/text-pic.js), chỉ web hai tab dùng. made: 'tin' là ảnh web tự làm, trống là tệp người ta gửi. text_pic: dấu của tin đã chụp, tin đổi thì chụp lại.
  `
  ALTER TABLE tw_files ADD COLUMN made TEXT NOT NULL DEFAULT '';
  ALTER TABLE eu_files ADD COLUMN made TEXT NOT NULL DEFAULT '';
  ALTER TABLE orders ADD COLUMN text_pic TEXT NOT NULL DEFAULT '';
  `,
  // Đăng nhập bằng vân tay, khuôn mặt của máy (server/passkey.js), chỉ web hai tab dùng. key là khóa công khai, không có vân tay hay khuôn mặt. device: mã băm của máy lúc bật.
  `
  CREATE TABLE passkeys (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, key TEXT NOT NULL, alg INTEGER NOT NULL, count INTEGER NOT NULL DEFAULT 0, label TEXT NOT NULL DEFAULT '', device TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, used_at TEXT);
  CREATE INDEX idx_passkeys_user ON passkeys(user_id);
  `
];

/**
 * Bản mã có từ chừng này bước nâng cấp trở lên vẫn chạy được trên dữ liệu hiện tại. Nhờ vậy bản mới lỗi thì máy đang giữ web tự quay về bản cũ được.
 * Thêm bước chỉ thêm bảng, thêm cột có giá trị sẵn thì giữ nguyên số này. Bước nào làm bản cũ hỏng (đổi tên, bỏ cột, thêm ràng buộc) thì nâng số lên bằng số bước.
 */
const SAFE_FROM = 4;

function clean(v) {
  if (v === undefined) return null;
  if (typeof v === "boolean") return v ? 1 : 0;
  return v;
}

class Database {
  constructor(file) {
    this.file = file;
    if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
    this.raw = new DatabaseSync(file);
    this.raw.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA secure_delete = ON;");
    this.cache = new Map();
    this.depth = 0;
    try { this._migrate(); } catch (err) { this.raw.close(); throw err; } // Windows khóa tệp còn mở, không đóng thì không khôi phục bản sao lưu được
  }

  _migrate() {
    const current = this.get("PRAGMA user_version").user_version;
    if (current > MIGRATIONS.length) {
      const r = this.get("SELECT value FROM settings WHERE key='schema_ok_from'");
      if (r && Number(r.value) <= MIGRATIONS.length) return; // bản mới chỉ thêm bảng, thêm cột nên bản này vẫn chạy được
      throw new Error("Dữ liệu được tạo bởi phiên bản mới hơn. Hãy cập nhật mã nguồn trước khi chạy.");
    }
    if (current > 0 && current < MIGRATIONS.length && this.file !== ":memory:") {
      this.raw.exec(`VACUUM INTO '${`${this.file}.truoc-nang-cap-v${current}-${Date.now()}`.replace(/'/g, "''")}'`);
    }
    for (let v = current; v < MIGRATIONS.length; v++) {
      this.tx(() => {
        this.raw.exec(MIGRATIONS[v]);
        this.raw.exec(`PRAGMA user_version = ${v + 1}`);
      });
    }
    this.run("INSERT INTO settings (key,value,updated_at) VALUES ('schema_ok_from',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE value<>excluded.value", String(SAFE_FROM), new Date().toISOString());
  }

  _stmt(sql) {
    let s = this.cache.get(sql);
    if (!s) {
      s = this.raw.prepare(sql);
      if (this.cache.size > 300) this.cache.clear();
      this.cache.set(sql, s);
    }
    return s;
  }
  get(sql, ...params) { return this._stmt(sql).get(...params.map(clean)); }
  all(sql, ...params) { return this._stmt(sql).all(...params.map(clean)); }
  run(sql, ...params) { return this._stmt(sql).run(...params.map(clean)); }

  insert(table, row) {
    const cols = Object.keys(row);
    const r = this.run(
      `INSERT INTO ${table} (${cols.join(",")}) VALUES (${cols.map(() => "?").join(",")})`,
      ...cols.map(c => row[c])
    );
    return Number(r.lastInsertRowid);
  }

  update(table, row, where, ...params) {
    const cols = Object.keys(row);
    if (!cols.length) return 0;
    return Number(this.run(
      `UPDATE ${table} SET ${cols.map(c => `${c}=?`).join(",")} WHERE ${where}`,
      ...cols.map(c => row[c]), ...params
    ).changes);
  }

  /** Giao dịch: lỗi ở giữa thì hoàn tác toàn bộ. Có thể lồng nhau. */
  tx(fn) {
    const name = `sp${this.depth}`;
    this.raw.exec(this.depth === 0 ? "BEGIN IMMEDIATE" : `SAVEPOINT ${name}`);
    this.depth++;
    try {
      const out = fn();
      this.depth--;
      this.raw.exec(this.depth === 0 ? "COMMIT" : `RELEASE ${name}`);
      return out;
    } catch (err) {
      this.depth--;
      this.raw.exec(this.depth === 0 ? "ROLLBACK" : `ROLLBACK TO ${name}; RELEASE ${name}`);
      throw err;
    }
  }

  close() { this.cache.clear(); this.raw.close(); }
}

const isUniqueError = err => /UNIQUE constraint failed/.test(String(err && err.message));

module.exports = { Database, isUniqueError };
