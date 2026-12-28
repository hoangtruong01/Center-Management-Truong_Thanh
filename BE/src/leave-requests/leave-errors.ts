import {
  BadRequestException,
  ConflictException,
  HttpException,
  NotFoundException,
} from '@nestjs/common';

/** Mã lỗi của đơn xin nghỉ, để web và app hiện đúng câu. */
export const LEAVE_ERROR = {
  // 400
  NO_LESSONS: 'LEAVE_NO_LESSONS',
  TOO_LONG: 'LEAVE_TOO_LONG',
  NOTE_REQUIRED: 'LEAVE_NOTE_REQUIRED',
  REJECT_REASON_REQUIRED: 'LEAVE_REJECT_REASON_REQUIRED',
  INVALID_RANGE: 'LEAVE_INVALID_RANGE',
  IMAGE_INVALID: 'LEAVE_IMAGE_INVALID',
  TOO_MANY_IMAGES: 'LEAVE_TOO_MANY_IMAGES',
  // 404
  IMAGE_MISSING: 'LEAVE_IMAGE_MISSING',
  // 409
  TOO_LATE: 'LEAVE_TOO_LATE',
  LESSON_UNAVAILABLE: 'LEAVE_LESSON_UNAVAILABLE',
  DUPLICATE: 'LEAVE_DUPLICATE',
  ALREADY_PROCESSED: 'LEAVE_ALREADY_PROCESSED',
} as const;
export type LeaveErrorCode = (typeof LEAVE_ERROR)[keyof typeof LEAVE_ERROR];

const body = (
  statusCode: number,
  code: LeaveErrorCode,
  message: string,
  extra: object = {},
) => ({ statusCode, code, message, ...extra });

export const badLeave = (code: LeaveErrorCode, message: string) =>
  new BadRequestException(body(400, code, message));

export const leaveConflict = (
  code: LeaveErrorCode,
  message: string,
  extra?: object,
): HttpException => new ConflictException(body(409, code, message, extra));

export const leaveImageMissing = () =>
  new NotFoundException(
    body(404, LEAVE_ERROR.IMAGE_MISSING, 'Ảnh không còn trên máy chủ'),
  );
