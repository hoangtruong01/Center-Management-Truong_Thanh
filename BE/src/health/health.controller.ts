import {
  Controller,
  Get,
  Header,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { ApiTags } from '@nestjs/swagger';
import { Connection } from 'mongoose';

export interface HealthResponse {
  status: 'ok' | 'unavailable';
  /** 7 ký tự đầu của commit đang chạy; null khi không chạy trên Render. */
  commit: string | null;
}

export const DB_PING_TIMEOUT_MS = 2_000;

/**
 * PLT-07: backend có sống không, có nối được database không và đang chạy bản nào.
 * Route CÔNG KHAI: chỉ trả đúng hai trường trên, không trả cấu hình hay nội dung lỗi.
 * Render tự đặt biến RENDER_GIT_COMMIT.
 */
@ApiTags('App')
@Controller('health')
export class HealthController {
  constructor(@InjectConnection() private readonly connection: Connection) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async check(): Promise<HealthResponse> {
    const commit =
      /^[\da-f]{7}/i.exec(process.env.RENDER_GIT_COMMIT ?? '')?.[0] ?? null;
    if (await this.dbAnswers()) return { status: 'ok', commit };
    throw new ServiceUnavailableException({
      status: 'unavailable',
      commit,
    } satisfies HealthResponse);
  }

  /** Mất kết nối thì driver chờ tới 30 giây mới báo lỗi, nên phải tự đặt giới hạn. */
  private async dbAnswers(): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    const timedOut = new Promise<false>((resolve) => {
      timer = setTimeout(() => resolve(false), DB_PING_TIMEOUT_MS);
    });
    const ping = async () => {
      await this.connection.db!.admin().ping();
      return true;
    };
    try {
      return await Promise.race([ping().catch(() => false), timedOut]);
    } finally {
      clearTimeout(timer);
    }
  }
}
