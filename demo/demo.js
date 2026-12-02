// BẢN THỬ TRÊN NETLIFY: chạy chính logic API của máy chủ (server/routes.js) ngay trong trình duyệt,
// cơ sở dữ liệu SQLite (sql.js/WebAssembly) lưu trong localStorage của trình duyệt này.
// Không có tài khoản, không đồng bộ giữa thiết bị. Không dùng cho dữ liệu học thật lâu dài.
import { migrate, tx } from '/server/schema.js';
import { appRoutes, findRoute } from '/server/routes.js';
import { HttpError } from '/server/errors.js';

const KEY = 'mla-demo-db-v1';
const USER = { id: 'local-demo-user', email: 'Bản thử — dữ liệu chỉ lưu trong trình duyệt này' };

await new Promise((resolve, reject) => {
  const s = document.createElement('script');
  s.src = '/vendor/sql-wasm.js';
  s.onload = resolve;
  s.onerror = () => reject(new Error('Không tải được sql-wasm.js'));
  document.head.append(s);
});
const SQL = await window.initSqlJs({ locateFile: (f) => `/vendor/${f}` });

function load() {
  try {
    const b64 = localStorage.getItem(KEY);
    if (b64) return new SQL.Database(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
  } catch (e) { console.warn('Không đọc được dữ liệu bản thử, tạo mới', e); }
  return new SQL.Database();
}
const raw = load();
raw.exec('PRAGMA foreign_keys = ON;');

// Bộ chuyển đổi để sql.js dùng được như node:sqlite (prepare().get/all/run, exec)
const db = {
  exec: (sql) => raw.exec(sql),
  prepare(sql) {
    const rows = (args) => {
      const st = raw.prepare(sql);
      try { st.bind(args); const out = []; while (st.step()) out.push(st.getAsObject()); return out; } finally { st.free(); }
    };
    return { get: (...a) => rows(a)[0], all: (...a) => rows(a), run: (...a) => { raw.run(sql, a); return { changes: raw.getRowsModified() }; } };
  },
};
migrate(db);
db.prepare("INSERT OR IGNORE INTO users (id, email, password_hash, created_at) VALUES (?, ?, 'none', ?)").run(USER.id, USER.email, Date.now());

function save() {
  const bytes = raw.export(); // export() mở lại CSDL nên phải bật lại khóa ngoại
  raw.exec('PRAGMA foreign_keys = ON;');
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  try { localStorage.setItem(KEY, btoa(bin)); } catch (e) { console.error('Không lưu được vào localStorage', e); throw new HttpError(507, 'Trình duyệt không cho lưu dữ liệu (bộ nhớ đầy hoặc chế độ ẩn danh). Kết quả vừa rồi chưa được lưu.'); }
}

const routes = appRoutes(db, Date.now);
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function handle(method, url, bodyText) {
  if (url.pathname === '/api/auth/status') return { user: USER, registration_open: false };
  if (url.pathname.startsWith('/api/auth/')) return { user: USER, ok: true };
  const route = findRoute(routes, method, url.pathname);
  if (!route) throw new HttpError(404, 'Không tìm thấy');
  let body = {};
  if (method !== 'GET' && bodyText) {
    try { body = JSON.parse(bodyText); } catch { throw new HttpError(400, 'Dữ liệu JSON không hợp lệ'); }
  }
  const ctx = { user: USER, params: route.params, query: Object.fromEntries(url.searchParams), body };
  if (method === 'GET') return route.handler(ctx);
  const out = tx(db, () => route.handler(ctx));
  save();
  return out;
}

const realFetch = window.fetch.bind(window);
window.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url, location.href);
  if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) return realFetch(input, init);
  const method = (init.method || 'GET').toUpperCase();
  try {
    const out = handle(method, url, init.body);
    return out && typeof out === 'object' && 'body' in out && 'status' in out ? json(out.status, out.body) : json(200, out);
  } catch (e) {
    if (e instanceof HttpError) return json(e.status, { error: e.message, code: e.code });
    console.error(e);
    return json(500, { error: 'Lỗi trong bản thử. Dữ liệu chưa được lưu; hãy thử lại.' });
  }
};

const banner = document.createElement('div');
banner.className = 'demo-banner';
banner.setAttribute('role', 'note');
const btn = document.createElement('button');
btn.type = 'button';
btn.textContent = 'Xóa dữ liệu bản thử';
btn.onclick = () => {
  if (!confirm('Xóa toàn bộ dữ liệu bản thử trong trình duyệt này? Không hoàn tác được.')) return;
  localStorage.removeItem(KEY);
  location.hash = '#/';
  location.reload();
};
banner.append('Bản thử: không có tài khoản, dữ liệu chỉ lưu trong trình duyệt này và không đồng bộ sang thiết bị khác. ', btn);
document.body.prepend(banner);

await import('/app.js');
