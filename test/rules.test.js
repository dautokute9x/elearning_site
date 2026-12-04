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

test('ước tính nhớ được: chỉ xét 3 lượt ôn gần nhất của từng thẻ', async () => {
  const { dashboard } = await import('../server/stats.js');
  const { db, userId } = setup();
  db.exec('PRAGMA foreign_keys = OFF'); // chèn thẳng sự kiện ôn, không dựng lượt trả lời
  const now = zonedToUtc(2026, 12, 10, 20, 0, TZ);
  db.prepare("INSERT INTO cards (id, user_id, item_id, skill, step, due_at, scheduler, created_at, updated_at) VALUES ('c1', ?, 'sample-ja-01', 'meaning', 5, ?, 'steps-v1', 0, 0)").run(userId, now + 30 * 86400000);
  const ev = db.prepare("INSERT INTO review_events (id, user_id, card_id, attempt_id, rating, prev_step, new_step, new_due_at, scheduler, learning_day, created_at) VALUES (?, ?, 'c1', ?, ?, 4, 5, 0, 'steps-v1', ?, ?)");
  const add = (rating, day, t) => ev.run(randomUUID(), userId, randomUUID(), rating, day, t);
  add('again', '2026-12-01', 1); add('good', '2026-12-02', 2); add('good', '2026-12-03', 3); add('easy', '2026-12-04', 4);
  assert.deepEqual(dashboard(db, userId, now).languages.ja.recall_estimated, { meaning: 1 }, 'lượt quên cũ hơn 3 lượt gần nhất không tính');
  add('again', '2026-12-05', 5);
  assert.deepEqual(dashboard(db, userId, now).languages.ja.recall_estimated, {}, 'lượt quên mới nhất làm mất ước tính');
});

test('phiên học lấy thêm từ trong sổ theo thứ tự nhập, sau bài học và hàng chờ', async () => {
  const { buildQueue } = await import('../server/study.js');
  const { createItem } = await import('../server/items.js');
  const { db, userId } = setup();
  const now = zonedToUtc(2026, 12, 10, 20, 0, TZ);
  const setCap = (en) => db.prepare('INSERT INTO settings (user_id, data, updated_at) VALUES (?, ?, 0) ON CONFLICT(user_id) DO UPDATE SET data = excluded.data')
    .run(userId, JSON.stringify({ new_per_session: { ja: 5, en, zh: 3 } }));
  setCap(30);
  const ids = ['w1', 'w2', 'w3', 'w4'].map((w) => createItem(db, userId, { language: 'en', term: w, meaning_vi: `nghĩa ${w}` }, now).id); // cùng now như nhập CSV
  const focus = new Set(db.prepare('SELECT focus_item_id AS id FROM questions WHERE focus_item_id IS NOT NULL').all().map((r) => r.id));

  let q = buildQueue(db, userId, { mode: 'plan', language: 'en', minutes: 60 }, now);
  const fresh = q.steps.filter((s) => s.t === 'new').map((s) => s.item);
  assert.deepEqual(fresh.slice(0, 4), ids, 'từ của người dùng trước, đúng thứ tự nhập');
  assert.ok(fresh.slice(4).length > 0 && fresh.slice(4).every((id) => id.startsWith('sample-')), 'từ mẫu đứng sau');
  assert.ok(fresh.every((id) => !focus.has(id)), 'không lặp từ trọng tâm của bài học');
  assert.equal(q.summary.notebook_items, fresh.length);

  setCap(2);
  assert.equal(buildQueue(db, userId, { mode: 'plan', language: 'en', minutes: 60 }, now).summary.new_items, 2);

  setCap(30);
  const card = db.prepare("INSERT INTO cards (id, user_id, item_id, skill, step, due_at, scheduler, created_at, updated_at) VALUES (?, ?, ?, 'meaning', 1, ?, 'steps-v1', 0, 0)");
  ids.slice(0, 3).forEach((id) => card.run(randomUUID(), userId, id, now - 1000));
  q = buildQueue(db, userId, { mode: 'plan', language: 'en', minutes: 1 }, now);
  assert.equal(q.summary.reviews_left, 1);
  assert.equal(q.summary.notebook_items, 0, 'ôn còn tồn thì không thêm từ mới');
});
