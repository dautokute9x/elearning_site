import { HttpError } from './errors.js';
import { readSettings, validateSettings } from './settings.js';
import * as study from './study.js';
import * as stats from './stats.js';
import * as items from './items.js';
import { previewCsv, commitCsv, MAX_CSV_BYTES } from './importer.js';

// Các API học tập dùng chung cho máy chủ Node (app.js) và bản thử chạy trong trình duyệt (demo/demo.js).
// [method, pattern, handler, options]. Handler nhận ({ user, params, query, body }) và trả object JSON.
export function appRoutes(db, now) {
  return [
    ['GET', '/api/settings', ({ user }) => readSettings(db, user.id)],
    ['PUT', '/api/settings', ({ user, body }) => {
      const s = validateSettings(body, readSettings(db, user.id));
      db.prepare('INSERT INTO settings (user_id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at').run(user.id, JSON.stringify(s), now());
      return s;
    }],

    ['GET', '/api/dashboard', ({ user }) => stats.dashboard(db, user.id, now())],
    ['GET', '/api/progress', ({ user }) => stats.progress(db, user.id, now())],
    ['GET', '/api/planner', ({ user }) => stats.planner(db, user.id, now())],
    ['GET', '/api/lessons', ({ user, query }) => stats.lessonsFor(db, user.id, query.language)],
    ['GET', '/api/mistakes', ({ user, query }) => stats.listMistakes(db, user.id, query)],

    ['GET', '/api/plan/preview', ({ user, query }) => {
      const minutes = Number(query.minutes);
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > 180) throw new HttpError(400, 'Thời lượng phải từ 1 đến 180 phút');
      if (!['ja', 'en', 'zh', 'mix'].includes(query.language)) throw new HttpError(400, 'Ngôn ngữ không hợp lệ');
      const mode = ['plan', 'review', 'practice'].includes(query.mode) ? query.mode : 'plan';
      const { summary, est_minutes, steps } = study.buildQueue(db, user.id, { mode, language: query.language, minutes }, now());
      return { summary, est_minutes, steps: steps.length };
    }],
    ['POST', '/api/sessions', ({ user, body }) => ({ status: 201, body: study.createSession(db, user.id, body, now()) })],
    ['GET', '/api/sessions/current', ({ user }) => ({ session: study.currentSession(db, user.id) })],
    ['GET', /^\/api\/sessions\/(?<id>[0-9a-f-]{36})$/, ({ user, params }) => study.sessionView(db, user.id, params.id, now())],
    ['POST', /^\/api\/sessions\/(?<id>[0-9a-f-]{36})\/steps\/(?<i>\d+)\/answer$/, ({ user, params, body }) => study.answerStep(db, user.id, params.id, +params.i, body, now())],
    ['POST', /^\/api\/sessions\/(?<id>[0-9a-f-]{36})\/steps\/(?<i>\d+)\/reveal$/, ({ user, params }) => study.revealStep(db, user.id, params.id, +params.i)],
    ['POST', /^\/api\/sessions\/(?<id>[0-9a-f-]{36})\/steps\/(?<i>\d+)\/advance$/, ({ user, params }) => study.advanceIntro(db, user.id, params.id, +params.i, now())],
    ['POST', /^\/api\/sessions\/(?<id>[0-9a-f-]{36})\/status$/, ({ user, params, body }) => study.setStatus(db, user.id, params.id, body.status, now())],
    ['PUT', /^\/api\/sessions\/(?<id>[0-9a-f-]{36})\/time$/, ({ user, params, body }) => study.updateTime(db, user.id, params.id, body.active_seconds, now())],
    ['POST', /^\/api\/attempts\/(?<id>[0-9a-f-]{36})\/rating$/, ({ user, params, body }) => study.adjustRating(db, user.id, params.id, body.rating)],

    ['GET', '/api/items', ({ user, query }) => items.listItems(db, user.id, query)],
    ['POST', '/api/import/preview', ({ user, body }) => previewCsv(db, user.id, body.text), { bodyLimit: MAX_CSV_BYTES + 65536 }],
    ['POST', '/api/import/commit', ({ user, body }) => commitCsv(db, user.id, body.text, { update: body.update !== false }, now()), { bodyLimit: MAX_CSV_BYTES + 65536 }],
    ['GET', '/api/topics', ({ user }) => items.topics(db, user.id)],
    ['POST', '/api/items', ({ user, body }) => ({ status: 201, body: items.createItem(db, user.id, body, now()) })],
    ['GET', /^\/api\/items\/(?<id>[\w-]{1,64})$/, ({ user, params }) => items.itemDetail(db, user.id, params.id)],
    ['PUT', /^\/api\/items\/(?<id>[\w-]{1,64})$/, ({ user, params, body }) => items.updateItem(db, user.id, params.id, body, now())],
    ['PUT', /^\/api\/items\/(?<id>[\w-]{1,64})\/note$/, ({ user, params, body }) => items.setNote(db, user.id, params.id, body.note, now())],
    ['PUT', /^\/api\/items\/(?<id>[\w-]{1,64})\/queue$/, ({ user, params, body }) => items.setQueued(db, user.id, params.id, body.queued, now())],

    // Xóa tiến độ học (giữ tài khoản, cài đặt, học liệu và ghi chú). Cần gõ đúng câu xác nhận.
    ['POST', '/api/account/reset-progress', ({ user, body }) => {
      if (body.confirm !== 'XÓA TIẾN ĐỘ') throw new HttpError(400, 'Hãy gõ chính xác "XÓA TIẾN ĐỘ" để xác nhận');
      for (const t of ['review_events', 'mistakes', 'attempts', 'cards', 'study_sessions', 'ai_results']) db.prepare(`DELETE FROM ${t} WHERE user_id = ?`).run(user.id);
      db.prepare('UPDATE user_items SET queued_at = NULL WHERE user_id = ?').run(user.id);
      return { ok: true };
    }],
  ];
}

export function findRoute(routes, method, pathname) {
  const r = routes.find(([m, p]) => m === method && (typeof p === 'string' ? p === pathname : p.test(pathname)));
  if (!r) return null;
  const [, pattern, handler, opts = {}] = r;
  return { method, handler, opts, params: typeof pattern === 'string' ? {} : pattern.exec(pathname).groups ?? {} };
}
