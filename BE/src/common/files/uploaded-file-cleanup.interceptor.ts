import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { unlink } from 'fs/promises';
import { Observable, catchError, from, mergeMap, throwError } from 'rxjs';

type RequestWithFiles = {
  file?: Express.Multer.File;
  files?: Express.Multer.File[] | Record<string, Express.Multer.File[]>;
};

/**
 * Xoá file multer đã ghi xuống đĩa khi request bị từ chối ở bất kỳ bước nào sau
 * khi tải lên: ValidationPipe (body sai), kiểm nội dung file, hoặc service (sai
 * quyền, sai lớp...). Không để lại file mồ côi (SEC-05).
 *
 * Đặt SAU FileInterceptor: `@UseInterceptors(FileInterceptor(...), UploadedFileCleanupInterceptor)`.
 * Pipe chạy bên trong next.handle(), nên lỗi của pipe cũng đi qua đây.
 * Chỉ dọn file có `path` (diskStorage); memoryStorage không ghi đĩa.
 */
@Injectable()
export class UploadedFileCleanupInterceptor implements NestInterceptor {
  private readonly logger = new Logger(UploadedFileCleanupInterceptor.name);

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<RequestWithFiles>();
    return next
      .handle()
      .pipe(
        catchError((err: unknown) =>
          from(this.cleanup(req)).pipe(mergeMap(() => throwError(() => err))),
        ),
      );
  }

  private async cleanup(req: RequestWithFiles): Promise<void> {
    const files = [
      req.file,
      ...(Array.isArray(req.files)
        ? req.files
        : Object.values(req.files ?? {}).flat()),
    ].filter((f): f is Express.Multer.File => !!f?.path);

    await Promise.all(
      files.map((f) =>
        unlink(f.path).catch((e: NodeJS.ErrnoException) => {
          if (e?.code !== 'ENOENT') {
            this.logger.warn(
              `Không xoá được file tải lên bị từ chối: ${f.filename}`,
            );
          }
        }),
      ),
    );
  }
}
