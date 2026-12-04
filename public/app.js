// MY LANGUAGE ACADEMY — giao diện một trang, không cần bước build.
// Mọi nội dung được dựng bằng DOM API (textContent), không chèn HTML từ dữ liệu.

const LANG = {
  ja: { name: 'Tiếng Nhật', short: 'Nhật', tag: 'ja', tts: 'ja-JP' },
  en: { name: 'Tiếng Anh', short: 'Anh', tag: 'en', tts: 'en-US' },
  zh: { name: 'Tiếng Trung', short: 'Trung', tag: 'zh-CN', tts: 'zh-CN' },
  mix: { name: 'Ôn hỗn hợp', short: 'Hỗn hợp', tag: 'vi' },
};
const RATING = {
  again: ['Quên hoàn toàn', 'Ôn lại sau 10 phút'],
  hard: ['Khó nhớ', 'Nhớ được nhưng chật vật'],
  good: ['Nhớ được', 'Nhớ đúng, hơi nghĩ'],
  easy: ['Thành thạo', 'Nhớ ngay, chắc chắn'],
};
const CATEGORY = { vocab: 'Từ vựng', reading: 'Cách đọc / phiên âm', kanji: 'Kanji', grammar: 'Ngữ pháp', pronunciation: 'Phát âm', reading_comp: 'Đọc hiểu', listening: 'Nghe', translation: 'Dịch' };
const SKILL = { meaning: 'Nghĩa', reading: 'Cách đọc', usage: 'Cách dùng', write: 'Viết' };
const MISTAKE_STATUS = { new: 'Mới phát hiện', practicing: 'Đang luyện', improved: 'Đã cải thiện' };
const KIND = {
  activate: ['Học mới', 'Lượt trả lời đầu tiên sẽ tạo thẻ ôn cho kiến thức này.'],
  official: ['Ôn chính thức', 'Kết quả được tính vào lịch ôn.'],
  practice: ['Luyện thêm', 'Lưu lỗi sai và thống kê nhưng không đổi hạn ôn.'],
  none: ['Vận dụng', 'Không tính vào lịch ôn.'],
};
const WEEKDAYS = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ nhật'];
const DURATIONS = [5, 10, 15, 30, 60];
const IDLE_SECONDS = 120;

const state = { user: null, settings: null, registrationOpen: false };
let cleanups = [];
let renderToken = 0;

// ---------- Tiện ích ----------
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k in el && !k.includes('-') && k !== 'list' && k !== 'form') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : String(kid));
  return el;
}
const t = (text, lang) => h('span', { lang: LANG[lang]?.tag ?? lang }, text);

class ApiError extends Error { constructor(status, message, code) { super(message); this.status = status; this.code = code; } }
async function api(path, { method = 'GET', body, keepalive } = {}) {
  let res;
  try {
    res = await fetch(path, { method, credentials: 'same-origin', keepalive, headers: method === 'GET' ? {} : { 'Content-Type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify(body ?? {}) });
  } catch {
    throw new ApiError(0, 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại — phần bạn đang làm vẫn còn trên màn hình.');
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !path.startsWith('/api/auth')) { state.user = null; go('#/login'); }
  if (!res.ok) throw new ApiError(res.status, data.error || `Lỗi ${res.status}`, data.code);
  return data;
}

function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const x = [...b].map((n) => n.toString(16).padStart(2, '0')).join('');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* bộ nhớ trình duyệt bị chặn: bỏ qua */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* bỏ qua */ } },
};
function go(hash) { if (location.hash !== hash) location.hash = hash; else render(); }
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove('show'), 3500);
}
function fmtDue(ms) {
  const tz = state.settings?.timezone || 'Asia/Tokyo';
  return new Intl.DateTimeFormat('vi-VN', { timeZone: tz, weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(ms));
}
const fmtDay = (day) => { const [y, m, d] = day.split('-'); return `${d}/${m}`; };
const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '—');

function errorBox(err, retry) {
  return h('div', { class: 'card warn', role: 'alert' }, h('p', { class: 'error' }, err.message || String(err)), retry && h('button', { class: 'btn secondary', type: 'button', onclick: retry }, 'Thử lại'));
}
function notImplemented(title, detail) {
  return h('div', { class: 'card' }, h('div', { class: 'spread' }, h('h3', null, title), h('span', { class: 'badge gray' }, 'Chưa triển khai')), detail && h('p', { class: 'muted small' }, detail));
}
function speakButton(text, lang) {
  if (!('speechSynthesis' in window) || !LANG[lang]?.tts) return null;
  return h('button', {
    class: 'btn ghost sm', type: 'button', title: 'Đọc bằng giọng máy của trình duyệt (không phải audio gốc)',
    onclick: () => { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.lang = LANG[lang].tts; speechSynthesis.speak(u); },
  }, icon(ICONS.speaker), 'Giọng máy');
}
const aiBadge = () => h('span', { class: 'badge coral', title: 'Nghĩa do AI soạn, chưa được kiểm tra. Sửa nghĩa trong mục từ để bỏ nhãn này.' }, 'Nghĩa AI soạn, chưa kiểm tra');
function download(name, text) {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' })), download: name });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const csvCell = (v) => { const t = v == null ? '' : String(v); return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
const toCsv = (rows) => '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
const CONFIDENCE = { high: 'AI tự tin cao', medium: 'AI chưa thật chắc', low: 'AI không chắc' };
const aiOutBadge = () => h('span', { class: 'badge coral', title: 'Nội dung do AI tạo. Có thể sai; không thay cho giáo trình.' }, 'AI tạo, có thể sai');

// Khung bọc một kết quả AI: nhãn nguồn, mức tự tin, nút báo góp ý chưa phù hợp.
function aiCard(title, id, confidence, ...body) {
  const note = h('span', { class: 'small muted' });
  const flag = h('button', { class: 'btn ghost sm', type: 'button', onclick: async () => {
    flag.disabled = true;
    try { await api(`/api/ai/results/${id}/rating`, { method: 'POST', body: { rating: 'not_helpful' } }); note.textContent = 'Đã ghi nhận. Góp ý này không làm đổi điểm hay lịch ôn của bạn.'; }
    catch (e) { flag.disabled = false; note.textContent = e.message; }
  } }, 'Góp ý chưa phù hợp');
  return h('div', { class: 'card soft' },
    h('div', { class: 'spread' }, h('h3', null, title), h('span', { class: 'row' }, aiOutBadge(), confidence && h('span', { class: 'badge gray' }, CONFIDENCE[confidence] ?? confidence))),
    body, h('div', { class: 'row' }, flag, note));
}

// Nút gọi AI: tự xử lý trạng thái chưa cấu hình, hết hạn mức và lỗi mạng.
function aiButton(label, path, render, { cls = 'btn secondary sm' } = {}) {
  const out = h('div', { 'aria-live': 'polite' });
  const btn = h('button', { class: cls, type: 'button', onclick: async () => {
    btn.disabled = true;
    out.replaceChildren(h('p', { class: 'muted small' }, 'Đang hỏi AI…'));
    try {
      const r = await api(path, { method: 'POST' });
      out.replaceChildren(...[render(r), r.cached && h('p', { class: 'hint' }, 'Kết quả đã lưu trước đó, không gọi lại AI.')].filter(Boolean));
    } catch (e) {
      btn.disabled = false;
      const hint = e.code === 'ai_unconfigured' ? 'Máy chủ chưa có khóa AI. Mọi phần khác vẫn dùng bình thường.'
        : e.status === 404 ? 'Bản thử trong trình duyệt không có AI. Hãy chạy bản máy chủ (npm start) với khóa AI.' : null;
      out.replaceChildren(h('div', { class: 'card warn', role: 'alert' }, h('p', { class: 'error' }, hint ?? e.message), hint && h('p', { class: 'small' }, e.message)));
    }
  } }, label);
  return h('div', null, h('div', { class: 'row' }, btn), out);
}

const explainView = (r) => aiCard('AI giải thích', r.id, r.output.confidence,
  h('p', null, r.output.summary),
  h('p', null, h('strong', null, 'Cách dùng: '), r.output.usage),
  r.output.examples.length > 0 && h('ul', null, r.output.examples.map((e) => h('li', null, h('span', { class: 'target' }, e.target), h('br'), h('span', { class: 'vi small' }, e.vi)))),
  r.output.confusable.length > 0 && h('p', { class: 'small' }, h('strong', null, 'Dễ nhầm: '), r.output.confusable.map((c) => `${c.term} — ${c.note}`).join('; ')));

const feedbackView = (r) => aiCard('AI nhận xét bài viết', r.id, r.output.confidence,
  h('p', null, r.output.overall),
  h('p', { class: 'small' }, r.output.acceptable ? 'AI cho rằng bài của bạn chấp nhận được.' : 'AI cho rằng bài còn chỗ cần sửa.'),
  r.output.corrections.length > 0 && h('div', { class: 'table-wrap ai-corrections' }, h('table', null,
    h('thead', null, h('tr', null, ['Chỗ bạn viết', 'Sửa thành', 'Lý do'].map((x) => h('th', null, x)))),
    h('tbody', null, r.output.corrections.map((c) => h('tr', null, h('td', { class: 'target' }, c.original), h('td', { class: 'target' }, c.fixed), h('td', null, c.reason)))))),
  h('p', null, h('strong', null, 'Bản tự nhiên hơn: '), h('span', { class: 'target' }, r.output.natural)),
  h('p', null, h('strong', null, 'Luyện lại: '), r.output.practice),
  r.output.uncertain && h('p', { class: 'small muted' }, `AI chưa chắc: ${r.output.uncertain}`),
  h('p', { class: 'hint' }, 'Nhận xét này không tính vào điểm, không đổi lịch ôn và không tạo lỗi sai.'));

function sourceBadge(sourceType) {
  return sourceType === 'sample' ? h('span', { class: 'badge warn', title: 'Dữ liệu minh họa tự biên soạn, không phải nội dung giáo trình' }, 'Mẫu tự biên soạn')
    : sourceType === 'user' ? h('span', { class: 'badge' }, 'Của tôi') : h('span', { class: 'badge gray' }, sourceType);
}

async function startSession(body, statusEl) {
  try {
    const id = uuid();
    await api('/api/sessions', { method: 'POST', body: { id, ...body } });
    go(`#/session/${id}`);
  } catch (e) {
    if (statusEl) statusEl.replaceChildren(h('p', { class: 'error', role: 'alert' }, e.message)); else toast(e.message);
  }
}

// Bộ chọn thời lượng: 5/10/15/30/60 phút + tùy chỉnh
function durationPicker(initial, onChange) {
  let value = initial;
  const chips = DURATIONS.map((m) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(m === value), onclick: () => set(m) }, `${m} phút`));
  const custom = h('input', { type: 'number', min: 1, max: 180, inputMode: 'numeric', placeholder: 'Tùy chỉnh', 'aria-label': 'Số phút tùy chỉnh', class: 'custom-min' });
  custom.addEventListener('change', () => { const v = Number(custom.value); if (Number.isInteger(v) && v >= 1 && v <= 180) set(v, true); });
  function set(m, fromCustom) {
    value = m;
    chips.forEach((c, i) => c.setAttribute('aria-pressed', String(DURATIONS[i] === m)));
    if (!fromCustom) custom.value = '';
    onChange(m);
  }
  return { el: h('div', { class: 'chips picker dur', role: 'group', 'aria-label': 'Thời lượng' }, chips, custom), get value() { return value; } };
}
function langPicker(initial, onChange, { withMix = true } = {}) {
  let value = initial;
  const codes = withMix ? ['ja', 'en', 'zh', 'mix'] : ['ja', 'en', 'zh'];
  const chips = codes.map((c) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(c === value), onclick: () => { value = c; chips.forEach((x, i) => x.setAttribute('aria-pressed', String(codes[i] === c))); onChange(c); } }, LANG[c].name));
  return { el: h('div', { class: `chips picker ${withMix ? 'lang4' : 'lang3'}`, role: 'group', 'aria-label': 'Ngôn ngữ' }, chips), get value() { return value; } };
}
function previewText(p, mode) {
  const s = p.summary;
  if (!p.steps) return mode === 'review' ? 'Không có thẻ đến hạn.' : 'Không có thẻ đến hạn và chưa có bài mới phù hợp với lựa chọn này.';
  const parts = [];
  if (s.reviews) parts.push(`${s.reviews} thẻ ôn đến hạn`);
  for (const l of s.lessons) parts.push(`bài “${l.title}” (${l.questions} câu${l.remaining_after ? `, còn ${l.remaining_after} câu cho phiên sau` : ''})`);
  if (s.queued_items) parts.push(`${s.queued_items} từ bạn đã chọn học`);
  if (s.notebook_items) parts.push(`${s.notebook_items} từ mới trong sổ`);
  if (s.practice) parts.push(`${s.practice} lỗi sai`);
  let text = `Phiên này: ${parts.join('; ')}. Khoảng ${p.est_minutes} phút.`;
  if (s.new_items) text += ` Từ mới: ${s.new_items}.`;
  if (s.reviews_left) text += ` Còn ${s.reviews_left} thẻ đến hạn chưa xếp vào phiên này — tạm dừng từ mới để ưu tiên ôn.`;
  if (s.practice_left) text += ` Còn ${s.practice_left} lỗi cho lần sau.`;
  return text;
}

// ---------- Điều hướng ----------
const ICONS = {
  home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  review: 'M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3M18 3v4h-4M6 21v-4h4',
  book: 'M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11',
  mistake: 'M12 3l9 16H3zM12 10v4M12 17v.5',
  menu: 'M4 6h16M4 12h16M4 18h16',
  speaker: 'M4 9v6h4l5 4V5L8 9zM16 9a4 4 0 0 1 0 6M19 6a8 8 0 0 1 0 12',
  spark: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.7 1.8 1.8.7-1.8.7L19 21l-.7-1.8-1.8-.7 1.8-.7z',
  calendar: 'M4 6a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v14H4zM4 10h16M8 3v4M16 3v4',
  chart: 'M4 20V4M4 20h16M8 16v-4M12 16V8M16 16v-6',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7 7 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6A7 7 0 0 0 19 12z',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
  pause: 'M9 5v14M15 5v14',
  stop: 'M6 6h12v12H6z',
};
const GLYPH = { ja: 'あ', en: 'A', zh: '中', mix: '∞' };
const langDot = (l) => h('span', { class: `lang-dot ${l}`, 'aria-hidden': 'true' }, GLYPH[l]);
const icon = (d) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true'); const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', d); s.append(p); return s; };
const NAV = [
  ['Học', [['#/', 'Hôm nay', 'home'], ['#/lang/ja', 'Tiếng Nhật', 'ja'], ['#/lang/en', 'Tiếng Anh', 'en'], ['#/lang/zh', 'Tiếng Trung', 'zh'], ['#/review', 'Ôn tập', 'review']]],
  ['Sổ tay', [['#/notebook', 'Sổ từ', 'book'], ['#/mistakes', 'Sổ lỗi sai', 'mistake'], ['#/tutor', 'Giáo viên AI', 'spark']]],
  ['Theo dõi', [['#/planner', 'Kế hoạch', 'calendar'], ['#/progress', 'Tiến độ', 'chart'], ['#/settings', 'Cài đặt', 'gear']]],
];
const navLink = ([href, label, ic]) => h('a', { href }, GLYPH[ic] ? langDot(ic) : icon(ICONS[ic]), h('span', null, label));
const BOTTOM = [['#/', 'Hôm nay', 'home'], ['#/review', 'Ôn tập', 'review'], ['#/notebook', 'Sổ từ', 'book'], ['#/mistakes', 'Lỗi sai', 'mistake'], ['#/menu', 'Menu', 'menu']];
function buildNav() {
  document.getElementById('side-nav').replaceChildren(...NAV.flatMap(([group, links]) => [h('div', { class: 'nav-group' }, group), ...links.map(navLink)]));
  document.getElementById('bottom-nav').replaceChildren(...BOTTOM.map(([href, label, ic]) => h('a', { href }, icon(ICONS[ic]), h('span', null, label))));
}
function markNav(path) {
  const section = path === '#/' ? '#/' : '#/' + path.split('/')[1];
  for (const a of document.querySelectorAll('#side-nav a, #bottom-nav a')) {
    const href = a.getAttribute('href');
    const active = href === path || (href !== '#/' && href === section) || (href === '#/lang/' + path.split('/')[2]);
    if (active) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
}

const ROUTES = [
  [/^#\/$/, pageDashboard], [/^#\/login$/, pageLogin], [/^#\/menu$/, pageMenu],
  [/^#\/lang\/(ja|en|zh)$/, pageLanguage], [/^#\/session\/([0-9a-f-]{36})$/, pageSession],
  [/^#\/review$/, pageReview], [/^#\/import$/, pageImport], [/^#\/notebook$/, pageNotebook], [/^#\/notebook\/new$/, pageItemForm],
  [/^#\/notebook\/([\w-]+)\/edit$/, pageItemForm], [/^#\/notebook\/([\w-]+)$/, pageItem],
  [/^#\/mistakes$/, pageMistakes], [/^#\/tutor$/, pageTutor], [/^#\/planner$/, pagePlanner],
  [/^#\/progress$/, pageProgress], [/^#\/settings$/, pageSettings],
];

function applySettings() {
  document.documentElement.style.setProperty('--font-scale', String(state.settings?.font_scale ?? 1));
}

async function render() {
  const token = ++renderToken;
  cleanups.forEach((f) => f());
  cleanups = [];
  const [path, qs] = (location.hash || '#/').split('?');
  const query = Object.fromEntries(new URLSearchParams(qs ?? ''));
  const main = document.getElementById('main');
  main.replaceChildren(h('div', { class: 'loading' }, 'Đang tải…'));
  try {
    if (!state.user) {
      const st = await api('/api/auth/status');
      state.user = st.user;
      state.registrationOpen = st.registration_open;
    }
    if (!state.user && path !== '#/login') return go('#/login');
    if (state.user && path === '#/login') return go('#/');
    if (state.user && !state.settings) { state.settings = await api('/api/settings'); applySettings(); }
    document.body.classList.toggle('no-nav', !state.user);
    document.body.classList.toggle('in-session', path.startsWith('#/session/')); // học tập trung: ẩn thanh điều hướng dưới
    const route = ROUTES.find(([re]) => re.test(path)) ?? [/^/, pageNotFound];
    const node = await route[1](path.match(route[0]), query);
    if (token !== renderToken) return;
    main.replaceChildren(node);
    markNav(path);
    main.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  } catch (e) {
    if (token === renderToken) main.replaceChildren(errorBox(e, render));
  }
}

function pageNotFound() { return h('section', null, h('h1', null, 'Không tìm thấy trang'), h('a', { href: '#/' }, 'Về trang Hôm nay')); }

// ---------- Đăng nhập ----------
function pageLogin() {
  let mode = 'login';
  const status = h('div', { 'aria-live': 'polite' });
  const email = h('input', { type: 'email', id: 'email', autocomplete: 'email', required: true });
  const pw = h('input', { type: 'password', id: 'password', autocomplete: 'current-password', required: true, minLength: 8 });
  const submit = h('button', { class: 'btn big block', type: 'submit' }, 'Đăng nhập');
  const toggle = state.registrationOpen && h('button', { class: 'btn ghost', type: 'button', onclick: () => {
    mode = mode === 'login' ? 'register' : 'login';
    submit.textContent = mode === 'login' ? 'Đăng nhập' : 'Tạo tài khoản';
    toggle.textContent = mode === 'login' ? 'Chưa có tài khoản? Tạo tài khoản' : 'Đã có tài khoản? Đăng nhập';
    pw.autocomplete = mode === 'login' ? 'current-password' : 'new-password';
  } }, 'Chưa có tài khoản? Tạo tài khoản');
  const form = h('form', { class: 'card', onsubmit: async (e) => {
    e.preventDefault();
    submit.disabled = true;
    status.replaceChildren();
    try {
      const r = await api(`/api/auth/${mode}`, { method: 'POST', body: { email: email.value, password: pw.value } });
      state.user = r.user;
      state.settings = null;
      go('#/');
    } catch (err) {
      status.replaceChildren(h('p', { class: 'error', role: 'alert' }, err.message));
    } finally { submit.disabled = false; }
  } },
  h('label', { for: 'email' }, 'Email'), email,
  h('label', { for: 'password' }, 'Mật khẩu'), pw, h('p', { class: 'hint' }, 'Ít nhất 8 ký tự.'),
  status, h('div', { class: 'stack' }, submit, toggle));
  return h('section', null,
    h('div', { class: 'brand' }, h('span', { class: 'brand-mark', 'aria-hidden': 'true' }, 'M'), h('span', null, 'My Language Academy')),
    h('h1', null, 'Học Nhật, Anh và Trung mỗi ngày'),
    h('p', { class: 'muted' }, 'Website học cá nhân: tiến độ, lịch ôn và sổ lỗi sai được lưu trên máy chủ theo tài khoản của bạn.'),
    form,
    !state.registrationOpen && h('p', { class: 'hint' }, 'Đăng ký tài khoản mới đang tắt trên máy chủ này (chỉ mở khi chưa có tài khoản nào hoặc khi đặt ALLOW_REGISTRATION=1).'));
}

function pageMenu() {
  return h('section', null, h('h1', null, 'Menu'),
    ...NAV.map(([group, links]) => h('div', { class: 'card' }, h('h2', null, group), h('div', { class: 'menu-list' }, links.map(navLink)))));
}

// ---------- Hôm nay ----------
async function pageDashboard() {
  const d = await api('/api/dashboard');
  const s = state.settings;
  const previewEl = h('p', { 'aria-live': 'polite' }, '…');
  const statusEl = h('div');
  let lang = d.suggested_language;
  let minutes = s.daily_minutes <= 60 && DURATIONS.includes(s.daily_minutes) ? s.daily_minutes : 15;
  async function refreshPreview() {
    previewEl.textContent = 'Đang tính…';
    try { previewEl.textContent = previewText(await api(`/api/plan/preview?language=${lang}&minutes=${minutes}`), 'plan'); }
    catch (e) { previewEl.textContent = e.message; }
  }
  const lp = langPicker(lang, (v) => { lang = v; refreshPreview(); });
  const dp = durationPicker(minutes, (v) => { minutes = v; refreshPreview(); });
  refreshPreview();

  const hero = h('div', { class: 'card hero' },
    h('div', { class: 'hero-head' }, langDot(d.suggested_language), h('div', null,
      h('h2', null, 'Bắt đầu học'),
      h('p', { class: 'small' }, `Gợi ý hôm nay: ${LANG[d.suggested_language].name} (theo tỷ trọng tuần). Bạn có thể đổi.`))),
    h('p', { class: 'pick-label' }, 'Ngôn ngữ'), lp.el,
    h('p', { class: 'pick-label' }, 'Thời lượng'), dp.el,
    h('div', { class: 'preview' }, previewEl),
    h('button', { class: 'btn big block', type: 'button', onclick: () => startSession({ mode: 'plan', language: lang, minutes }, statusEl) }, 'Bắt đầu học'),
    statusEl);

  const cont = d.open_session && h('div', { class: 'card' },
    h('div', { class: 'spread' },
      h('div', null, h('h2', null, 'Tiếp tục bài đang dở'), h('p', { class: 'muted' }, `${LANG[d.open_session.language]?.name ?? ''}, đã làm ${d.open_session.position}/${d.open_session.total} bước`)),
      h('a', { class: 'btn', href: `#/session/${d.open_session.id}` }, 'Tiếp tục')));

  const exam = d.exam && h('div', { class: 'card soft' }, d.exam.past
    ? h('p', null, `Ngày thi ${d.exam.name || ''} (${d.exam.date}) đã qua. Hệ thống không suy ra kết quả thi; bạn có thể cập nhật ngày thi mới trong Cài đặt.`)
    : h('p', null, h('strong', null, `Còn ${d.exam.days_left} ngày`), ` đến ${d.exam.name || 'kỳ thi'} (${d.exam.date}, do bạn nhập).`));

  const today = stat(`${d.minutes_today}/${d.daily_target}`, 'phút đã học hôm nay / mục tiêu', 'clock');
  const meter = h('div', { class: 'meter', 'aria-hidden': 'true' }, h('div'));
  meter.firstChild.style.width = `${Math.min(100, (d.minutes_today / Math.max(1, d.daily_target)) * 100)}%`;
  today.append(meter);
  const stats = h('div', { class: 'grid stats' }, today,
    stat(d.due.due_now, `thẻ đến hạn ngay${d.due.overdue ? ` (trong đó ${d.due.overdue} quá hạn từ trước hôm nay)` : ''}`, 'review'),
    stat(d.due.later_today, 'thẻ sẽ đến hạn thêm trong ngày học hôm nay', 'calendar'),
    stat(d.open_mistakes, 'lỗi sai đang mở', 'mistake'));

  const week = h('div', { class: 'card' }, h('h2', null, 'Tuần này'), weekBars(d.week.days, d.today),
    h('p', { class: 'muted small' }, `${d.week.days.filter((x) => x.studied).length} ngày có học trong tuần. Ngày nghỉ và ngày bận không bị tính là “bỏ lỡ”.`));

  const langs = h('div', { class: 'grid wide' }, ['ja', 'en', 'zh'].map((l) => {
    const x = d.languages[l];
    const rec = Object.entries(x.recall_estimated);
    const row = (k, v) => [h('dt', null, k), h('dd', null, String(v))];
    return h('a', { class: 'card lang-card', href: `#/lang/${l}` },
      h('div', { class: 'hero-head' }, langDot(l), h('h3', null, LANG[l].name)),
      h('dl', { class: 'mini' },
        row('Trong sổ', `${x.library} mục${x.library_sample ? ` (${x.library_sample} mẫu)` : ''}`),
        row('Đã tiếp xúc', x.touched), row('Đang học (có thẻ ôn)', x.learning),
        row('Đến hạn / tổng thẻ', `${d.due.by_language[l].due_now} / ${d.due.by_language[l].cards}`),
        row('Ước tính nhớ được', rec.length ? rec.map(([k, n]) => `${SKILL[k] ?? k} ${n}`).join(', ') : 'chưa có')),
      l === 'ja' && h('p', { class: 'hint' }, `Mục tiêu quản lý: 8.000 từ — hiện có ${x.library} mục trong sổ. Đây là dung lượng mục tiêu, không phải số từ đã có hay đã nhớ.`));
  }));

  const weak = h('div', { class: 'card' }, h('h2', null, 'Điểm cần luyện'),
    d.weakness.enough_data
      ? (d.weakness.categories.length ? h('ul', null, d.weakness.categories.map((c) => h('li', null, `${CATEGORY[c.category] ?? c.category}: ${c.open} lỗi đang mở (sai tổng ${c.wrong_total} lần)`))) : h('p', null, 'Hiện không có lỗi sai đang mở.'))
      : h('p', { class: 'muted' }, `Chưa đủ dữ liệu (cần ít nhất ${d.weakness.min_required} câu được chấm; hiện có ${d.weakness.graded}).`),
    h('p', { class: 'small' }, `Tỷ lệ đúng câu chấm tự động: ${pct(d.accuracy.correct, d.accuracy.denominator)} (${d.accuracy.correct}/${d.accuracy.denominator} câu, không tính câu bỏ qua và câu tự đánh giá).`),
    h('a', { href: '#/mistakes' }, 'Mở sổ lỗi sai'));

  return h('section', null,
    h('div', { class: 'page-head' }, h('div', null, h('p', { class: 'muted small' }, greeting(s.timezone)), h('h1', null, 'Hôm nay')), h('span', { class: 'badge gray' }, `Ngày học ${fmtDay(d.today)} (${s.timezone})`)),
    d.is_rest_day && h('p', { class: 'card soft' }, 'Hôm nay là ngày nghỉ theo kế hoạch của bạn. Học thêm nếu bạn muốn — không có áp lực.'),
    exam, cont, hero, stats, week, langs, weak,
    h('p', { class: 'hint' }, `“Ước tính nhớ được”: ${d.recall_rule}`));
}
function stat(num, lbl, ic) { return h('div', { class: 'stat' }, ic && h('span', { class: 'stat-ic' }, icon(ICONS[ic])), h('div', { class: 'num' }, String(num)), h('div', { class: 'lbl' }, lbl)); }
function greeting(tz) {
  const hr = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: tz }).format(new Date()));
  return hr < 11 ? 'Chào buổi sáng' : hr < 14 ? 'Chào buổi trưa' : hr < 18 ? 'Chào buổi chiều' : 'Chào buổi tối';
}
function weekBars(days, today) {
  const max = Math.max(30, ...days.map((x) => x.minutes));
  const rest = state.settings.rest_days;
  return h('div', null,
    h('div', { class: 'bars week', role: 'img', 'aria-label': days.map((x, i) => `${WEEKDAYS[i]}: ${x.minutes} phút`).join(', ') },
      days.map((x) => { const b = h('div', { class: x.minutes ? 'bar' : 'bar zero' }); b.style.height = `${Math.max(2, (x.minutes / max) * 100)}%`; return h('div', { class: x.day === today ? 'track today' : 'track', title: `${fmtDay(x.day)}: ${x.minutes} phút` }, b); })),
    h('div', { class: 'bar-labels week', 'aria-hidden': 'true' }, days.map((x, i) => h('div', { class: x.day === today ? 'today' : null }, `${['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'][i]}${rest.includes(i) ? ' nghỉ' : ''}`, h('br'), `${x.minutes}′`))));
}

// ---------- Phiên học ----------
function makeTimer(sid, session, onTick) {
  let active = session.active_seconds;
  let lastSent = active;
  let lastInput = Date.now();
  let paused = session.status === 'paused';
  let mode = 'running';
  const onInput = () => { lastInput = Date.now(); };
  const evs = ['pointerdown', 'keydown', 'touchstart', 'scroll'];
  evs.forEach((e) => addEventListener(e, onInput, { passive: true }));
  const flush = (keepalive = false) => {
    if (active === lastSent) return;
    const v = active;
    api(`/api/sessions/${sid}/time`, { method: 'PUT', body: { active_seconds: v }, keepalive }).then(() => { lastSent = Math.max(lastSent, v); }).catch(() => {});
  };
  const onVis = () => { if (document.visibilityState === 'hidden') flush(true); };
  document.addEventListener('visibilitychange', onVis);
  const iv = setInterval(() => {
    const idle = (Date.now() - lastInput) / 1000 > IDLE_SECONDS;
    mode = paused ? 'paused' : document.visibilityState !== 'visible' ? 'hidden' : idle ? 'idle' : 'running';
    if (mode === 'running') active++;
    if (active - lastSent >= 15) flush();
    onTick(active, mode);
  }, 1000);
  cleanups.push(() => { clearInterval(iv); evs.forEach((e) => removeEventListener(e, onInput)); document.removeEventListener('visibilitychange', onVis); flush(true); });
  return { get active() { return active; }, setPaused(p) { paused = p; if (p) flush(); }, flush };
}

async function pageSession([, sid]) {
  let view = await api(`/api/sessions/${sid}`);
  const root = h('section', { class: 'session' });
  const timerEl = h('span', { class: 'timer' });
  const timerNote = h('span', { class: 'small muted' });
  const budgetNote = h('div', { 'aria-live': 'polite' });
  let budgetShown = false;
  const s0 = view.session;
  const timer = view.step ? makeTimer(sid, s0, (active, mode) => {
    timerEl.textContent = `${mmss(active)} / ${mmss(view.session.budget_seconds)}`;
    timerNote.textContent = !view.step ? '' : { running: '', paused: ' (đang tạm dừng)', hidden: ' (tab ẩn, không tính giờ)', idle: ' (không thao tác 2 phút, tạm ngừng tính giờ)' }[mode];
    if (!budgetShown && active >= view.session.budget_seconds) {
      budgetShown = true;
      budgetNote.replaceChildren(h('div', { class: 'card soft' }, h('p', null, `Đã đủ ${Math.round(view.session.budget_seconds / 60)} phút bạn chọn. Bạn có thể kết thúc ngay (tiến độ đã lưu) hoặc học tiếp phần còn lại.`), h('button', { class: 'btn secondary sm', type: 'button', onclick: endEarly }, 'Kết thúc phiên')));
    }
  }) : null;
  timerEl.textContent = `${mmss(s0.active_seconds)} / ${mmss(s0.budget_seconds)}`;

  async function reload() {
    try { view = await api(`/api/sessions/${sid}`); draw(); }
    catch (e) { root.replaceChildren(errorBox(e, reload)); }
  }
  async function endEarly() {
    if (!confirm('Kết thúc phiên? Các câu đã trả lời được giữ; câu chưa làm không được tính là hoàn thành.')) return;
    timer?.flush();
    await api(`/api/sessions/${sid}/status`, { method: 'POST', body: { status: 'ended_early' } }).catch((e) => toast(e.message));
    reload();
  }
  async function togglePause() {
    const paused = view.session.status !== 'paused';
    try {
      await api(`/api/sessions/${sid}/status`, { method: 'POST', body: { status: paused ? 'paused' : 'active' } });
      view.session.status = paused ? 'paused' : 'active';
      timer?.setPaused(paused);
      draw();
    } catch (e) { toast(e.message); }
  }

  function head() {
    const s = view.session;
    const bar = h('div', { class: 'progressbar', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': s.total, 'aria-valuenow': s.position, 'aria-label': 'Tiến độ phiên' }, h('div'));
    bar.firstChild.style.width = `${(s.position / s.total) * 100}%`;
    const modeName = s.mode === 'practice' ? 'Luyện lại lỗi sai' : s.mode === 'review' ? 'Ôn theo lịch' : 'Học';
    return h('div', { class: 'session-head' },
      h('div', { class: 'spread' },
        h('strong', null, `${modeName}: ${LANG[s.language]?.name ?? ''}`),
        h('span', { class: 'row' }, h('span', null, `Bước ${Math.min(s.position + 1, s.total)}/${s.total}`), h('span', null, timerEl, timerNote))),
      bar,
      view.step && h('div', { class: 'row', style: null },
        h('button', { class: 'btn secondary sm', type: 'button', onclick: togglePause }, icon(ICONS[s.status === 'paused' ? 'review' : 'pause']), s.status === 'paused' ? 'Tiếp tục' : 'Tạm dừng'),
        h('button', { class: 'btn secondary sm', type: 'button', onclick: endEarly }, icon(ICONS.stop), 'Kết thúc sớm')),
      budgetNote);
  }

  function draw() {
    if (!view.step) timer?.setPaused(true); // phiên đã xong: ngừng tính giờ
    const body = !view.step ? finished() : view.session.status === 'paused' ? pausedView() : view.step.t === 'intro' ? intro(view.step) : question(view.step);
    root.replaceChildren(head(), body);
  }
  function pausedView() {
    return h('div', { class: 'card soft' }, h('h2', null, 'Đang tạm dừng'), h('p', null, 'Thời gian không được tính khi tạm dừng. Bạn có thể đóng trang và quay lại sau; phiên sẽ tiếp tục ở câu chưa làm.'), h('button', { class: 'btn', type: 'button', onclick: togglePause }, 'Tiếp tục học'));
  }

  function intro(step) {
    const l = step.lesson;
    const showReading = state.settings.show_reading;
    const lines = l.lines.map((line) => {
      const vi = h('p', { class: 'vi', hidden: true }, line.vi);
      const btn = h('button', { class: 'btn ghost sm', type: 'button', 'aria-expanded': 'false', onclick: () => { vi.hidden = !vi.hidden; btn.setAttribute('aria-expanded', String(!vi.hidden)); btn.textContent = vi.hidden ? 'Xem dịch' : 'Ẩn dịch'; } }, 'Xem dịch');
      return h('div', { class: 'line' }, h('p', { class: 'target', lang: LANG[l.language].tag }, line.text),
        showReading && line.reading && h('p', { class: 'reading', lang: LANG[l.language].tag }, line.reading),
        vi, h('div', { class: 'row' }, btn, speakButton(line.text.replace(/^[^:：]{1,6}[:：]\s*/, ''), l.language)));
    });
    const chip = (x) => h('span', { class: 'badge' }, t(x.term, x.language), x.reading && showReading ? ` (${x.reading})` : '');
    const statusEl = h('div');
    return h('div', null,
      h('div', { class: 'row' }, h('h2', null, l.title), sourceBadge(l.source_type), l.level && h('span', { class: 'badge gray' }, l.level)),
      h('p', null, h('strong', null, 'Tình huống: '), l.situation),
      h('p', null, h('strong', null, 'Mục tiêu: '), l.goal),
      h('div', { class: 'passage' }, lines),
      step.focus.length > 0 && h('p', null, h('strong', null, 'Kiến thức trọng tâm: '), h('span', { class: 'chips' }, step.focus.map(chip))),
      step.review.length > 0 && h('p', { class: 'small' }, 'Từ cũ xuất hiện (không tạo thẻ mới): ', step.review.map(chip)),
      h('p', { class: 'hint' }, 'Đọc kỹ đoạn trên. Ở phần câu hỏi, bản dịch sẽ được ẩn để bạn tự nhớ trước khi xem giải thích. Nghĩa chưa hiện ở đây — hãy thử đoán từ ngữ cảnh.'),
      h('button', { class: 'btn big block', type: 'button', onclick: async (e) => {
        e.target.disabled = true;
        try { await api(`/api/sessions/${sid}/steps/${step.index}/advance`, { method: 'POST' }); reload(); }
        catch (err) { e.target.disabled = false; statusEl.replaceChildren(errorBox(err)); }
      } }, 'Bắt đầu trả lời'), statusEl);
  }

  function question(step) {
    const q = step.question;
    const lang = q.language;
    const showReading = state.settings.show_reading;
    const attemptKey = `mla:att:${sid}:${step.index}`;
    const draftKey = `mla:draft:${sid}:${step.index}`;
    let attemptId = store.get(attemptKey);
    if (!attemptId) { attemptId = uuid(); store.set(attemptKey, attemptId); }
    const area = h('div');
    const statusEl = h('div', { 'aria-live': 'polite' });

    async function submit(payload, lockEls) {
      lockEls.forEach((el) => { el.disabled = true; });
      statusEl.replaceChildren(h('p', { class: 'muted' }, 'Đang lưu…'));
      try {
        const res = await api(`/api/sessions/${sid}/steps/${step.index}/answer`, { method: 'POST', body: { attempt_id: attemptId, ...payload } });
        store.del(attemptKey); store.del(draftKey);
        statusEl.replaceChildren();
        area.replaceChildren(feedback(step, res, payload));
        area.querySelector('[data-next]')?.focus();
      } catch (e) {
        lockEls.forEach((el) => { el.disabled = false; });
        if (e.code === 'stale_step') { statusEl.replaceChildren(errorBox(e, reload)); return; }
        statusEl.replaceChildren(h('div', { class: 'card warn', role: 'alert' }, h('p', { class: 'error' }, e.message), h('p', { class: 'small' }, 'Câu trả lời của bạn vẫn giữ nguyên. Lỗi kết nối không bị tính là trả lời sai.'),
          h('button', { class: 'btn secondary', type: 'button', onclick: () => submit(payload, lockEls) }, 'Gửi lại')));
      }
    }
    const skipBtn = h('button', { class: 'btn ghost', type: 'button', onclick: () => submit({ response: { skip: true } }, [skipBtn]) }, 'Bỏ qua');

    if (q.type === 'mcq') {
      const name = `opt-${step.index}`;
      const optLang = ['reading', 'usage'].includes(q.skill) ? LANG[lang]?.tag : 'vi';
      const check = h('button', { class: 'btn big', type: 'submit', disabled: true }, 'Kiểm tra');
      const form = h('form', { onsubmit: (e) => {
        e.preventDefault();
        const chosen = form.querySelector(`input[name="${name}"]:checked`);
        if (!chosen) return;
        submit({ response: { choice: Number(chosen.value) } }, [check, skipBtn, ...form.querySelectorAll('input')]);
      } },
      h('fieldset', null, h('legend', null, q.prompt),
        h('div', { class: 'options' }, q.options.map((o, i) => h('label', { class: 'option', 'data-i': i }, h('input', { type: 'radio', name, value: i, onchange: () => { check.disabled = false; } }), h('span', { lang: optLang }, o))))),
      h('div', { class: 'row actions' }, check, skipBtn));
      area.append(form);
    } else if (q.type === 'recall') {
      const ta = h('textarea', { id: `ans-${step.index}`, lang: q.skill === 'reading' ? LANG[lang]?.tag : 'vi', placeholder: 'Viết ra điều bạn nhớ (không bắt buộc)' });
      ta.value = store.get(draftKey) ?? '';
      ta.addEventListener('input', () => store.set(draftKey, ta.value));
      const revealBtn = h('button', { class: 'btn big', type: 'button', onclick: async () => {
        revealBtn.disabled = true;
        try {
          const r = await api(`/api/sessions/${sid}/steps/${step.index}/reveal`, { method: 'POST' });
          const rates = Object.entries(RATING).map(([k, [label, sub]]) => h('button', { class: k === 'again' ? 'btn secondary' : 'btn', type: 'button', onclick: () => submit({ rating: k, response: { text: ta.value } }, [...rateBox.querySelectorAll('button'), skipBtn]) }, label, h('small', null, sub)));
          const rateBox = h('div', { class: 'ratings', role: 'group', 'aria-label': 'Mức nhớ' }, rates);
          revealBtn.replaceWith(h('div', { class: 'feedback' },
            h('p', null, h('strong', null, 'Đáp án: '), r.answer), r.explanation && h('p', { class: 'small' }, r.explanation), r.context_vi && h('p', { class: 'vi small' }, `Dịch câu: ${r.context_vi}`),
            h('p', null, h('strong', null, 'Bạn nhớ ở mức nào?'), ' Hãy chọn trung thực — đây là căn cứ xếp lịch ôn.'), rateBox));
          rateBox.querySelector('button').focus();
        } catch (e) { revealBtn.disabled = false; statusEl.replaceChildren(errorBox(e)); }
      } }, 'Hiện đáp án');
      area.append(h('label', { for: ta.id }, q.prompt), ta, h('div', { class: 'row actions' }, revealBtn, skipBtn));
    } else {
      const ta = h('textarea', { id: `ans-${step.index}`, lang: LANG[lang]?.tag, rows: 4 });
      ta.value = store.get(draftKey) ?? '';
      ta.addEventListener('input', () => store.set(draftKey, ta.value));
      const save = h('button', { class: 'btn big', type: 'button', onclick: () => {
        if (!ta.value.trim()) { statusEl.replaceChildren(h('p', { class: 'error' }, 'Hãy viết câu trả lời trước khi lưu.')); return; }
        submit({ response: { text: ta.value } }, [save, skipBtn, ta]);
      } }, 'Lưu bài viết');
      area.append(h('label', { for: ta.id }, q.prompt), ta,
        h('p', { class: 'hint' }, 'Bài viết được lưu vào lịch sử; bản nháp tự lưu trên trình duyệt này đến khi bạn bấm lưu. Sau khi lưu, bạn xem câu mẫu và có thể nhờ AI nhận xét (nếu máy chủ đã cấu hình khóa AI). Câu này không tính vào lịch ôn.'),
        h('div', { class: 'row actions' }, save, skipBtn));
    }

    const [kindLabel, kindHint] = KIND[step.kind];
    return h('div', null,
      h('div', { class: 'row' }, h('span', { class: step.kind === 'practice' ? 'badge gray' : 'badge', title: kindHint }, kindLabel), h('span', { class: 'small muted' }, kindHint),
        step.relearn && h('span', { class: 'badge coral' }, 'Câu bạn vừa sai — làm lại')),
      q.lesson && h('p', { class: 'small muted' }, `Bài: ${q.lesson.title}`),
      q.item && h('div', { class: 'row' }, h('span', { class: 'term', lang: LANG[q.item.language].tag }, q.item.term),
        showReading && q.item.reading && h('span', { class: 'reading', lang: LANG[q.item.language].tag }, q.item.reading), speakButton(q.item.term, q.item.language)),
      q.context && h('div', { class: 'context' }, h('p', { class: 'target', lang: LANG[lang]?.tag }, q.context.text), showReading && q.context.reading && h('p', { class: 'reading' }, q.context.reading)),
      area, statusEl);
  }

  function feedback(step, res, payload) {
    const q = step.question;
    const scheduleLine = h('p', { class: 'small' });
    const setSchedule = (sch) => {
      if (res.kind === 'official' && sch) scheduleLine.textContent = `Lịch ôn: bước ${sch.step}, lần ôn tới ${fmtDue(sch.due_at)}.`;
      else if (res.kind === 'practice') scheduleLine.textContent = `Luyện thêm: không đổi hạn ôn${res.card ? ` (hạn hiện tại ${fmtDue(res.card.due_at)})` : ''}.`;
      else scheduleLine.textContent = 'Không tính vào lịch ôn.';
    };
    setSchedule(res.scheduled);
    const parts = [];
    if (res.result === 'skipped') parts.push(h('p', { class: 'result-title' }, 'Đã bỏ qua'), h('p', { class: 'small' }, 'Không tính đúng/sai, không tạo thẻ ôn. Câu này sẽ còn trong bài cho lần sau.'));
    else if (res.type === 'mcq') {
      const ok = res.result === 'correct';
      parts.push(h('p', { class: `result-title ${ok ? 'ok' : 'bad'}` }, ok ? '✓ Đúng' : '✗ Chưa đúng'),
        h('ul', { class: 'list' }, res.options.map((o, i) => h('li', null, h('div', { class: `li option ${i === res.answer ? 'correct' : i === res.response?.choice ? 'chosen-wrong' : ''}` },
          h('span', null, i === res.answer ? '✓ Đáp án đúng: ' : i === res.response?.choice ? '✗ Bạn chọn: ' : ''), h('span', { lang: ['reading', 'usage'].includes(q.skill) ? LANG[q.language]?.tag : 'vi' }, o))))));
      if (!ok) parts.push(h('p', { class: 'small' }, 'Đã lưu vào sổ lỗi sai. Câu này sẽ quay lại sau vài câu khác.'));
    } else if (res.type === 'recall') {
      parts.push(h('p', { class: 'result-title' }, `Bạn tự đánh giá: ${RATING[res.rating][0]}`), h('p', null, h('strong', null, 'Đáp án: '), res.answer));
      if (res.rating === 'again') parts.push(h('p', { class: 'small' }, 'Đã lưu vào sổ lỗi sai.'));
    } else {
      parts.push(h('p', { class: 'result-title' }, 'Đã lưu bài viết'), h('p', { class: 'small muted' }, 'Bài của bạn:'), h('p', { class: 'target', lang: LANG[q.language]?.tag }, res.response?.text ?? ''),
        res.samples && h('div', null, h('p', null, h('strong', null, 'Câu mẫu (một trong nhiều cách đúng):')), h('ul', null, res.samples.map((x) => h('li', { lang: LANG[q.language]?.tag }, x)))),
        aiButton('Nhờ AI nhận xét bài viết', `/api/ai/attempts/${res.attempt_id}/feedback`, feedbackView));
    }
    if (res.result !== 'skipped') {
      if (res.explanation) parts.push(h('p', null, h('strong', null, 'Giải thích: '), res.explanation));
      if (res.context_vi) parts.push(h('p', { class: 'vi' }, `Dịch câu: ${res.context_vi}`));
    }
    parts.push(scheduleLine);
    if (res.can_adjust_rating) {
      const btns = ['hard', 'good', 'easy'].map((k) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String((res.rating ?? 'good') === k), onclick: async () => {
        try {
          const r = await api(`/api/attempts/${res.attempt_id}/rating`, { method: 'POST', body: { rating: k } });
          btns.forEach((b, i) => b.setAttribute('aria-pressed', String(['hard', 'good', 'easy'][i] === k)));
          setSchedule(r.scheduled);
        } catch (e) { toast(e.message); }
      } }, RATING[k][0]));
      parts.push(h('p', { class: 'small' }, 'Trả lời đúng — mặc định “Nhớ được”. Bạn có thể chỉnh mức nhớ:'), h('div', { class: 'chips', role: 'group', 'aria-label': 'Mức nhớ' }, btns));
    }
    if (res.duplicate) parts.push(h('p', { class: 'hint' }, 'Lượt này đã được lưu trước đó; không ghi thêm.'));
    const cls = res.result === 'correct' ? 'feedback ok' : res.result === 'wrong' ? 'feedback bad' : 'feedback';
    return h('div', { class: cls, role: 'status' }, parts, h('button', { class: 'btn big block', type: 'button', 'data-next': '1', onclick: reload }, 'Tiếp tục'));
  }

  function finished() {
    const st = view.stats;
    const s = view.session;
    const label = { completed: 'Hoàn thành phiên', ended_early: 'Đã kết thúc sớm' }[s.status] ?? 'Phiên đã dừng';
    return h('div', null, h('div', { class: 'card hero' }, h('h2', null, label), h('p', null, `Thời gian học thực tế: ${Math.round(s.active_seconds / 60)} phút (chỉ tính lúc đang thao tác, tab hiển thị).`)),
      h('div', { class: 'grid' }, stat(st.correct, 'câu đúng'), stat(st.wrong, 'câu sai'), stat(st.skipped, 'câu bỏ qua'), stat(st.self, 'câu tự đánh giá / tự viết'), stat(st.activated, 'thẻ ôn mới được kích hoạt')),
      h('p', { class: 'small muted' }, `${st.official} lượt chính thức (tính lịch ôn), ${st.practice} lượt luyện thêm.`),
      view.next && h('div', { class: 'card soft' }, h('p', null, `Gợi ý lần sau: hiện có ${view.next.due_now} thẻ đến hạn; đến hết ngày học mai có ${view.next.due_by_tomorrow} thẻ cần ôn.`)),
      h('div', { class: 'row' }, h('a', { class: 'btn', href: '#/' }, 'Về Hôm nay'), st.wrong > 0 && h('a', { class: 'btn secondary', href: '#/mistakes' }, 'Xem sổ lỗi sai')));
  }

  draw();
  return root;
}

// ---------- Ngôn ngữ ----------
const MODULES = {
  ja: [
    ['Từ vựng & kanji theo ngữ cảnh', 'ok', 'Bài mẫu + sổ từ + lịch ôn. Nhập 8.000 từ từ tài liệu của bạn: bước 3 (CSV/Excel).'],
    ['Ngữ pháp N5–N1 (ưu tiên N2–N1)', 'todo', 'Giai đoạn 2.'],
    ['Đọc hiểu 短文・中文・長文・統合理解・主張理解・情報検索', 'todo', 'Giai đoạn 2. Bài do AI/tự biên soạn sẽ ghi “bài luyện mô phỏng”.'],
    ['Dán bài báo', 'todo', 'Giai đoạn 2, cần kết nối AI.'],
    ['Nghe hiểu 課題理解・ポイント理解・概要理解・即時応答・統合理解', 'todo', 'Giai đoạn 2, cần tệp audio hoặc TTS có nhãn.'],
    ['Luyện dịch Nhật–Việt / Việt–Nhật, email công việc', 'todo', 'Giai đoạn 2, cần kết nối AI để góp ý.'],
  ],
  en: [
    ['IPA đi cùng từ và câu dễ dùng', 'ok', 'Có 1 bài mẫu. Phiên âm mặc định: giọng Mỹ (General American).'],
    ['Ngữ pháp cơ bản', 'todo', 'Giai đoạn 2.'],
    ['Giao tiếp đời sống, ghi âm/nghe lại', 'todo', 'Giai đoạn 2. Ghi âm cần quyền micro; chưa có chấm phát âm.'],
    ['Tiếng Anh thương mại, xuất nhập khẩu', 'todo', 'Giai đoạn 3, sau nền tảng; cần nguồn kiểm chứng.'],
  ],
  zh: [
    ['Ôn từ HSK 1–2 theo ngữ cảnh, Pinyin có dấu', 'ok', 'Có 1 bài mẫu (chưa đối chiếu phiên bản HSK).'],
    ['Bài kiểm tra lại HSK 1–2', 'todo', 'Giai đoạn 2. Không phải chứng nhận trình độ.'],
    ['Thanh điệu, nghe, hội thoại, miêu tả hình ảnh', 'todo', 'Giai đoạn 2.'],
    ['HSK 3, hướng dẫn viết chữ Hán', 'todo', 'Giai đoạn 3; thứ tự nét chỉ khi có nguồn dữ liệu phù hợp.'],
  ],
};
async function pageLanguage([, l]) {
  const lessons = await api(`/api/lessons?language=${l}`);
  const statusEl = h('div');
  let minutes = 10;
  const dp = durationPicker(minutes, (v) => { minutes = v; });
  const ST = { not_started: ['Chưa bắt đầu', 'gray'], in_progress: ['Đang học', ''], completed: ['Đã hoàn thành', ''] };
  return h('section', null, h('h1', null, LANG[l].name),
    h('div', { class: 'card hero' }, h('h2', null, `Học ${LANG[l].name.toLowerCase()} ngay`), dp.el,
      h('button', { class: 'btn big block', type: 'button', onclick: () => startSession({ mode: 'plan', language: l, minutes }, statusEl) }, 'Bắt đầu'), statusEl),
    h('div', { class: 'card' }, h('h2', null, 'Bài học'),
      lessons.length ? h('ul', { class: 'list' }, lessons.map((x) => h('li', null, h('div', { class: 'li' },
        h('div', { class: 'spread' }, h('strong', null, x.title), h('span', { class: `badge ${ST[x.status][1]}` }, ST[x.status][0])),
        h('p', { class: 'small muted' }, `${x.level ? x.level + '. ' : ''}Khoảng ${x.est_minutes} phút, ${x.done}/${x.questions} câu đã làm. `, sourceBadge(x.source_type))))))
        : h('p', { class: 'muted' }, 'Chưa có bài học cho ngôn ngữ này.'),
      h('p', { class: 'hint' }, 'Phiên học tự chọn bài theo thứ tự và thời gian bạn có; bài dài được chia, phần còn lại học ở phiên sau.')),
    h('div', { class: 'card' }, h('h2', null, 'Các phần của học viện'),
      h('ul', { class: 'list status-list' }, MODULES[l].map(([name, st, note]) => h('li', null, h('div', { class: 'spread' }, h('span', null, name), h('span', { class: st === 'ok' ? 'badge' : 'badge gray' }, st === 'ok' ? 'Đang hoạt động (cơ bản)' : 'Chưa triển khai')), h('p', { class: 'small muted' }, note))))),
    h('a', { href: `#/notebook?language=${l}` }, `Xem sổ từ ${LANG[l].name.toLowerCase()}`));
}

// ---------- Ôn tập ----------
async function pageReview() {
  const [d, p] = await Promise.all([api('/api/dashboard'), api('/api/planner')]);
  const statusEl = h('div');
  let minutes = 10;
  const dp = durationPicker(minutes, (v) => { minutes = v; });
  const start = (language) => startSession({ mode: 'review', language, minutes }, statusEl);
  return h('section', null, h('h1', null, 'Ôn tập'),
    h('div', { class: 'grid' }, stat(d.due.due_now, 'thẻ đến hạn ngay'), stat(d.due.overdue, 'thẻ quá hạn từ trước hôm nay'), stat(d.due.later_today, 'thẻ đến hạn thêm hôm nay')),
    h('div', { class: 'card' }, h('h2', null, 'Ôn theo lịch'), h('p', { class: 'small muted' }, 'Chỉ lấy thẻ đã đến hạn; ưu tiên thẻ có lỗi đang mở, quên nhiều, quá hạn lâu. Phần không vừa thời gian được để cho phiên sau, hạn gốc giữ nguyên.'),
      dp.el,
      h('div', { class: 'row' }, ['ja', 'en', 'zh'].map((l) => h('button', { class: 'btn secondary', type: 'button', disabled: !d.due.by_language[l].due_now, onclick: () => start(l) }, `${LANG[l].name} (${d.due.by_language[l].due_now})`)),
        h('button', { class: 'btn', type: 'button', disabled: !d.due.due_now, onclick: () => start('mix') }, `Ôn hỗn hợp (${d.due.due_now})`)), statusEl),
    h('div', { class: 'card' }, h('h2', null, '7 ngày tới'), h('ul', { class: 'list' }, p.forecast.map((f, i) => h('li', null, h('div', { class: 'li spread' }, h('span', null, i === 0 ? `Hôm nay (${fmtDay(f.day)})` : `${WEEKDAYS[(new Date(f.day + 'T00:00:00Z').getUTCDay() + 6) % 7]} ${fmtDay(f.day)}`, f.rest ? ', ngày nghỉ' : ''), h('span', null, `${f.due} thẻ`)))))),
    h('div', { class: 'card soft' }, h('p', null, 'Muốn luyện lại câu đã sai? '), h('a', { href: '#/mistakes' }, 'Mở sổ lỗi sai')),
    h('details', { class: 'card' }, h('summary', null, 'Quy tắc lịch ôn đang dùng'),
      h('ul', { class: 'small' },
        h('li', null, 'Bước 1–7 = 1, 3, 7, 14, 30, 60, 90 ngày. Ngày học bắt đầu lúc 04:00 theo múi giờ hồ sơ.'),
        h('li', null, 'Quên hoàn toàn: về bước 0, ôn lại sau 10 phút. Khó nhớ: bước 0 → bước 1 (1 ngày); bước 1–7 giữ bước, hẹn nửa khoảng (làm tròn lên).'),
        h('li', null, 'Nhớ được: +1 bước. Thành thạo: +2 bước (tối đa bước 7).'),
        h('li', null, 'Trắc nghiệm sai luôn tính là quên, dù tự đánh giá thế nào. Luyện thêm / luyện lỗi sai mặc định không đổi hạn.'),
        h('li', null, 'Thẻ chỉ được tạo khi bạn trả lời lần đầu kiến thức trọng tâm của bài; lưu vào sổ không tạo thẻ.'))));
}

// ---------- Sổ từ ----------
async function pageNotebook(_, query) {
  const params = new URLSearchParams(query);
  const [res, topics] = await Promise.all([api(`/api/items?${params}`), api('/api/topics')]);
  const sel = (name, label, opts) => h('div', null, h('label', { for: `f-${name}` }, label),
    h('select', { id: `f-${name}`, name }, opts.map(([v, txt]) => h('option', { value: v, selected: (query[name] ?? '') === v }, txt))));
  const form = h('form', { class: 'card', role: 'search', onsubmit: (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const next = new URLSearchParams([...fd].filter(([, v]) => v));
    go(`#/notebook${next.toString() ? '?' + next : ''}`);
  } },
  h('label', { for: 'f-q' }, 'Tìm từ, cách đọc hoặc nghĩa'), h('input', { type: 'search', id: 'f-q', name: 'q', value: query.q ?? '' }),
  h('details', { class: 'filters', open: ['language', 'topic', 'status', 'source'].some((k) => query[k]) }, h('summary', null, 'Bộ lọc: ngôn ngữ, chủ đề, trạng thái'), h('div', { class: 'form-grid' },
    sel('language', 'Ngôn ngữ', [['', 'Tất cả'], ['ja', 'Tiếng Nhật'], ['en', 'Tiếng Anh'], ['zh', 'Tiếng Trung']]),
    sel('topic', 'Chủ đề', [['', 'Tất cả'], ...topics.map((x) => [x, x])]),
    sel('status', 'Trạng thái', [['', 'Tất cả'], ['not_started', 'Chưa học'], ['queued', 'Chờ học'], ['learning', 'Đang học (có thẻ ôn)']]),
    sel('source', 'Nguồn', [['', 'Tất cả'], ['sample', 'Mẫu tự biên soạn'], ['user', 'Của tôi']]))),
  h('div', { class: 'row' }, h('button', { class: 'btn', type: 'submit' }, 'Tìm'), h('a', { class: 'btn ghost', href: '#/notebook' }, 'Xóa lọc')));
  const pages = Math.max(1, Math.ceil(res.total / res.page_size));
  const pageLink = (p) => { const x = new URLSearchParams(query); x.set('page', p); return `#/notebook?${x}`; };
  const status = (i) => i.card_count ? h('span', { class: 'badge' }, 'Đang học') : i.queued_at ? h('span', { class: 'badge coral' }, 'Chờ học') : h('span', { class: 'badge gray' }, 'Chưa học');
  return h('section', null,
    h('div', { class: 'spread' }, h('h1', null, 'Sổ từ'), h('a', { class: 'btn', href: '#/notebook/new' }, '+ Thêm từ')),
    h('p', { class: 'muted small' }, 'Lưu vào sổ không tạo lịch ôn. Thẻ ôn chỉ được tạo khi bạn học từ đó trong một phiên.'),
    form,
    h('p', { class: 'small' }, `${res.total} mục, trang ${res.page}/${pages}`),
    res.items.length ? h('ul', { class: 'list card' }, res.items.map((i) => h('li', null, h('a', { href: `#/notebook/${i.id}` },
      h('div', { class: 'spread' }, h('span', null, h('strong', { lang: LANG[i.language].tag }, i.term), i.reading ? h('span', { class: 'reading', lang: LANG[i.language].tag }, `  ${i.reading}`) : (i.language !== 'en' && h('span', { class: 'badge coral' }, 'thiếu cách đọc'))), h('span', { class: 'row' }, status(i), sourceBadge(i.source_type), i.meaning_source === 'ai' && aiBadge())),
      h('div', { class: 'small muted' }, `${LANG[i.language].short}: ${i.meaning_vi}${i.topic ? ` (${i.topic})` : ''}`)))))
      : h('p', { class: 'card muted' }, 'Không có mục nào khớp bộ lọc.'),
    pages > 1 && h('div', { class: 'row' }, res.page > 1 && h('a', { class: 'btn secondary', href: pageLink(res.page - 1) }, 'Trang trước'), res.page < pages && h('a', { class: 'btn secondary', href: pageLink(res.page + 1) }, 'Trang sau')),
    h('div', { class: 'card soft' }, h('p', null, 'Có danh sách từ trong tệp CSV? '), h('a', { href: '#/import' }, 'Nhập từ tệp CSV')));
}

async function pageItem([, id]) {
  const d = await api(`/api/items/${id}`);
  const i = d.item;
  const lt = LANG[i.language].tag;
  const field = (label, value, lang) => [h('dt', null, label), h('dd', { lang }, value || '—')];
  const note = h('textarea', { id: 'note', value: d.note });
  const noteStatus = h('span', { class: 'small muted', 'aria-live': 'polite' });
  const queueBtn = !d.cards.length && h('button', { class: d.queued_at ? 'btn secondary' : 'btn', type: 'button', onclick: async () => {
    try { await api(`/api/items/${id}/queue`, { method: 'PUT', body: { queued: !d.queued_at } }); render(); } catch (e) { toast(e.message); }
  } }, d.queued_at ? 'Bỏ khỏi hàng học mới' : 'Đưa vào hàng học mới');
  return h('section', null,
    h('a', { href: '#/notebook', class: 'small' }, 'Quay lại sổ từ'),
    h('div', { class: 'row' }, h('h1', { lang: lt, class: 'term' }, i.term), speakButton(i.term, i.language), sourceBadge(i.source_type)),
    h('div', { class: 'card' }, h('dl', { class: 'fields' },
      field(i.language === 'en' ? 'Phiên âm (IPA)' : i.language === 'zh' ? 'Pinyin' : 'Cách đọc', i.reading || (i.language === 'en' ? '' : 'Chưa có — cần bổ sung'), lt),
      [h('dt', null, 'Nghĩa tiếng Việt'), h('dd', null, i.meaning_vi, ' ', i.meaning_source === 'ai' && aiBadge())], field('Từ loại', i.part_of_speech), field('Chủ đề', i.topic), field('Sắc thái', i.nuance),
      field('Cụm hay gặp', i.collocations, lt), field('Ví dụ', i.example, lt), field('Dịch ví dụ', i.example_vi),
      field('Cấp độ', i.level ? `${i.level}${i.level_scheme ? ` (${i.level_scheme})` : ''}` : 'Chưa có nguồn cấp độ'),
      field('Nguồn', [i.source_title, i.source_locator].filter(Boolean).join(', ')), field('Phiên bản nội dung', String(i.version))),
    d.editable && h('a', { class: 'btn secondary sm', href: `#/notebook/${id}/edit` }, 'Sửa mục từ')),
    h('div', { class: 'card' }, h('label', { for: 'note' }, 'Ghi chú cá nhân'), note,
      h('div', { class: 'row' }, h('button', { class: 'btn sm', type: 'button', onclick: async () => {
        try { await api(`/api/items/${id}/note`, { method: 'PUT', body: { note: note.value } }); noteStatus.textContent = 'Đã lưu ghi chú.'; } catch (e) { noteStatus.textContent = e.message; }
      } }, 'Lưu ghi chú'), noteStatus)),
    h('div', { class: 'card' }, h('h2', null, 'Thẻ ôn theo kỹ năng'),
      d.cards.length ? h('div', { class: 'table-wrap' }, h('table', null, h('thead', null, h('tr', null, ['Kỹ năng', 'Bước', 'Lần ôn tới', 'Quên', 'Ước tính nhớ'].map((x) => h('th', null, x)))),
        h('tbody', null, d.cards.map((c) => h('tr', null, h('td', null, SKILL[c.skill] ?? c.skill), h('td', null, `${c.step}/7`), h('td', null, fmtDue(c.due_at)), h('td', null, String(c.lapses)), h('td', null, c.recall_estimated ? 'Có' : 'Chưa'))))))
        : h('p', { class: 'muted' }, d.queued_at ? 'Đã đưa vào hàng học mới. Thẻ ôn sẽ được tạo khi bạn trả lời lần đầu trong phiên học.' : 'Chưa có thẻ ôn — mục này mới chỉ được lưu trong sổ.'),
      queueBtn),
    h('div', { class: 'card' }, h('h2', null, 'Hỏi AI'),
      h('p', { class: 'small muted' }, 'AI giải thích nghĩa, sắc thái và ví dụ. Kết quả không ghi đè nghĩa trong sổ; muốn dùng thì bạn tự sửa mục từ.'),
      aiButton('Nhờ AI giải thích từ này', `/api/ai/items/${id}/explain`, explainView)),
    d.lessons.length > 0 && h('div', { class: 'card' }, h('h2', null, 'Xuất hiện trong bài'), h('ul', null, d.lessons.map((l) => h('li', null, l.title)))),
    h('div', { class: 'card' }, h('h2', null, 'Lịch sử trả lời'),
      d.history.length ? h('div', { class: 'table-wrap' }, h('table', null, h('thead', null, h('tr', null, ['Thời điểm', 'Kỹ năng', 'Kết quả', 'Loại lượt'].map((x) => h('th', null, x)))),
        h('tbody', null, d.history.map((a) => h('tr', null, h('td', null, fmtDue(a.created_at)), h('td', null, SKILL[a.skill] ?? '—'),
          h('td', null, { correct: 'Đúng', wrong: 'Sai', skipped: 'Bỏ qua', self: `Tự đánh giá${a.rating ? ': ' + RATING[a.rating][0] : ''}` }[a.result]), h('td', null, KIND[a.kind]?.[0] ?? a.kind))))))
        : h('p', { class: 'muted' }, 'Chưa có lượt trả lời.')));
}

async function pageItemForm(match) {
  const id = match[1];
  const existing = id ? (await api(`/api/items/${id}`)).item : {};
  const F = [['term', 'Từ *', true], ['reading', 'Cách đọc (kana / IPA / Pinyin)'], ['meaning_vi', 'Nghĩa tiếng Việt *', true], ['part_of_speech', 'Từ loại'], ['topic', 'Chủ đề'], ['nuance', 'Sắc thái / ghi chú dùng từ'], ['collocations', 'Cụm hay gặp'], ['example', 'Câu ví dụ (giữ nguyên ngôn ngữ gốc)'], ['example_vi', 'Dịch câu ví dụ'], ['source_title', 'Nguồn (tên tài liệu)'], ['source_locator', 'Vị trí trong nguồn (bài/trang)']];
  const status = h('div', { 'aria-live': 'polite' });
  const form = h('form', { class: 'card', onsubmit: async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(form));
    try {
      const r = id ? await api(`/api/items/${id}`, { method: 'PUT', body }) : await api('/api/items', { method: 'POST', body });
      go(`#/notebook/${r.id}`);
    } catch (err) { status.replaceChildren(h('p', { class: 'error', role: 'alert' }, err.message)); }
  } },
  !id && [h('label', { for: 'i-language' }, 'Ngôn ngữ *'), h('select', { id: 'i-language', name: 'language' }, ['ja', 'en', 'zh'].map((l) => h('option', { value: l }, LANG[l].name)))],
  F.map(([k, label, req]) => {
    const long = ['nuance', 'example', 'example_vi', 'collocations'].includes(k);
    return [h('label', { for: `i-${k}` }, label), h(long ? 'textarea' : 'input', { id: `i-${k}`, name: k, type: long ? null : 'text', required: req, value: existing[k] ?? '' })];
  }),
  h('p', { class: 'hint' }, 'Thiếu cách đọc thì để trống — mục sẽ hiện “cần bổ sung”, hệ thống không tự đoán. Sửa từ/cách đọc/nghĩa sẽ tăng phiên bản nội dung; lịch sử cũ vẫn giữ bản chụp lúc làm.'),
  status, h('div', { class: 'row' }, h('button', { class: 'btn', type: 'submit' }, id ? 'Lưu thay đổi' : 'Thêm vào sổ'), h('a', { class: 'btn ghost', href: id ? `#/notebook/${id}` : '#/notebook' }, 'Hủy')));
  return h('section', null, h('h1', null, id ? 'Sửa mục từ' : 'Thêm từ vào sổ'), form);
}

// ---------- Nhập CSV ----------
const IMPORT_STATUS = { new: 'Mục mới', new_sense: 'Nghĩa mới của từ đã có (không tự gộp)', update: 'Cập nhật mục đã có', unchanged: 'Đã có, giống hệt', exists_sample: 'Đã có trong dữ liệu mẫu', dup_in_file: 'Trùng trong tệp (giữ dòng đầu)' };
function pageImport() {
  let text = null;
  let fileName = '';
  const fileInput = h('input', { type: 'file', id: 'csv-file', accept: '.csv,text/csv' });
  const update = h('input', { type: 'checkbox', id: 'csv-update', checked: true });
  const out = h('div', { 'aria-live': 'polite' });
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files[0];
    out.replaceChildren();
    if (!f) return;
    if (f.size > 8 * 1024 * 1024) { out.replaceChildren(errorBox(new Error('Tệp quá lớn (tối đa 8 MB). Hãy chia thành nhiều tệp.'))); return; }
    if (!/\.csv$/i.test(f.name)) { out.replaceChildren(errorBox(new Error('Hiện chỉ nhận tệp .csv (UTF-8). Với Excel: Tệp → Lưu thành → CSV UTF-8.'))); return; }
    fileName = f.name;
    text = await f.text();
    out.replaceChildren(h('p', { class: 'loading' }, 'Đang kiểm tra…'));
    try { out.replaceChildren(previewView(await api('/api/import/preview', { method: 'POST', body: { text } }))); }
    catch (e) { out.replaceChildren(errorBox(e)); }
  });
  function previewView(p) {
    const c = p.counts;
    const toAdd = c.new + c.new_sense;
    const go = h('button', { class: 'btn big', type: 'button', disabled: !toAdd && !c.update, onclick: async () => {
      go.disabled = true;
      try {
        const r = await api('/api/import/commit', { method: 'POST', body: { text, update: update.checked } });
        out.replaceChildren(h('div', { class: 'card soft', role: 'status' }, h('h2', null, 'Đã nhập xong'),
          h('p', null, `Thêm ${r.inserted} mục, cập nhật ${r.updated} mục, bỏ qua ${r.skipped} dòng, ${r.errors} dòng lỗi không nhập.`),
          r.needs_reading > 0 && h('p', null, `${r.needs_reading} mục thiếu cách đọc, đã đánh dấu “thiếu cách đọc” trong sổ.`),
          h('p', { class: 'small' }, 'Từ mới chỉ nằm trong sổ, chưa tạo lịch ôn. Chọn “Đưa vào hàng học mới” ở từng mục để bắt đầu học.'),
          h('a', { class: 'btn', href: '#/notebook?source=user' }, 'Mở sổ từ')));
        text = null; fileInput.value = '';
      } catch (e) { go.disabled = false; out.append(errorBox(e)); }
    } }, `Xác nhận nhập ${toAdd} mục mới${update.checked && c.update ? ` và cập nhật ${c.update}` : ''}`);
    update.onchange = () => { go.textContent = `Xác nhận nhập ${toAdd} mục mới${update.checked && c.update ? ` và cập nhật ${c.update}` : ''}`; };
    const rowsTable = (rows) => h('div', { class: 'table-wrap' }, h('table', null, h('thead', null, h('tr', null, ['Dòng', 'Từ', 'Cách đọc', 'Nghĩa'].map((x) => h('th', null, x)))),
      h('tbody', null, rows.map((r) => h('tr', null, h('td', null, String(r.line)), h('td', { lang: LANG[r.language]?.tag }, r.term), h('td', { lang: LANG[r.language]?.tag }, r.reading ?? '—'), h('td', null, r.meaning_vi))))));
    return h('div', null,
      h('div', { class: 'card' }, h('h2', null, `Xem trước: ${fileName}`),
        h('p', null, `${p.total} dòng dữ liệu. Cột nhận: ${p.columns.join(', ')}.`),
        p.ignored_columns.length > 0 && h('p', { class: 'small muted' }, `Cột bỏ qua (không nhận diện): ${p.ignored_columns.join(', ')}.`),
        h('div', { class: 'table-wrap' }, h('table', null, h('tbody', null,
          Object.entries(IMPORT_STATUS).map(([k, label]) => h('tr', null, h('td', null, label), h('td', null, String(c[k])))),
          h('tr', null, h('td', null, 'Dòng lỗi (không nhập)'), h('td', null, String(c.error))),
          h('tr', null, h('td', null, 'Thiếu cách đọc (vẫn nhập, đánh dấu cần bổ sung)'), h('td', null, String(c.needs_reading))),
          h('tr', null, h('td', null, 'Nghĩa ghi nguồn AI soạn (sẽ gắn nhãn)'), h('td', null, String(c.ai_meaning)))))),
        c.error > 0 && h('div', null, h('h3', null, 'Dòng lỗi'), h('ul', { class: 'small' }, p.errors.slice(0, 20).map((e) => h('li', null, `Dòng ${e.line}${e.term ? ` (${e.term})` : ''}: ${e.message}`))),
          h('button', { class: 'btn secondary sm', type: 'button', onclick: () => download('bao-cao-loi-nhap.csv', toCsv([['line', 'term', 'message'], ...p.errors.map((e) => [e.line, e.term, e.message])])) }, 'Tải báo cáo lỗi (CSV)')),
        p.samples.new_sense.length > 0 && h('details', null, h('summary', null, 'Nghĩa mới của từ đã có — xem lại'), rowsTable(p.samples.new_sense)),
        p.samples.new.length > 0 && h('details', null, h('summary', null, 'Ví dụ mục mới'), rowsTable(p.samples.new)),
        h('label', { class: 'check', for: 'csv-update' }, update, 'Cập nhật mục đã có khi thông tin phụ khác (giữ nguyên ID, nghĩa và tiến độ học)'),
        go));
  }
  const template = [['language', 'term', 'reading', 'meaning_vi', 'part_of_speech', 'topic', 'example', 'example_vi', 'level', 'level_scheme', 'sense_key', 'source_title', 'source_locator', 'meaning_source', 'notes'],
    ['ja', '講じる', 'こうじる', 'Thực hiện hoặc áp dụng biện pháp', 'động từ', 'Công việc', '対策を講じる。', 'Thực hiện biện pháp đối phó.', '', '', '', 'Ví dụ tự biên soạn', '', '', ''],
    ['en', 'family', '/ˈfæm.əl.i/', 'Gia đình', 'danh từ', 'Đời sống', '', '', '', '', '', 'Ví dụ tự biên soạn', '', '', ''],
    ['zh', '今天', 'jīntiān', 'Hôm nay', 'danh từ', 'Đời sống', '', '', '', '', '', 'Ví dụ tự biên soạn', '', '', '']];
  return h('section', null, h('a', { href: '#/notebook', class: 'small' }, 'Quay lại sổ từ'), h('h1', null, 'Nhập từ tệp CSV'),
    h('div', { class: 'card' },
      h('p', null, 'Tệp CSV mã UTF-8, dòng đầu là tên cột. Bắt buộc: language (ja, en, zh), term, meaning_vi. Nên có reading; thiếu thì vẫn nhập và đánh dấu cần bổ sung, hệ thống không tự đoán.'),
      h('p', { class: 'small muted' }, 'Tùy chọn: part_of_speech, topic, example, example_vi, level, level_scheme, sense_key (mã phân biệt nghĩa, giúp nhập lại khớp đúng mục), source_title, source_locator, meaning_source (ghi “ai” nếu nghĩa do AI soạn), notes (ghi chú cá nhân).'),
      h('button', { class: 'btn secondary sm', type: 'button', onclick: () => download('mau-nhap-tu-vung.csv', toCsv(template)) }, 'Tải tệp mẫu'),
      h('label', { for: 'csv-file' }, 'Chọn tệp CSV'), fileInput,
      h('p', { class: 'hint' }, 'Bước tiếp theo là xem trước; chưa có gì được lưu cho đến khi bạn bấm xác nhận. Nhập lại cùng tệp không tạo bản trùng. Excel (.xlsx) chưa hỗ trợ trực tiếp: hãy lưu thành CSV UTF-8.')),
    out);
}

// ---------- Sổ lỗi sai ----------
async function pageMistakes(_, query) {
  const status = query.status ?? 'open';
  const list = await api(`/api/mistakes?status=${encodeURIComponent(status)}${query.category ? `&category=${encodeURIComponent(query.category)}` : ''}`);
  const statusEl = h('div');
  const counts = h('input', { type: 'checkbox', id: 'counts' });
  const filters = h('div', { class: 'chips', role: 'group', 'aria-label': 'Trạng thái' }, [['open', 'Đang mở'], ['improved', 'Đã cải thiện'], ['all', 'Tất cả']].map(([v, l]) => h('a', { class: 'chip', href: `#/mistakes?status=${v}`, 'aria-pressed': String(status === v) }, l)));
  const practice = (ids) => startSession({ mode: 'practice', language: 'mix', minutes: 10, counts_for_schedule: counts.checked, mistake_ids: ids }, statusEl);
  const open = list.filter((m) => m.status !== 'improved');
  return h('section', null, h('h1', null, 'Sổ lỗi sai'),
    h('p', { class: 'muted small' }, 'Tự lưu khi trả lời sai hoặc tự đánh giá “Quên hoàn toàn”. Trạng thái: mới phát hiện → đang luyện → đã cải thiện (sau 3 lần đúng trong ít nhất 2 ngày học khác nhau). Sai lại sẽ mở lại lỗi; lịch sử không bị xóa.'),
    filters,
    open.length > 0 && h('div', { class: 'card' }, h('label', { class: 'check', for: 'counts' }, counts, 'Tính lượt luyện này vào lịch ôn'), h('p', { class: 'hint' }, 'Mặc định tắt: luyện lỗi vẫn lưu kết quả nhưng không đổi hạn ôn.'),
      h('button', { class: 'btn', type: 'button', onclick: () => practice(null) }, `Luyện các lỗi đang mở (${open.length})`), statusEl),
    list.length ? h('ul', { class: 'list' }, list.map((m) => h('li', null, h('div', { class: 'li card' },
      h('div', { class: 'spread' }, h('span', { class: 'row' }, h('span', { class: 'badge' }, CATEGORY[m.category] ?? m.category), m.term && h('strong', { lang: LANG[m.language]?.tag }, m.term)),
        h('span', { class: m.status === 'improved' ? 'badge' : 'badge coral' }, MISTAKE_STATUS[m.status], m.reopened ? ', đã mở lại' : '')),
      h('p', null, m.prompt), m.context && h('p', { class: 'target small', lang: LANG[m.language]?.tag }, m.context),
      h('p', { class: 'small' }, h('strong', null, 'Bạn trả lời: '), m.last_response ?? '—'),
      h('p', { class: 'small' }, h('strong', null, 'Đáp án: '), m.correct_answer ?? '—'),
      h('p', { class: 'small muted' }, `Sai ${m.wrong_count} lần, đúng ${m.correct_count} lần từ lần sai gần nhất (${m.correct_days.length} ngày), luyện gần nhất ${m.last_practiced_at ? fmtDue(m.last_practiced_at) : '—'}`),
      m.status !== 'improved' && h('button', { class: 'btn secondary sm', type: 'button', onclick: () => practice([m.id]) }, 'Luyện lại lỗi này')))))
      : h('p', { class: 'card muted' }, status === 'open' ? 'Chưa có lỗi sai đang mở.' : 'Không có mục nào.'));
}

// ---------- AI ----------
async function pageTutor() {
  let st = null;
  try { st = await api('/api/ai/status'); } catch (e) { st = { error: e.status === 404 ? 'Bản thử trong trình duyệt không có AI. Hãy chạy bản máy chủ (npm start).' : e.message }; }
  const body = st.error
    ? h('div', { class: 'card warn' }, h('h2', null, 'AI chưa khả dụng'), h('p', null, st.error))
    : st.configured
      ? h('div', { class: 'card soft' }, h('h2', null, 'Đã kết nối AI'),
          h('p', null, `Mô hình: ${st.model}. Hôm nay đã dùng ${st.used_today}/${st.daily_limit} lượt.`),
          h('p', { class: 'small' }, 'Hết hạn mức thì bài học và phần ôn vẫn dùng bình thường.'))
      : h('div', { class: 'card warn' }, h('h2', null, 'Chưa cấu hình khóa AI'),
          h('p', null, 'Đặt biến môi trường ANTHROPIC_API_KEY trên máy chủ rồi khởi động lại. Khóa không bao giờ được lưu trong trình duyệt.'),
          h('p', { class: 'small' }, 'Bài học, ôn tập và sổ lỗi sai vẫn hoạt động đầy đủ khi không có AI.'));
  return h('section', null, h('h1', null, 'Giáo viên AI'), body,
    h('div', { class: 'card' }, h('h2', null, 'Hiện có'), h('ul', null,
      h('li', null, 'Giải thích mục từ: mở một từ trong Sổ từ rồi bấm “Nhờ AI giải thích từ này”.'),
      h('li', null, 'Nhận xét bài viết tự do: sau khi lưu bài trong phiên học, bấm “Nhờ AI nhận xét bài viết”.'))),
    h('div', { class: 'card' }, h('h2', null, 'Giới hạn đã đặt'), h('ul', { class: 'small' },
      h('li', null, 'Mọi kết quả AI đều có nhãn “AI tạo, có thể sai” và mức tự tin; bạn báo được “góp ý chưa phù hợp”.'),
      h('li', null, 'AI không sửa điểm, không đổi lịch ôn, không tự thêm từ vào sổ.'),
      h('li', null, 'Lỗi AI không làm mất bài viết và không bị tính là trả lời sai.'),
      h('li', null, 'Chỉ gửi đi nội dung của mục từ hoặc bài viết liên quan, không gửi toàn bộ lịch sử học.'),
      h('li', null, 'Giải thích mục từ được lưu lại dùng chung; hỏi lại cùng từ không gọi AI lần nữa.'))),
    notImplemented('Hỏi đáp tự do, đóng vai hội thoại, luyện phỏng vấn, sinh bài theo điểm yếu', 'Giai đoạn 2 của đặc tả.'));
}

// ---------- Kế hoạch ----------
async function pagePlanner() {
  const p = await api('/api/planner');
  const s = p.settings;
  return h('section', null, h('h1', null, 'Kế hoạch'),
    h('div', { class: 'card' }, h('div', { class: 'spread' }, h('h2', null, 'Thiết lập hiện tại'), h('a', { href: '#/settings', class: 'small' }, 'Sửa trong Cài đặt')),
      h('ul', null,
        h('li', null, `${s.daily_minutes} phút/ngày, ngày nghỉ: ${s.rest_days.length ? s.rest_days.map((x) => WEEKDAYS[x]).join(', ') : 'không có'}`),
        h('li', null, `Tỷ trọng tuần: Nhật ${s.weights.ja}%, Anh ${s.weights.en}%, Trung ${s.weights.zh}% (không bắt buộc học cả ba mỗi ngày)`),
        h('li', null, `Từ mới tối đa mỗi phiên: Nhật ${s.new_per_session.ja}, Anh ${s.new_per_session.en}, Trung ${s.new_per_session.zh} (tự tạm dừng khi còn thẻ đến hạn chưa ôn)`),
        h('li', null, s.exam_date ? `Ngày thi: ${s.exam_name || ''} ${s.exam_date}` : 'Chưa đặt ngày thi'))),
    h('div', { class: 'card' }, h('h2', null, 'Tuần này'),
      h('div', { class: 'table-wrap' }, h('table', null, h('thead', null, h('tr', null, h('th', null, 'Ngôn ngữ'), h('th', null, 'Mục tiêu tuần'), h('th', null, 'Đã học'))),
        h('tbody', null, ['ja', 'en', 'zh'].map((l) => h('tr', null, h('td', null, LANG[l].name), h('td', null, `${p.targets.by_language[l]} phút`), h('td', null, `${p.week.by_language[l]} phút`))),
          p.week.by_language.mix > 0 && h('tr', null, h('td', null, 'Ôn hỗn hợp'), h('td', null, '—'), h('td', null, `${p.week.by_language.mix} phút`))))),
      h('p', { class: 'small muted' }, `Tổng mục tiêu: ${p.targets.weekly_minutes} phút trong ${p.targets.study_days} ngày học.`)),
    h('div', { class: 'card' }, h('h2', null, 'Lượng ôn'),
      p.due_now ? h('p', null, `Đang có ${p.due_now} thẻ đến hạn (≈ ${p.review_minutes_needed} phút ôn)${p.overdue ? `, trong đó ${p.overdue} thẻ quá hạn từ trước hôm nay` : ''}. Với ${s.daily_minutes} phút/ngày, khoảng ${p.backlog_days} ngày học để ôn hết. Hạn ôn gốc được giữ nguyên để không che giấu phần quá hạn; mỗi phiên chỉ lấy phần vừa thời gian.`)
        : h('p', null, 'Hiện không có thẻ đến hạn.'),
      h('ul', { class: 'list' }, p.forecast.map((f, i) => h('li', null, h('div', { class: 'li spread' }, h('span', null, i === 0 ? 'Hôm nay' : WEEKDAYS[(new Date(f.day + 'T00:00:00Z').getUTCDay() + 6) % 7], ` ${fmtDay(f.day)}`, f.rest ? ', nghỉ' : ''), h('span', null, `${f.due} thẻ đến hạn`)))))),
    notImplemented('Lịch tháng và tự điều chỉnh kế hoạch theo lịch bận', 'Hiện có: lịch tuần, dự báo 7 ngày và ước tính số ngày xử lý phần đến hạn.'));
}

// ---------- Tiến độ ----------
async function pageProgress() {
  const p = await api('/api/progress');
  const max = Math.max(20, ...p.daily.map((x) => x.minutes));
  const ratingTotal = p.self_ratings.reduce((a, r) => a + r.n, 0);
  return h('section', null, h('h1', null, 'Tiến độ'),
    h('div', { class: 'grid' }, stat(p.total_minutes, 'phút học thực tế'), stat(p.sessions, 'phiên có học'), stat(p.study_days, 'ngày có học'), stat(p.cards.items, 'mục từ đang học'), stat(p.cards.total, 'thẻ kỹ năng (1 mục có thể có nhiều thẻ)')),
    h('div', { class: 'card' }, h('h2', null, '14 ngày gần nhất'),
      h('div', { class: 'bars', role: 'img', 'aria-label': p.daily.map((x) => `${fmtDay(x.day)}: ${x.minutes} phút`).join(', ') }, p.daily.map((x) => { const b = h('div', { class: x.minutes ? 'bar' : 'bar zero', title: `${fmtDay(x.day)}: ${x.minutes} phút` }); b.style.height = `${Math.max(2, (x.minutes / max) * 100)}%`; return b; })),
      h('div', { class: 'bar-labels', 'aria-hidden': 'true' }, p.daily.map((x) => h('div', null, x.day.slice(8)))),
      h('p', { class: 'hint' }, 'Chỉ tính thời gian khi phiên đang chạy, tab hiển thị và có thao tác trong 2 phút gần nhất.')),
    h('div', { class: 'card' }, h('h2', null, 'Câu được chấm tự động (trắc nghiệm)'),
      p.accuracy_by_category.length ? h('div', { class: 'table-wrap' }, h('table', null, h('thead', null, h('tr', null, ['Nhóm', 'Đúng', 'Sai', 'Tỷ lệ đúng', 'Bỏ qua (không tính)'].map((x) => h('th', null, x)))),
        h('tbody', null, p.accuracy_by_category.map((c) => h('tr', null, h('td', null, CATEGORY[c.category] ?? c.category), h('td', null, String(c.correct)), h('td', null, String(c.wrong)), h('td', null, `${pct(c.correct, c.correct + c.wrong)} (${c.correct}/${c.correct + c.wrong})`), h('td', null, String(c.skipped)))))))
        : h('p', { class: 'muted' }, 'Chưa có dữ liệu.')),
    h('div', { class: 'card' }, h('h2', null, 'Tự đánh giá (hiển thị riêng, không phải điểm chấm)'),
      ratingTotal ? h('ul', null, ['again', 'hard', 'good', 'easy'].map((k) => h('li', null, `${RATING[k][0]}: ${p.self_ratings.find((r) => r.rating === k)?.n ?? 0}`))) : h('p', { class: 'muted' }, 'Chưa có dữ liệu.'),
      h('p', { class: 'small muted' }, `Bài tự viết đã lưu (chưa chấm): ${p.open_written}`)),
    h('div', { class: 'card' }, h('h2', null, 'Ước tính nhớ được'),
      h('ul', null, ['ja', 'en', 'zh'].map((l) => { const r = Object.entries(p.recall_estimated[l]); return h('li', null, `${LANG[l].name}: ${r.length ? r.map(([k, n]) => `${SKILL[k] ?? k} ${n} mục`).join(', ') : 'chưa có'}`); })),
      h('p', { class: 'hint' }, p.recall_rule)),
    h('div', { class: 'card' }, h('h2', null, 'Sổ lỗi sai'), p.mistakes.length ? h('ul', null, p.mistakes.map((m) => h('li', null, `${MISTAKE_STATUS[m.status]}: ${m.n}`))) : h('p', { class: 'muted' }, 'Chưa có lỗi nào.')),
    h('p', { class: 'hint' }, 'Điểm nội bộ không được quy đổi thành điểm JLPT/HSK chính thức.'));
}

// ---------- Cài đặt ----------
async function pageSettings() {
  const s = state.settings = await api('/api/settings');
  const status = h('div', { 'aria-live': 'polite' });
  const num = (id, value, min, max) => h('input', { type: 'number', id, value, min, max, inputMode: 'numeric', required: true });
  let zones = ['Asia/Tokyo', 'Asia/Ho_Chi_Minh', 'UTC'];
  try { zones = Intl.supportedValuesOf('timeZone'); } catch { /* trình duyệt cũ */ }
  if (!zones.includes(s.timezone)) zones = [s.timezone, ...zones];
  const tz = h('select', { id: 's-tz' }, zones.map((z) => h('option', { value: z, selected: z === s.timezone }, z)));
  const browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const restBoxes = WEEKDAYS.map((d, i) => h('label', { class: 'check' }, h('input', { type: 'checkbox', value: i, checked: s.rest_days.includes(i) }), d));
  const fields = {
    daily: num('s-daily', s.daily_minutes, 5, 240),
    pref: h('select', { id: 's-pref' }, ['ja', 'en', 'zh'].map((l) => h('option', { value: l, selected: s.preferred_language === l }, LANG[l].name))),
    w: Object.fromEntries(['ja', 'en', 'zh'].map((l) => [l, num(`s-w-${l}`, s.weights[l], 0, 100)])),
    n: Object.fromEntries(['ja', 'en', 'zh'].map((l) => [l, num(`s-n-${l}`, s.new_per_session[l], 0, 30)])),
    examName: h('input', { type: 'text', id: 's-exam-name', value: s.exam_name, placeholder: 'VD: JLPT N1' }),
    examDate: h('input', { type: 'date', id: 's-exam-date', value: s.exam_date ?? '' }),
    reading: h('input', { type: 'checkbox', id: 's-reading', checked: s.show_reading }),
    font: h('select', { id: 's-font' }, [[0.9, 'Nhỏ'], [1, 'Vừa'], [1.15, 'Lớn'], [1.3, 'Rất lớn']].map(([v, l]) => h('option', { value: v, selected: s.font_scale === v }, l))),
  };
  const form = h('form', { onsubmit: async (e) => {
    e.preventDefault();
    try {
      state.settings = await api('/api/settings', { method: 'PUT', body: {
        timezone: tz.value, daily_minutes: Number(fields.daily.value), preferred_language: fields.pref.value,
        weights: Object.fromEntries(Object.entries(fields.w).map(([l, el]) => [l, Number(el.value)])),
        new_per_session: Object.fromEntries(Object.entries(fields.n).map(([l, el]) => [l, Number(el.value)])),
        rest_days: restBoxes.map((b) => b.querySelector('input')).filter((x) => x.checked).map((x) => Number(x.value)),
        exam_name: fields.examName.value, exam_date: fields.examDate.value || null, show_reading: fields.reading.checked, font_scale: Number(fields.font.value),
      } });
      applySettings();
      status.replaceChildren(h('p', { class: 'card soft' }, 'Đã lưu cài đặt.'));
    } catch (err) { status.replaceChildren(h('p', { class: 'error', role: 'alert' }, err.message)); }
  } },
  h('div', { class: 'card' }, h('h2', null, 'Học tập'),
    h('div', { class: 'form-grid' }, h('div', null, h('label', { for: 's-daily' }, 'Số phút mỗi ngày'), fields.daily), h('div', null, h('label', { for: 's-pref' }, 'Ngôn ngữ ưu tiên'), fields.pref)),
    h('p', { class: 'hint' }, 'Mặc định đề xuất: 20 phút/ngày; tỷ trọng Nhật 70%, Anh 20%, Trung 10%; từ mới mỗi phiên Nhật 5, Anh 3, Trung 3.'),
    h('fieldset', null, h('legend', null, 'Tỷ trọng theo tuần (%) — tổng phải bằng 100'), h('div', { class: 'form-grid' }, ['ja', 'en', 'zh'].map((l) => h('div', null, h('label', { for: `s-w-${l}` }, LANG[l].name), fields.w[l])))),
    h('fieldset', null, h('legend', null, 'Từ mới tối đa mỗi phiên'), h('div', { class: 'form-grid' }, ['ja', 'en', 'zh'].map((l) => h('div', null, h('label', { for: `s-n-${l}` }, LANG[l].name), fields.n[l])))),
    h('fieldset', null, h('legend', null, 'Ngày nghỉ trong tuần'), h('div', { class: 'form-grid' }, restBoxes))),
  h('div', { class: 'card' }, h('h2', null, 'Thời gian'), h('label', { for: 's-tz' }, 'Múi giờ hồ sơ'), tz,
    h('p', { class: 'hint' }, `Ngày học bắt đầu lúc 04:00 theo múi giờ này. Hệ thống không tự đổi theo vị trí trình duyệt (trình duyệt hiện báo: ${browserTz}).`),
    browserTz !== s.timezone && h('button', { class: 'btn ghost sm', type: 'button', onclick: () => { tz.value = browserTz; } }, `Dùng ${browserTz}`)),
  h('div', { class: 'card' }, h('h2', null, 'Kỳ thi'), h('div', { class: 'form-grid' }, h('div', null, h('label', { for: 's-exam-name' }, 'Tên kỳ thi'), fields.examName), h('div', null, h('label', { for: 's-exam-date' }, 'Ngày thi'), fields.examDate)),
    h('p', { class: 'hint' }, 'Chỉ hiện đếm ngược khi bạn nhập ngày thi. Hệ thống không suy ra kết quả thi.')),
  h('div', { class: 'card' }, h('h2', null, 'Hiển thị'), h('label', { class: 'check', for: 's-reading' }, fields.reading, 'Hiện kana / Pinyin / IPA trong bài (trừ câu hỏi về cách đọc)'), h('label', { for: 's-font' }, 'Cỡ chữ'), fields.font),
  status, h('button', { class: 'btn big', type: 'submit' }, 'Lưu cài đặt'));

  const confirmInput = h('input', { type: 'text', id: 'reset-confirm', autocomplete: 'off' });
  const resetStatus = h('div', { 'aria-live': 'polite' });
  return h('section', null, h('h1', null, 'Cài đặt'), form,
    h('div', { class: 'card' }, h('h2', null, 'Tài khoản'), h('p', null, `Đăng nhập: ${state.user.email}`),
      h('button', { class: 'btn secondary', type: 'button', onclick: async () => { await api('/api/auth/logout', { method: 'POST' }).catch(() => {}); state.user = null; state.settings = null; go('#/login'); } }, 'Đăng xuất')),
    h('div', { class: 'card' }, h('h2', null, 'Sao lưu'),
      h('p', { class: 'small' }, 'Tải toàn bộ dữ liệu (tiến độ, lịch ôn, sổ từ, lỗi sai, cài đặt) thành một tệp. Tệp có mật khẩu đã băm: đừng gửi cho người khác. Không chứa khóa AI.'),
      h('p', { class: 'small muted' }, 'Khôi phục: tắt máy chủ, xóa data/academy.db-wal và data/academy.db-shm nếu có, thay data/academy.db bằng tệp đã tải (đổi tên cho khớp), rồi bật lại.'),
      h('a', { class: 'btn secondary', href: '/api/backup', download: '' }, 'Tải bản sao lưu')),
    h('div', { class: 'card' }, h('h2', null, 'Kết nối AI'),
      h('p', { class: 'small' }, 'Khóa đặt ở biến môi trường ANTHROPIC_API_KEY trên máy chủ, không lưu trong trình duyệt và không nằm trong bản xuất dữ liệu. Hạn mức mỗi ngày đặt bằng AI_DAILY_LIMIT.'),
      h('a', { href: '#/tutor' }, 'Xem trạng thái kết nối và hạn mức')),
    h('div', { class: 'card' }, h('h3', null, 'Âm thanh'), h('p', { class: 'small' }, 'Nút “Giọng máy” dùng giọng đọc có sẵn của trình duyệt/thiết bị (TTS), không phải audio gốc; chất lượng tùy thiết bị. Chưa có tệp audio, ghi âm hay chấm phát âm.')),
    h('div', { class: 'card warn' }, h('h2', null, 'Xóa toàn bộ tiến độ học'),
      h('p', { class: 'small' }, 'Xóa lượt trả lời, thẻ ôn, lịch sử ôn, sổ lỗi sai và phiên học của tài khoản này. Giữ tài khoản, cài đặt, học liệu và ghi chú. Không hoàn tác được.'),
      h('label', { for: 'reset-confirm' }, 'Gõ “XÓA TIẾN ĐỘ” để xác nhận'), confirmInput,
      h('button', { class: 'btn danger', type: 'button', onclick: async () => {
        try { await api('/api/account/reset-progress', { method: 'POST', body: { confirm: confirmInput.value.trim() } }); resetStatus.replaceChildren(h('p', null, 'Đã xóa tiến độ.')); }
        catch (e) { resetStatus.replaceChildren(h('p', { class: 'error' }, e.message)); }
      } }, 'Xóa tiến độ'), resetStatus));
}

// ---------- Khởi động ----------
buildNav();
const skip = h('a', { class: 'skip-link', href: '#/', onclick: (e) => { e.preventDefault(); document.getElementById('main').focus(); } }, 'Bỏ qua tới nội dung');
document.body.prepend(skip);
addEventListener('hashchange', render);
render();
