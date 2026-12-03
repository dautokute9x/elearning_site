import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';

let clock = Date.UTC(2026, 11, 3);
const app = createApp({ dbPath: ':memory:', now: () => clock });
await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${app.server.address().port}`;
after(() => app.server.close());
const post = async (path, body) => (await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).status;

test('sai mật khẩu 10 lần thì khóa 15 phút, hết hạn thì đăng nhập lại được', async () => {
  assert.equal(await post('/api/auth/register', { email: 'a@example.com', password: 'mat-khau-dung-1' }), 201);
  for (let i = 0; i < 10; i++) assert.equal(await post('/api/auth/login', { email: 'a@example.com', password: 'sai-mat-khau' }), 401);
  assert.equal(await post('/api/auth/login', { email: 'a@example.com', password: 'mat-khau-dung-1' }), 429, 'đang khóa: mật khẩu đúng cũng bị từ chối');
  clock += 15 * 60000 + 1;
  assert.equal(await post('/api/auth/login', { email: 'a@example.com', password: 'mat-khau-dung-1' }), 200);
});
