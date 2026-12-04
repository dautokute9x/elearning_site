import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createApp } from '../server/app.js';
import { openDb } from '../server/db.js';
import { writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { zonedToUtc } from '../server/time.js';

const TZ = 'Asia/Tokyo';
let clock = zonedToUtc(2026, 12, 2, 21, 0, TZ); // 21:00 giờ Tokyo
const MIN = 60000;
const DAY = 86400000;
let app, base;

before(async () => {
  app = createApp({ dbPath: ':memory:', now: () => clock, allowRegistration: true });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${app.server.address().port}`;
});
after(() => app.server.close());

function client() {
  let cookie = '';
  return async function call(method, path, body) {
    const res = await fetch(base + path, {
      method,
      headers: { ...(body !== undefined || method !== 'GET' ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
      body: body !== undefined ? JSON.stringify(body) : method !== 'GET' ? '{}' : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const json = res.headers.get('content-type')?.includes('json');
    return { status: res.status, headers: res.headers, body: json ? await res.json() : Buffer.from(await res.arrayBuffer()) };
  };
}

const A = client();
const B = client();
let sessionId;
const answers = {}; // step index → result

async function answerCurrent(call, sid, { choice, rating, text, skip, attemptId = randomUUID() } = {}) {
  const v = (await call('GET', `/api/sessions/${sid}`)).body;
  const s = v.step;
  const response = skip ? { skip: true } : s.question.type === 'mcq' ? { choice } : { text: text ?? 'thử' };
  return { step: s, res: await call('POST', `/api/sessions/${sid}/steps/${s.index}/answer`, { attempt_id: attemptId, response, rating }), attemptId };
}

test('đăng ký, đăng nhập và quyền riêng tư cơ bản', async () => {
  assert.equal((await A('POST', '/api/auth/register', { email: 'a@example.com', password: 'mat-khau-a-123' })).status, 201);
  assert.equal((await B('POST', '/api/auth/register', { email: 'b@example.com', password: 'mat-khau-b-123' })).status, 201);
  assert.equal((await client()('GET', '/api/dashboard')).status, 401);
  const anon = client();
  assert.equal((await anon('POST', '/api/auth/login', { email: 'a@example.com', password: 'sai-mat-khau' })).status, 401);
  assert.equal((await anon('POST', '/api/auth/login', { email: 'a@example.com', password: 'mat-khau-a-123' })).status, 200);
  assert.equal((await anon('GET', '/api/dashboard')).status, 200, 'thiết bị/trình duyệt thứ hai đăng nhập cùng tài khoản đọc được dữ liệu');
  // Yêu cầu thay đổi dữ liệu không phải JSON bị từ chối (chống CSRF qua form)
  const res = await fetch(base + '/api/auth/logout', { method: 'POST', body: 'x', headers: { 'Content-Type': 'text/plain' } });
  assert.equal(res.status, 415);
});

test('cài đặt mặc định và lưu bền vững', async () => {
  const s = (await A('GET', '/api/settings')).body;
  assert.equal(s.timezone, 'Asia/Tokyo');
  assert.deepEqual(s.weights, { ja: 70, en: 20, zh: 10 });
  assert.equal((await A('PUT', '/api/settings', { weights: { ja: 50, en: 20, zh: 10 } })).status, 400, 'tổng tỷ trọng phải 100');
  assert.equal((await A('PUT', '/api/settings', { timezone: 'Mars/Base' })).status, 400);
  assert.equal((await A('PUT', '/api/settings', { daily_minutes: 25 })).body.daily_minutes, 25);
  assert.equal((await A('GET', '/api/settings')).body.daily_minutes, 25);
  assert.equal((await B('GET', '/api/settings')).body.daily_minutes, 20, 'cài đặt không lẫn giữa tài khoản');
});

test('dashboard trống ban đầu: không có tiến độ giả, không đếm ngược khi chưa có ngày thi', async () => {
  const d = (await A('GET', '/api/dashboard')).body;
  assert.equal(d.minutes_today, 0);
  assert.equal(d.due.cards, 0);
  assert.equal(d.accuracy.denominator, 0);
  assert.equal(d.exam, null);
  assert.equal(d.weakness.enough_data, false);
  assert.equal(d.languages.ja.library, 20);
  assert.equal(d.languages.ja.learning, 0, 'dữ liệu mẫu không phải tiến độ của người học');
  assert.equal(d.languages.en.library, 10);
  assert.equal(d.languages.zh.library, 10);
});

test('phiên 5 phút: chỉ một hoạt động nhỏ, không ép làm cả bài dài', async () => {
  const p = (await A('GET', '/api/plan/preview?language=ja&minutes=5')).body;
  assert.ok(p.est_minutes <= 5);
  assert.equal(p.summary.lessons.length, 1);
  assert.ok(p.summary.lessons[0].remaining_after > 0, 'bài được chia, phần còn lại để phiên sau');
  const en = (await A('GET', '/api/plan/preview?language=en&minutes=5')).body;
  assert.equal(en.summary.lessons[0].id, 'sample-en-l1', 'chọn ngôn ngữ nào thì nội dung chính thuộc ngôn ngữ đó');
});

test('vòng học: đọc ngữ cảnh → trả lời → giải thích → lịch ôn → sổ lỗi sai, chống ghi trùng', async () => {
  sessionId = randomUUID();
  const created = await A('POST', '/api/sessions', { id: sessionId, mode: 'plan', language: 'ja', minutes: 15 });
  assert.equal(created.status, 201);
  // Tạo lại cùng id (mạng chậm) không tạo phiên thứ hai
  assert.equal((await A('POST', '/api/sessions', { id: sessionId, mode: 'plan', language: 'ja', minutes: 15 })).body.duplicate, true);
  assert.equal((await B('GET', `/api/sessions/${sessionId}`)).status, 404, 'tài khoản khác không đọc được phiên');

  let v = (await A('GET', `/api/sessions/${sessionId}`)).body;
  assert.equal(v.step.t, 'intro');
  assert.ok(v.step.lesson.lines.length > 0);
  assert.equal((await A('POST', `/api/sessions/${sessionId}/steps/0/advance`)).status, 200);

  // Câu 1 (不備, trắc nghiệm): trả lời SAI và cố tự đánh giá "easy" → vẫn là quên hoàn toàn
  v = (await A('GET', `/api/sessions/${sessionId}`)).body;
  assert.equal(v.step.question.type, 'mcq');
  assert.equal(v.step.question.answer, undefined, 'không lộ đáp án trước khi nộp');
  assert.equal(v.step.question.explanation, undefined);
  assert.equal(v.step.kind, 'activate');
  const attemptId = randomUUID();
  const r1 = await A('POST', `/api/sessions/${sessionId}/steps/1/answer`, { attempt_id: attemptId, response: { choice: 2 }, rating: 'easy' });
  assert.equal(r1.status, 200);
  assert.equal(r1.body.result, 'wrong');
  assert.equal(r1.body.kind, 'official');
  assert.equal(r1.body.card.step, 0);
  assert.equal(r1.body.card.due_at, clock + 10 * MIN, 'quên → hẹn lại sau 10 phút');
  assert.ok(r1.body.explanation.length > 0);
  // Gửi lại cùng lượt (mạng lỗi) → không nhân đôi
  const retry = await A('POST', `/api/sessions/${sessionId}/steps/1/answer`, { attempt_id: attemptId, response: { choice: 0 } });
  assert.equal(retry.body.duplicate, true);
  assert.equal(retry.body.result, 'wrong', 'gửi lại không thể đổi sai thành đúng');
  const db = app.db;
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM attempts WHERE id = ?').get(attemptId).n, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM review_events WHERE attempt_id = ?').get(attemptId).n, 1);
  const mk = (await A('GET', '/api/mistakes')).body;
  assert.equal(mk.length, 1);
  assert.equal(mk[0].status, 'new');
  assert.equal(mk[0].last_response, 'Bị thất lạc');
  assert.equal((await B('GET', '/api/mistakes')).body.length, 0, 'sổ lỗi sai không lẫn tài khoản');

  // Câu 2 (滞る cách đọc): đúng → mặc định "Nhớ được" → bước 1, hạn ngày mai 04:00
  const r2 = await answerCurrent(A, sessionId, { choice: 0 });
  assert.equal(r2.step.question.item.reading, null, 'câu hỏi cách đọc không lộ cách đọc');
  assert.equal(r2.res.body.result, 'correct');
  assert.equal(r2.res.body.card.step, 1);
  assert.equal(r2.res.body.card.due_at, zonedToUtc(2026, 12, 3, 4, 0, TZ));
  // Đổi mức nhớ thành Thành thạo → bước 2, hạn sau 3 ngày
  const adj = await A('POST', `/api/attempts/${r2.attemptId}/rating`, { rating: 'easy' });
  assert.equal(adj.body.scheduled.step, 2);
  assert.equal(adj.body.scheduled.due_at, zonedToUtc(2026, 12, 5, 4, 0, TZ));
  assert.equal((await B('POST', `/api/attempts/${r2.attemptId}/rating`, { rating: 'hard' })).status, 404);

  // Bỏ qua câu 3: không tạo thẻ, không tính đúng/sai
  const r3 = await answerCurrent(A, sessionId, { skip: true });
  assert.equal(r3.res.body.result, 'skipped');
  assert.equal(r3.res.body.card, null);

  // Câu sai (不備) đã được xếp lại vào hàng đợi sau ≥3 câu khác
  const q = JSON.parse(db.prepare('SELECT queue FROM study_sessions WHERE id = ?').get(sessionId).queue);
  const relearnIdx = q.findIndex((s) => s.relearn);
  assert.ok(relearnIdx >= 1 + 1 + 3, `câu học lại ở vị trí ${relearnIdx}`);
});

test('tải lại giữa phiên: tiếp tục đúng vị trí; bước cũ không ghi lại được', async () => {
  const v = (await A('GET', `/api/sessions/${sessionId}`)).body;
  assert.equal(v.session.position, 4);
  assert.equal((await A('GET', '/api/sessions/current')).body.session.id, sessionId);
  const stale = await A('POST', `/api/sessions/${sessionId}/steps/7/answer`, { attempt_id: randomUUID(), response: { choice: 0 } });
  assert.equal(stale.status, 409);
});

test('thời gian học: lấy giá trị lớn nhất, không cộng dồn khi gửi lại, chặn bởi thời gian thực', async () => {
  clock += 3 * MIN;
  assert.equal((await A('PUT', `/api/sessions/${sessionId}/time`, { active_seconds: 120 })).body.active_seconds, 120);
  assert.equal((await A('PUT', `/api/sessions/${sessionId}/time`, { active_seconds: 120 })).body.active_seconds, 120);
  assert.equal((await A('PUT', `/api/sessions/${sessionId}/time`, { active_seconds: 90 })).body.active_seconds, 120);
  assert.equal((await A('PUT', `/api/sessions/${sessionId}/time`, { active_seconds: 99999 })).body.active_seconds, 180);
  assert.equal((await A('GET', '/api/dashboard')).body.minutes_today, 3);
});

test('thẻ hẹn 10 phút chỉ đến hạn khi qua mốc; câu tự nhớ và câu viết', async () => {
  // Câu 4 (講じる): đúng
  assert.equal((await answerCurrent(A, sessionId, { choice: 0 })).res.body.result, 'correct');
  // Lượt học lại câu 不備: mới qua 3 phút (< 10 phút) → luyện thêm, không đổi hạn
  let v = (await A('GET', `/api/sessions/${sessionId}`)).body;
  assert.equal(v.step.relearn, true);
  assert.equal(v.step.kind, 'practice');
  const before = app.db.prepare("SELECT due_at, step FROM cards WHERE item_id = 'sample-ja-10'").get();
  const rl = await answerCurrent(A, sessionId, { choice: 0 });
  assert.equal(rl.res.body.kind, 'practice');
  assert.deepEqual(app.db.prepare("SELECT due_at, step FROM cards WHERE item_id = 'sample-ja-10'").get(), before, 'luyện thêm giữ nguyên hạn ôn');
  assert.equal((await A('GET', '/api/mistakes')).body[0].status, 'practicing', 'lượt đúng sau lỗi → đang luyện');

  // Câu 5 (円滑, tự nhớ): xem đáp án không tạo lượt trả lời
  v = (await A('GET', `/api/sessions/${sessionId}`)).body;
  assert.equal(v.step.question.type, 'recall');
  const rev = await A('POST', `/api/sessions/${sessionId}/steps/${v.step.index}/reveal`);
  assert.ok(rev.body.answer);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM attempts WHERE session_id = ? AND step_index = ?').get(sessionId, v.step.index).n, 0);
  assert.equal((await A('POST', `/api/sessions/${sessionId}/steps/${v.step.index}/answer`, { attempt_id: randomUUID(), response: { text: '' } })).status, 400, 'tự nhớ cần chọn mức nhớ');
  const r5 = await answerCurrent(A, sessionId, { rating: 'hard' });
  assert.equal(r5.res.body.result, 'self');
  assert.equal(r5.res.body.card.step, 1);

  // Câu viết: lưu bài, không chấm giả
  v = (await A('GET', `/api/sessions/${sessionId}`)).body;
  assert.equal(v.step.question.type, 'open');
  assert.equal((await A('POST', `/api/sessions/${sessionId}/steps/${v.step.index}/answer`, { attempt_id: randomUUID(), response: { text: '  ' } })).status, 400);
  const r6 = await answerCurrent(A, sessionId, { text: '対策を講じる必要があります。' });
  assert.equal(r6.res.body.result, 'self');
  assert.equal(r6.res.body.kind, 'none');
  assert.ok(r6.res.body.samples.length > 0);
  v = (await A('GET', `/api/sessions/${sessionId}`)).body;
  assert.equal(v.session.status, 'completed');
  assert.equal(v.stats.wrong, 1);
  assert.equal(v.stats.skipped, 1);

  // 9 phút sau câu sai: chưa đến hạn. 11 phút: đến hạn
  const wrongAt = app.db.prepare("SELECT created_at FROM attempts WHERE item_id = 'sample-ja-10' ORDER BY created_at LIMIT 1").get().created_at;
  clock = wrongAt + 9 * MIN;
  assert.equal((await A('GET', '/api/dashboard')).body.due.due_now, 0);
  clock = wrongAt + 11 * MIN;
  assert.equal((await A('GET', '/api/dashboard')).body.due.due_now, 1);
});

test('ôn theo lịch: lượt chính thức chỉ một lần, hạn tính từ lúc ôn thật', async () => {
  const sid = randomUUID();
  assert.equal((await A('POST', '/api/sessions', { id: sid, mode: 'review', language: 'ja', minutes: 10 })).status, 201);
  const v = (await A('GET', `/api/sessions/${sid}`)).body;
  assert.equal(v.session.total, 1, 'chỉ thẻ đến hạn, không lấy thẻ chưa đến hạn');
  assert.equal(v.step.kind, 'official');
  const r = await answerCurrent(A, sid, { choice: 0 });
  assert.equal(r.res.body.kind, 'official');
  assert.equal(r.res.body.card.step, 1);
  assert.equal((await A('POST', '/api/sessions', { id: randomUUID(), mode: 'review', language: 'ja', minutes: 10 })).status, 409, 'hết thẻ đến hạn');
});

test('quay lại sau ba ngày: lịch sử còn, thấy phần quá hạn, không dồn hạn về một ngày', async () => {
  const dueBefore = app.db.prepare('SELECT item_id, skill, due_at FROM cards ORDER BY item_id, skill').all();
  clock += 3 * DAY + 2 * 3600000;
  const d = (await A('GET', '/api/dashboard')).body;
  assert.ok(d.due.overdue > 0);
  assert.deepEqual(app.db.prepare('SELECT item_id, skill, due_at FROM cards ORDER BY item_id, skill').all(), dueBefore, 'hạn gốc không bị sửa');
  const p = (await A('GET', '/api/planner')).body;
  assert.equal(p.forecast.length, 7);
  assert.equal(p.overdue, d.due.overdue);
  const pr = (await A('GET', '/api/progress')).body;
  assert.deepEqual([pr.cards.items, pr.cards.total], [4, 4], 'câu bị bỏ qua (踏まえる) không tạo thẻ');
});

test('luyện lại lỗi sai: mặc định không đổi hạn ôn', async () => {
  const before = app.db.prepare("SELECT due_at, step FROM cards WHERE item_id = 'sample-ja-10'").get();
  const sid = randomUUID();
  assert.equal((await A('POST', '/api/sessions', { id: sid, mode: 'practice', language: 'ja', minutes: 5 })).status, 201);
  const r = await answerCurrent(A, sid, { choice: 1 });
  assert.equal(r.res.body.result, 'wrong');
  assert.equal(r.res.body.kind, 'practice');
  assert.deepEqual(app.db.prepare("SELECT due_at, step FROM cards WHERE item_id = 'sample-ja-10'").get(), before);
  const m = (await A('GET', '/api/mistakes')).body.find((x) => x.item_id === 'sample-ja-10');
  assert.equal(m.wrong_count, 2);
  assert.equal(m.correct_count, 0);
});

test('sổ từ: tìm kiếm, lọc, phân trang, ghi chú, thêm từ, quyền sở hữu', async () => {
  const all = (await A('GET', '/api/items?language=ja')).body;
  assert.equal(all.total, 20);
  assert.equal((await A('GET', '/api/items?q=' + encodeURIComponent('講じる'))).body.items[0].id, 'sample-ja-01');
  assert.equal((await A('GET', '/api/items?q=' + encodeURIComponent('văn phòng'))).body.items[0].term, 'office');
  assert.equal((await A('GET', '/api/items?q=%25')).body.total, 0, 'ký tự % được xử lý như chữ thường');
  assert.equal((await A('GET', '/api/items?status=learning')).body.total, 4);
  await A('PUT', '/api/items/sample-ja-01/note', { note: 'Hay gặp trong email báo cáo' });
  assert.equal((await A('GET', '/api/items/sample-ja-01')).body.note, 'Hay gặp trong email báo cáo');
  assert.equal((await B('GET', '/api/items/sample-ja-01')).body.note, '', 'ghi chú là riêng tư');
  assert.equal((await A('PUT', '/api/items/sample-ja-01', { meaning_vi: 'x' })).status, 403, 'không sửa trực tiếp học liệu mẫu');
  const created = await A('POST', '/api/items', { language: 'zh', term: '学习', reading: 'xuéxí', meaning_vi: 'Học tập' });
  assert.equal(created.status, 201);
  assert.equal((await A('POST', '/api/items', { language: 'zh', term: '学习', reading: 'xuéxí', meaning_vi: 'Học tập' })).status, 409);
  assert.equal((await B('GET', `/api/items/${created.body.id}`)).status, 404, 'tài khoản khác không đọc được học liệu cá nhân');
  assert.equal((await B('GET', '/api/items?language=zh')).body.total, 10);
  const upd = await A('PUT', `/api/items/${created.body.id}`, { meaning_vi: 'Học, học tập' });
  assert.equal(upd.body.version, 2);
  // Đưa vào hàng học: chưa tạo thẻ cho tới khi trả lời
  await A('PUT', `/api/items/${created.body.id}/queue`, { queued: true });
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM cards WHERE item_id = ?').get(created.body.id).n, 0);
  const prev = (await A('GET', '/api/plan/preview?language=zh&minutes=60')).body;
  assert.ok(prev.summary.new_items <= 3, 'giới hạn từ mới mỗi phiên tiếng Trung = 3');
});

test('xóa tiến độ cần xác nhận cụ thể và chỉ tác động tài khoản mình', async () => {
  assert.equal((await A('POST', '/api/account/reset-progress', { confirm: 'xoa' })).status, 400);
  const bSid = randomUUID();
  await B('POST', '/api/sessions', { id: bSid, mode: 'plan', language: 'en', minutes: 5 });
  await B('POST', `/api/sessions/${bSid}/steps/0/advance`);
  for (let i = 0; i < 3; i++) await answerCurrent(B, bSid, { choice: 0 });
  const bp = (await B('GET', '/api/progress')).body;
  assert.deepEqual([bp.cards.items, bp.cards.total], [2, 3], 'số mục từ (morning, meet) khác số thẻ kỹ năng (3)');
  assert.equal((await A('POST', '/api/account/reset-progress', { confirm: 'XÓA TIẾN ĐỘ' })).status, 200);
  assert.equal((await A('GET', '/api/dashboard')).body.due.cards, 0);
  assert.equal((await A('GET', '/api/items/sample-ja-01')).body.note, 'Hay gặp trong email báo cáo', 'giữ ghi chú');
  assert.equal((await B('GET', `/api/sessions/${bSid}`)).status, 200);
});

test('sao lưu: tải được tệp SQLite đầy đủ, cần đăng nhập', async () => {
  assert.equal((await client()('GET', '/api/backup')).status, 401);
  const r = await A('GET', '/api/backup');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-disposition'), /attachment; filename="academy-\d{4}-\d{2}-\d{2}\.db"/);
  assert.equal(r.body.subarray(0, 16).toString('latin1'), 'SQLite format 3\0');
  const file = path.join(tmpdir(), `mla-backup-${randomUUID()}.db`);
  writeFileSync(file, r.body);
  try {
    const copy = openDb(file);
    assert.equal(copy.prepare('SELECT COUNT(*) AS n FROM users').get().n, app.db.prepare('SELECT COUNT(*) AS n FROM users').get().n);
    assert.equal(copy.prepare('SELECT COUNT(*) AS n FROM attempts').get().n, app.db.prepare('SELECT COUNT(*) AS n FROM attempts').get().n);
    copy.close();
  } finally { for (const f of [file, `${file}-wal`, `${file}-shm`]) rmSync(f, { force: true }); }
});
