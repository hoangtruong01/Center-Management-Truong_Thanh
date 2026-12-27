import { ConflictException } from '@nestjs/common';

export const USER_EXISTS = 'USER_EXISTS';

type ContactField = 'email' | 'phone';

/**
 * 409 khi email hoặc SĐT đã có tài khoản khác; `fields` cho biết ô nào trùng.
 * Giữ nguyên câu tiếng Anh: bản web cũ dò theo chữ "already exists".
 */
export class UserExistsException extends ConflictException {
  constructor(readonly fields: ContactField[]) {
    super({
      statusCode: 409,
      code: USER_EXISTS,
      message: 'User already exists',
      fields,
    });
  }
}

/** Đổi lỗi E11000 trên email hoặc SĐT thành 409; lỗi khác (kể cả trùng mã HS/GV) trả nguyên. */
export function asUserExists(error: unknown): unknown {
  const e = error as { code?: number; keyPattern?: Record<string, unknown> };
  if (e?.code !== 11000 || !e.keyPattern) return error;
  const fields = (['email', 'phone'] as const).filter(
    (f) => f in e.keyPattern!,
  );
  return fields.length > 0 ? new UserExistsException(fields) : error;
}
