import { isValidTimeZone } from './time.js';
import { HttpError } from './errors.js';

export const LANGS = ['ja', 'en', 'zh'];

// Mặc định đề xuất theo đặc tả; người dùng sửa được trong Cài đặt.
export const DEFAULT_SETTINGS = {
  timezone: 'Asia/Tokyo',
  daily_minutes: 20,
  weights: { ja: 70, en: 20, zh: 10 },
  new_per_session: { ja: 5, en: 3, zh: 3 },
  preferred_language: 'ja',
  rest_days: [], // 0 = Thứ Hai ... 6 = Chủ nhật
  exam_date: null,
  exam_name: '',
  show_reading: true,
  font_scale: 1,
};

const int = (v, min, max, name) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(400, `${name} phải là số nguyên từ ${min} đến ${max}`);
  return n;
};

export function readSettings(db, userId) {
  const row = db.prepare('SELECT data FROM settings WHERE user_id = ?').get(userId);
  return { ...DEFAULT_SETTINGS, ...(row ? JSON.parse(row.data) : {}) };
}

export function validateSettings(input, current) {
  const s = { ...current };
  if ('timezone' in input) {
    if (!isValidTimeZone(input.timezone)) throw new HttpError(400, 'Múi giờ không hợp lệ');
    s.timezone = input.timezone;
  }
  if ('daily_minutes' in input) s.daily_minutes = int(input.daily_minutes, 5, 240, 'Số phút mỗi ngày');
  if ('weights' in input) {
    s.weights = Object.fromEntries(LANGS.map((l) => [l, int(input.weights?.[l] ?? 0, 0, 100, 'Tỷ trọng')]));
    if (LANGS.reduce((a, l) => a + s.weights[l], 0) !== 100) throw new HttpError(400, 'Tổng tỷ trọng ba ngôn ngữ phải bằng 100%');
  }
  if ('new_per_session' in input) s.new_per_session = Object.fromEntries(LANGS.map((l) => [l, int(input.new_per_session?.[l] ?? 0, 0, 30, 'Số từ mới mỗi phiên')]));
  if ('preferred_language' in input) {
    if (!LANGS.includes(input.preferred_language)) throw new HttpError(400, 'Ngôn ngữ ưu tiên không hợp lệ');
    s.preferred_language = input.preferred_language;
  }
  if ('rest_days' in input) {
    if (!Array.isArray(input.rest_days)) throw new HttpError(400, 'Ngày nghỉ không hợp lệ');
    s.rest_days = [...new Set(input.rest_days.map((d) => int(d, 0, 6, 'Ngày nghỉ')))].sort();
    if (s.rest_days.length === 7) throw new HttpError(400, 'Cần ít nhất một ngày học trong tuần');
  }
  if ('exam_date' in input) {
    if (input.exam_date === null || input.exam_date === '') s.exam_date = null;
    else if (/^\d{4}-\d{2}-\d{2}$/.test(input.exam_date) && !Number.isNaN(Date.parse(input.exam_date))) s.exam_date = input.exam_date;
    else throw new HttpError(400, 'Ngày thi phải có dạng YYYY-MM-DD');
  }
  if ('exam_name' in input) s.exam_name = String(input.exam_name ?? '').slice(0, 80);
  if ('show_reading' in input) s.show_reading = Boolean(input.show_reading);
  if ('font_scale' in input) {
    const f = Number(input.font_scale);
    if (!(f >= 0.85 && f <= 1.5)) throw new HttpError(400, 'Cỡ chữ không hợp lệ');
    s.font_scale = f;
  }
  return s;
}
