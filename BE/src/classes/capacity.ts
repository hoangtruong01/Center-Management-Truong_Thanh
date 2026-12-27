import { ConflictException } from '@nestjs/common';

export const CLASS_FULL = 'CLASS_FULL';
/** Danh sách lớp bị sửa liên tục trong lúc ghi, thử lại nhiều lần vẫn không ghi được. */
export const CLASS_BUSY = 'CLASS_BUSY';
export const CLASS_BUSY_MESSAGE =
  'Danh sách lớp vừa thay đổi liên tục nên chưa thêm được, vui lòng thử lại';
export type EnrollFailure = typeof CLASS_FULL | typeof CLASS_BUSY;
/** Lớp cũ chưa đặt sĩ số: bằng mặc định của schema, cũng là số web đang hiện. */
export const DEFAULT_MAX_STUDENTS = 30;

interface Sized {
  maxStudents?: number | null;
  studentIds?: unknown[] | null;
}

export const maxStudentsOf = (cls: Sized): number =>
  Math.floor(cls.maxStudents || 0) || DEFAULT_MAX_STUDENTS;

/** Số chỗ còn lại, không âm (lớp cũ có thể đang vượt sĩ số). */
export const remainingSeats = (cls: Sized): number =>
  Math.max(0, maxStudentsOf(cls) - (cls.studentIds?.length ?? 0));

export function classFullMessage(cls: Sized): string {
  const max = maxStudentsOf(cls);
  const left = remainingSeats(cls);
  return left > 0
    ? `Lớp chỉ còn ${left} chỗ (tối đa ${max} học sinh)`
    : `Lớp đã đủ sĩ số (tối đa ${max} học sinh)`;
}

export const classFullError = (cls: Sized) =>
  new ConflictException({
    statusCode: 409,
    code: CLASS_FULL,
    message: classFullMessage(cls),
    maxStudents: maxStudentsOf(cls),
    remaining: remainingSeats(cls),
  });

export const classBusyError = () =>
  new ConflictException({
    statusCode: 409,
    code: CLASS_BUSY,
    message: CLASS_BUSY_MESSAGE,
  });

/** Chặn khi thêm `adding` học sinh mới sẽ vượt sĩ số. Không thêm ai thì luôn qua. */
export function assertCapacity(cls: Sized, adding: number): void {
  if (adding > 0 && adding > remainingSeats(cls)) throw classFullError(cls);
}
