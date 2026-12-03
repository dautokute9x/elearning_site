import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { createSession, answerStep, advanceIntro, sessionView } from '../server/study.js';
import { explainItem, feedbackOnAttempt, rateResult, aiStatus } from '../server/ai.js';
import { zonedToUtc } from '../server/time.js';

const NOW = zonedToUtc(2026, 12, 3, 20, 0, 'Asia/Tokyo');
const OK_EXPLAIN = { summary: 'Thực hiện biện pháp.', usage: 'Đi với 対策・措置.', examples: [{ target: '対策を講じる。', vi: 'Thực hiện biện pháp.' }], confusable: [], confidence: 'high' };
const OK_FEEDBACK = { overall: 'Ổn, một chỗ cần sửa.', acceptable: true, corrections: [{ original: '対策を講じます', fixed: '対策を講じてまいります', reason: 'Trang trọng hơn trong email.' }], natural: '再発防止策を講じてまいります。', practice: 'Viết lại câu với 措置.', uncertain: null, confidence: 'medium' };

function setup() {
  const db = openDb(':memory:');
  const userId = crypto.randomUUID();
  db.prepare("INSERT INTO users (id, email, password_hash, created_at) VALUES (?, ?, 'x', 0)").run(userId, `${userId}@example.com`);
  return { db, userId };
}
const sender = (data, log = []) => Object.assign(async ({ prompt, schema }) => { log.push({ prompt, schema }); return { data, usage: { input_tokens: 10, output_tokens: 20 }, model: 'claude-opus-5-5' }; }, { log });

// Trả lời hết bài tiếng Nhật mẫu để có một lượt viết tự do đã lưu.
function writeOpenAnswer(db, userId, text) {
  const sid = crypto.randomUUID();
  createSession(db, userId, { id: sid, mode: 'plan', language: 'ja', minutes: 15 }, NOW);
  let last;
  for (;;) {
    const v = sessionView(db, userId, sid, NOW);
    if (!v.step) break;
    if (v.step.t === 'intro') { advanceIntro(db, userId, sid, v.step.index, NOW); continue; }
    const q = v.step.question;
    const body = { attempt_id: crypto.randomUUID(), response: q.type === 'mcq' ? { choice: 0 } : { text: q.type === 'open' ? text : 'x' }, rating: 'good' };
    last = answerStep(db, userId, sid, v.step.index, body, NOW);
    if (q.type === 'open') return last.attempt_id;
  }
  throw new Error('không có câu viết tự do');
}

test('chưa cấu hình khóa: báo đúng trạng thái, không gọi AI', async () => {
  const { db, userId } = setup();
  delete process.env.ANTHROPIC_API_KEY;
  const st = aiStatus(db, userId, NOW);
  assert.deepEqual([st.configured, st.used_today], [false, 0]);
  await assert.rejects(() => explainItem(db, userId, 'sample-ja-01', NOW), (e) => e.code === 'ai_unconfigured' && e.status === 503);
});

test('giải thích từ: kiểm tra đầu ra, dùng lại cache, không gửi dữ liệu thừa', async () => {
  const { db, userId } = setup();
  process.env.ANTHROPIC_API_KEY = 'test-key';
  const send = sender(OK_EXPLAIN);
  const r1 = await explainItem(db, userId, 'sample-ja-01', NOW, send);
  assert.equal(r1.cached, false);
  assert.equal(r1.output.summary, OK_EXPLAIN.summary);
  const p = send.log[0].prompt;
  assert.match(p, /<hoc_lieu>[\s\S]*講じる/);
  assert.doesNotMatch(p, /@example\.com/, 'không gửi email người học');

  const r2 = await explainItem(db, userId, 'sample-ja-01', NOW, send);
  assert.deepEqual([r2.cached, send.log.length], [true, 1], 'lần hai lấy từ cache, không gọi lại AI');
  // Tài khoản khác dùng chung cache của nội dung không cá nhân hóa
  const other = crypto.randomUUID();
  db.prepare("INSERT INTO users (id, email, password_hash, created_at) VALUES (?, ?, 'x', 0)").run(other, 'b@example.com');
  assert.equal((await explainItem(db, other, 'sample-ja-01', NOW, send)).cached, true);
  assert.equal(send.log.length, 1);
});

test('đầu ra thiếu trường bắt buộc thì không hiển thị, và lưu lỗi', async () => {
  const { db, userId } = setup();
  process.env.ANTHROPIC_API_KEY = 'test-key';
  const bad = sender({ summary: 'thiếu phần còn lại' });
  await assert.rejects(() => explainItem(db, userId, 'sample-ja-02', NOW, bad), /thiếu trường bắt buộc/);
  const row = db.prepare("SELECT status, output FROM ai_results WHERE kind = 'explain'").get();
  assert.deepEqual([row.status, row.output], ['failed', null]);
  assert.equal(aiStatus(db, userId, NOW).used_today, 1, 'lượt lỗi đã tốn token vẫn tính vào hạn mức');
});

test('nhận xét bài viết: giữ nguyên bài, không đổi điểm hay lịch ôn', async () => {
  const { db, userId } = setup();
  process.env.ANTHROPIC_API_KEY = 'test-key';
  const attemptId = writeOpenAnswer(db, userId, '再発防止策を講じます。');
  const before = {
    attempt: db.prepare('SELECT result, kind, response FROM attempts WHERE id = ?').get(attemptId),
    cards: db.prepare('SELECT item_id, skill, step, due_at FROM cards WHERE user_id = ? ORDER BY item_id, skill').all(userId),
    events: db.prepare('SELECT COUNT(*) AS n FROM review_events').get().n,
  };
  const send = sender(OK_FEEDBACK);
  const r = await feedbackOnAttempt(db, userId, attemptId, NOW, send);
  assert.equal(r.output.corrections[0].fixed, OK_FEEDBACK.corrections[0].fixed);
  assert.match(send.log[0].prompt, /<bai_viet[^>]*>\n再発防止策を講じます。/);

  assert.deepEqual(db.prepare('SELECT result, kind, response FROM attempts WHERE id = ?').get(attemptId), before.attempt, 'lượt trả lời không đổi');
  assert.deepEqual(db.prepare('SELECT item_id, skill, step, due_at FROM cards WHERE user_id = ? ORDER BY item_id, skill').all(userId), before.cards, 'lịch ôn không đổi');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM review_events').get().n, before.events);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM mistakes WHERE user_id = ?').get(userId).n, 0, 'nhận xét AI không tạo lỗi sai');

  const again = await feedbackOnAttempt(db, userId, attemptId, NOW, send);
  assert.deepEqual([again.cached, send.log.length], [true, 1], 'cùng bài viết thì trả kết quả đã lưu');
});

test('AI lỗi: bài viết vẫn còn, lượt không bị tính là sai', async () => {
  const { db, userId } = setup();
  process.env.ANTHROPIC_API_KEY = 'test-key';
  const attemptId = writeOpenAnswer(db, userId, '対策を講じたいです。');
  const boom = async () => { throw new Error('network down'); };
  await assert.rejects(() => feedbackOnAttempt(db, userId, attemptId, NOW, boom), /Không gọi được AI/);
  const a = db.prepare('SELECT result, response FROM attempts WHERE id = ?').get(attemptId);
  assert.equal(a.result, 'self');
  assert.equal(JSON.parse(a.response).text, '対策を講じたいです。');
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM ai_results WHERE status = 'failed'").get().n, 1);
  assert.equal(aiStatus(db, userId, NOW).used_today, 0, 'lỗi mạng chưa tới API thì không tính vào hạn mức');
});

test('hạn mức ngày và phản hồi của người học', async () => {
  const { db, userId } = setup();
  process.env.ANTHROPIC_API_KEY = 'test-key';
  process.env.AI_DAILY_LIMIT = '2';
  const send = sender(OK_EXPLAIN);
  const a = await explainItem(db, userId, 'sample-ja-03', NOW, send);
  await explainItem(db, userId, 'sample-ja-04', NOW, send);
  await assert.rejects(() => explainItem(db, userId, 'sample-ja-05', NOW, send), (e) => e.code === 'ai_quota' && e.status === 429);
  assert.equal(aiStatus(db, userId, NOW).used_today, 2);
  // Sang ngày học hôm sau thì hạn mức được tính lại
  assert.equal((await explainItem(db, userId, 'sample-ja-05', NOW + 86400000, send)).cached, false);

  assert.equal(rateResult(db, userId, a.id, 'not_helpful').rating, 'not_helpful');
  assert.equal(db.prepare('SELECT rating FROM ai_results WHERE id = ?').get(a.id).rating, 'not_helpful');
  assert.throws(() => rateResult(db, userId, a.id, 'tuyệt'), /không hợp lệ/);
  delete process.env.AI_DAILY_LIMIT;
});
