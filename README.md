# MY LANGUAGE ACADEMY

Website học ngoại ngữ cá nhân (Nhật · Anh · Trung), giải thích bằng tiếng Việt. Theo đặc tả `MY_LANGUAGE_ACADEMY_PROMPT_DAY_DU.txt`, hướng B (có tài khoản, dữ liệu lưu trên máy chủ).

**Trạng thái: giai đoạn 1, bước 1–2 (nền tảng + vòng học, ôn tập, sổ lỗi sai).** Chưa triển khai lên máy chủ công khai.

## Chạy

Cần Node.js ≥ 22.9 (dùng `node:sqlite` có sẵn). Chạy `npm install` trước lần đầu: máy chủ dùng `@anthropic-ai/sdk` cho phần AI (bước 4), bản thử Netlify dùng `sql.js`.

```bash
npm start
```

Mở http://127.0.0.1:3000. Tài khoản đầu tiên tự đăng ký được; sau đó đăng ký bị tắt trừ khi đặt `ALLOW_REGISTRATION=1`.

```bash
npm test
```

Biến môi trường (xem `.env.example`, tự đọc từ `.env` nếu có): `PORT`, `HOST` (mặc định `127.0.0.1`), `DB_PATH` (mặc định `./data/academy.db`), `ALLOW_REGISTRATION`, `COOKIE_SECURE` (bật khi chạy sau HTTPS). Chưa có biến bí mật nào.

Để mở từ điện thoại trong cùng mạng: `HOST=0.0.0.0 npm start` rồi vào `http://<IP máy>:3000`. Khi đưa lên Internet cần chạy sau HTTPS và đặt `COOKIE_SECURE=1`.

## Bản thử trên Netlify (chỉ để xem giao diện)

`netlify.toml` dựng một **trang tĩnh** vào `dist/` (`npm run build:demo`). Bản này chạy chính logic học/lịch ôn của máy chủ ngay trong trình duyệt (SQLite WebAssembly qua sql.js), dữ liệu lưu trong localStorage:

- Không có tài khoản, **không đồng bộ** giữa điện thoại và máy tính (không đạt tiêu chí 8 của đặc tả).
- Xóa dữ liệu trình duyệt / chế độ ẩn danh là mất tiến độ. Có nút "Xóa dữ liệu bản thử" ở đầu trang.
- Bản đầy đủ có tài khoản vẫn là `npm start` (cần máy chủ Node có ổ đĩa bền).

Triển khai: Netlify → Add new site → Import from GitHub → chọn repo và nhánh. Lệnh build và thư mục `dist` đã có sẵn trong `netlify.toml`.

**Sao lưu:** Cài đặt → "Tải bản sao lưu" (`GET /api/backup`) tải một tệp SQLite nhất quán, chụp bằng `VACUUM INTO` ngay cả khi máy chủ đang chạy. Tệp có hash mật khẩu, không có khóa AI.

**Khôi phục:** dừng máy chủ → xóa `data/academy.db-wal` và `data/academy.db-shm` nếu có (nếu để lại, SQLite có thể áp nhật ký cũ lên tệp mới) → đổi tên tệp đã tải thành `data/academy.db` → bật lại.

## Cấu trúc

```
server/
  index.js     khởi động máy chủ
  app.js       HTTP, xác thực (scrypt + cookie HttpOnly), định tuyến API, phục vụ tệp tĩnh
  db.js        mở SQLite (node:sqlite)
  schema.js    migration (PRAGMA user_version), nạp dữ liệu mẫu — dùng chung với bản thử
  routes.js    các API học tập — dùng chung với bản thử
  seed.js      dữ liệu mẫu tự biên soạn: 20 mục Nhật, 10 Anh, 10 Trung, 4 bài
  srs.js       thuật toán lịch ôn bước 0–7, quy tắc "ước tính nhớ được"
  time.js      múi giờ, "ngày học" (bắt đầu 04:00 giờ địa phương)
  study.js     dựng hàng đợi phiên theo ngân sách phút, chấm, kích hoạt thẻ, lịch ôn, sổ lỗi sai
  stats.js     Dashboard, tiến độ, kế hoạch, danh sách bài, sổ lỗi sai
  ai.js        lớp gọi Claude: prompt, schema, kiểm tra đầu ra, cache, hạn mức (chỉ chạy trên Node)
  ai-routes.js API cần AI, đăng ký riêng ở app.js nên bản thử trình duyệt không có
  items.js     sổ từ: tìm/lọc/phân trang, thêm/sửa, ghi chú, hàng học mới
  settings.js  cài đặt và giá trị mặc định
public/        giao diện một trang (HTML/CSS/JS thuần, không bước build)
demo/          lớp chạy API trong trình duyệt cho bản thử Netlify
scripts/       build-demo.js
test/          node:test — lịch ôn, múi giờ, API end-to-end với đồng hồ giả lập
```

## Đã hoạt động (có kiểm thử)

- Tài khoản riêng; mọi truy vấn lọc theo người dùng; tài khoản khác nhận 404. Đăng nhập trên trình duyệt khác thấy cùng dữ liệu.
- Cài đặt: múi giờ, phút/ngày, tỷ trọng tuần, từ mới/phiên, ngôn ngữ ưu tiên, ngày nghỉ, ngày thi, hiện kana/Pinyin/IPA, cỡ chữ.
- **Vòng học**: chọn ngôn ngữ + 5/10/15/30/60 phút hoặc tùy chỉnh → xem trước nội dung phiên → đọc ngữ cảnh (dịch ẩn, bấm mới hiện) → trả lời (trắc nghiệm / tự nhớ / tự viết) → giải thích → ghi lịch sử → lịch ôn + sổ lỗi sai → lưu phiên.
- Hàng đợi theo ngân sách phút; bài dài được chia; tạm dừng, kết thúc sớm, tải lại trang tiếp tục đúng câu chưa làm.
- Lịch ôn theo mục 7 đặc tả (4 mức nhớ, bước 0–7, 10 phút khi quên). Trắc nghiệm sai luôn là "quên". Luyện thêm/luyện lỗi không đổi hạn (có tùy chọn bật). Thẻ chỉ tạo khi trả lời lần đầu kiến thức trọng tâm. Mỗi bước của phiên tối đa một lượt; gửi lại không nhân đôi.
- Câu sai quay lại sau ≥3 câu khác, một lần mỗi phiên. Ôn quá nhiều thì tạm dừng từ mới; hạn gốc không bị sửa.
- Sổ lỗi sai: tự lưu, đếm lần sai, mới → đang luyện → đã cải thiện (3 lần đúng trong ≥2 ngày học), mở lại khi sai lại; luyện lại một lỗi hoặc tất cả.
- Sổ từ: tìm kiếm, lọc ngôn ngữ/chủ đề/trạng thái/nguồn, phân trang 50 mục, xem chi tiết + thẻ theo kỹ năng + lịch sử, ghi chú riêng, thêm/sửa từ của mình (giữ ID, tăng phiên bản khi đổi từ/cách đọc/nghĩa), "Đưa vào hàng học mới".
- Dashboard / Tiến độ / Kế hoạch dùng số liệu thật: phút học (chỉ khi tab hiện + có thao tác), thẻ đến hạn/quá hạn, số mục ≠ số thẻ, tỷ lệ đúng có mẫu số, tự đánh giá tách riêng, điểm yếu chỉ khi ≥10 câu được chấm, đếm ngược chỉ khi có ngày thi, dự báo 7 ngày.
- Nhập CSV UTF-8 (`#/import`): kiểm tra dòng lỗi (tải báo cáo lỗi), trùng trong tệp, thiếu cách đọc, từ cùng mặt chữ khác cách đọc/khác nghĩa (không tự gộp), xem trước rồi mới lưu. Nhập lại cùng tệp không nhân đôi; cập nhật giữ ID và tiến độ; `sense_key` giữ liên kết kể cả khi bạn đã sửa nghĩa. Nhập không tạo thẻ ôn. Thử với 8.000 dòng giả lập.
- Nghĩa có `meaning_source=ai` hiện nhãn "Nghĩa AI soạn, chưa kiểm tra"; sửa nghĩa trong mục từ sẽ bỏ nhãn.
- **AI (bước 4)**, khi máy chủ có `ANTHROPIC_API_KEY`: giải thích mục từ (Sổ từ → mở một từ) và nhận xét bài viết tự do (sau khi lưu bài trong phiên học). Đầu ra JSON có schema, kiểm tra trước khi hiển thị; mọi kết quả gắn nhãn "AI tạo, có thể sai" + mức tự tin, có nút "Góp ý chưa phù hợp". AI không sửa điểm, không đổi lịch ôn, không tự thêm từ vào sổ. Lỗi AI không làm mất bài viết và không tính là trả lời sai. Giải thích mục từ được cache dùng chung theo nội dung + phiên bản prompt + mô hình; hạn mức mỗi ngày theo tài khoản.
- Xóa toàn bộ tiến độ (gõ "XÓA TIẾN ĐỘ").
- Giọng đọc máy của trình duyệt (gắn nhãn "Giọng máy", không tự phát).

## Chưa làm

| Phần | Trạng thái |
|---|---|
| Nhập Excel .xlsx trực tiếp, bước ghép cột tùy chỉnh | Chưa làm — hiện nhận CSV UTF-8 đúng tên cột (Excel: Lưu thành → CSV UTF-8) |
| Xuất/khôi phục JSON | Bước 3 — chưa làm |
| Ngữ pháp, đọc hiểu N1, dán bài báo, nghe, dịch, IPA/HSK chuyên sâu, ghi âm, kiểm tra tuần/tháng | Giai đoạn 2–3 — giao diện chỉ ghi "Chưa triển khai" |
| Lịch tháng, nhắc học | Chưa làm |
| AI Tutor hỏi đáp tự do, đóng vai, sinh bài theo điểm yếu | Giai đoạn 2 — chưa làm |
| Đổi mật khẩu, xóa tài khoản | Chưa làm |
| Phát hiện sửa đồng thời trên hai thiết bị (ngoài phiên học) | Chưa làm — ghi chú/sửa từ: lần lưu sau ghi đè |

## Mặc định tự chọn (chưa được người dùng xác nhận)

- Công nghệ: Node.js + SQLite có sẵn trong Node, giao diện JS thuần, không có bước build.
- AI: mô hình `claude-opus-5-5` qua `@anthropic-ai/sdk`, effort `low`, `max_tokens` 1500, hạn mức 50 lượt/ngày/tài khoản. Kết quả nhận xét bài viết lưu theo lượt trả lời; hỏi lại cùng bài thì trả kết quả đã lưu.
- "Ngày học" bắt đầu 04:00 theo múi giờ hồ sơ; thẻ hẹn theo ngày đến hạn lúc 04:00 của ngày đó. Thời gian một phiên tính vào ngày học lúc bắt đầu phiên.
- Ước tính thời gian: ôn 0,5 phút/thẻ; câu hỏi 1 phút; câu tự viết 2 phút; phần đọc bài 2 phút.
- Câu sai quay lại sau 3 câu khác. Ngừng tính giờ sau 2 phút không thao tác.
- Trắc nghiệm đúng mặc định "Nhớ được", đổi được sang Khó nhớ/Thành thạo nếu thẻ chưa có lượt ôn mới hơn.
- Câu tự viết không tạo thẻ ôn (chưa có chấm). Câu bỏ qua không tính đúng/sai và quay lại ở phiên sau.
- Học liệu mẫu dùng chung, không sửa được; người học thêm ghi chú riêng.
- Phiên âm tiếng Anh: giọng Mỹ, ký hiệu kiểu Cambridge (US). Không gán cấp JLPT/HSK cho dữ liệu mẫu.
- Đăng ký chỉ mở khi chưa có tài khoản nào.

## Giao diện

Theo bộ quy tắc thiết kế [Hallmark](https://github.com/Nutlope/hallmark) (theme **Hum**, áp dụng cho màn hình ứng dụng, mức *restyle*: giữ bố cục, đổi hệ màu/chữ/nút). Giấy kem có hạt, mực xanh đen, vàng lê cho hành động chính, xanh dương cho liên kết và focus, san hô cho lỗi/cảnh báo, mint cho tăng trưởng. Mọi màu đi qua token ở `:root` trong `public/styles.css`.

Font: Nunito (giấy phép SIL OFL, `public/fonts/OFL-Nunito.txt`), tự lưu trong repo (chỉ subset Latin + tiếng Việt), thay cho Chillax của theme vì Chillax không có dấu tiếng Việt. Chữ Nhật/Trung dùng font hệ thống.

## Học liệu từ giáo trình

Nội dung trích từ giáo trình có bản quyền **không đưa vào repo** (repo đang công khai). Tệp CSV trích ra nằm trong `private-data/` (đã có trong `.gitignore`) và được nhập vào tài khoản qua `#/import`.

## Dữ liệu mẫu

Toàn bộ trong `server/seed.js` là **dữ liệu minh họa tự biên soạn**, không phải danh sách từ của 徹底日本語トレーニング hay đề thi thật; hiển thị nhãn "Mẫu tự biên soạn". Bài tiếng Nhật ghi "Luyện N1 (mô phỏng)". Dữ liệu mẫu không tạo tiến độ cho người học.
