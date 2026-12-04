import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, randomUUID, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { openDb } from './db.js';
import { tx } from './schema.js';
import { appRoutes, findRoute } from './routes.js';
import { aiRoutes } from './ai-routes.js';
import { HttpError } from './errors.js';

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const SESSION_DAYS = 30;
const COOKIE = 'mla_session';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
};

// ---------- Mật khẩu: scrypt của thư viện chuẩn Node (không tự thiết kế thuật toán) ----------
const SCRYPT = { N: 16384, r: 8, p: 1 };
function hashPassword(pw) {
  const salt = randomBytes(16);
  const hash = scryptSync(pw, salt, 64, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${hash.toString('base64')}`;
}
function verifyPassword(pw, stored) {
  const [alg, N, r, p, salt, hash] = stored.split('$');
  if (alg !== 'scrypt') return false;
  const expected = Buffer.from(hash, 'base64');
  const actual = scryptSync(pw, Buffer.from(salt, 'base64'), expected.length, { N: +N, r: +r, p: +p });
  return timingSafeEqual(actual, expected);
}
const sha256 = (s) => createHash('sha256').update(s).digest('hex');

function parseCookies(header = '') {
  return Object.fromEntries(header.split(';').map((c) => c.trim().split('=')).filter(([k, v]) => k && v).map(([k, v]) => [k, decodeURIComponent(v)]));
}

async function readJson(req, limit = 256 * 1024) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new HttpError(413, 'Dữ liệu gửi lên quá lớn');
    chunks.push(c);
  }
  if (!size) return {};
  try {
    const v = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error();
    return v;
  } catch {
    throw new HttpError(400, 'Dữ liệu JSON không hợp lệ');
  }
}

function send(res, status, body, headers = {}) {
  const data = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SECURITY_HEADERS, ...headers });
  res.end(data);
}

export function createApp({ dbPath = ':memory:', now = Date.now, allowRegistration = false, secureCookies = false } = {}) {
  const db = openDb(dbPath);
  const loginFailures = new Map(); // shortcut: bộ đếm trong bộ nhớ, mất khi khởi động lại; đủ cho web cá nhân một máy chủ.

  const registrationOpen = () => allowRegistration || db.prepare('SELECT COUNT(*) AS n FROM users').get().n === 0;

  function startSession(userId) {
    const token = randomBytes(32).toString('base64url');
    const t = now();
    db.prepare('INSERT INTO auth_sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(sha256(token), userId, t, t + SESSION_DAYS * 86400000);
    return `${COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS * 86400}${secureCookies ? '; Secure' : ''}`;
  }

  function currentUser(req) {
    const token = parseCookies(req.headers.cookie)[COOKIE];
    if (!token) return null;
    const row = db.prepare('SELECT u.id, u.email, s.expires_at FROM auth_sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?').get(sha256(token));
    if (!row || row.expires_at < now()) return null;
    return { id: row.id, email: row.email };
  }

  function credentials(body) {
    const email = String(body.email ?? '').trim().toLowerCase();
    const password = String(body.password ?? '');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) throw new HttpError(400, 'Email không hợp lệ');
    if (password.length < 8 || password.length > 200) throw new HttpError(400, 'Mật khẩu cần từ 8 đến 200 ký tự');
    return { email, password };
  }

  // [method, pattern, handler, options]. Handler nhận ({ user, params, query, body, req }) và trả object JSON.
  const routes = [
    ['GET', '/api/auth/status', ({ user }) => ({ user, registration_open: registrationOpen() }), { public: true }],
    ['POST', '/api/auth/register', ({ body }) => {
      if (!registrationOpen()) throw new HttpError(403, 'Đăng ký tài khoản mới đang tắt trên máy chủ này');
      const { email, password } = credentials(body);
      if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) throw new HttpError(409, 'Email đã được đăng ký');
      const id = randomUUID();
      db.prepare('INSERT INTO users (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)').run(id, email, hashPassword(password), now());
      return { status: 201, body: { user: { id, email } }, headers: { 'Set-Cookie': startSession(id) } };
    }, { public: true }],
    ['POST', '/api/auth/login', ({ body, req }) => {
      const email = String(body.email ?? '').trim().toLowerCase();
      const key = `${req.socket.remoteAddress}|${email}`;
      const f = loginFailures.get(key);
      if (f && f.count >= 10 && f.until > now()) throw new HttpError(429, 'Đăng nhập sai quá nhiều lần. Hãy thử lại sau 15 phút.');
      const u = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
      if (!u || !verifyPassword(String(body.password ?? ''), u.password_hash)) {
        for (const [k, v] of loginFailures) if (v.until <= now()) loginFailures.delete(k); // không để Map phình mãi
        loginFailures.set(key, { count: (f && f.until > now() ? f.count : 0) + 1, until: now() + 15 * 60000 });
        throw new HttpError(401, 'Email hoặc mật khẩu không đúng');
      }
      loginFailures.delete(key);
      return { body: { user: { id: u.id, email: u.email } }, headers: { 'Set-Cookie': startSession(u.id) } };
    }, { public: true }],
    ['POST', '/api/auth/logout', ({ req }) => {
      const token = parseCookies(req.headers.cookie)[COOKIE];
      if (token) db.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').run(sha256(token));
      return { body: { ok: true }, headers: { 'Set-Cookie': `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0` } };
    }, { public: true }],

    // Bản chụp nhất quán của cả cơ sở dữ liệu (có hash mật khẩu và hash phiên): chỉ dành cho chủ máy chủ.
    ['GET', '/api/backup', () => {
      const file = path.join(tmpdir(), `mla-backup-${randomUUID()}.db`);
      try {
        db.prepare('VACUUM INTO ?').run(file);
        const day = new Date(now()).toISOString().slice(0, 10);
        return { raw: readFileSync(file), headers: { 'Content-Type': 'application/vnd.sqlite3', 'Content-Disposition': `attachment; filename="academy-${day}.db"` } };
      } finally { rmSync(file, { force: true }); }
    }],
    ...appRoutes(db, now),
    // Gọi AI là thao tác chậm và bất đồng bộ: chạy ngoài transaction (ai.js tự ghi từng câu lệnh).
    ...aiRoutes(db, now).map(([m, p, h]) => [m, p, h, { async: true }]),
  ];

  async function handleApi(req, res, url) {
    const route = findRoute(routes, req.method, url.pathname);
    if (!route) throw new HttpError(404, 'Không tìm thấy');
    const { method, handler, opts, params } = route;
    // Chống CSRF: yêu cầu thay đổi dữ liệu phải là JSON (form của trang khác không gửi được kiểu này nếu không qua CORS).
    if (method !== 'GET' && !String(req.headers['content-type'] ?? '').startsWith('application/json')) throw new HttpError(415, 'Yêu cầu phải gửi dạng application/json');
    const user = currentUser(req);
    if (!opts.public && !user) throw new HttpError(401, 'Cần đăng nhập');
    const body = method === 'GET' ? {} : await readJson(req, opts.bodyLimit);
    const query = Object.fromEntries(url.searchParams);
    const ctx = { user, params, query, body, req };
    const out = opts.async ? await handler(ctx) : method === 'GET' ? handler(ctx) : tx(db, () => handler(ctx));
    if (out?.raw) {
      res.writeHead(200, { 'Cache-Control': 'no-store', ...SECURITY_HEADERS, ...out.headers });
      return res.end(out.raw);
    }
    if (out && typeof out === 'object' && 'body' in out && ('headers' in out || 'status' in out)) send(res, out.status ?? 200, out.body, out.headers);
    else send(res, 200, out);
  }

  async function handleStatic(req, res, url) {
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Phương thức không được hỗ trợ');
    let rel = decodeURIComponent(url.pathname);
    if (rel === '/' || !path.extname(rel)) rel = '/index.html';
    const file = path.join(PUBLIC_DIR, path.normalize(rel));
    if (!file.startsWith(PUBLIC_DIR + path.sep)) throw new HttpError(404, 'Không tìm thấy');
    let data;
    try { data = await readFile(file); } catch { throw new HttpError(404, 'Không tìm thấy'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache', ...SECURITY_HEADERS });
    res.end(req.method === 'HEAD' ? undefined : data);
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (url.pathname.startsWith('/api/')) await handleApi(req, res, url);
      else await handleStatic(req, res, url);
    } catch (err) {
      if (err instanceof HttpError) return send(res, err.status, { error: err.message, code: err.code });
      console.error(`[${new Date().toISOString()}] ${req.method} ${url.pathname}:`, err); // không ghi nội dung yêu cầu
      send(res, 500, { error: 'Lỗi máy chủ. Dữ liệu chưa được lưu; hãy thử lại.' });
    }
  });
  return { server, db };
}
