import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openDb } from '../server/db.js';
import { createSession, answerStep, advanceIntro, sessionView } from '../server/study.js';
import { zonedToUtc } from '../server/time.js';

const TZ = 'Asia/Tokyo';
const HOUR = 3600000;

function setup() {
  const db = openDb(':memory:');
  const userId = randomUUID();
  db.prepare("INSERT INTO users (id, email, password_hash, created_at) VALUES (?, 'x@example.com', 'x', 0)").run(userId);
  return { db, userId };
}
// Trả lời bước hiện tại của phiên; với câu trắc nghiệm chọn `choice`.
function answer(db, userId, sid, now, { choice = 0, rating } = {}) {
  const v = sessionView(db, userId, sid, now);
  if (v.step.t === 'intro') { advanceIntro(db, userId, sid, v.step.index, now); return answer(db, userId, sid, now, { choice, rating }); }
  const response = v.step.question.type === 'mcq' ? { choice } : { text: 'x' };
  return answerStep(db, userId, sid, v.step.index, { attempt_id: randomUUID(), response, rating: rating ?? 'good' }, now);
}

test('sổ lỗi sai: đã cải thiện sau 3 lần đúng trong ≥2 ngày học; sai lại thì mở lại', () => {
  const { db, userId } = setup();
  let now = zonedToUtc(2026, 12, 2, 20, 0, TZ);
  const s1 = randomUUID();
  createSession(db, userId, { id: s1, mode: 'plan', language: 'en', minutes: 5 }, now);
  assert.equal(answer(db, userId, s1, now, { choice: 1 }).result, 'wrong'); // morning: sai
  const practice = (choice) => {
    const sid = randomUUID();
    createSession(db, userId, { id: sid, mode: 'practice', language: 'mix', minutes: 5 }, now);
    return answer(db, userId, sid, now, { choice });
  };
  const status = () => db.prepare('SELECT status, correct_count, reopened FROM mistakes').get();
  assert.equal(status().status, 'new');
  practice(0); practice(0); practice(0); // 3 lần đúng cùng một ngày
  assert.equal(status().status, 'practicing', 'cùng một ngày thì chưa đủ');
  now += 24 * HOUR;
  practice(0);
  assert.equal(status().status, 'improved');
  now += 24 * HOUR;
  const s9 = randomUUID();
  assert.throws(() => createSession(db, userId, { id: s9, mode: 'practice', language: 'mix', minutes: 5 }, now), /Không có lỗi sai/, 'lỗi đã cải thiện không còn trong hàng luyện');
  createSession(db, userId, { id: s9, mode: 'review', language: 'en', minutes: 5 }, now);
  assert.equal(answer(db, userId, s9, now, { choice: 2 }).result, 'wrong'); // sai lại trong lượt ôn chính thức
  assert.deepEqual({ ...status() }, { status: 'practicing', correct_count: 0, reopened: 1 });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM attempts').get().n, 6, 'lịch sử không bị xóa');
  assert.equal(db.prepare("SELECT step FROM cards WHERE item_id = 'sample-en-03'").get().step, 0, 'lượt chính thức sai → về bước 0');
});

test('đổi múi giờ không đổi hay nhân đôi hạn ôn đã lưu (UTC)', () => {
  const { db, userId } = setup();
  const now = zonedToUtc(2026, 12, 2, 23, 50, TZ);
  const sid = randomUUID();
  createSession(db, userId, { id: sid, mode: 'plan', language: 'zh', minutes: 5 }, now);
  answer(db, userId, sid, now); // 明天 cách đọc đúng → bước 1, hạn 04:00 ngày 03/12 giờ Tokyo
  const due = db.prepare('SELECT due_at FROM cards').get().due_at;
  assert.equal(due, zonedToUtc(2026, 12, 3, 4, 0, TZ));
  db.prepare('INSERT INTO settings (user_id, data, updated_at) VALUES (?, ?, 0)').run(userId, JSON.stringify({ timezone: 'America/New_York' }));
  assert.equal(db.prepare('SELECT due_at FROM cards').get().due_at, due);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM cards').get().n, 1);
});

test('hàng đợi ban đầu không chứa cùng một thẻ hai lần; ôn quá nhiều thì tạm dừng từ mới', () => {
  const { db, userId } = setup();
  let now = zonedToUtc(2026, 12, 2, 9, 0, TZ);
  // Kích hoạt 5 thẻ tiếng Nhật rồi để quá hạn
  const sid = randomUUID();
  createSession(db, userId, { id: sid, mode: 'plan', language: 'ja', minutes: 15 }, now);
  for (let i = 0; i < 6; i++) answer(db, userId, sid, now);
  now += 5 * 24 * HOUR;
  const s2 = randomUUID();
  const r = createSession(db, userId, { id: s2, mode: 'plan', language: 'ja', minutes: 2 }, now);
  assert.equal(r.summary.reviews, 4);
  assert.ok(r.summary.reviews_left > 0);
  assert.equal(r.summary.lessons.length, 0, 'còn thẻ đến hạn chưa xếp → không thêm bài mới');
  const q = JSON.parse(db.prepare('SELECT queue FROM study_sessions WHERE id = ?').get(s2).queue);
  assert.equal(new Set(q.map((s) => s.card)).size, q.length);
  // Phiên mới thay phiên cũ: phiên cũ đánh dấu kết thúc sớm
  assert.equal(db.prepare('SELECT status FROM study_sessions WHERE id = ?').get(sid).status, 'completed');
});
