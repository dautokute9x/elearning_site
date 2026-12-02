// DỮ LIỆU MẪU TỰ BIÊN SOẠN — dùng để kiểm chứng luồng học.
// Không phải danh sách từ của 徹底日本語トレーニング hay bất kỳ giáo trình/đề thi nào.
// Không gán cấp JLPT/HSK vì chưa đối chiếu nguồn chính thức.
// Sửa đáp án/câu hỏi đáng kể thì tăng `version`; lượt làm cũ vẫn giữ bản chụp câu hỏi lúc làm.
// Phiên âm tiếng Anh: giọng Mỹ (General American), ký hiệu theo kiểu từ điển Cambridge (US).

export const SAMPLE_SOURCE = 'Dữ liệu mẫu tự biên soạn (không phải nội dung giáo trình)';

const ja = [
  ['講じる', 'こうじる', 'động từ', 'Thực hiện, áp dụng (biện pháp, đối sách)', 'Công việc', '会社は再発防止策を講じる必要がある。', 'Công ty cần thực hiện biện pháp ngăn ngừa tái diễn.', 'Thường đi với 対策・措置・手段・策. Sắc thái trang trọng, văn bản.', '対策を講じる、措置を講じる、再発防止策を講じる'],
  ['再発防止', 'さいはつぼうし', 'danh từ', 'Ngăn ngừa tái diễn (sự cố, lỗi)', 'Công việc', '再発防止に向けて、作業手順を見直した。', 'Hướng tới ngăn ngừa tái diễn, chúng tôi đã xem lại quy trình làm việc.', '', '再発防止策、再発防止に努める'],
  ['是正', 'ぜせい', 'danh từ / する', 'Chấn chỉnh, sửa cho đúng', 'Nhân sự/tuyển dụng', '労働時間の偏りを是正する。', 'Chấn chỉnh sự chênh lệch về thời gian làm việc.', 'Dùng cho tình trạng/chế độ chưa đúng, không dùng cho sửa lỗi chính tả.', '是正措置、格差を是正する'],
  ['遵守', 'じゅんしゅ', 'danh từ / する', 'Tuân thủ (quy định, pháp luật)', 'Xây dựng', '現場では安全規則を遵守してください。', 'Tại công trường, hãy tuân thủ quy định an toàn.', '', '法令遵守、規則を遵守する'],
  ['踏まえる', 'ふまえる', 'động từ', 'Dựa trên, căn cứ vào', 'Nhân sự/tuyển dụng', '面接の結果を踏まえて、採用を決定する。', 'Căn cứ vào kết quả phỏng vấn để quyết định tuyển dụng.', 'Nghĩa gốc 踏む là "giẫm"; trong văn bản dùng với nghĩa "dựa trên".', '〜を踏まえて、現状を踏まえる'],
  ['見込み', 'みこみ', 'danh từ', 'Dự kiến, triển vọng', 'Vận tải', '荷物は明日到着する見込みです。', 'Hàng dự kiến sẽ đến vào ngày mai.', '', '〜見込みだ、見込みが立たない'],
  ['打診', 'だしん', 'danh từ / する', 'Thăm dò ý kiến (trước khi chính thức đề nghị)', 'Công việc', '取引先に納期の延長を打診した。', 'Đã thăm dò ý kiến đối tác về việc gia hạn thời hạn giao hàng.', '', '〜を打診する、意向を打診する'],
  ['折衝', 'せっしょう', 'danh từ / する', 'Thương lượng, đàm phán', 'Xuất nhập khẩu', '価格について先方と折衝を重ねた。', 'Đã nhiều lần thương lượng với phía đối tác về giá.', 'Gần với 交渉 nhưng trang trọng hơn.', '折衝を重ねる'],
  ['滞る', 'とどこおる', 'động từ', 'Bị đình trệ, ứ đọng, chậm trễ', 'Hành chính', '書類の不備で手続きが滞っている。', 'Thủ tục đang bị đình trệ do hồ sơ có thiếu sót.', '', '支払いが滞る、業務が滞る'],
  ['不備', 'ふび', 'danh từ', 'Thiếu sót, không đầy đủ', 'Hành chính', '申請書に不備があったため、再提出した。', 'Vì đơn đăng ký có thiếu sót nên đã nộp lại.', '', '書類の不備、不備がある'],
  ['円滑', 'えんかつ', 'tính từ な', 'Suôn sẻ, trôi chảy', 'Công việc', '業務を円滑に進めるため、情報を共有する。', 'Chia sẻ thông tin để công việc tiến hành suôn sẻ.', '', '円滑に進む、円滑な運営'],
  ['一環', 'いっかん', 'danh từ', 'Một phần (trong chuỗi hoạt động)', 'Nhân sự/tuyển dụng', '研修の一環として、現場を見学した。', 'Như một phần của khóa đào tạo, đã tham quan hiện trường.', '', '〜の一環として'],
  ['着工', 'ちゃっこう', 'danh từ / する', 'Khởi công', 'Xây dựng', '新しい倉庫は来月着工する予定だ。', 'Kho mới dự kiến khởi công vào tháng sau.', 'Đối với 竣工 (hoàn công).', ''],
  ['竣工', 'しゅんこう', 'danh từ / する', 'Hoàn công, hoàn thành công trình', 'Xây dựng', '工事は予定より早く竣工した。', 'Công trình đã hoàn công sớm hơn dự kiến.', 'Đối với 着工 (khởi công).', ''],
  ['通関', 'つうかん', 'danh từ', 'Thông quan', 'Xuất nhập khẩu', '通関手続きに必要な書類を確認する。', 'Kiểm tra giấy tờ cần thiết cho thủ tục thông quan.', '', '通関手続き、通関業者'],
  ['納期', 'のうき', 'danh từ', 'Thời hạn giao hàng', 'Xuất nhập khẩu', '納期に間に合うよう、生産を調整した。', 'Đã điều chỉnh sản xuất để kịp thời hạn giao hàng.', '', '納期に間に合う、納期を守る'],
  ['人手不足', 'ひとでぶそく', 'danh từ', 'Thiếu nhân lực', 'Nhân sự/tuyển dụng', '建設業界では人手不足が深刻だ。', 'Trong ngành xây dựng, tình trạng thiếu nhân lực rất nghiêm trọng.', '', '人手不足が深刻だ'],
  ['待遇', 'たいぐう', 'danh từ', 'Đãi ngộ (lương, chế độ)', 'Nhân sự/tuyển dụng', '待遇を改善して、人材の定着を図る。', 'Cải thiện đãi ngộ nhằm giữ chân nhân lực.', '', '待遇を改善する、待遇面'],
  ['懸念', 'けねん', 'danh từ / する', 'Lo ngại', 'Kinh tế', '燃料価格の上昇による影響が懸念される。', 'Người ta lo ngại ảnh hưởng do giá nhiên liệu tăng.', 'Thường dùng ở thể bị động 懸念される trong báo chí.', '懸念を示す、〜が懸念される'],
  ['余儀なくされる', 'よぎなくされる', 'cụm động từ', 'Buộc phải (làm điều không mong muốn)', 'Vận tải', '台風の影響で、配送の中止を余儀なくされた。', 'Do ảnh hưởng của bão, buộc phải hủy việc giao hàng.', 'Cấu trúc: N を余儀なくされる. Chủ thể bị hoàn cảnh ép buộc.', '中止を余儀なくされる、変更を余儀なくされる'],
];

const en = [
  ['family', '/ˈfæm.əl.i/', 'danh từ', 'Gia đình', 'Đời sống', 'I live with my family.', 'Tôi sống cùng gia đình.'],
  ['work', '/wɝːk/', 'động từ / danh từ', 'Làm việc; công việc', 'Công việc', 'I work in an office.', 'Tôi làm việc ở văn phòng.'],
  ['morning', '/ˈmɔːr.nɪŋ/', 'danh từ', 'Buổi sáng', 'Đời sống', 'Good morning!', 'Chào buổi sáng!'],
  ['water', '/ˈwɑː.t̬ɚ/', 'danh từ', 'Nước', 'Đời sống', 'Can I have some water, please?', 'Cho tôi xin chút nước được không?'],
  ['name', '/neɪm/', 'danh từ', 'Tên', 'Đời sống', 'My name is Lan.', 'Tên tôi là Lan.'],
  ['meet', '/miːt/', 'động từ', 'Gặp', 'Giao tiếp', 'Nice to meet you.', 'Rất vui được gặp bạn.'],
  ['help', '/help/', 'động từ / danh từ', 'Giúp đỡ; sự giúp đỡ', 'Giao tiếp', 'Can you help me?', 'Bạn có thể giúp tôi không?'],
  ['thank you', '/ˈθæŋk ˌjuː/', 'cụm từ', 'Cảm ơn', 'Giao tiếp', 'Thank you for your help.', 'Cảm ơn sự giúp đỡ của bạn.'],
  ['office', '/ˈɑː.fɪs/', 'danh từ', 'Văn phòng', 'Công việc', 'The office is on the second floor.', 'Văn phòng ở tầng hai.'],
  ['email', '/ˈiː.meɪl/', 'danh từ / động từ', 'Thư điện tử; gửi email', 'Công việc', 'Please email me tomorrow.', 'Ngày mai hãy gửi email cho tôi nhé.'],
];

const zh = [
  ['今天', 'jīntiān', 'danh từ', 'Hôm nay', 'Đời sống', '今天我很忙。', 'Hôm nay tôi rất bận.'],
  ['明天', 'míngtiān', 'danh từ', 'Ngày mai', 'Đời sống', '明天见！', 'Mai gặp nhé!'],
  ['工作', 'gōngzuò', 'động từ / danh từ', 'Làm việc; công việc', 'Công việc', '我在公司工作。', 'Tôi làm việc ở công ty.'],
  ['朋友', 'péngyou', 'danh từ', 'Bạn bè', 'Đời sống', '他是我的朋友。', 'Anh ấy là bạn của tôi.'],
  ['喜欢', 'xǐhuan', 'động từ', 'Thích', 'Đời sống', '我喜欢喝茶。', 'Tôi thích uống trà.'],
  ['咖啡', 'kāfēi', 'danh từ', 'Cà phê', 'Đời sống', '你喝咖啡吗？', 'Bạn có uống cà phê không?'],
  ['时间', 'shíjiān', 'danh từ', 'Thời gian', 'Đời sống', '我没有时间。', 'Tôi không có thời gian.'],
  ['一起', 'yìqǐ', 'phó từ', 'Cùng nhau', 'Giao tiếp', '我们一起去吧。', 'Chúng ta cùng đi nhé.'],
  ['忙', 'máng', 'tính từ', 'Bận', 'Đời sống', '你忙吗？', 'Bạn có bận không?'],
  ['休息', 'xiūxi', 'động từ', 'Nghỉ ngơi', 'Đời sống', '周末我在家休息。', 'Cuối tuần tôi nghỉ ngơi ở nhà.'],
];

const pad = (n) => String(n).padStart(2, '0');
export const SAMPLE_ITEMS = [
  ...ja.map(([term, reading, pos, meaning, topic, ex, exVi, nuance, colloc], i) => ({ id: `sample-ja-${pad(i + 1)}`, language: 'ja', term, reading, part_of_speech: pos, meaning_vi: meaning, topic, example: ex, example_vi: exVi, nuance: nuance || null, collocations: colloc || null })),
  ...en.map(([term, reading, pos, meaning, topic, ex, exVi], i) => ({ id: `sample-en-${pad(i + 1)}`, language: 'en', term, reading, part_of_speech: pos, meaning_vi: meaning, topic, example: ex, example_vi: exVi })),
  ...zh.map(([term, reading, pos, meaning, topic, ex, exVi], i) => ({ id: `sample-zh-${pad(i + 1)}`, language: 'zh', term, reading, part_of_speech: pos, meaning_vi: meaning, topic, example: ex, example_vi: exVi })),
];

const byTerm = (lang, term) => SAMPLE_ITEMS.find((i) => i.language === lang && i.term === term).id;

// Mỗi câu hỏi có đúng một kiến thức trọng tâm (focus) + kỹ năng; chỉ thẻ đó được kích hoạt khi trả lời.
// type: mcq (chấm theo đáp án đã lưu) | recall (tự nhớ rồi tự đánh giá) | open (tự viết, lưu bài, chưa chấm tự động)
export const SAMPLE_LESSONS = [
  {
    id: 'sample-ja-l1', language: 'ja', ord: 1, title: 'Email báo cáo sự cố chậm xuất hàng', level: 'Luyện N1 (mô phỏng)', est_minutes: 9, intro_minutes: 2,
    situation: 'Bạn nhận được email của đối tác báo cáo nguyên nhân chậm xuất hàng và biện pháp khắc phục.',
    goal: 'Hiểu và dùng được 不備・滞る・踏まえる・講じる trong văn bản công việc.',
    lines: [
      { text: '件名：出荷遅延についてのご報告', vi: 'Tiêu đề: Báo cáo về việc chậm xuất hàng' },
      { text: '先日の出荷遅延について、原因と今後の対応をご報告いたします。', vi: 'Chúng tôi xin báo cáo nguyên nhân và cách xử lý sắp tới về việc chậm xuất hàng hôm trước.' },
      { text: '調査の結果、輸出書類に不備があり、通関手続きが二日間滞っていたことが分かりました。', vi: 'Kết quả điều tra cho thấy hồ sơ xuất khẩu có thiếu sót, khiến thủ tục thông quan bị đình trệ hai ngày.' },
      { text: '今回の結果を踏まえ、書類を提出する前に二名で確認する体制に改めます。', vi: 'Dựa trên kết quả lần này, chúng tôi sẽ chuyển sang cơ chế hai người kiểm tra trước khi nộp hồ sơ.' },
      { text: '弊社としては、同様の問題が起きないよう、再発防止策を講じてまいります。', vi: 'Về phía công ty chúng tôi, sẽ thực hiện các biện pháp ngăn ngừa tái diễn để vấn đề tương tự không xảy ra.' },
      { text: '今後とも業務が円滑に進むよう努めますので、よろしくお願いいたします。', vi: 'Chúng tôi sẽ nỗ lực để công việc từ nay tiến hành suôn sẻ, rất mong quý công ty tiếp tục hợp tác.' },
    ],
    review_terms: ['通関', '再発防止'],
    questions: [
      { type: 'mcq', skill: 'meaning', category: 'vocab', focus: '不備', context_line: 2, prompt: 'Trong câu trên, 「不備」 có nghĩa là gì?', options: ['Thiếu sót, không đầy đủ', 'Được chuẩn bị kỹ', 'Bị thất lạc', 'Quá hạn nộp'], answer: 0, explanation: '不備 = chưa được trang bị/chuẩn bị đầy đủ → thiếu sót. 「書類に不備がある」 là cách nói thường gặp khi hồ sơ thiếu hoặc sai. "Bị thất lạc" là 紛失, "quá hạn" là 期限切れ.' },
      { type: 'mcq', skill: 'reading', category: 'reading', focus: '滞る', context_line: 2, prompt: 'Chọn cách đọc đúng của 「滞って」.', options: ['とどこおって', 'ととのって', 'とまって', 'たいって'], answer: 0, explanation: '滞る đọc là とどこおる (bị đình trệ). ととのう là 整う (được chuẩn bị xong), とまる là 止まる (dừng lại). Âm on 滞 là たい (渋滞), nhưng động từ đọc âm kun とどこおる.' },
      { type: 'mcq', skill: 'meaning', category: 'vocab', focus: '踏まえる', context_line: 3, prompt: '「今回の結果を踏まえ」 nghĩa là gì?', options: ['Dựa trên kết quả lần này', 'Bỏ qua kết quả lần này', 'Công bố kết quả lần này', 'Giẫm lên kết quả lần này'], answer: 0, explanation: '踏まえる = lấy làm căn cứ, dựa trên. Bẫy: 踏む nghĩa đen là "giẫm", nhưng 踏まえる trong văn bản không mang nghĩa đen này. 「〜を踏まえて」 thường mở đầu cho quyết định/đề xuất.' },
      { type: 'mcq', skill: 'usage', category: 'vocab', focus: '講じる', context_line: 4, prompt: 'Chọn từ điền vào chỗ trống: 再発防止策を＿＿必要がある。', options: ['講じる', '起こす', '果たす', '招く'], answer: 0, explanation: '策・対策・措置 thường đi với 講じる (thực hiện biện pháp). 起こす = gây ra; 果たす đi với 役割・責任 (hoàn thành vai trò); 招く = dẫn đến kết quả xấu (混乱を招く).' },
      { type: 'recall', skill: 'meaning', category: 'vocab', focus: '円滑', context_line: 5, prompt: '「円滑に進む」 nghĩa là gì? Hãy tự nhớ trước rồi mới xem đáp án.', answer: 'Tiến hành suôn sẻ, trôi chảy', explanation: '円滑 (えんかつ): suôn sẻ, không vướng mắc. 円滑に進める／円滑な運営.' },
      { type: 'open', skill: 'write', category: 'vocab', focus: '講じる', context_line: null, prompt: 'Vận dụng: Viết một câu tiếng Nhật đề xuất biện pháp cải thiện công việc của bạn, dùng 「〜策を講じる」 hoặc 「対策を講じる」.', samples: ['残業を減らすため、業務の分担を見直すなどの対策を講じるべきだと思います。', '確認漏れを防ぐため、チェックリストを導入するなどの再発防止策を講じます。'], explanation: 'Có nhiều cách viết đúng. Tự đối chiếu: (1) có đối tượng là 策/対策/措置; (2) có mục đích rõ (〜ため、〜よう); (3) văn phong lịch sự phù hợp công việc.' },
    ],
  },
  {
    id: 'sample-ja-l2', language: 'ja', ord: 2, title: 'Tin ngắn: thiếu nhân lực trong ngành vận tải', level: 'Luyện N1 (mô phỏng)', est_minutes: 7, intro_minutes: 2,
    situation: 'Một đoạn tin ngắn (tự biên soạn, mô phỏng văn phong báo chí) về tình trạng thiếu tài xế.',
    goal: 'Nhận diện 人手不足・待遇・懸念・余儀なくされる trong văn phong báo chí.',
    lines: [
      { text: '物流業界では、運転手の人手不足が深刻になっている。', vi: 'Trong ngành logistics, tình trạng thiếu tài xế đang trở nên nghiêm trọng.' },
      { text: '一部の企業は、待遇を改善して人材の確保に努めている。', vi: 'Một số doanh nghiệp đang cải thiện đãi ngộ để cố gắng đảm bảo nhân lực.' },
      { text: 'しかし、燃料価格の上昇もあり、経営への影響が懸念されている。', vi: 'Tuy nhiên, giá nhiên liệu cũng tăng nên người ta lo ngại về ảnh hưởng đến hoạt động kinh doanh.' },
      { text: '地方では、一部路線の運休を余儀なくされた会社もある。', vi: 'Ở địa phương, cũng có công ty buộc phải tạm ngừng một số tuyến.' },
    ],
    review_terms: [],
    questions: [
      { type: 'mcq', skill: 'meaning', category: 'vocab', focus: '人手不足', context_line: 0, prompt: '「人手不足」 nghĩa là gì?', options: ['Thiếu nhân lực', 'Thiếu tay nghề', 'Thiếu thiết bị', 'Thiếu vốn'], answer: 0, explanation: '人手 (ひとで) = người làm việc, nhân lực; 不足 = thiếu. "Thiếu tay nghề" gần với 技術不足/経験不足.' },
      { type: 'mcq', skill: 'reading', category: 'reading', focus: '待遇', context_line: 1, prompt: 'Chọn cách đọc đúng của 「待遇」.', options: ['たいぐう', 'たいよう', 'まちぐう', 'だいぐう'], answer: 0, explanation: '待遇 đọc là たいぐう (đãi ngộ). 待 âm on たい, 遇 âm on ぐう (như 境遇).' },
      { type: 'mcq', skill: 'usage', category: 'grammar', focus: '余儀なくされる', context_line: 3, prompt: 'Chọn cách dùng đúng.', options: ['台風のため、イベントの中止を余儀なくされた。', '台風のため、イベントの中止を余儀なくした。', '台風のため、イベントが中止を余儀なくされた楽しみだ。', '台風のため、イベントを中止に余儀なくされる予定だ。'], answer: 0, explanation: 'Mẫu: N を余儀なくされる (bị hoàn cảnh buộc phải N). Dạng chủ động 余儀なくする dùng khi chủ ngữ là nguyên nhân (台風がイベントの中止を余儀なくした), câu 2 thiếu chủ ngữ nguyên nhân nên không tự nhiên.' },
      { type: 'recall', skill: 'meaning', category: 'vocab', focus: '懸念', context_line: 2, prompt: '「影響が懸念されている」 nghĩa là gì? Tự nhớ trước rồi xem đáp án.', answer: 'Người ta lo ngại về ảnh hưởng', explanation: '懸念 (けねん) = lo ngại. Thể bị động 懸念される rất hay gặp trong báo chí, không cần nêu ai lo ngại.' },
    ],
  },
  {
    id: 'sample-en-l1', language: 'en', ord: 1, title: 'Chào hỏi đồng nghiệp mới', level: 'Nền tảng', est_minutes: 7, intro_minutes: 2,
    situation: 'Ngày đầu làm việc, Lan gặp đồng nghiệp tên Tom ở văn phòng.',
    goal: 'Chào hỏi, giới thiệu tên và nơi làm việc; nhận diện IPA của morning, meet.',
    lines: [
      { text: 'Lan: Good morning. My name is Lan.', vi: 'Lan: Chào buổi sáng. Tôi tên là Lan.' },
      { text: "Tom: Nice to meet you, Lan. I'm Tom.", vi: 'Tom: Rất vui được gặp chị, Lan. Tôi là Tom.' },
      { text: 'Lan: Nice to meet you too. I work in the office on the second floor.', vi: 'Lan: Tôi cũng rất vui được gặp anh. Tôi làm việc ở văn phòng tầng hai.' },
      { text: 'Tom: Thank you. Please email me if you need help.', vi: 'Tom: Cảm ơn chị. Nếu cần giúp gì, chị cứ gửi email cho tôi nhé.' },
    ],
    review_terms: [],
    questions: [
      { type: 'mcq', skill: 'reading', category: 'reading', focus: 'morning', context_line: 0, prompt: 'Chọn phiên âm IPA đúng (giọng Mỹ) của "morning".', options: ['/ˈmɔːr.nɪŋ/', '/ˈmʌn.deɪ/', '/ˈmɔːr.nɪ/', '/ˈmiː.tɪŋ/'], answer: 0, explanation: '/ˈmɔːr.nɪŋ/: âm /ɔː/ như "o" kéo dài, /r/ phát âm rõ (giọng Mỹ), kết thúc bằng /ŋ/ (giống "ng" tiếng Việt). /ˈmʌn.deɪ/ là Monday; /ˈmiː.tɪŋ/ là meeting.' },
      { type: 'mcq', skill: 'meaning', category: 'vocab', focus: 'meet', context_line: 1, prompt: '"Nice to meet you" nghĩa là gì?', options: ['Rất vui được gặp bạn', 'Hẹn gặp lại bạn', 'Bạn khỏe không?', 'Cảm ơn bạn'], answer: 0, explanation: 'meet = gặp (lần đầu, gặp mặt). Câu dùng khi mới làm quen. "Hẹn gặp lại" là See you (later).' },
      { type: 'mcq', skill: 'usage', category: 'vocab', focus: 'meet', context_line: 2, prompt: 'Điền vào chỗ trống: Nice to ____ you too.', options: ['meet', 'meat', 'see you', 'know'], answer: 0, explanation: 'Cụm cố định: Nice to meet you (too). "meat" (/miːt/, thịt) phát âm giống "meet" nhưng là từ khác — bẫy chính tả.' },
      { type: 'recall', skill: 'meaning', category: 'vocab', focus: 'office', context_line: 2, prompt: '"office" nghĩa là gì? Tự nhớ trước rồi xem đáp án.', answer: 'Văn phòng', explanation: 'office /ˈɑː.fɪs/ (giọng Mỹ). Ví dụ: I work in an office.' },
      { type: 'open', skill: 'write', category: 'vocab', focus: null, context_line: null, prompt: 'Vận dụng: Viết 1–2 câu tiếng Anh giới thiệu tên và nơi bạn làm việc.', samples: ['Hello. My name is Thao. I work in an office in Tokyo.', "Hi, I'm Thao. Nice to meet you."], explanation: 'Tự đối chiếu: có "My name is…" hoặc "I\'m…"; động từ "work" chia đúng với "I"; dùng "in/at" trước nơi làm việc.' },
    ],
  },
  {
    id: 'sample-zh-l1', language: 'zh', ord: 1, title: 'Rủ bạn đi uống cà phê', level: 'Ôn nền tảng (ước lượng HSK 1–2, chưa đối chiếu phiên bản)', est_minutes: 6, intro_minutes: 2,
    situation: 'Hai người bạn hẹn nhau một buổi uống cà phê.',
    goal: 'Ôn 明天・忙・一起; chú ý thanh điệu.',
    lines: [
      { text: 'A：你明天忙吗？', reading: 'Nǐ míngtiān máng ma?', vi: 'A: Ngày mai bạn có bận không?' },
      { text: 'B：明天我要工作，不太有时间。', reading: 'Míngtiān wǒ yào gōngzuò, bú tài yǒu shíjiān.', vi: 'B: Ngày mai tôi phải làm việc, không có nhiều thời gian lắm.' },
      { text: 'A：那后天呢？我们一起喝咖啡吧。', reading: 'Nà hòutiān ne? Wǒmen yìqǐ hē kāfēi ba.', vi: 'A: Thế còn ngày kia? Chúng ta cùng đi uống cà phê nhé.' },
      { text: 'B：好啊！我很喜欢咖啡。', reading: 'Hǎo a! Wǒ hěn xǐhuan kāfēi.', vi: 'B: Được đó! Tôi rất thích cà phê.' },
    ],
    review_terms: ['工作', '时间', '咖啡'],
    questions: [
      { type: 'mcq', skill: 'reading', category: 'reading', focus: '明天', context_line: 0, prompt: 'Chọn Pinyin đúng của 「明天」.', options: ['míngtiān', 'mìngtiān', 'míngtián', 'mīngtiàn'], answer: 0, explanation: '明 míng thanh 2 (đi lên), 天 tiān thanh 1 (cao, ngang).' },
      { type: 'mcq', skill: 'meaning', category: 'vocab', focus: '忙', context_line: 0, prompt: '「你明天忙吗？」 hỏi điều gì?', options: ['Ngày mai bạn có bận không?', 'Ngày mai bạn có rảnh đi chơi không?', 'Ngày mai bạn làm gì?', 'Ngày mai bạn có mệt không?'], answer: 0, explanation: '忙 máng = bận. 吗 biến câu thành câu hỏi có/không. "Mệt" là 累 lèi.' },
      { type: 'mcq', skill: 'usage', category: 'grammar', focus: '一起', context_line: 2, prompt: 'Điền vào chỗ trống: 我们＿＿喝咖啡吧。', options: ['一起', '时间', '朋友', '咖啡'], answer: 0, explanation: '一起 (yìqǐ, cùng nhau) đứng trước động từ: 我们一起 + động từ + 吧 = rủ cùng làm gì. Lưu ý 一 đổi thanh: yī → yì trước thanh 3 (起 qǐ).' },
      { type: 'recall', skill: 'meaning', category: 'vocab', focus: '一起', context_line: 2, prompt: '「一起」 nghĩa là gì? Tự nhớ trước rồi xem đáp án.', answer: 'Cùng nhau', explanation: '一起 yìqǐ: cùng nhau. Ví dụ: 我们一起去吧。' },
      { type: 'open', skill: 'write', category: 'vocab', focus: null, context_line: null, prompt: 'Vận dụng: Viết một câu tiếng Trung rủ bạn làm việc gì đó cùng nhau, dùng 「一起……吧」.', samples: ['我们一起吃饭吧。', '明天我们一起去公园吧。'], explanation: 'Tự đối chiếu: 一起 đứng trước động từ, 吧 ở cuối câu để rủ rê.' },
    ],
  },
];

export function seedSampleContent(db, now = Date.now()) {
  const upItem = db.prepare(`INSERT INTO items (id, owner_id, language, kind, term, reading, meaning_vi, part_of_speech, topic, nuance, collocations, example, example_vi, source_type, source_title, version, created_at, updated_at)
    VALUES (?, NULL, ?, 'vocab', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'sample', ?, 1, ?, ?)
    ON CONFLICT(id) DO UPDATE SET term=excluded.term, reading=excluded.reading, meaning_vi=excluded.meaning_vi, part_of_speech=excluded.part_of_speech, topic=excluded.topic, nuance=excluded.nuance, collocations=excluded.collocations, example=excluded.example, example_vi=excluded.example_vi, source_title=excluded.source_title`);
  for (const i of SAMPLE_ITEMS) {
    upItem.run(i.id, i.language, i.term, i.reading, i.meaning_vi, i.part_of_speech, i.topic, i.nuance ?? null, i.collocations ?? null, i.example, i.example_vi, SAMPLE_SOURCE, now, now);
  }
  const upLesson = db.prepare(`INSERT INTO lessons (id, language, ord, title, level, est_minutes, data, source_type, source_title, version)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'sample', ?, 1)
    ON CONFLICT(id) DO UPDATE SET ord=excluded.ord, title=excluded.title, level=excluded.level, est_minutes=excluded.est_minutes, data=excluded.data, source_title=excluded.source_title`);
  const upQ = db.prepare(`INSERT INTO questions (id, lesson_id, ord, type, skill, category, focus_item_id, context_line, data, version)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET ord=excluded.ord, type=excluded.type, skill=excluded.skill, category=excluded.category, focus_item_id=excluded.focus_item_id, context_line=excluded.context_line, data=excluded.data, version=excluded.version`);
  for (const l of SAMPLE_LESSONS) {
    const data = { situation: l.situation, goal: l.goal, lines: l.lines, intro_minutes: l.intro_minutes, review_item_ids: l.review_terms.map((t) => byTerm(l.language, t)) };
    upLesson.run(l.id, l.language, l.ord, l.title, l.level, l.est_minutes, JSON.stringify(data), SAMPLE_SOURCE);
    l.questions.forEach((q, n) => {
      const qd = { prompt: q.prompt, options: q.options ?? null, answer: q.answer ?? null, explanation: q.explanation, samples: q.samples ?? null };
      upQ.run(`${l.id}-q${n + 1}`, l.id, n + 1, q.type, q.skill, q.category, q.focus ? byTerm(l.language, q.focus) : null, q.context_line, JSON.stringify(qd), q.version ?? 1);
    });
  }
}
