import { addDays, dayStartUtc, learningDay } from './time.js';

// Quy tắc ôn khởi đầu theo đặc tả mục 7. Bước 1–7 = 1, 3, 7, 14, 30, 60, 90 ngày.
export const SCHEDULER = 'steps-v1';
export const INTERVAL_DAYS = [0, 1, 3, 7, 14, 30, 60, 90];
export const MAX_STEP = 7;
export const RATINGS = ['again', 'hard', 'good', 'easy'];
export const RELEARN_MS = 10 * 60 * 1000;

// Trả về bước mới và hạn mới (UTC ms), tính từ thời điểm thực sự ôn.
// Khoảng theo ngày: đến hạn lúc bắt đầu ngày học (04:00 địa phương) của ngày học hiện tại + N.
export function schedule(step, rating, nowMs, tz) {
  if (!RATINGS.includes(rating)) throw new Error('rating không hợp lệ: ' + rating);
  if (rating === 'again') return { step: 0, dueAt: nowMs + RELEARN_MS, days: 0 };
  let newStep, days;
  if (rating === 'hard') {
    if (step === 0) { newStep = 1; days = 1; }
    else { newStep = step; days = Math.max(1, Math.ceil(INTERVAL_DAYS[step] / 2)); }
  } else {
    newStep = Math.min(MAX_STEP, step + (rating === 'easy' ? 2 : 1));
    days = INTERVAL_DAYS[newStep];
  }
  return { step: newStep, dueAt: dayStartUtc(addDays(learningDay(nowMs, tz), days), tz), days };
}

// "Ước tính nhớ được": bước ≥ 4, ba lượt chính thức gần nhất đều nhớ (không phải "again")
// và nằm trong ít nhất ba ngày học khác nhau. events: các sự kiện ôn của thẻ, mới nhất trước.
export const RECALL_RULE = 'Thẻ ở bước 4 trở lên; ba lượt ôn chính thức gần nhất đều nhớ được (không có lượt "Quên hoàn toàn" mới hơn) và diễn ra trong ít nhất ba ngày học khác nhau. Đây là chỉ báo nội bộ, không phải chứng nhận thành thạo.';
export function isRecallEstimated(step, events) {
  if (step < 4 || events.length < 3) return false;
  const last3 = events.slice(0, 3);
  return last3.every((e) => e.rating !== 'again') && new Set(last3.map((e) => e.learning_day)).size >= 3;
}
