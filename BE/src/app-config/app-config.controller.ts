import { Controller, Get, Header, Logger } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  MaintenanceService,
  type MaintenanceStatus,
} from '../maintenance/maintenance.service';

/**
 * PLT-04: cấu hình app mobile (phiên bản tối thiểu, link store, bảo trì).
 * Route CÔNG KHAI (app gọi trước khi đăng nhập), không có JwtAuthGuard; dùng throttle mặc định.
 * Không trả dữ liệu nhạy cảm. Bảo trì do admin bật tắt (PLT-20), các trường khác đọc biến môi trường.
 *
 * Biến môi trường:
 * - APP_MIN_VERSION_IOS, APP_MIN_VERSION_ANDROID: "x.y.z". Thiếu/sai → "0.0.0" (không chặn ai).
 * - APP_LATEST_VERSION: "x.y.z" (tuỳ chọn, để app gợi ý cập nhật). Thiếu/sai → null.
 * - APP_STORE_URL_IOS, APP_STORE_URL_ANDROID: link https tới store. Thiếu/sai → null.
 */
export interface AppConfigResponse {
  minAppVersion: { ios: string; android: string };
  latestAppVersion: string | null;
  storeUrl: { ios: string | null; android: string | null };
  maintenance: MaintenanceStatus;
}

const VERSION_RE = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
const NO_MIN_VERSION = '0.0.0';

@ApiTags('App')
@Controller('app')
export class AppConfigController {
  private readonly logger = new Logger(AppConfigController.name);

  constructor(private readonly maintenance: MaintenanceService) {}

  @Get('config')
  @Header('Cache-Control', 'no-store')
  async getConfig(): Promise<AppConfigResponse> {
    return {
      minAppVersion: {
        ios: this.version('APP_MIN_VERSION_IOS') ?? NO_MIN_VERSION,
        android: this.version('APP_MIN_VERSION_ANDROID') ?? NO_MIN_VERSION,
      },
      latestAppVersion: this.version('APP_LATEST_VERSION'),
      storeUrl: {
        ios: this.httpsUrl('APP_STORE_URL_IOS'),
        android: this.httpsUrl('APP_STORE_URL_ANDROID'),
      },
      maintenance: await this.maintenance.current(),
    };
  }

  private version(name: string): string | null {
    const value = process.env[name]?.trim();
    if (!value) return null;
    if (VERSION_RE.test(value)) return value;
    this.logger.warn(`${name} không đúng dạng x.y.z, bỏ qua`);
    return null;
  }

  private httpsUrl(name: string): string | null {
    const value = process.env[name]?.trim();
    if (!value) return null;
    try {
      if (new URL(value).protocol === 'https:') return value;
    } catch {
      // rơi xuống cảnh báo
    }
    this.logger.warn(`${name} không phải link https hợp lệ, bỏ qua`);
    return null;
  }
}
