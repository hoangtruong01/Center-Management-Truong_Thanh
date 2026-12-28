import {
  ArgumentsHost,
  BadRequestException,
  Catch,
  ExceptionFilter,
  PayloadTooLargeException,
} from '@nestjs/common';
import type { Response } from 'express';
import { MulterError } from 'multer';
import { LEAVE_ERROR, badLeave } from './leave-errors';
import { LEAVE_IMAGE_MAX_MB } from './leave-images.service';

/** Lỗi tải ảnh của multer thành 400 LEAVE_IMAGE_INVALID; lỗi đã có mã thì giữ nguyên. */
@Catch(MulterError, PayloadTooLargeException, BadRequestException)
export class LeaveUploadErrorsFilter implements ExceptionFilter {
  catch(
    error: MulterError | PayloadTooLargeException | BadRequestException,
    host: ArgumentsHost,
  ) {
    const known =
      error instanceof BadRequestException &&
      'code' in (error.getResponse() as object);
    const tooLarge =
      error instanceof PayloadTooLargeException ||
      (error instanceof MulterError && error.code === 'LIMIT_FILE_SIZE');
    const http = known
      ? error
      : badLeave(
          LEAVE_ERROR.IMAGE_INVALID,
          tooLarge
            ? `Ảnh quá lớn. Tối đa ${LEAVE_IMAGE_MAX_MB} MB`
            : 'Mỗi lần chỉ tải 1 ảnh, gửi trong trường "file"',
        );
    host
      .switchToHttp()
      .getResponse<Response>()
      .status(http.getStatus())
      .json(http.getResponse());
  }
}
