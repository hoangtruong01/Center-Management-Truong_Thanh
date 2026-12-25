/**
 * Khởi động AppModule cho script mà không ghi gì lúc khởi động.
 *
 * Bình thường khi app khởi động (NODE_ENV khác production): Mongoose tự tạo collection và index
 * trên database đích, và các @Cron (quét điểm danh 15 phút/lần, đóng lớp hết hạn) chạy được
 * trong lúc script còn sống. Script chạy thử thì không được ghi gì, nên trước khi khởi động:
 *   MONGO_AUTO_INDEX=false   không tạo index (app.module.ts)
 *   MONGO_AUTO_CREATE=false  không tạo collection trống, lỗi kết nối báo ngay không thử lại (app.module.ts)
 *   DISABLE_CRON=true        các hàm @Cron thoát ngay
 * Không đặt các biến này trên server thật.
 *
 * Lỗi lúc khởi động: logger mặc định của Nest in cả stack lỗi kết nối (có thể chứa nguyên chuỗi kết nối,
 * mật khẩu hoặc tên máy chủ) rồi process.exit(1) trước khi script kịp che. Nên ở đây: kiểm URI trước khi
 * kết nối, dùng scriptNestLogger, và abortOnError=false để lỗi được ném lại cho script tự in qua
 * describeScriptError.
 */
import { INestApplicationContext, LoggerService } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import * as dotenv from 'dotenv';
import { EventEmitter } from 'events';
import * as fs from 'fs';
import mongoose, { Connection } from 'mongoose';
import * as path from 'path';
import { AppModule } from '../app.module';
import { assertMongoUriReadable, describeScriptError } from './script-guards';

export function prepareScriptEnv(env: NodeJS.ProcessEnv = process.env): void {
  env.MONGO_AUTO_INDEX = 'false';
  env.MONGO_AUTO_CREATE = 'false';
  env.DISABLE_CRON = 'true';
}

function safeNestMessage(message: unknown): string {
  return describeScriptError(String(message), process.env.MONGODB_URI);
}

/**
 * Logger của Nest khi chạy script: không in stack, che chuỗi kết nối.
 * Lỗi dạng Error thì bỏ qua: abortOnError=false ném lại lỗi đó cho script, script in qua describeScriptError.
 * Log thường (khởi tạo module...) cũng bỏ cho gọn.
 */
export const scriptNestLogger: LoggerService = {
  log: () => undefined,
  debug: () => undefined,
  verbose: () => undefined,
  warn: (message: unknown) => console.warn(safeNestMessage(message)),
  error: (message: unknown) => {
    if (message instanceof Error) return;
    console.error(safeNestMessage(message));
  },
};

/** Thời gian chờ tối đa để provider Mongoose kịp tạo kết nối sau khi một provider khác đã lỗi. */
const LATE_CONNECTION_WAIT_MS = 1000;

/**
 * Mongoose phát 'createConnection' trên `mongoose.events` mỗi khi tạo kết nối (lib/mongoose.js),
 * nhưng bộ type chưa khai báo thuộc tính này.
 */
function mongooseEvents(): EventEmitter {
  return (mongoose as unknown as { events: EventEmitter }).events;
}

/**
 * Chạy `boot` (khởi động Nest). Nếu lỗi: đóng các kết nối Mongoose mà lần khởi động này mở rồi mới ném lại.
 *
 * Với abortOnError=false, Nest không dọn provider đã chạy. Provider Mongoose chạy song song với provider khác
 * (ví dụ JwtStrategy lỗi vì thiếu JWT_SECRET), nên có thể tạo và nối xong kết nối SAU khi lỗi đã ném ra.
 * Kết nối đó giữ tiến trình sống mãi (jest treo). Ở đây chờ kết nối của lần khởi động này ổn định rồi đóng.
 */
export async function bootClosingConnectionsOnError<T>(
  boot: () => Promise<T>,
): Promise<T> {
  const created: Connection[] = [];
  const track = (conn: Connection) => created.push(conn);
  mongooseEvents().on('createConnection', track);
  try {
    return await boot();
  } catch (err) {
    for (
      let waited = 0;
      created.length === 0 && waited < LATE_CONNECTION_WAIT_MS;
      waited += 50
    ) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    await Promise.all(
      created.map(async (conn) => {
        await conn.asPromise().catch(() => undefined);
        await conn.close().catch(() => undefined);
      }),
    );
    throw err;
  } finally {
    mongooseEvents().off('createConnection', track);
  }
}

export async function createScriptAppContext(): Promise<INestApplicationContext> {
  prepareScriptEnv();
  assertMongoUriReadable(mongoUriBeforeBoot());
  return bootClosingConnectionsOnError(() =>
    NestFactory.createApplicationContext(AppModule, {
      logger: scriptNestLogger,
      abortOnError: false,
    }),
  );
}

/**
 * MONGODB_URI trước khi khởi động app, cùng thứ tự ConfigModule dùng: biến môi trường, không có
 * thì file .env ở thư mục đang chạy (chỉ đọc, không nạp vào process.env). Trả nguyên văn, kể cả
 * biến `${...}` chưa thay; undefined nếu không có.
 */
export function mongoUriBeforeBoot(
  env: NodeJS.ProcessEnv = process.env,
  cwd: string = process.cwd(),
): string | undefined {
  if (env.MONGODB_URI !== undefined) return env.MONGODB_URI;
  try {
    return dotenv.parse(fs.readFileSync(path.resolve(cwd, '.env'))).MONGODB_URI;
  } catch {
    return undefined;
  }
}
