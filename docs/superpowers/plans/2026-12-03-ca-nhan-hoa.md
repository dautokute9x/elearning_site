# Cá nhân hóa MY LANGUAGE ACADEMY — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Biến app thành công cụ học cho một người: học được 6.000+ từ đã nhập mà không phải bấm từng từ, có sao lưu một chạm, bỏ bản thử Netlify và các phần giao diện chỉ để "khoe kế hoạch".

**Architecture:** Giữ nguyên Node 22 + `node:sqlite`, SPA không build. Thêm một nguồn từ mới vào `buildQueue` (lấy từ trong sổ theo thứ tự nhập), một route tải bản chụp cơ sở dữ liệu bằng `VACUUM INTO`, và xóa lớp chạy trong trình duyệt (`demo/`, `sql.js`).

**Tech Stack:** Node.js ≥ 22.9, `node:sqlite`, `node:test`, DOM API thuần ở `public/app.js`.

**Spec:** `MY_LANGUAGE_ACADEMY_PROMPT_DAY_DU.txt` (không nằm trong repo; mọi ràng buộc các task cần đã chép ở **Global Constraints** bên dưới — không cần mở tệp gốc) + quyết định của người dùng ngày 2026-12-03: chỉ dùng cá nhân, bỏ bản thử Netlify, nơi chạy máy chủ chưa quyết.

## Global Constraints

- Không nút giả, không điểm giả, không dữ liệu mẫu trình bày như tiến độ thật.
- Lưu vào sổ không tạo thẻ ôn; thẻ chỉ tạo ở lượt trả lời đầu tiên trong phiên.
- Giới hạn từ mới mỗi phiên = `settings.new_per_session[lang]` (mặc định Nhật 5, Anh 3, Trung 3).
- Khóa API chỉ nằm ở biến môi trường máy chủ; không vào DB, không vào tệp sao lưu, không vào trình duyệt.
- Học liệu có bản quyền (`private-data/`) không commit.
- Commit kết thúc bằng hai dòng `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` và `Claude-Session: https://claude.ai/code/session_017944Th6opY3bo23yAAZrYM`.
- `npm test` phải xanh sau mỗi task.

## Review Focus

1. **6.228 từ nhập cùng một lúc có cùng `created_at`** → thứ tự học phải theo thứ tự dòng trong CSV (dùng `rowid`), không ngẫu nhiên theo UUID. Test ở Task 1.
2. **Từ là trọng tâm của bài học mẫu** → không được xuất hiện thêm lần nữa dưới dạng "từ trong sổ". Test ở Task 1.
3. **Ôn đến hạn còn tồn** → không thêm từ trong sổ (giữ quy tắc "ôn quá nhiều thì tạm dừng từ mới"). Test ở Task 1.
4. **Tệp sao lưu tải về giữa lúc đang ghi** → phải là cơ sở dữ liệu nhất quán, mở được bằng `openDb`. Test ở Task 2.
5. **Người chưa đăng nhập gọi route sao lưu** → 401, không lộ dữ liệu. Test ở Task 2.

---

## Đề xuất tổng hợp (để người dùng duyệt)

| # | Loại | Việc | Vì sao với người dùng cá nhân |
|---|---|---|---|
| 1 | Sửa | Tự lấy từ trong sổ vào phiên học | Hiện 6.228 từ đã trích chỉ học được nếu bấm "Đưa vào hàng học mới" từng từ |
| 2 | Thêm | Nút "Tải bản sao lưu" | Toàn bộ tiến độ nằm trong một tệp; mất tệp là mất hết |
| 3 | Bỏ | Bản thử Netlify | Đã chọn bỏ; bớt một bản phải giữ đồng bộ |
| 4 | Bỏ | Danh sách "Các phần của học viện", ô "Chưa triển khai" | Thông tin kế hoạch, không giúp học |
| 5 | Việc tay | Nhập 5 tệp Tettei + 1 tệp Hán ngữ | Dữ liệu đã có trong `private-data/`, chưa vào sổ |

Không đề xuất: bỏ đăng nhập (máy chủ có thể lộ ra mạng), xuất/nhập JSON theo đặc tả (sao lưu tệp DB đủ cho một người, ít mã hơn nhiều), phần triển khai (nơi chạy chưa quyết).

---

### Task 1: Tự lấy từ trong sổ vào phiên học

**Files:**
- Modify: `server/study.js` (hàm `buildQueue`, khối `if (mode === 'plan' && summary.reviews_left === 0)`)
- Modify: `public/app.js` (hàm `previewText`)
- Test: `test/rules.test.js`

**Interfaces:**
- Produces: `buildQueue(...).summary.notebook_items: number` — số từ lấy từ sổ (ngoài bài học và hàng chờ). Bước sinh ra có dạng `{ t: 'new', key: 'v:<itemId>:meaning', item: itemId, skill: 'meaning' }` như từ trong hàng chờ.

- [ ] **Step 1: Viết test thất bại** — `test('phiên học lấy thêm từ trong sổ theo thứ tự nhập, sau bài học và hàng chờ', ...)`:
  - Ghi settings `{ new_per_session: { ja: 5, en: 30, zh: 3 } }` vào bảng `settings`.
  - `createItem` 4 từ tiếng Anh `w1..w4` theo thứ tự, cùng `now` (giống nhập CSV).
  - `buildQueue(db, userId, { mode: 'plan', language: 'en', minutes: 60 }, now)`.
  - Assert: 4 bước `t === 'new'` đầu tiên lấy từ sổ có `item` đúng thứ tự `w1, w2, w3, w4`; mọi bước `new` của mục mẫu (`source_type = 'sample'`, tiếng Anh có sẵn 7 mục không là trọng tâm bài học) đứng sau `w4`; không bước `new` nào có `item` là `focus_item_id` của câu hỏi bài học (`SELECT focus_item_id FROM questions`).
  - Assert giới hạn: đặt `en: 2` → tổng `summary.new_items === 2`.
  - Assert ôn tồn: chèn 3 thẻ `en` đến hạn (`due_at <= now`), gọi với `minutes: 1` (chỉ vừa 2 thẻ × 0,5 phút) để `reviews_left === 1` → `notebook_items === 0`.

- [ ] **Step 2: Chạy, xác nhận thất bại**

Run: `npm test`
Expected: FAIL ở test mới (`notebook_items` là `undefined`).

- [ ] **Step 3: Cài đặt trong `buildQueue`** — sau vòng lặp `queued`, cùng điều kiện `counted.size < cap && fits(EST_MIN.new)`:
  - Truy vấn mục `(owner_id IS NULL OR owner_id = ?) AND language = ?`, chưa có thẻ của người dùng, chưa `queued_at`, không là `focus_item_id` của câu hỏi nào; `ORDER BY i.source_type = 'sample', i.rowid` (từ của người dùng trước, theo thứ tự nhập); `LIMIT cap - counted.size`.
  - Đẩy bước `new` như khối `queued`, tăng `summary.notebook_items` (khởi tạo `0` trong `summary`).

- [ ] **Step 4: `previewText`** — thêm `if (s.notebook_items) parts.push(\`${s.notebook_items} từ mới trong sổ\`)`.

- [ ] **Step 5: Chạy test**

Run: `npm test`
Expected: tất cả PASS.

- [ ] **Step 6: Commit** — `git commit -m "Phiên học tự lấy từ trong sổ theo thứ tự nhập"`

---

### Task 2: Tải bản sao lưu một chạm

**Files:**
- Modify: `server/app.js` (thêm route; `handleApi` thêm nhánh trả nhị phân)
- Modify: `public/app.js` (`pageSettings`: thay `notImplemented('Xuất / khôi phục dữ liệu (JSON)', ...)`)
- Modify: `README.md` (mục sao lưu: cách khôi phục)
- Test: `test/api.test.js`

**Interfaces:**
- Produces: `GET /api/backup` → `200`, `Content-Type: application/vnd.sqlite3`, `Content-Disposition: attachment; filename="academy-YYYY-MM-DD.db"`, thân là tệp SQLite. Handler trả `{ raw: Buffer, headers }`; `handleApi` gửi `raw` nguyên văn khi có.

- [ ] **Step 1: Viết test thất bại** — `test('sao lưu: tải được tệp SQLite đầy đủ, cần đăng nhập', ...)`:
  - `client()('GET', '/api/backup')` chưa đăng nhập → `401`.
  - `A` gọi bằng `fetch` trực tiếp → `200`; 16 byte đầu là `SQLite format 3\0`.
  - Ghi buffer ra tệp tạm (`os.tmpdir()`), `openDb(file)` mở được, `SELECT COUNT(*) FROM users` bằng số người dùng đã đăng ký trong test.

- [ ] **Step 2: Chạy, xác nhận thất bại**

Run: `npm test`
Expected: FAIL (`404`).

- [ ] **Step 3: Cài route trong `createApp`** — `['GET', '/api/backup', () => ...]`: `VACUUM INTO` một tệp tạm trong `os.tmpdir()` (tên ngẫu nhiên), `readFileSync`, `rmSync`, trả `{ raw, headers }`. Với `dbPath === ':memory:'` vẫn chạy được (`VACUUM INTO` hỗ trợ). Comment một dòng: tệp chứa hash mật khẩu và hash phiên — chỉ dành cho chủ máy chủ.

- [ ] **Step 4: Nút trong Cài đặt** — `h('a', { class: 'btn secondary', href: '/api/backup', download: '' }, 'Tải bản sao lưu')` kèm một câu: "Khôi phục: tắt máy chủ, thay tệp `data/academy.db` bằng tệp đã tải, bật lại."

- [ ] **Step 5: Chạy test**

Run: `npm test`
Expected: tất cả PASS.

- [ ] **Step 6: Commit** — `git commit -m "Thêm tải bản sao lưu cơ sở dữ liệu"`

---

### Task 3: Bỏ bản thử Netlify

**Files:**
- Delete: `demo/` (`demo.js`, `_headers`), `scripts/build-demo.js`, `netlify.toml`, thư mục `dist/` trên máy (`rm -rf dist`)
- Modify: `public/styles.css` (bỏ hai quy tắc `.demo-banner`), `.gitignore` (bỏ dòng `dist/`)
- Modify: `package.json` (bỏ `devDependencies.sql.js`, script `build:demo`), `package-lock.json` (`npm uninstall sql.js`)
- Modify: `public/app.js` (`aiButton`: bỏ nhánh `e.status === 404 ? 'Bản thử trong trình duyệt...'`)
- Modify: comment ở `server/routes.js:8`, `server/ai-routes.js:2`, `server/schema.js:216` (bỏ nhắc trình duyệt/sql.js)
- Modify: `README.md` (bỏ mục "Bản thử trên Netlify", dòng `demo/`, `scripts/` trong cây thư mục, nhắc `sql.js` ở dòng yêu cầu)

**Interfaces:** không đổi API. `appRoutes`/`aiRoutes` giữ tách như cũ (gộp không có lợi).

- [ ] **Step 1: Xóa tệp và gói** — `git rm -r demo scripts/build-demo.js netlify.toml && npm uninstall sql.js`
- [ ] **Step 2: Sửa code/README như danh sách Files**
- [ ] **Step 3: Kiểm tra không còn tham chiếu**

Run: `grep -rn "sql.js\|build:demo\|demo/\|demo-banner\|dist/\|Netlify\|bản thử" --include=*.js --include=*.json --include=*.md --include=*.css --include=.gitignore . | grep -v node_modules | grep -v docs/`
Expected: không dòng nào.

- [ ] **Step 4: Chạy test** — `npm test` → tất cả PASS.
- [ ] **Step 5: Commit** — `git commit -m "Bỏ bản thử Netlify"`

Ghi chú cho người dùng: site Netlify đã tạo sẽ build lỗi sau commit này; xóa site trong Netlify hoặc tắt auto-deploy.

---

### Task 4: Gọn giao diện cho một người dùng

**Files:**
- Modify: `public/app.js`
  - Xóa hằng `MODULES` và thẻ "Các phần của học viện" trong `pageLanguage`.
  - Xóa các lời gọi `notImplemented(...)` ở `pageTutor`, `pagePlanner`; nếu không còn lời gọi nào thì xóa hàm `notImplemented`.
  - Trang Hôm nay: dòng `"Mục tiêu quản lý: 8.000 từ..."` trong thẻ tiếng Nhật giữ (là mục tiêu thật của người dùng).

**Interfaces:** không đổi.

- [ ] **Step 1: Xóa như danh sách trên**
- [ ] **Step 2: Kiểm tra** — `grep -n "MODULES\|notImplemented\|Chưa triển khai" public/app.js` → không dòng nào.
- [ ] **Step 3: Chạy app và xem** — `npm start`, mở `#/lang/ja`, `#/tutor`, `#/planner`, `#/settings`; không lỗi console, không ô trống.
- [ ] **Step 4: Commit** — `git commit -m "Bỏ phần giao diện chỉ mô tả kế hoạch"`

---

### Task 5 (việc tay, sau Task 1): Đưa giáo trình vào sổ

- [ ] `npm start`, đăng nhập, vào **Sổ từ → Nhập từ tệp CSV**.
- [ ] Nhập lần lượt `private-data/tettei-n1-goi-dot1.csv` … `dot5.csv`, rồi `han-ngu-1-dot1.csv` (đúng thứ tự này: thứ tự nhập = thứ tự học sau Task 1).
- [ ] Mỗi tệp: xem trước phải báo `0` lỗi; số dòng mới lần lượt 680 / 1.171 / 1.148 / 1.569 / 1.660 / 73.
- [ ] Trang Hôm nay → "Bắt đầu học" tiếng Nhật: phần xem trước có "… từ mới trong sổ".
- [ ] Tải bản sao lưu (Task 2) ngay sau khi nhập xong.
