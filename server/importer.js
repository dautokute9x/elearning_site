import { HttpError } from './errors.js';
import { LANGS } from './settings.js';
import { parseCsv } from './csv.js';
import { TEXT_FIELDS } from './items.js';

// Nhập CSV UTF-8: đọc → kiểm tra dòng lỗi/trùng → xem trước (analyze) → người dùng xác nhận → lưu (commit).
// Khóa trùng: ngôn ngữ + từ + cách đọc + (sense_key hoặc nghĩa). Cùng từ và cách đọc nhưng khác nghĩa = nghĩa mới, không tự gộp.
export const IMPORT_COLUMNS = ['language', 'term', 'reading', 'meaning_vi', ...Object.keys(TEXT_FIELDS).filter((k) => !['term', 'reading', 'meaning_vi'].includes(k)), 'level', 'level_scheme', 'sense_key', 'meaning_source', 'notes'];
const REQUIRED = ['language', 'term', 'meaning_vi'];
const EXTRA_LIMITS = { level: 40, level_scheme: 80, sense_key: 80, meaning_source: 10, notes: 2000 };
const UPDATABLE = ['part_of_speech', 'topic', 'nuance', 'collocations', 'example', 'example_vi', 'source_title', 'source_locator', 'level', 'level_scheme'];
export const MAX_ROWS = 20000;
export const MAX_CSV_BYTES = 8 * 1024 * 1024;

const norm = (v) => (v ?? '').normalize('NFKC').trim();
// Cách đọc so khớp bỏ qua dấu cách và hoa/thường ("míng tiān" = "míngtiān").
const readingKey = (v) => (v ?? '').replace(/\s+/g, '').toLowerCase();
const baseKey = (r) => [r.language, r.term, readingKey(r.reading)].join('\u0001');
const keyOf = (r) => [baseKey(r), r.sense_key || r.meaning_vi].join('\u0001');
const exactKey = (r) => [baseKey(r), r.meaning_vi].join('\u0001');

function readRows(text) {
  if (typeof text !== 'string' || !text.trim()) throw new HttpError(400, 'Tệp CSV trống');
  if (text.length > MAX_CSV_BYTES) throw new HttpError(413, 'Tệp CSV quá lớn (tối đa 8 MB)');
  const rows = parseCsv(text).filter((r) => r.some((c) => c.trim() !== ''));
  if (rows.length < 2) throw new HttpError(400, 'Tệp cần một dòng tiêu đề và ít nhất một dòng dữ liệu');
  if (rows.length - 1 > MAX_ROWS) throw new HttpError(413, `Tối đa ${MAX_ROWS} dòng mỗi lần nhập`);
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const missing = REQUIRED.filter((c) => !header.includes(c));
  if (missing.length) throw new HttpError(400, `Thiếu cột bắt buộc: ${missing.join(', ')}. Tải tệp mẫu để xem đúng tên cột.`);
  return { header, data: rows.slice(1) };
}

export function analyzeCsv(db, userId, text) {
  const { header, data } = readRows(text);
  const existing = new Map();
  const existingBase = new Set();
  const existingExact = new Map();
  for (const it of db.prepare('SELECT id, owner_id, language, term, reading, sense_key, meaning_vi, part_of_speech, topic, nuance, collocations, example, example_vi, source_title, source_locator, level, level_scheme, meaning_source FROM items WHERE owner_id IS NULL OR owner_id = ?').all(userId)) {
    const r = { ...it, term: norm(it.term), reading: norm(it.reading) || null };
    existing.set(keyOf(r), it);
    existingExact.set(exactKey({ ...r, meaning_vi: norm(it.meaning_vi) }), it);
    existingBase.add(baseKey(r));
  }
  const seen = new Set();
  const rows = [];
  const errors = [];
  data.forEach((cells, i) => {
    const line = i + 2;
    const r = {};
    header.forEach((h, j) => { if (IMPORT_COLUMNS.includes(h)) r[h] = norm(cells[j]) || null; });
    const bad = [];
    if (!LANGS.includes(r.language)) bad.push('language phải là ja, en hoặc zh');
    if (!r.term) bad.push('thiếu term');
    if (!r.meaning_vi) bad.push('thiếu meaning_vi');
    if (r.meaning_source && r.meaning_source !== 'ai') bad.push('meaning_source chỉ nhận "ai" hoặc để trống');
    for (const [k, max] of Object.entries({ ...TEXT_FIELDS, ...EXTRA_LIMITS })) if (r[k] && r[k].length > max) bad.push(`${k} dài quá ${max} ký tự`);
    if (bad.length) { errors.push({ line, message: bad.join('; '), term: r.term ?? '' }); return; }
    const key = keyOf(r);
    let status;
    if (seen.has(key)) status = 'dup_in_file';
    else {
      const ex = existing.get(key) ?? existingExact.get(exactKey(r)); // cùng từ, cách đọc và nghĩa = đã có, dù khác sense_key
      if (ex && ex.owner_id === null) status = 'exists_sample';
      else if (ex) status = UPDATABLE.some((k) => k in r && (r[k] ?? null) !== (ex[k] ?? null)) ? 'update' : 'unchanged';
      else status = existingBase.has(baseKey(r)) ? 'new_sense' : 'new';
      if (ex) r.id = ex.id;
    }
    seen.add(key);
    rows.push({ line, status, needs_reading: r.language !== 'en' && !r.reading, ...r });
  });
  const counts = { new: 0, new_sense: 0, update: 0, unchanged: 0, exists_sample: 0, dup_in_file: 0, error: errors.length, needs_reading: 0, ai_meaning: 0 };
  for (const r of rows) { counts[r.status]++; if (r.needs_reading) counts.needs_reading++; if (r.meaning_source === 'ai') counts.ai_meaning++; }
  return {
    total: data.length, columns: header.filter((h) => IMPORT_COLUMNS.includes(h)), ignored_columns: header.filter((h) => h && !IMPORT_COLUMNS.includes(h)),
    counts, errors, rows,
  };
}

export function previewCsv(db, userId, text) {
  const { rows, ...a } = analyzeCsv(db, userId, text);
  const sample = (st) => rows.filter((r) => r.status === st).slice(0, 15).map(({ line, language, term, reading, meaning_vi, status }) => ({ line, language, term, reading, meaning_vi, status }));
  return { ...a, errors: a.errors.slice(0, 500), samples: { new: sample('new'), new_sense: sample('new_sense'), update: sample('update'), dup_in_file: sample('dup_in_file') } };
}

// Lưu: thêm mục mới (kể cả nghĩa mới), cập nhật mục đã có nếu được chọn (giữ ID và tiến độ). Nhập lại cùng tệp không nhân đôi.
// Không tạo thẻ ôn: từ chỉ vào sổ, thẻ được kích hoạt khi học.
export function commitCsv(db, userId, text, { update = true } = {}, now) {
  const { rows, counts } = analyzeCsv(db, userId, text);
  const ins = db.prepare(`INSERT INTO items (id, owner_id, language, kind, term, reading, meaning_vi, part_of_speech, level, level_scheme, topic, sense_key, nuance, collocations, example, example_vi, source_type, source_title, source_locator, meaning_source, version, created_at, updated_at)
    VALUES (?, ?, ?, 'vocab', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'user', ?, ?, ?, 1, ?, ?)`);
  const note = db.prepare(`INSERT INTO user_items (user_id, item_id, note, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(user_id, item_id) DO UPDATE SET note = excluded.note, updated_at = excluded.updated_at`);
  let inserted = 0, updated = 0;
  for (const r of rows) {
    if (r.status === 'new' || r.status === 'new_sense') {
      const id = crypto.randomUUID();
      ins.run(id, userId, r.language, r.term, r.reading, r.meaning_vi, r.part_of_speech ?? null, r.level ?? null, r.level_scheme ?? null, r.topic ?? null, r.sense_key ?? null,
        r.nuance ?? null, r.collocations ?? null, r.example ?? null, r.example_vi ?? null, r.source_title ?? null, r.source_locator ?? null, r.meaning_source ?? null, now, now);
      if (r.notes) note.run(userId, id, r.notes, now);
      inserted++;
    } else if (r.status === 'update' && update) {
      const keys = UPDATABLE.filter((k) => k in r);
      db.prepare(`UPDATE items SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ? AND owner_id = ?`).run(...keys.map((k) => r[k] ?? null), now, r.id, userId);
      updated++;
    }
  }
  return { inserted, updated, skipped: rows.length - inserted - updated, errors: counts.error, needs_reading: counts.needs_reading };
}
