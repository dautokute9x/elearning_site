import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { parseCsv, toCsv } from '../server/csv.js';
import { previewCsv, commitCsv } from '../server/importer.js';
import { updateItem, listItems, createItem } from '../server/items.js';

function setup() {
  const db = openDb(':memory:');
  const userId = crypto.randomUUID();
  db.prepare("INSERT INTO users (id, email, password_hash, created_at) VALUES (?, ?, 'x', 0)").run(userId, `${userId}@example.com`);
  return { db, userId };
}
const HEAD = 'language,term,reading,meaning_vi,topic,sense_key,meaning_source,source_locator';

test('CSV: ngoặc kép, dấu phẩy và xuống dòng trong trường, BOM, CRLF; ghi ngược lại được', () => {
  const rows = parseCsv('﻿a,b,c\r\n"x, y","say ""hi""","dòng 1\ndòng 2"\r\nz,,\r\n');
  assert.deepEqual(rows, [['a', 'b', 'c'], ['x, y', 'say "hi"', 'dòng 1\ndòng 2'], ['z', '', '']]);
  assert.deepEqual(parseCsv(toCsv(rows.slice(1))), rows.slice(1));
});

test('xem trước: dòng lỗi, trùng trong tệp, thiếu cách đọc, từ cùng mặt chữ khác cách đọc/khác nghĩa', () => {
  const { db, userId } = setup();
  const csv = [HEAD,
    'ja,寒気,かんき,Khí lạnh (từ bên ngoài),,,,tr.18',
    'ja,寒気,さむけ,Cảm giác ớn lạnh,,,,tr.18', // cùng mặt chữ, khác cách đọc → mục riêng
    'ja,寒気,かんき,Khí lạnh (từ bên ngoài),,,,tr.18', // trùng trong tệp
    'ja,印鑑,,Con dấu,,,,', // thiếu cách đọc → vẫn nhập, nhóm cần bổ sung
    'fr,bonjour,,Xin chào,,,,', // lỗi ngôn ngữ
    'ja,,なし,Thiếu từ,,,,',
    'ja,講じる,こうじる,"Thực hiện hoặc áp dụng biện pháp, đối sách",,,,', // khác nghĩa với mục mẫu → nghĩa mới (không gộp)
  ].join('\n');
  const p = previewCsv(db, userId, csv);
  assert.equal(p.total, 7);
  assert.equal(p.counts.new, 3);
  assert.equal(p.counts.new_sense, 1);
  assert.equal(p.counts.dup_in_file, 1);
  assert.equal(p.counts.error, 2);
  assert.equal(p.counts.needs_reading, 1);
  assert.deepEqual(p.errors.map((e) => e.line), [6, 7]);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM items WHERE owner_id = ?').get(userId).n, 0, 'xem trước không ghi gì');
  assert.throws(() => previewCsv(db, userId, 'term,reading\nx,y'), /Thiếu cột bắt buộc/);
});

test('so khớp cách đọc bỏ qua dấu cách; cùng nghĩa với mục mẫu thì không nhập trùng', () => {
  const { db, userId } = setup();
  const p = previewCsv(db, userId, `${HEAD}\nzh,明天,míng tiān,Ngày mai,,hanngu1:明天,,\nzh,忙,máng,Bận,,hanngu1:忙,,\nzh,明天,míng tiān,Mai (ngày kế tiếp),,,,\n`);
  assert.equal(p.counts.exists_sample, 2);
  assert.equal(p.counts.new_sense, 1, 'khác nghĩa vẫn tách riêng, không tự gộp');
});

test('nhập lại: không nhân đôi, giữ ID và tiến độ; sửa nghĩa thì bỏ nhãn AI; nhập lại không ghi đè nhãn', () => {
  const { db, userId } = setup();
  const v1 = `${HEAD}\nja,印鑑,いんかん,Con dấu,Danh từ,tettei:18:印鑑,ai,tr.18\nja,真珠,しんじゅ,Ngọc trai,Danh từ,tettei:18:真珠,ai,tr.18\n`;
  assert.equal(commitCsv(db, userId, v1, {}, 1).inserted, 2);
  const item = db.prepare("SELECT * FROM items WHERE owner_id = ? AND term = '印鑑'").get(userId);
  assert.equal(item.meaning_source, 'ai');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM cards').get().n, 0, 'nhập vào sổ không tạo thẻ ôn');
  // Có tiến độ học trên mục này
  db.prepare("INSERT INTO cards (id, user_id, item_id, skill, step, due_at, scheduler, created_at, updated_at) VALUES ('c1', ?, ?, 'meaning', 3, 99, 'steps-v1', 1, 1)").run(userId, item.id);

  const again = commitCsv(db, userId, v1, {}, 2);
  assert.deepEqual([again.inserted, again.updated], [0, 0], 'nhập lại cùng tệp không nhân đôi');

  updateItem(db, userId, item.id, { meaning_vi: 'Con dấu cá nhân (đã đăng ký)' }, 3);
  assert.equal(db.prepare('SELECT meaning_source FROM items WHERE id = ?').get(item.id).meaning_source, null);

  const v2 = v1.replace('Danh từ,tettei:18:印鑑', 'Danh từ (con dấu),tettei:18:印鑑');
  const r = commitCsv(db, userId, v2, {}, 4);
  assert.deepEqual([r.inserted, r.updated], [0, 1], 'sense_key giữ liên kết dù người học đã sửa nghĩa');
  const after = db.prepare('SELECT * FROM items WHERE id = ?').get(item.id);
  assert.equal(after.topic, 'Danh từ (con dấu)');
  assert.equal(after.meaning_vi, 'Con dấu cá nhân (đã đăng ký)', 'không ghi đè nghĩa người học đã sửa');
  assert.equal(after.meaning_source, null, 'không gắn lại nhãn AI');
  assert.equal(db.prepare("SELECT step FROM cards WHERE id = 'c1'").get().step, 3, 'giữ tiến độ');

  const skip = commitCsv(db, userId, v2.replace('(con dấu)', '(khác)'), { update: false }, 5);
  assert.deepEqual([skip.inserted, skip.updated], [0, 0], 'chọn bỏ qua mục đã có');
});

test('quy mô 8.000 dòng: xem trước đúng, không tạo thẻ, tìm kiếm và phân trang dùng được', () => {
  const { db, userId } = setup();
  const lines = [HEAD];
  for (let i = 0; i < 8000; i++) lines.push(`ja,テスト語${i},てすとご${i},Từ thử ${i} (dữ liệu giả lập),Thử,test:${i},,`);
  const csv = lines.join('\n');
  const t0 = Date.now();
  assert.equal(previewCsv(db, userId, csv).counts.new, 8000);
  assert.equal(commitCsv(db, userId, csv, {}, 1).inserted, 8000);
  assert.ok(Date.now() - t0 < 15000, `chậm: ${Date.now() - t0}ms`);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM cards').get().n, 0);
  const page = listItems(db, userId, { language: 'ja', source: 'user', page: '3' });
  assert.equal(page.total, 8000);
  assert.equal(page.items.length, 50);
  assert.equal(listItems(db, userId, { q: 'テスト語7999' }).items[0].term, 'テスト語7999');
});

test('thêm từ bằng biểu mẫu dùng cùng quy tắc trùng với nhập CSV', () => {
  const { db, userId } = setup();
  createItem(db, userId, { language: 'zh', term: '明天', reading: 'míngtiān', meaning_vi: 'ngày mai (thử)' }, 0);
  assert.throws(() => createItem(db, userId, { language: 'zh', term: '明天', reading: 'Míng Tiān', meaning_vi: 'ngày mai (thử)' }, 0), (e) => e.code === 'duplicate');
  assert.doesNotThrow(() => createItem(db, userId, { language: 'zh', term: '明天', reading: 'míngtiān', meaning_vi: 'hôm sau (thử)' }, 0), 'khác nghĩa thì là nghĩa mới');
});
