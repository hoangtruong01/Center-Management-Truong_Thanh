import {
  ArgumentsHost,
  BadRequestException,
  Catch,
  ExceptionFilter,
  HttpException,
  PayloadTooLargeException,
} from '@nestjs/common';
import type { Response } from 'express';
import { MulterError } from 'multer';

/**
 * @nestjs/platform-express đổi lỗi multer sang HttpException theo câu thông báo; multer
 * 2.3+ đổi chữ ("Unexpected file field"...) nên lỗi người dùng rơi thành 500. Đổi theo
 * `code` (ổn định) để mọi route tải file trả 400/413 thay vì 500.
 */
export function multerErrorToHttp(error: MulterError): HttpException {
  const message = error.field ? `${error.message} - ${error.field}` : error.message;
  if (error.code === 'LIMIT_FILE_SIZE') return new PayloadTooLargeException(error.message);
  return new BadRequestException(message);
}

@Catch(MulterError)
export class MulterErrorsFilter implements ExceptionFilter {
  catch(error: MulterError, host: ArgumentsHost) {
    const http = multerErrorToHttp(error);
    const status = http.getStatus();
    host.switchToHttp().getResponse<Response>().status(status).json({
      statusCode: status,
      message: error.message,
      error: status === 413 ? 'Payload Too Large' : 'Bad Request',
    });
  }
}
