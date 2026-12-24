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
import * as fs from 'fs';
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

export async function createScriptAppContext(): Promise<INestApplicationContext> {
  prepareScriptEnv();
  assertMongoUriReadable(mongoUriBeforeBoot());
  return NestFactory.createApplicationContext(AppModule, {
    logger: scriptNestLogger,
    abortOnError: false,
  });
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
