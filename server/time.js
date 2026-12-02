// Thời gian lưu dạng UTC (ms). "Ngày học" tính theo múi giờ hồ sơ, bắt đầu lúc 04:00 giờ địa phương
// để học qua nửa đêm (23:50 → 00:10) vẫn thuộc cùng một ngày học.
export const ROLLOVER_HOUR = 4;

const fmtCache = new Map();
function fmt(tz) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
      hour: 'numeric', minute: 'numeric', second: 'numeric',
    });
    fmtCache.set(tz, f);
  }
  return f;
}

export function isValidTimeZone(tz) {
  if (typeof tz !== 'string' || !tz) return false;
  try { fmt(tz); return true; } catch { return false; }
}

export function zonedParts(ms, tz) {
  const p = {};
  for (const { type, value } of fmt(tz).formatToParts(new Date(ms))) p[type] = Number(value);
  return { y: p.year, m: p.month, d: p.day, h: p.hour, mi: p.minute, s: p.second };
}

function offsetAt(ms, tz) {
  const p = zonedParts(ms, tz);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - Math.floor(ms / 1000) * 1000;
}

// Giờ địa phương (theo lịch tz) → thời điểm UTC. Chạy hai lượt để đúng cả ngày đổi giờ mùa hè.
export function zonedToUtc(y, m, d, h, mi, tz) {
  const wall = Date.UTC(y, m - 1, d, h, mi);
  const first = wall - offsetAt(wall, tz);
  return wall - offsetAt(first, tz);
}

const isoDay = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);

export function addDays(day, n) {
  const [y, m, d] = day.split('-').map(Number);
  return isoDay(y, m, d + n);
}

export function learningDay(ms, tz) {
  const p = zonedParts(ms, tz);
  return p.h < ROLLOVER_HOUR ? isoDay(p.y, p.m, p.d - 1) : isoDay(p.y, p.m, p.d);
}

export function dayStartUtc(day, tz) {
  const [y, m, d] = day.split('-').map(Number);
  return zonedToUtc(y, m, d, ROLLOVER_HOUR, 0, tz);
}

// 0 = Thứ Hai ... 6 = Chủ nhật
export function weekdayMon0(day) {
  return (new Date(day + 'T00:00:00Z').getUTCDay() + 6) % 7;
}
