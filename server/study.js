import { HttpError } from './errors.js';
import { schedule, RATINGS, SCHEDULER } from './srs.js';
import { learningDay, addDays, dayStartUtc } from './time.js';
import { readSettings } from './settings.js';

// Ước tính phút cho từng dạng bước (đặc tả mục 6: dùng ngân sách thời gian, không ép đủ số câu).
export const EST_MIN = { review: 0.5, practice: 0.5, new: 1, mcq: 1, recall: 1, open: 2 };
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RELEARN_GAP = 3; // câu sai quay lại sau ít nhất 3 bước khác
const OPEN = ['active', 'paused'];

export function getItem(db, userId, id) {
  const item = db.prepare('SELECT * FROM items WHERE id = ? AND (owner_id IS NULL OR owner_id = ?)').get(id, userId);
  if (!item) throw new HttpError(404, 'Không tìm thấy mục từ');
  return item;
}

function getLesson(db, id) {
  const l = db.prepare('SELECT * FROM lessons WHERE id = ?').get(id);
  return l && { ...l, data: JSON.parse(l.data) };
}

const getCard = (db, userId, itemId, skill) =>
  db.prepare('SELECT * FROM cards WHERE user_id = ? AND item_id = ? AND skill = ?').get(userId, itemId, skill) ?? null;

// key: "q:<questionId>" (câu hỏi đã biên soạn) hoặc "v:<itemId>:<meaning|reading>" (gợi nhớ sinh từ mục từ)
export function resolveQuestion(db, userId, key) {
  if (key.startsWith('q:')) {
    const q = db.prepare('SELECT * FROM questions WHERE id = ?').get(key.slice(2));
    if (!q) throw new HttpError(404, 'Không tìm thấy câu hỏi');
    const d = JSON.parse(q.data);
    const lesson = q.lesson_id ? getLesson(db, q.lesson_id) : null;
    const line = lesson && q.context_line != null ? lesson.data.lines[q.context_line] : null;
    return {
      key, id: q.id, version: q.version, type: q.type, skill: q.skill, category: q.category,
      item: q.focus_item_id ? getItem(db, userId, q.focus_item_id) : null,
      language: lesson?.language,
      prompt: d.prompt, options: d.options, answer: d.answer, explanation: d.explanation, samples: d.samples,
      context: line ? { text: line.text, reading: line.reading ?? null, vi: line.vi } : null,
      lesson: lesson ? { id: lesson.id, title: lesson.title } : null,
    };
  }
  const m = /^v:([^:]+):(meaning|reading)$/.exec(key);
  if (!m) throw new HttpError(400, 'Mã câu hỏi không hợp lệ');
  const item = getItem(db, userId, m[1]);
  const reading = m[2] === 'reading';
  return {
    key, id: null, version: item.version, type: 'recall', skill: m[2], category: reading ? 'reading' : 'vocab', item, language: item.language,
    prompt: reading ? 'Cách đọc của từ này là gì? Hãy tự nhớ trước rồi mới xem đáp án.' : 'Nghĩa của từ này là gì? Hãy tự nhớ trước rồi mới xem đáp án.',
    options: null,
    answer: reading ? item.reading : item.meaning_vi + (item.meaning_source === 'ai' ? ' (nghĩa do AI soạn, chưa kiểm tra)' : ''),
    explanation: [reading ? `Nghĩa: ${item.meaning_vi}` : item.reading ? `Cách đọc: ${item.reading}` : '', item.nuance].filter(Boolean).join(' · '),
    samples: null,
    context: item.example ? { text: item.example, reading: null, vi: item.example_vi } : null,
    lesson: null,
  };
}

function keyForCard(db, itemId, skill) {
  const q = db.prepare("SELECT id FROM questions WHERE focus_item_id = ? AND skill = ? AND type != 'open' ORDER BY type = 'mcq' DESC, ord LIMIT 1").get(itemId, skill);
  return q ? `q:${q.id}` : `v:${itemId}:${skill === 'reading' ? 'reading' : 'meaning'}`;
}

// official: tính vào lịch ôn; practice: luyện thêm, không đổi hạn; activate: lượt gợi nhớ đầu tiên của kiến thức trọng tâm
function kindFor(sess, step, card, now) {
  if (sess.mode === 'practice') return card && sess.counts_for_schedule ? 'official' : 'practice';
  if (!card) return step.t === 'question' || step.t === 'new' ? 'activate' : 'practice';
  return card.due_at <= now ? 'official' : 'practice';
}

// ---------- Dựng hàng đợi ----------

export function buildQueue(db, userId, { mode, language, minutes, mistakeIds }, now) {
  const settings = readSettings(db, userId);
  const steps = [];
  let used = 0;
  const fits = (m) => used + m <= minutes + 1e-9;
  const langs = language === 'mix' ? ['ja', 'en', 'zh'] : [language];
  const inLangs = `(${langs.map(() => '?').join(',')})`;
  const summary = { reviews: 0, reviews_left: 0, new_items: 0, lessons: [], queued_items: 0, notebook_items: 0, practice: 0, practice_left: 0 };

  if (mode === 'practice') {
    let rows = db.prepare(`SELECT m.* FROM mistakes m LEFT JOIN items i ON i.id = m.item_id
      WHERE m.user_id = ? AND m.status != 'improved' AND (i.language IS NULL OR i.language IN ${inLangs})
      ORDER BY m.wrong_count DESC, COALESCE(m.last_practiced_at, 0) ASC`).all(userId, ...langs);
    if (mistakeIds?.length) rows = rows.filter((r) => mistakeIds.includes(r.id));
    for (const m of rows) {
      if (!fits(EST_MIN.practice)) break;
      steps.push({ t: 'practice', key: m.question_key, item: m.item_id, skill: m.skill });
      used += EST_MIN.practice;
    }
    summary.practice = steps.length;
    summary.practice_left = rows.length - steps.length;
    return { steps, summary, est_minutes: used };
  }

  // Thẻ đến hạn: ưu tiên thẻ có lỗi đang mở, quên nhiều, quá hạn lâu, bước thấp. Không lấy thẻ chưa đến hạn.
  const due = db.prepare(`SELECT c.*, EXISTS (SELECT 1 FROM mistakes m WHERE m.user_id = c.user_id AND m.item_id = c.item_id AND m.skill = c.skill AND m.status != 'improved') AS weak
    FROM cards c JOIN items i ON i.id = c.item_id
    WHERE c.user_id = ? AND c.due_at <= ? AND c.state != 'suspended' AND i.language IN ${inLangs}
    ORDER BY weak DESC, c.lapses DESC, c.due_at ASC, c.step ASC`).all(userId, now, ...langs);
  for (const c of due) {
    if (!fits(EST_MIN.review)) break;
    steps.push({ t: 'review', card: c.id, key: keyForCard(db, c.item_id, c.skill), item: c.item_id, skill: c.skill });
    used += EST_MIN.review;
  }
  summary.reviews = steps.length;
  summary.reviews_left = due.length - steps.length;

  // Chỉ thêm kiến thức mới khi đã xếp hết phần ôn đến hạn (ôn quá nhiều thì tạm dừng từ mới).
  if (mode === 'plan' && summary.reviews_left === 0) {
    const lang = language === 'mix' ? settings.preferred_language : language;
    const cap = settings.new_per_session[lang] ?? 0;
    const active = new Set(db.prepare('SELECT DISTINCT item_id FROM cards WHERE user_id = ?').all(userId).map((r) => r.item_id));
    const counted = new Set();
    const isNew = (itemId) => itemId && !active.has(itemId) && !counted.has(itemId);
    const remainingOf = db.prepare(`SELECT q.* FROM questions q WHERE q.lesson_id = ?
      AND NOT EXISTS (SELECT 1 FROM attempts a WHERE a.user_id = ? AND a.question_id = q.id AND a.result != 'skipped') ORDER BY q.ord`);
    for (const l of db.prepare('SELECT * FROM lessons WHERE language = ? ORDER BY ord').all(lang)) {
      const remaining = remainingOf.all(l.id, userId);
      if (!remaining.length) continue;
      const intro = JSON.parse(l.data).intro_minutes ?? 2;
      const lessonSteps = [{ t: 'intro', lesson: l.id }];
      let lUsed = intro;
      let added = 0;
      for (const q of remaining) {
        const fresh = q.type !== 'open' && isNew(q.focus_item_id);
        if (fresh && counted.size >= cap) break;
        if (!fits(lUsed + EST_MIN[q.type])) break;
        lessonSteps.push({ t: 'question', lesson: l.id, key: `q:${q.id}`, item: q.focus_item_id, skill: q.skill });
        lUsed += EST_MIN[q.type];
        added++;
        if (fresh) counted.add(q.focus_item_id);
      }
      if (!added) break;
      steps.push(...lessonSteps);
      used += lUsed;
      summary.lessons.push({ id: l.id, title: l.title, questions: added, remaining_after: remaining.length - added });
      if (added < remaining.length) break; // bài được chia; phần còn lại để phiên sau
    }
    const queued = db.prepare(`SELECT ui.item_id FROM user_items ui JOIN items i ON i.id = ui.item_id
      WHERE ui.user_id = ? AND ui.queued_at IS NOT NULL AND i.language = ?
      AND NOT EXISTS (SELECT 1 FROM cards c WHERE c.user_id = ui.user_id AND c.item_id = ui.item_id) ORDER BY ui.queued_at`).all(userId, lang);
    for (const { item_id } of queued) {
      if (counted.size >= cap || !fits(EST_MIN.new)) break;
      if (counted.has(item_id)) continue;
      steps.push({ t: 'new', key: `v:${item_id}:meaning`, item: item_id, skill: 'meaning' });
      used += EST_MIN.new;
      counted.add(item_id);
      summary.queued_items++;
    }
    // Còn chỗ thì lấy từ trong sổ chưa học: từ của người dùng trước, theo thứ tự nhập (rowid); bỏ từ trọng tâm của bài học.
    if (counted.size < cap) {
      const notebook = db.prepare(`SELECT i.id FROM items i WHERE (i.owner_id IS NULL OR i.owner_id = ?) AND i.language = ?
        AND NOT EXISTS (SELECT 1 FROM cards c WHERE c.user_id = ? AND c.item_id = i.id)
        AND NOT EXISTS (SELECT 1 FROM user_items ui WHERE ui.user_id = ? AND ui.item_id = i.id AND ui.queued_at IS NOT NULL)
        AND NOT EXISTS (SELECT 1 FROM questions q WHERE q.focus_item_id = i.id)
        ORDER BY i.source_type = 'sample', i.rowid LIMIT ?`).all(userId, lang, userId, userId, cap);
      for (const { id } of notebook) {
        if (counted.size >= cap || !fits(EST_MIN.new)) break;
        if (counted.has(id)) continue;
        steps.push({ t: 'new', key: `v:${id}:meaning`, item: id, skill: 'meaning' });
        used += EST_MIN.new;
        counted.add(id);
        summary.notebook_items++;
      }
    }
    summary.new_items = counted.size;
  }
  return { steps, summary, est_minutes: used };
}

// ---------- Phiên học ----------

function loadSession(db, userId, id) {
  const s = db.prepare('SELECT * FROM study_sessions WHERE id = ? AND user_id = ?').get(id, userId);
  if (!s) throw new HttpError(404, 'Không tìm thấy phiên học');
  return { ...s, queue: JSON.parse(s.queue) };
}

const EMPTY_MSG = {
  plan: 'Hiện không có thẻ đến hạn và chưa có bài mới phù hợp với ngôn ngữ/thời lượng này. Bạn có thể chọn thời lượng dài hơn, ngôn ngữ khác, luyện lại lỗi sai hoặc đưa từ trong sổ vào hàng học.',
  review: 'Không có thẻ nào đến hạn ôn lúc này.',
  practice: 'Không có lỗi sai nào đang mở để luyện lại.',
};

export function createSession(db, userId, body, now) {
  const { id, mode, language } = body;
  const minutes = Number(body.minutes);
  if (!UUID_RE.test(id ?? '')) throw new HttpError(400, 'Mã phiên không hợp lệ');
  if (!['plan', 'review', 'practice'].includes(mode)) throw new HttpError(400, 'Chế độ học không hợp lệ');
  if (!['ja', 'en', 'zh', 'mix'].includes(language)) throw new HttpError(400, 'Ngôn ngữ không hợp lệ');
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 180) throw new HttpError(400, 'Thời lượng phải từ 1 đến 180 phút');
  const existing = db.prepare('SELECT user_id FROM study_sessions WHERE id = ?').get(id);
  if (existing) {
    if (existing.user_id !== userId) throw new HttpError(409, 'Mã phiên đã tồn tại');
    return { id, duplicate: true };
  }
  const mistakeIds = Array.isArray(body.mistake_ids) ? body.mistake_ids.map(String).slice(0, 500) : null;
  const { steps, summary, est_minutes } = buildQueue(db, userId, { mode, language, minutes, mistakeIds }, now);
  if (!steps.length) throw new HttpError(409, EMPTY_MSG[mode], 'empty_queue');
  const tz = readSettings(db, userId).timezone;
  db.prepare("UPDATE study_sessions SET status = 'ended_early', ended_at = ?, updated_at = ? WHERE user_id = ? AND status IN ('active','paused')").run(now, now, userId);
  db.prepare(`INSERT INTO study_sessions (id, user_id, mode, language, budget_seconds, status, queue, position, counts_for_schedule, learning_day, started_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'active', ?, 0, ?, ?, ?, ?)`).run(id, userId, mode, language, minutes * 60, JSON.stringify(steps), body.counts_for_schedule ? 1 : 0, learningDay(now, tz), now, now);
  return { id, summary, est_minutes };
}

function publicStep(db, userId, sess, index, now) {
  const step = sess.queue[index];
  if (step.t === 'intro') {
    const l = getLesson(db, step.lesson);
    const ids = [...new Set(sess.queue.filter((s) => s.lesson === l.id && s.item).map((s) => s.item))];
    const brief = (id) => { const i = getItem(db, userId, id); return { term: i.term, reading: i.reading, language: i.language }; };
    return {
      index, t: 'intro',
      lesson: { id: l.id, title: l.title, level: l.level, language: l.language, situation: l.data.situation, goal: l.data.goal, lines: l.data.lines, source_title: l.source_title, source_type: l.source_type },
      focus: ids.map(brief), review: (l.data.review_item_ids ?? []).map(brief),
    };
  }
  const q = resolveQuestion(db, userId, step.key);
  const card = q.item && q.type !== 'open' ? getCard(db, userId, q.item.id, q.skill) : null;
  const kind = !q.item || q.type === 'open' ? 'none' : kindFor(sess, step, card, now);
  const hideReading = q.skill === 'reading';
  return {
    index, t: step.t, relearn: Boolean(step.relearn), kind,
    question: {
      type: q.type, skill: q.skill, category: q.category, prompt: q.prompt, options: q.options,
      language: q.language ?? q.item?.language,
      context: q.context && { text: q.context.text, reading: hideReading ? null : q.context.reading },
      item: q.item && { term: q.item.term, reading: hideReading ? null : q.item.reading, language: q.item.language, source_type: q.item.source_type },
      lesson: q.lesson,
    },
    card: card && { step: card.step, due_at: card.due_at },
  };
}

function sessionStats(db, sessionId) {
  const rows = db.prepare('SELECT result, kind, COUNT(*) AS n FROM attempts WHERE session_id = ? GROUP BY result, kind').all(sessionId);
  const sum = (f) => rows.filter(f).reduce((a, r) => a + r.n, 0);
  return {
    correct: sum((r) => r.result === 'correct'), wrong: sum((r) => r.result === 'wrong'), skipped: sum((r) => r.result === 'skipped'),
    self: sum((r) => r.result === 'self'), official: sum((r) => r.kind === 'official'), practice: sum((r) => r.kind === 'practice'),
    activated: db.prepare("SELECT COUNT(*) AS n FROM review_events e JOIN attempts a ON a.id = e.attempt_id WHERE a.session_id = ? AND e.prev_due_at IS NULL").get(sessionId).n,
  };
}

export function sessionView(db, userId, id, now) {
  const sess = loadSession(db, userId, id);
  const open = OPEN.includes(sess.status) && sess.position < sess.queue.length;
  const view = {
    session: {
      id: sess.id, mode: sess.mode, language: sess.language, status: sess.status, position: sess.position, total: sess.queue.length,
      budget_seconds: sess.budget_seconds, active_seconds: sess.active_seconds, counts_for_schedule: Boolean(sess.counts_for_schedule),
      started_at: sess.started_at, ended_at: sess.ended_at,
    },
    step: open ? publicStep(db, userId, sess, sess.position, now) : null,
    stats: sessionStats(db, sess.id),
  };
  if (!open) {
    const tz = readSettings(db, userId).timezone;
    const tomorrowEnd = dayStartUtc(addDays(learningDay(now, tz), 2), tz);
    view.next = {
      due_now: db.prepare('SELECT COUNT(*) AS n FROM cards WHERE user_id = ? AND due_at <= ?').get(userId, now).n,
      due_by_tomorrow: db.prepare('SELECT COUNT(*) AS n FROM cards WHERE user_id = ? AND due_at < ?').get(userId, tomorrowEnd).n,
    };
  }
  return view;
}

export function currentSession(db, userId) {
  const rows = db.prepare("SELECT id, queue, position, language, mode FROM study_sessions WHERE user_id = ? AND status IN ('active','paused') ORDER BY updated_at DESC").all(userId);
  const r = rows.find((s) => s.position < JSON.parse(s.queue).length);
  return r ? { id: r.id, position: r.position, total: JSON.parse(r.queue).length, language: r.language, mode: r.mode } : null;
}

export function advanceIntro(db, userId, id, index, now) {
  const sess = loadSession(db, userId, id);
  if (index < sess.position) return { position: sess.position };
  if (index !== sess.position || sess.queue[index]?.t !== 'intro') throw new HttpError(409, 'Bước này không còn là bước hiện tại', 'stale_step');
  if (!OPEN.includes(sess.status)) throw new HttpError(409, 'Phiên đã kết thúc');
  const position = index + 1;
  const status = position >= sess.queue.length ? 'completed' : sess.status;
  db.prepare('UPDATE study_sessions SET position = ?, status = ?, ended_at = CASE WHEN ? = \'completed\' THEN ? ELSE ended_at END, updated_at = ? WHERE id = ?').run(position, status, status, now, now, id);
  return { position };
}

export function revealStep(db, userId, id, index) {
  const sess = loadSession(db, userId, id);
  if (index !== sess.position || !OPEN.includes(sess.status)) throw new HttpError(409, 'Bước này không còn là bước hiện tại', 'stale_step');
  const q = resolveQuestion(db, userId, sess.queue[index].key);
  if (q.type !== 'recall') throw new HttpError(400, 'Câu này cần trả lời trước khi xem đáp án');
  return { answer: q.answer, explanation: q.explanation, context_vi: q.context?.vi ?? null };
}

export function setStatus(db, userId, id, status, now) {
  const sess = loadSession(db, userId, id);
  if (!['active', 'paused', 'ended_early'].includes(status)) throw new HttpError(400, 'Trạng thái không hợp lệ');
  if (!OPEN.includes(sess.status)) return { status: sess.status };
  db.prepare('UPDATE study_sessions SET status = ?, ended_at = ?, updated_at = ? WHERE id = ?').run(status, status === 'ended_early' ? now : null, now, id);
  return { status };
}

// Máy khách gửi tổng giây hoạt động (chỉ đếm khi tab hiện và có thao tác). Lấy giá trị lớn nhất để gửi lại không cộng dồn;
// chặn trên bằng thời gian thực đã trôi qua kể từ khi bắt đầu phiên.
export function updateTime(db, userId, id, seconds, now) {
  const sess = loadSession(db, userId, id);
  const s = Number(seconds);
  if (!Number.isFinite(s) || s < 0) throw new HttpError(400, 'Thời gian không hợp lệ');
  const capped = Math.min(Math.floor(s), Math.floor((now - sess.started_at) / 1000));
  const active = Math.max(sess.active_seconds, capped);
  db.prepare('UPDATE study_sessions SET active_seconds = ?, updated_at = ? WHERE id = ?').run(active, now, id);
  return { active_seconds: active };
}

// ---------- Trả lời ----------

function applyReview(db, userId, card, attemptId, rating, now, tz, day, activated) {
  const s = schedule(card.step, rating, now, tz);
  db.prepare('UPDATE cards SET step = ?, due_at = ?, state = ?, lapses = lapses + ?, reps = reps + 1, updated_at = ? WHERE id = ?')
    .run(s.step, s.dueAt, s.step >= 4 ? 'review' : 'learning', rating === 'again' ? 1 : 0, now, card.id);
  db.prepare(`INSERT INTO review_events (id, user_id, card_id, attempt_id, rating, prev_step, new_step, prev_due_at, new_due_at, scheduler, learning_day, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(crypto.randomUUID(), userId, card.id, attemptId, rating, card.step, s.step, activated ? null : card.due_at, s.dueAt, SCHEDULER, day, now);
  return { step: s.step, due_at: s.dueAt };
}

function answerText(q, response) {
  if (q.type === 'mcq') return response?.choice != null ? q.options[response.choice] : null;
  return response?.text || null;
}

function updateMistake(db, userId, q, attemptId, wrong, responseText, day, now) {
  const m = db.prepare('SELECT * FROM mistakes WHERE user_id = ? AND question_key = ?').get(userId, q.key);
  const correctAnswer = q.type === 'mcq' ? q.options[q.answer] : q.answer;
  if (wrong) {
    if (!m) {
      db.prepare(`INSERT INTO mistakes (id, user_id, question_key, item_id, skill, category, prompt, context, last_response, correct_answer, wrong_count, status, last_attempt_id, last_practiced_at, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'new', ?, ?, ?, ?)`)
        .run(crypto.randomUUID(), userId, q.key, q.item?.id ?? null, q.skill, q.category, q.prompt, q.context?.text ?? null, responseText, correctAnswer, attemptId, now, now, now);
    } else {
      db.prepare(`UPDATE mistakes SET wrong_count = wrong_count + 1, correct_count = 0, correct_days = '[]', status = 'practicing',
        reopened = CASE WHEN status = 'improved' THEN 1 ELSE reopened END, last_response = ?, correct_answer = ?, last_attempt_id = ?, last_practiced_at = ?, updated_at = ? WHERE id = ?`)
        .run(responseText, correctAnswer, attemptId, now, now, m.id);
    }
  } else if (m) {
    if (m.status === 'improved') {
      db.prepare('UPDATE mistakes SET last_practiced_at = ?, updated_at = ? WHERE id = ?').run(now, now, m.id);
      return;
    }
    // Mặc định: "đã cải thiện" sau 3 lần đúng trong ít nhất 2 ngày học khác nhau kể từ lần sai gần nhất
    const days = [...new Set([...JSON.parse(m.correct_days), day])];
    const count = m.correct_count + 1;
    const status = count >= 3 && days.length >= 2 ? 'improved' : 'practicing';
    db.prepare('UPDATE mistakes SET correct_count = ?, correct_days = ?, status = ?, last_attempt_id = ?, last_practiced_at = ?, updated_at = ? WHERE id = ?')
      .run(count, JSON.stringify(days), status, attemptId, now, now, m.id);
  }
}

function attemptResult(db, userId, a, duplicate) {
  const snap = JSON.parse(a.snapshot);
  const card = a.item_id && a.skill ? getCard(db, userId, a.item_id, a.skill) : null;
  const event = db.prepare('SELECT new_step, new_due_at FROM review_events WHERE attempt_id = ?').get(a.id);
  return {
    attempt_id: a.id, index: a.step_index, result: a.result, kind: a.kind, rating: a.rating, duplicate,
    type: snap.type, answer: snap.answer, options: snap.options,
    explanation: snap.explanation, samples: snap.samples, context_vi: snap.context?.vi ?? null,
    response: JSON.parse(a.response ?? 'null'),
    scheduled: event ? { step: event.new_step, due_at: event.new_due_at } : null,
    card: card && { step: card.step, due_at: card.due_at },
    can_adjust_rating: a.result === 'correct' && a.kind === 'official' && snap.type === 'mcq',
  };
}

export function answerStep(db, userId, sessionId, index, body, now) {
  const sess = loadSession(db, userId, sessionId);
  const prior = db.prepare('SELECT * FROM attempts WHERE session_id = ? AND step_index = ?').get(sess.id, index);
  if (prior) return attemptResult(db, userId, prior, true); // gửi lại do mạng: trả kết quả cũ, không ghi thêm
  const attemptId = body.attempt_id;
  if (!UUID_RE.test(attemptId ?? '')) throw new HttpError(400, 'Mã lượt trả lời không hợp lệ');
  if (db.prepare('SELECT 1 FROM attempts WHERE id = ?').get(attemptId)) throw new HttpError(409, 'Mã lượt trả lời đã được dùng');
  if (!OPEN.includes(sess.status)) throw new HttpError(409, 'Phiên đã kết thúc');
  if (index !== sess.position) throw new HttpError(409, 'Bước này không còn là bước hiện tại. Hãy tải lại phiên.', 'stale_step');
  const step = sess.queue[index];
  if (!step || step.t === 'intro') throw new HttpError(400, 'Bước này không cần trả lời');

  const tz = readSettings(db, userId).timezone;
  const day = learningDay(now, tz);
  const q = resolveQuestion(db, userId, step.key);
  const resp = body.response ?? {};
  let result, rating = null, response;
  if (resp.skip) {
    result = 'skipped';
    response = { skip: true };
  } else if (q.type === 'mcq') {
    const choice = resp.choice;
    if (!Number.isInteger(choice) || choice < 0 || choice >= q.options.length) throw new HttpError(400, 'Hãy chọn một đáp án');
    result = choice === q.answer ? 'correct' : 'wrong';
    // Sai khách quan luôn tính là "Quên hoàn toàn", không thể tự đánh giá thành nhớ.
    rating = result === 'wrong' ? 'again' : ['hard', 'good', 'easy'].includes(body.rating) ? body.rating : 'good';
    response = { choice };
  } else if (q.type === 'recall') {
    if (!RATINGS.includes(body.rating)) throw new HttpError(400, 'Hãy chọn mức nhớ');
    rating = body.rating;
    result = 'self';
    response = { text: String(resp.text ?? '').slice(0, 2000) };
  } else {
    const text = String(resp.text ?? '').trim();
    if (!text) throw new HttpError(400, 'Hãy viết câu trả lời trước khi lưu');
    if (text.length > 4000) throw new HttpError(400, 'Bài viết tối đa 4.000 ký tự');
    result = 'self';
    response = { text };
  }

  let card = q.item && q.type !== 'open' ? getCard(db, userId, q.item.id, q.skill) : null;
  let kind = 'none';
  let activated = false;
  if (rating) {
    kind = kindFor(sess, step, card, now);
    if (kind === 'activate') {
      const id = crypto.randomUUID();
      db.prepare('INSERT INTO cards (id, user_id, item_id, skill, step, due_at, scheduler, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?)')
        .run(id, userId, q.item.id, q.skill, now, SCHEDULER, now, now);
      card = getCard(db, userId, q.item.id, q.skill);
      kind = 'official';
      activated = true;
    }
  }
  const snapshot = {
    type: q.type, prompt: q.prompt, options: q.options, answer: q.answer, explanation: q.explanation, samples: q.samples, context: q.context, version: q.version,
    item: q.item && { id: q.item.id, term: q.item.term, reading: q.item.reading, meaning_vi: q.item.meaning_vi, version: q.item.version },
  };
  db.prepare(`INSERT INTO attempts (id, user_id, session_id, step_index, question_key, question_id, question_version, item_id, skill, category, kind, result, rating, response, snapshot, learning_day, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(attemptId, userId, sess.id, index, q.key, q.id, q.version, q.item?.id ?? null, q.type === 'open' ? null : q.skill, q.category, kind, result, rating, JSON.stringify(response), JSON.stringify(snapshot), day, now);

  if (kind === 'official' && card) applyReview(db, userId, card, attemptId, rating, now, tz, day, activated);
  if (q.type !== 'open' && result !== 'skipped') {
    const wrong = result === 'wrong' || rating === 'again';
    updateMistake(db, userId, q, attemptId, wrong, wrong && rating === 'again' && result === 'self' ? (response.text || '(tự đánh giá: Quên hoàn toàn)') : answerText(q, response), day, now);
  }

  // Câu sai quay lại sau ít nhất RELEARN_GAP bước khác, tối đa một lần cho mỗi câu trong phiên.
  const queue = sess.queue;
  if (rating === 'again' && !step.relearn && !queue.slice(index + 1).some((s) => s.key === step.key && s.relearn)) {
    const t = sess.mode === 'practice' ? 'practice' : 'review';
    queue.splice(Math.min(queue.length, index + 1 + RELEARN_GAP), 0, { t, key: step.key, item: step.item, skill: step.skill, relearn: true, ...(card ? { card: card.id } : {}) });
  }
  const position = index + 1;
  const status = position >= queue.length ? 'completed' : sess.status;
  db.prepare('UPDATE study_sessions SET queue = ?, position = ?, status = ?, ended_at = ?, updated_at = ? WHERE id = ?')
    .run(JSON.stringify(queue), position, status, status === 'completed' ? now : null, now, sess.id);

  return attemptResult(db, userId, db.prepare('SELECT * FROM attempts WHERE id = ?').get(attemptId), false);
}

// Với câu trắc nghiệm đúng trong lượt chính thức, người học có thể đổi mức nhớ (Khó nhớ/Nhớ được/Thành thạo)
// miễn là thẻ chưa có lượt ôn mới hơn. Tính lại từ trạng thái trước lượt đó, tại thời điểm làm bài.
export function adjustRating(db, userId, attemptId, rating) {
  const a = db.prepare('SELECT * FROM attempts WHERE id = ? AND user_id = ?').get(attemptId, userId);
  if (!a) throw new HttpError(404, 'Không tìm thấy lượt trả lời');
  if (!['hard', 'good', 'easy'].includes(rating)) throw new HttpError(400, 'Mức nhớ không hợp lệ');
  if (a.result !== 'correct' || a.kind !== 'official') throw new HttpError(409, 'Chỉ đổi mức nhớ cho câu trả lời đúng trong lượt chính thức');
  const ev = db.prepare('SELECT * FROM review_events WHERE attempt_id = ?').get(a.id);
  const latest = db.prepare('SELECT id FROM review_events WHERE card_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1').get(ev.card_id);
  if (latest.id !== ev.id) throw new HttpError(409, 'Thẻ đã có lượt ôn mới hơn nên không đổi được mức nhớ của lượt này');
  const tz = readSettings(db, userId).timezone;
  const s = schedule(ev.prev_step, rating, a.created_at, tz);
  db.prepare('UPDATE cards SET step = ?, due_at = ?, state = ?, updated_at = ? WHERE id = ?').run(s.step, s.dueAt, s.step >= 4 ? 'review' : 'learning', a.created_at, ev.card_id);
  db.prepare('UPDATE review_events SET rating = ?, new_step = ?, new_due_at = ? WHERE id = ?').run(rating, s.step, s.dueAt, ev.id);
  db.prepare('UPDATE attempts SET rating = ? WHERE id = ?').run(rating, a.id);
  return { rating, scheduled: { step: s.step, due_at: s.dueAt } };
}
