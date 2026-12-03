import { HttpError } from './errors.js';
import { LANGS } from './settings.js';
import { getItem } from './study.js';
import { isRecallEstimated } from './srs.js';

export const PAGE_SIZE = 50;
export const TEXT_FIELDS = { term: 200, reading: 200, meaning_vi: 500, part_of_speech: 60, topic: 80, nuance: 1000, collocations: 1000, example: 1000, example_vi: 1000, source_title: 200, source_locator: 200 };
const likeEscape = (s) => s.replace(/[\\%_]/g, (c) => '\\' + c);

// So khớp trùng dùng chung cho thêm từ và nhập CSV: chuẩn hóa NFKC; cách đọc bỏ qua dấu cách và hoa/thường ("míng tiān" = "míngtiān").
export const norm = (v) => (v ?? '').normalize('NFKC').trim();
export const readingKey = (v) => norm(v).replace(/\s+/g, '').toLowerCase();
export const entryKey = (r) => [r.language, norm(r.term), readingKey(r.reading), norm(r.meaning_vi)].join('\u0001');

export function listItems(db, userId, query) {
  const where = ['(i.owner_id IS NULL OR i.owner_id = ?)'];
  const args = [userId, userId, userId];
  if (LANGS.includes(query.language)) { where.push('i.language = ?'); args.push(query.language); }
  if (query.topic) { where.push('i.topic = ?'); args.push(String(query.topic)); }
  if (['sample', 'user'].includes(query.source)) { where.push('i.source_type = ?'); args.push(query.source); }
  if (query.q) {
    const like = `%${likeEscape(String(query.q).trim().slice(0, 100))}%`;
    where.push("(i.term LIKE ? ESCAPE '\\' OR i.reading LIKE ? ESCAPE '\\' OR i.meaning_vi LIKE ? ESCAPE '\\')");
    args.push(like, like, like);
  }
  if (query.status === 'not_started') where.push('i.card_count = 0 AND i.queued_at IS NULL');
  else if (query.status === 'queued') where.push('i.card_count = 0 AND i.queued_at IS NOT NULL');
  else if (query.status === 'learning') where.push('i.card_count > 0');
  const base = `FROM (SELECT i.*, ui.note, ui.queued_at, (SELECT COUNT(*) FROM cards c WHERE c.user_id = ? AND c.item_id = i.id) AS card_count
      FROM items i LEFT JOIN user_items ui ON ui.item_id = i.id AND ui.user_id = ?) i
    WHERE ${where.join(' AND ')}`;
  // shortcut: truy vấn LIKE quét toàn bảng; đủ nhanh cho ~10.000 mục, cần FTS nếu học liệu lớn hơn nhiều.
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const total = db.prepare(`SELECT COUNT(*) AS n ${base}`).get(...args).n;
  const rows = db.prepare(`SELECT i.id, i.language, i.term, i.reading, i.meaning_vi, i.topic, i.source_type, i.meaning_source, i.card_count, i.queued_at, i.note ${base}
    ORDER BY i.language, i.created_at, i.id LIMIT ? OFFSET ?`).all(...args, PAGE_SIZE, (page - 1) * PAGE_SIZE);
  return { total, page, page_size: PAGE_SIZE, items: rows };
}

export function topics(db, userId) {
  return db.prepare('SELECT DISTINCT topic FROM items WHERE (owner_id IS NULL OR owner_id = ?) AND topic IS NOT NULL ORDER BY topic').all(userId).map((r) => r.topic);
}

export function itemDetail(db, userId, id) {
  const item = getItem(db, userId, id);
  const ui = db.prepare('SELECT note, queued_at FROM user_items WHERE user_id = ? AND item_id = ?').get(userId, id);
  const evq = db.prepare('SELECT rating, learning_day FROM review_events WHERE card_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 3');
  const cards = db.prepare('SELECT id, skill, step, due_at, state, lapses, reps FROM cards WHERE user_id = ? AND item_id = ?').all(userId, id)
    .map((c) => ({ ...c, recall_estimated: isRecallEstimated(c.step, evq.all(c.id)) }));
  const history = db.prepare('SELECT id, skill, kind, result, rating, snapshot, created_at FROM attempts WHERE user_id = ? AND item_id = ? ORDER BY created_at DESC LIMIT 30').all(userId, id)
    .map(({ snapshot, ...a }) => ({ ...a, prompt: JSON.parse(snapshot).prompt }));
  const lessons = db.prepare('SELECT DISTINCT l.id, l.title FROM questions q JOIN lessons l ON l.id = q.lesson_id WHERE q.focus_item_id = ?').all(id);
  return { item, note: ui?.note ?? '', queued_at: ui?.queued_at ?? null, cards, history, lessons, editable: item.owner_id === userId };
}

function cleanItem(body) {
  const out = {};
  for (const [k, max] of Object.entries(TEXT_FIELDS)) {
    if (!(k in body)) continue;
    const v = body[k] == null ? '' : String(body[k]).trim();
    if (v.length > max) throw new HttpError(400, `Trường ${k} tối đa ${max} ký tự`);
    out[k] = v || null;
  }
  return out;
}

export function createItem(db, userId, body, now) {
  if (!LANGS.includes(body.language)) throw new HttpError(400, 'Ngôn ngữ phải là ja, en hoặc zh');
  const f = cleanItem(body);
  if (!f.term || !f.meaning_vi) throw new HttpError(400, 'Cần nhập từ và nghĩa tiếng Việt');
  const key = entryKey({ ...f, language: body.language });
  const dup = db.prepare('SELECT language, term, reading, meaning_vi FROM items WHERE (owner_id IS NULL OR owner_id = ?) AND language = ?')
    .all(userId, body.language).some((it) => entryKey(it) === key);
  if (dup) throw new HttpError(409, 'Đã có mục cùng từ, cách đọc và nghĩa trong sổ', 'duplicate');
  const id = crypto.randomUUID();
  const cols = Object.keys(TEXT_FIELDS);
  db.prepare(`INSERT INTO items (id, owner_id, language, kind, ${cols.join(', ')}, source_type, version, created_at, updated_at)
    VALUES (?, ?, ?, 'vocab', ${cols.map(() => '?').join(', ')}, 'user', 1, ?, ?)`)
    .run(id, userId, body.language, ...cols.map((c) => f[c] ?? null), now, now);
  return { id };
}

export function updateItem(db, userId, id, body, now) {
  const item = getItem(db, userId, id);
  if (item.owner_id !== userId) throw new HttpError(403, 'Học liệu mẫu dùng chung không sửa trực tiếp được; hãy dùng ghi chú cá nhân');
  const f = cleanItem(body);
  if ('term' in f && !f.term) throw new HttpError(400, 'Không được để trống từ');
  if ('meaning_vi' in f && !f.meaning_vi) throw new HttpError(400, 'Không được để trống nghĩa');
  if (!Object.keys(f).length) return { id, version: item.version };
  // Đổi nội dung dùng để kiểm tra → tăng phiên bản; lượt làm cũ vẫn giữ bản chụp câu hỏi lúc làm. ID và tiến độ giữ nguyên.
  const significant = ['term', 'reading', 'meaning_vi'].some((k) => k in f && f[k] !== item[k]);
  const version = item.version + (significant ? 1 : 0);
  if ('meaning_vi' in f && f.meaning_vi !== item.meaning_vi) f.meaning_source = null; // người học đã sửa nghĩa
  const keys = Object.keys(f);
  db.prepare(`UPDATE items SET ${keys.map((k) => `${k} = ?`).join(', ')}, version = ?, updated_at = ? WHERE id = ? AND owner_id = ?`)
    .run(...keys.map((k) => f[k]), version, now, id, userId);
  return { id, version };
}

export function setNote(db, userId, id, note, now) {
  getItem(db, userId, id);
  const text = String(note ?? '').slice(0, 2000);
  db.prepare(`INSERT INTO user_items (user_id, item_id, note, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(user_id, item_id) DO UPDATE SET note = excluded.note, updated_at = excluded.updated_at`).run(userId, id, text, now);
  return { note: text };
}

// "Đưa vào hàng học mới": chưa tạo thẻ; thẻ chỉ kích hoạt khi người học trả lời gợi nhớ đầu tiên trong phiên.
export function setQueued(db, userId, id, queued, now) {
  getItem(db, userId, id);
  db.prepare(`INSERT INTO user_items (user_id, item_id, queued_at, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(user_id, item_id) DO UPDATE SET queued_at = excluded.queued_at, updated_at = excluded.updated_at`).run(userId, id, queued ? now : null, now);
  return { queued: Boolean(queued) };
}
