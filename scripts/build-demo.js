// Dựng bản thử tĩnh cho Netlify vào thư mục dist/ (xem demo/demo.js).
import { cpSync, readFileSync, writeFileSync, rmSync } from 'node:fs';

rmSync('dist', { recursive: true, force: true });
cpSync('public', 'dist', { recursive: true });
// Chỉ các module thuần logic; bỏ phần chỉ chạy trên Node (HTTP, node:sqlite).
cpSync('server', 'dist/server', { recursive: true, filter: (src) => !/(app|db|index|ai|ai-routes)\.js$/.test(src) });
cpSync('demo', 'dist', { recursive: true });
for (const f of ['sql-wasm.js', 'sql-wasm.wasm']) cpSync(`node_modules/sql.js/dist/${f}`, `dist/vendor/${f}`);
const html = readFileSync('dist/index.html', 'utf8');
if (!html.includes('src="/app.js"')) throw new Error('index.html không còn thẻ script /app.js');
writeFileSync('dist/index.html', html.replace('src="/app.js"', 'src="/demo.js"').replace('<title>My Language Academy</title>', '<title>My Language Academy (bản thử)</title>'));
console.log('Đã dựng bản thử vào dist/');
