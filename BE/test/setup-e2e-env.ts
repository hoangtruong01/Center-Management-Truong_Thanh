import type { Server } from 'http';
import { NestApplication } from '@nestjs/core';
import { MongoMemoryServer } from 'mongodb-memory-server';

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

/**
 * mongodb-memory-server tìm cổng trống, nhả ra, rồi mới chạy mongod trên cổng đó. Các bộ test
 * chạy song song có thể chiếm mất cổng trong khoảng hở này, cả bộ hỏng ngẫu nhiên với
 * "Port ... already in use" (trên Windows: mongod thoát với mã 48). Gặp đúng lỗi đó thì mở
 * lại, mỗi lần một cổng mới.
 */
const SO_LAN_MO_MONGO = 5;
const LOI_TRUNG_CONG = /already in use|code "48"/;
const taoMongo = MongoMemoryServer.create.bind(MongoMemoryServer);
MongoMemoryServer.create = async (opts) => {
  for (let lan = 1; ; lan++) {
    try {
      return await taoMongo(opts);
    } catch (err) {
      const trungCong = err instanceof Error && LOI_TRUNG_CONG.test(err.message);
      if (!trungCong || lan === SO_LAN_MO_MONGO) throw err;
    }
  }
};
