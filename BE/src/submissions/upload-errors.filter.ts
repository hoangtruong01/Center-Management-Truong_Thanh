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
import { multerErrorToHttp } from '../common/files/multer-errors.filter';
import { SUBMISSION_FILE_MAX_MB } from './submission-file-types';

/**
 * Lỗi multer (quá dung lượng, sai tên trường, nhiều file) trả tiếng Việt.
 * Chỉ gắn vào route tải file bài nộp.
 */
@Catch(PayloadTooLargeException, BadRequestException, MulterError)
export class SubmissionUploadErrorsFilter implements ExceptionFilter {
  catch(error: HttpException | MulterError, host: ArgumentsHost) {
    // multer 2.3+ đổi chữ lỗi nên Nest không còn tự đổi sang 400: đổi theo mã lỗi.
    const exception = error instanceof MulterError ? multerErrorToHttp(error) : error;
    const res = host.switchToHttp().getResponse<Response>();
    const status = exception.getStatus();
    const body = exception.getResponse();
    const raw =
      typeof body === 'object' && body !== null && 'message' in body
        ? (body as { message: unknown }).message
        : body;

    let message = raw;
    if (exception instanceof PayloadTooLargeException) {
      message = `File quá lớn. Tối đa ${SUBMISSION_FILE_MAX_MB} MB`;
    } else if (
      typeof raw === 'string' &&
      (raw.startsWith('Unexpected field') ||
        raw.startsWith('Unexpected file field') ||
        raw.startsWith('Too many files'))
    ) {
      message = 'Mỗi lần chỉ tải 1 file, gửi trong trường "file"';
    } else if (raw === 'Multipart: Boundary not found') {
      message = 'Yêu cầu phải là multipart/form-data';
    }

    // Giữ mã lỗi cố định (vd. ALREADY_SUBMITTED) nếu service đã gắn
    const code =
      typeof body === 'object' && body !== null && 'code' in body
        ? (body as { code: unknown }).code
        : undefined;

    res.status(status).json({
      statusCode: status,
      ...(typeof code === 'string' ? { code } : {}),
      message,
      error: exception instanceof PayloadTooLargeException ? 'Payload Too Large' : 'Bad Request',
    });
  }
}
