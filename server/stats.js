import { readSettings, LANGS } from './settings.js';
import { learningDay, dayStartUtc, addDays, weekdayMon0 } from './time.js';
import { isRecallEstimated, RECALL_RULE } from './srs.js';
import { currentSession, EST_MIN } from './study.js';

const MIN_GRADED_FOR_WEAKNESS = 10;

function recallEstimates(db, userId) {
  // Một truy vấn cho mọi thẻ, kèm 3 lượt ôn gần nhất của mỗi thẻ (không truy vấn riêng từng thẻ).
  const cards = db.prepare(`SELECT c.item_id, c.skill, c.step, i.language,
      (SELECT json_group_array(json_object('rating', rating, 'learning_day', learning_day) ORDER BY created_at DESC, rid DESC)
        FROM (SELECT rating, learning_day, created_at, rowid AS rid FROM review_events WHERE card_id = c.id ORDER BY created_at DESC, rowid DESC LIMIT 3)) AS events
    FROM cards c JOIN items i ON i.id = c.item_id WHERE c.user_id = ? AND c.step >= 4`).all(userId);
  const out = Object.fromEntries(LANGS.map((l) => [l, {}]));
  for (const c of cards) {
    if (!isRecallEstimated(c.step, JSON.parse(c.events))) continue;
    (out[c.language][c.skill] ??= new Set()).add(c.item_id);
  }
  for (const l of LANGS) for (const k of Object.keys(out[l])) out[l][k] = out[l][k].size;
  return out;
}

function secondsByDay(db, userId, from, to) {
  return db.prepare('SELECT learning_day AS day, language, SUM(active_seconds) AS sec FROM study_sessions WHERE user_id = ? AND learning_day BETWEEN ? AND ? GROUP BY learning_day, language').all(userId, from, to);
}

function dueCounts(db, userId, now, todayStart, tomorrowStart) {
  const rows = db.prepare(`SELECT i.language,
      SUM(c.due_at <= ?) AS due_now, SUM(c.due_at < ?) AS overdue, SUM(c.due_at > ? AND c.due_at < ?) AS later_today, COUNT(*) AS cards
    FROM cards c JOIN items i ON i.id = c.item_id WHERE c.user_id = ? AND c.state != 'suspended' GROUP BY i.language`).all(now, todayStart, now, tomorrowStart, userId);
  const by = Object.fromEntries(LANGS.map((l) => [l, { due_now: 0, overdue: 0, later_today: 0, cards: 0 }]));
  for (const r of rows) by[r.language] = { due_now: r.due_now ?? 0, overdue: r.overdue ?? 0, later_today: r.later_today ?? 0, cards: r.cards };
  const total = (k) => LANGS.reduce((a, l) => a + by[l][k], 0);
  return { by_language: by, due_now: total('due_now'), overdue: total('overdue'), later_today: total('later_today'), cards: total('cards') };
}

function weekInfo(db, userId, today) {
  const monday = addDays(today, -weekdayMon0(today));
  const rows = secondsByDay(db, userId, monday, addDays(monday, 6));
  const days = Array.from({ length: 7 }, (_, i) => {
    const day = addDays(monday, i);
    const sec = rows.filter((r) => r.day === day).reduce((a, r) => a + r.sec, 0);
    return { day, minutes: Math.round(sec / 60), studied: sec > 0 };
  });
  const byLang = Object.fromEntries(LANGS.map((l) => [l, Math.round(rows.filter((r) => r.language === l).reduce((a, r) => a + r.sec, 0) / 60)]));
  byLang.mix = Math.round(rows.filter((r) => r.language === 'mix').reduce((a, r) => a + r.sec, 0) / 60);
  return { monday, days, by_language: byLang };
}

function weeklyTargets(settings) {
  const studyDays = 7 - settings.rest_days.length;
  const weekly = settings.daily_minutes * studyDays;
  return { study_days: studyDays, weekly_minutes: weekly, by_language: Object.fromEntries(LANGS.map((l) => [l, Math.round((weekly * settings.weights[l]) / 100)])) };
}

export function dashboard(db, userId, now) {
  const s = readSettings(db, userId);
  const tz = s.timezone;
  const today = learningDay(now, tz);
  const todayStart = dayStartUtc(today, tz);
  const tomorrowStart = dayStartUtc(addDays(today, 1), tz);
  const week = weekInfo(db, userId, today);
  const targets = weeklyTargets(s);

  // Gợi ý ngôn ngữ: ngôn ngữ còn thiếu nhiều phút nhất so với tỷ trọng tuần (chỉ là gợi ý, có thể đổi).
  let suggested = s.preferred_language;
  let bestGap = -Infinity;
  for (const l of LANGS) {
    if (!s.weights[l]) continue;
    const gap = targets.by_language[l] - week.by_language[l];
    if (gap > bestGap) { bestGap = gap; suggested = l; }
  }

  const library = db.prepare('SELECT language, source_type, COUNT(*) AS n FROM items WHERE owner_id IS NULL OR owner_id = ? GROUP BY language, source_type').all(userId);
  const touched = db.prepare("SELECT i.language, COUNT(DISTINCT a.item_id) AS n FROM attempts a JOIN items i ON i.id = a.item_id WHERE a.user_id = ? AND a.result != 'skipped' GROUP BY i.language").all(userId);
  const learning = db.prepare('SELECT i.language, COUNT(DISTINCT c.item_id) AS n FROM cards c JOIN items i ON i.id = c.item_id WHERE c.user_id = ? GROUP BY i.language').all(userId);
  const recall = recallEstimates(db, userId);
  const pick = (rows, l) => rows.find((r) => r.language === l)?.n ?? 0;
  const languages = Object.fromEntries(LANGS.map((l) => [l, {
    library: library.filter((r) => r.language === l).reduce((a, r) => a + r.n, 0),
    library_sample: library.filter((r) => r.language === l && r.source_type === 'sample').reduce((a, r) => a + r.n, 0),
    touched: pick(touched, l), learning: pick(learning, l), recall_estimated: recall[l],
  }]));

  const graded = db.prepare("SELECT result, COUNT(*) AS n FROM attempts WHERE user_id = ? AND result IN ('correct','wrong') GROUP BY result").all(userId);
  const correct = graded.find((r) => r.result === 'correct')?.n ?? 0;
  const wrong = graded.find((r) => r.result === 'wrong')?.n ?? 0;
  const weakRows = db.prepare("SELECT category, COUNT(*) AS open, SUM(wrong_count) AS wrong_total FROM mistakes WHERE user_id = ? AND status != 'improved' GROUP BY category ORDER BY wrong_total DESC").all(userId);

  let exam = null;
  if (s.exam_date) {
    const daysLeft = Math.round((Date.parse(s.exam_date) - Date.parse(today)) / 86400000);
    exam = { date: s.exam_date, name: s.exam_name, days_left: daysLeft, past: daysLeft < 0 };
  }

  return {
    today, is_rest_day: s.rest_days.includes(weekdayMon0(today)),
    minutes_today: week.days.find((d) => d.day === today)?.minutes ?? 0,
    daily_target: s.daily_minutes, suggested_language: suggested,
    open_session: currentSession(db, userId),
    due: dueCounts(db, userId, now, todayStart, tomorrowStart),
    new_per_session: s.new_per_session,
    languages, week, targets,
    accuracy: { correct, wrong, denominator: correct + wrong },
    weakness: { enough_data: correct + wrong >= MIN_GRADED_FOR_WEAKNESS, graded: correct + wrong, min_required: MIN_GRADED_FOR_WEAKNESS, categories: weakRows },
    open_mistakes: weakRows.reduce((a, r) => a + r.open, 0),
    exam, recall_rule: RECALL_RULE,
  };
}

export function progress(db, userId, now) {
  const s = readSettings(db, userId);
  const today = learningDay(now, s.timezone);
  const from = addDays(today, -13);
  const rows = secondsByDay(db, userId, from, today);
  const daily = Array.from({ length: 14 }, (_, i) => {
    const day = addDays(from, i);
    return { day, minutes: Math.round(rows.filter((r) => r.day === day).reduce((a, r) => a + r.sec, 0) / 60) };
  });
  const totals = db.prepare('SELECT COALESCE(SUM(active_seconds), 0) AS sec, SUM(active_seconds > 0) AS sessions FROM study_sessions WHERE user_id = ?').get(userId);
  const studyDays = db.prepare('SELECT COUNT(DISTINCT learning_day) AS n FROM study_sessions WHERE user_id = ? AND active_seconds > 0').get(userId).n;
  const byCategory = db.prepare(`SELECT category, SUM(result = 'correct') AS correct, SUM(result = 'wrong') AS wrong, SUM(result = 'skipped') AS skipped
    FROM attempts WHERE user_id = ? AND result IN ('correct','wrong','skipped') GROUP BY category`).all(userId);
  const selfRatings = db.prepare("SELECT rating, COUNT(*) AS n FROM attempts WHERE user_id = ? AND result = 'self' AND rating IS NOT NULL GROUP BY rating").all(userId);
  const openWritten = db.prepare("SELECT COUNT(*) AS n FROM attempts WHERE user_id = ? AND result = 'self' AND rating IS NULL").get(userId).n;
  const cards = db.prepare('SELECT state, COUNT(*) AS n FROM cards WHERE user_id = ? GROUP BY state').all(userId);
  const items = db.prepare('SELECT COUNT(DISTINCT item_id) AS n FROM cards WHERE user_id = ?').get(userId).n;
  const mistakes = db.prepare('SELECT status, COUNT(*) AS n FROM mistakes WHERE user_id = ? GROUP BY status').all(userId);
  return {
    daily, total_minutes: Math.round(totals.sec / 60), sessions: totals.sessions ?? 0, study_days: studyDays,
    accuracy_by_category: byCategory, self_ratings: selfRatings, open_written: openWritten,
    cards: { by_state: cards, total: cards.reduce((a, r) => a + r.n, 0), items },
    recall_estimated: recallEstimates(db, userId), recall_rule: RECALL_RULE, mistakes,
  };
}

export function planner(db, userId, now) {
  const s = readSettings(db, userId);
  const tz = s.timezone;
  const today = learningDay(now, tz);
  const todayStart = dayStartUtc(today, tz);
  const q = db.prepare("SELECT COUNT(*) AS n FROM cards WHERE user_id = ? AND state != 'suspended' AND due_at >= ? AND due_at < ?");
  const overdue = db.prepare("SELECT COUNT(*) AS n FROM cards WHERE user_id = ? AND state != 'suspended' AND due_at < ?").get(userId, todayStart).n;
  const forecast = Array.from({ length: 7 }, (_, i) => {
    const day = addDays(today, i);
    return { day, due: q.get(userId, dayStartUtc(day, tz), dayStartUtc(addDays(day, 1), tz)).n, rest: s.rest_days.includes(weekdayMon0(day)) };
  });
  const dueNow = db.prepare("SELECT COUNT(*) AS n FROM cards WHERE user_id = ? AND state != 'suspended' AND due_at <= ?").get(userId, now).n;
  const reviewsPerDay = Math.floor(s.daily_minutes / EST_MIN.review);
  return {
    settings: s, today, targets: weeklyTargets(s), week: weekInfo(db, userId, today),
    overdue, due_now: dueNow, forecast,
    review_minutes_needed: dueNow * EST_MIN.review,
    // Ước tính số ngày học để xử lý phần đang đến hạn với thời lượng hiện tại; hạn ôn gốc không bị sửa.
    backlog_days: dueNow ? Math.ceil(dueNow / reviewsPerDay) : 0,
  };
}

export function lessonsFor(db, userId, language) {
  return db.prepare(`SELECT l.id, l.title, l.level, l.est_minutes, l.source_type, l.source_title,
      (SELECT COUNT(*) FROM questions q WHERE q.lesson_id = l.id) AS questions,
      (SELECT COUNT(*) FROM questions q WHERE q.lesson_id = l.id AND EXISTS (SELECT 1 FROM attempts a WHERE a.user_id = ? AND a.question_id = q.id AND a.result != 'skipped')) AS done
    FROM lessons l WHERE l.language = ? ORDER BY l.ord`).all(userId, language)
    .map((l) => ({ ...l, status: l.done === 0 ? 'not_started' : l.done >= l.questions ? 'completed' : 'in_progress' }));
}

export function listMistakes(db, userId, { status, category, language }) {
  const where = ['m.user_id = ?'];
  const args = [userId];
  if (status === 'open') where.push("m.status != 'improved'");
  else if (['new', 'practicing', 'improved'].includes(status)) { where.push('m.status = ?'); args.push(status); }
  if (category) { where.push('m.category = ?'); args.push(String(category)); }
  if (LANGS.includes(language)) { where.push('i.language = ?'); args.push(language); }
  return db.prepare(`SELECT m.*, i.term, i.reading, i.language FROM mistakes m LEFT JOIN items i ON i.id = m.item_id
    WHERE ${where.join(' AND ')} ORDER BY (m.status = 'improved') ASC, m.wrong_count DESC, m.updated_at DESC LIMIT 500`).all(...args)
    .map((m) => ({ ...m, correct_days: JSON.parse(m.correct_days) }));
}
