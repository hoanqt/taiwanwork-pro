const crypto = require("crypto");

const AUTH_SECRET = process.env.AUTH_SECRET || "taiwanwork-pro-dev-secret-change-me";
const AGENT_API_KEY = process.env.AGENT_API_KEY || "tw-agent-secret-2026";
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(String(password), salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(":")) return false;
  const [salt, key] = stored.split(":");
  const derived = crypto.scryptSync(String(password), salt, 64).toString("hex");
  const a = Buffer.from(key, "hex");
  const b = Buffer.from(derived, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function signToken(payload) {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(
    JSON.stringify({
      ...payload,
      iat: Date.now(),
      exp: Date.now() + TOKEN_TTL_MS
    })
  ).toString("base64url");
  const sig = crypto.createHmac("sha256", AUTH_SECRET).update(`${header}.${body}`).digest("base64url");
  return `${header}.${body}.${sig}`;
}

function verifyToken(token) {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expected = crypto.createHmac("sha256", AUTH_SECRET).update(`${header}.${body}`).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (data.exp && Date.now() > data.exp) return null;
    return data;
  } catch {
    return null;
  }
}

function extractBearer(req) {
  const h = req.headers.authorization || "";
  if (h.startsWith("Bearer ")) return h.slice(7).trim();
  return null;
}

function optionalAuth(req, _res, next) {
  const token = extractBearer(req);
  if (token) {
    req.user = verifyToken(token);
  }
  next();
}

function requireAuth(req, res, next) {
  const token = extractBearer(req);
  const user = verifyToken(token);
  if (!user) {
    return res.status(401).json({ error: "Vui lòng đăng nhập để thực hiện thao tác này." });
  }
  req.user = user;
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== "admin") {
    return res.status(403).json({ error: "Chỉ Quản trị viên (Admin) mới có quyền này." });
  }
  next();
}

function requireAgentOrAuth(req, res, next) {
  const key = req.headers["x-agent-key"] || req.query.agent_key;
  if (key && key === (process.env.AGENT_API_KEY || AGENT_API_KEY)) {
    req.isAgent = true;
    return next();
  }
  const token = extractBearer(req);
  const user = verifyToken(token);
  if (user) {
    req.user = user;
    return next();
  }
  return res.status(401).json({ error: "Thiếu x-agent-key hợp lệ hoặc phiên đăng nhập cán bộ." });
}

function maskPhone(phoneRaw) {
  const digits = String(phoneRaw || "").replace(/\D/g, "");
  const prefix = digits.slice(0, 2) || "09";
  return prefix + "xxxxxxxx";
}

module.exports = {
  AGENT_API_KEY,
  hashPassword,
  verifyPassword,
  signToken,
  verifyToken,
  optionalAuth,
  requireAuth,
  requireAdmin,
  requireAgentOrAuth,
  maskPhone
};
