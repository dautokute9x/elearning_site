import { seedSampleContent } from './seed.js';

// Mỗi phần tử là một migration; chỉ thêm vào cuối, không sửa migration đã phát hành.
export const MIGRATIONS = [
  `
  CREATE TABLE users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE auth_sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE settings (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    data TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
  -- owner_id NULL = học liệu dùng chung (dữ liệu mẫu); có owner_id = học liệu cá nhân
  CREATE TABLE items (
    id TEXT PRIMARY KEY,
    owner_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    language TEXT NOT NULL CHECK (language IN ('ja','en','zh')),
    kind TEXT NOT NULL DEFAULT 'vocab',
    term TEXT NOT NULL,
    reading TEXT,
    meaning_vi TEXT NOT NULL,
    part_of_speech TEXT,
    level TEXT,
    level_scheme TEXT,
    topic TEXT,
    sense_key TEXT,
    nuance TEXT,
    collocations TEXT,
    example TEXT,
    example_vi TEXT,
    source_type TEXT NOT NULL CHECK (source_type IN ('sample','user','ai','verified')),
    source_title TEXT,
    source_locator TEXT,
    version INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX items_owner_lang ON items(owner_id, language);
  -- Ghi chú cá nhân và hàng chờ học mới, tách khỏi nội dung dùng chung
  CREATE TABLE user_items (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    note TEXT,
    queued_at INTEGER,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, item_id)
  );
  CREATE TABLE lessons (
    id TEXT PRIMARY KEY,
    language TEXT NOT NULL,
    ord INTEGER NOT NULL,
    title TEXT NOT NULL,
    level TEXT,
    est_minutes INTEGER NOT NULL,
    data TEXT NOT NULL,
    source_type TEXT NOT NULL,
    source_title TEXT,
    version INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE questions (
    id TEXT PRIMARY KEY,
    lesson_id TEXT REFERENCES lessons(id),
    ord INTEGER NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('mcq','recall','open')),
    skill TEXT NOT NULL,
    category TEXT NOT NULL,
    focus_item_id TEXT REFERENCES items(id),
    context_line INTEGER,
    data TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1
  );
  CREATE INDEX questions_focus ON questions(focus_item_id, skill);
  -- Thẻ ôn = một mục kiến thức + một kỹ năng; chỉ tạo khi kích hoạt (không tạo khi lưu vào sổ)
  CREATE TABLE cards (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    skill TEXT NOT NULL,
    step INTEGER NOT NULL,
    due_at INTEGER NOT NULL,
    state TEXT NOT NULL DEFAULT 'learning' CHECK (state IN ('learning','review','suspended')),
    lapses INTEGER NOT NULL DEFAULT 0,
    reps INTEGER NOT NULL DEFAULT 0,
    scheduler TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE (user_id, item_id, skill)
  );
  CREATE INDEX cards_due ON cards(user_id, due_at);
  CREATE TABLE study_sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    mode TEXT NOT NULL CHECK (mode IN ('plan','review','practice')),
    language TEXT NOT NULL,
    budget_seconds INTEGER NOT NULL,
    active_seconds INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL CHECK (status IN ('active','paused','ended_early','completed')),
    queue TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0,
    counts_for_schedule INTEGER NOT NULL DEFAULT 0,
    learning_day TEXT NOT NULL,
    started_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    ended_at INTEGER
  );
  CREATE INDEX sessions_user ON study_sessions(user_id, learning_day);
  -- Lượt trả lời: id do máy khách tạo (ổn định khi gửi lại); mỗi bước của phiên chỉ có một lượt
  CREATE TABLE attempts (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    session_id TEXT NOT NULL REFERENCES study_sessions(id) ON DELETE CASCADE,
    step_index INTEGER NOT NULL,
    question_key TEXT NOT NULL,
    question_id TEXT,
    question_version INTEGER,
    item_id TEXT,
    skill TEXT,
    category TEXT,
    kind TEXT NOT NULL CHECK (kind IN ('official','practice','none')),
    result TEXT NOT NULL CHECK (result IN ('correct','wrong','skipped','self')),
    rating TEXT,
    response TEXT,
    snapshot TEXT NOT NULL,
    learning_day TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    UNIQUE (session_id, step_index)
  );
  CREATE INDEX attempts_user ON attempts(user_id, created_at);
  -- Mỗi cặp lượt trả lời–thẻ tối đa một sự kiện ôn chính thức
  CREATE TABLE review_events (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
    attempt_id TEXT NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
    rating TEXT NOT NULL,
    prev_step INTEGER NOT NULL,
    new_step INTEGER NOT NULL,
    prev_due_at INTEGER,
    new_due_at INTEGER NOT NULL,
    scheduler TEXT NOT NULL,
    learning_day TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    UNIQUE (attempt_id, card_id)
  );
  CREATE INDEX review_events_card ON review_events(card_id, created_at);
  CREATE TABLE mistakes (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    question_key TEXT NOT NULL,
    item_id TEXT,
    skill TEXT,
    category TEXT NOT NULL,
    prompt TEXT,
    context TEXT,
    last_response TEXT,
    correct_answer TEXT,
    wrong_count INTEGER NOT NULL DEFAULT 0,
    correct_count INTEGER NOT NULL DEFAULT 0,
    correct_days TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL CHECK (status IN ('new','practicing','improved')),
    reopened INTEGER NOT NULL DEFAULT 0,
    last_attempt_id TEXT,
    last_practiced_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE (user_id, question_key)
  );
  `,
  // 2: nguồn của nghĩa tiếng Việt. NULL = theo học liệu/người học; 'ai' = AI soạn, chưa kiểm tra
  `ALTER TABLE items ADD COLUMN meaning_source TEXT CHECK (meaning_source IN ('ai'));`,
  // 3: kết quả AI. user_id NULL không xảy ra; cache_key khác NULL = giải thích dùng chung (không cá nhân hóa).
  `
  CREATE TABLE ai_results (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('explain','feedback')),
    cache_key TEXT UNIQUE,
    request TEXT NOT NULL,
    prompt_version TEXT NOT NULL,
    model TEXT NOT NULL,
    output TEXT,
    status TEXT NOT NULL CHECK (status IN ('ok','failed')),
    error TEXT,
    input_tokens INTEGER,
    output_tokens INTEGER,
    rating TEXT CHECK (rating IN ('helpful','not_helpful')),
    learning_day TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX ai_results_user ON ai_results(user_id, learning_day);
  `,
];

export function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

// Chạy migration còn thiếu và nạp/cập nhật dữ liệu mẫu. Dùng chung cho node:sqlite và sql.js (trình duyệt).
export function migrate(db) {
  const current = db.prepare('PRAGMA user_version').get().user_version;
  for (let v = current; v < MIGRATIONS.length; v++) {
    tx(db, () => {
      db.exec(MIGRATIONS[v]);
      db.exec(`PRAGMA user_version = ${v + 1}`);
    });
  }
  tx(db, () => seedSampleContent(db));
}
