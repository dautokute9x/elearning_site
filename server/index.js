import { createApp } from './app.js';

const port = Number(process.env.PORT || 3000);
const { server } = createApp({
  dbPath: process.env.DB_PATH || './data/academy.db',
  allowRegistration: process.env.ALLOW_REGISTRATION === '1',
  secureCookies: process.env.COOKIE_SECURE === '1',
});
server.listen(port, process.env.HOST || '127.0.0.1', () => {
  console.log(`MY LANGUAGE ACADEMY đang chạy tại http://${process.env.HOST || '127.0.0.1'}:${port}`);
});
