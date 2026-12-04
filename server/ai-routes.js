// Các API cần kết nối AI. Handler bất đồng bộ nên app.js đăng ký riêng, chạy ngoài transaction.
import { aiStatus, explainItem, feedbackOnAttempt, rateResult } from './ai.js';

export function aiRoutes(db, now) {
  return [
    ['GET', '/api/ai/status', ({ user }) => aiStatus(db, user.id, now())],
    ['POST', /^\/api\/ai\/items\/(?<id>[\w-]{1,64})\/explain$/, ({ user, params }) => explainItem(db, user.id, params.id, now())],
    ['POST', /^\/api\/ai\/attempts\/(?<id>[0-9a-f-]{36})\/feedback$/, ({ user, params }) => feedbackOnAttempt(db, user.id, params.id, now())],
    ['POST', /^\/api\/ai\/results\/(?<id>[0-9a-f-]{36})\/rating$/, ({ user, params, body }) => rateResult(db, user.id, params.id, body.rating)],
  ];
}
