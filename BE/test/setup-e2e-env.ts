import type { Server } from 'http';
import { NestApplication } from '@nestjs/core';

/**
 * Chạy trước mọi bộ test e2e (setupFiles trong jest-e2e.json).
 *
 * Chặn test chạm vào database thật: đặt MONGODB_URI trỏ tới một cổng không dùng TRƯỚC khi
 * ConfigModule đọc file .env (biến đã có trong process.env được ưu tiên, .env không ghi đè).
 * Mỗi bộ test phải tự đặt lại MONGODB_URI bằng mongodb-memory-server; bộ nào quên
 * sẽ lỗi kết nối ngay thay vì âm thầm dùng database trong .env.
 */
process.env.MONGODB_URI =
  'mongodb://127.0.0.1:9/e2e-phai-dung-mongodb-memory-server';

// Cron quét điểm danh chạy mỗi 15 phút theo đồng hồ thật, chen vào giữa test thì kết quả sai.
// Test cần cron thì tự bỏ biến này.
process.env.DISABLE_CRON = 'true';

/**
 * Mở sẵn cổng HTTP ngay sau app.init(). Nếu không, supertest tự mở cổng ở lượt gọi đầu và
 * đóng lại khi lượt đó xong; các lượt gọi song song đang chờ bị ngắt, bài thử hỏng ngẫu
 * nhiên với "read ECONNRESET" (hay gặp trên máy chạy CI). app.close() sẽ đóng cổng này.
 */
const goc = NestApplication.prototype.init;
NestApplication.prototype.init = async function (this: NestApplication) {
  await goc.call(this);
  const server = this.getHttpServer() as Server;
  if (!server.listening) {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
  }
  return this;
};
