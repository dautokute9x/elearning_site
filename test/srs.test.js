import { test } from 'node:test';
import assert from 'node:assert/strict';
import { schedule, isRecallEstimated, RELEARN_MS } from '../server/srs.js';
import { learningDay, dayStartUtc, addDays, zonedToUtc } from '../server/time.js';

const TOKYO = 'Asia/Tokyo';
const NY = 'America/New_York';
const iso = (ms) => new Date(ms).toISOString();

test('ngày học bắt đầu lúc 04:00 địa phương; học qua nửa đêm vẫn cùng ngày học', () => {
  const t2350 = zonedToUtc(2026, 12, 2, 23, 50, TOKYO);
  const t0010 = zonedToUtc(2026, 12, 3, 0, 10, TOKYO);
  const t0405 = zonedToUtc(2026, 12, 3, 4, 5, TOKYO);
  assert.equal(learningDay(t2350, TOKYO), '2026-12-02');
  assert.equal(learningDay(t0010, TOKYO), '2026-12-02');
  assert.equal(learningDay(t0405, TOKYO), '2026-12-03');
  assert.equal(iso(dayStartUtc('2026-12-03', TOKYO)), '2026-12-02T19:00:00.000Z');
});

test('cộng ngày theo lịch múi giờ, đúng qua ngày đổi giờ mùa hè (New York)', () => {
  // 2026-03-08 New York chuyển từ EST (-5) sang EDT (-4)
  assert.equal(iso(dayStartUtc('2026-03-07', NY)), '2026-03-07T09:00:00.000Z');
  assert.equal(iso(dayStartUtc('2026-03-09', NY)), '2026-03-09T08:00:00.000Z');
  assert.equal(addDays('2026-02-28', 1), '2026-03-01');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});

test('lịch ôn: thẻ mới với 4 mức nhớ', () => {
  const now = zonedToUtc(2026, 12, 2, 21, 0, TOKYO);
  const again = schedule(0, 'again', now, TOKYO);
  assert.deepEqual([again.step, again.dueAt - now], [0, RELEARN_MS]);
  const hard = schedule(0, 'hard', now, TOKYO);
  assert.equal(hard.step, 1);
  assert.equal(hard.dueAt, dayStartUtc('2026-12-03', TOKYO));
  const good = schedule(0, 'good', now, TOKYO);
  assert.deepEqual([good.step, good.dueAt], [1, dayStartUtc('2026-12-03', TOKYO)]);
  const easy = schedule(0, 'easy', now, TOKYO);
  assert.deepEqual([easy.step, easy.dueAt], [2, dayStartUtc('2026-12-05', TOKYO)]);
});

test('lịch ôn: khó nhớ giữ bước và hẹn nửa khoảng (làm tròn lên); bước cao nhất', () => {
  const now = zonedToUtc(2026, 12, 2, 9, 0, TOKYO);
  const h3 = schedule(3, 'hard', now, TOKYO);
  assert.deepEqual([h3.step, h3.days], [3, 4]);
  const h1 = schedule(1, 'hard', now, TOKYO);
  assert.deepEqual([h1.step, h1.days], [1, 1]);
  const g7 = schedule(7, 'good', now, TOKYO);
  assert.deepEqual([g7.step, g7.days], [7, 90]);
  const e6 = schedule(6, 'easy', now, TOKYO);
  assert.deepEqual([e6.step, e6.days], [7, 90]);
  const a7 = schedule(7, 'again', now, TOKYO);
  assert.equal(a7.step, 0);
  assert.throws(() => schedule(0, 'perfect', now, TOKYO));
});

test('lịch ôn tính từ lúc học sau nửa đêm không bị lệch thêm một ngày', () => {
  const before = schedule(0, 'good', zonedToUtc(2026, 12, 2, 23, 50, TOKYO), TOKYO);
  const after = schedule(0, 'good', zonedToUtc(2026, 12, 3, 0, 10, TOKYO), TOKYO);
  assert.equal(before.dueAt, after.dueAt);
});

test('ước tính nhớ được cần bước ≥4, 3 lượt nhớ trong 3 ngày khác nhau', () => {
  const ev = (rating, learning_day) => ({ rating, learning_day });
  assert.equal(isRecallEstimated(4, [ev('good', 'd3'), ev('hard', 'd2'), ev('easy', 'd1')]), true);
  assert.equal(isRecallEstimated(3, [ev('good', 'd3'), ev('good', 'd2'), ev('good', 'd1')]), false);
  assert.equal(isRecallEstimated(5, [ev('good', 'd3'), ev('good', 'd3'), ev('good', 'd1')]), false);
  assert.equal(isRecallEstimated(5, [ev('good', 'd4'), ev('again', 'd3'), ev('good', 'd1'), ev('good', 'd0')]), false);
});
