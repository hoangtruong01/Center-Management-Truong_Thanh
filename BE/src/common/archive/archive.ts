import { ConflictException } from '@nestjs/common';

/**
 * Lưu trữ (DAT-03): bản ghi có `archivedAt` thì ẩn khỏi danh sách mặc định và không sửa được
 * cho tới khi khôi phục. Bản ghi cũ không có trường này = đang hoạt động.
 */

/** Điều kiện "chưa lưu trữ", khớp cả bản ghi không có trường archivedAt. */
export const NOT_ARCHIVED = { archivedAt: null } as const;

export interface ArchiveListQuery {
  includeArchived?: string;
  archivedOnly?: string;
}

/** Bộ lọc danh sách theo ?includeArchived=true / ?archivedOnly=true (chỉ dùng cho admin). */
export function archiveFilter(query?: ArchiveListQuery): Record<string, unknown> {
  if (query?.archivedOnly === 'true') return { archivedAt: { $ne: null } };
  if (query?.includeArchived === 'true') return {};
  return { ...NOT_ARCHIVED };
}

const LABEL = {
  user: 'Tài khoản',
  class: 'Lớp học',
  session: 'Buổi học',
} as const;
export type ArchivableKind = keyof typeof LABEL;

export function recordArchived(kind: ArchivableKind): ConflictException {
  return new ConflictException({
    statusCode: 409,
    code: 'RECORD_ARCHIVED',
    message: `${LABEL[kind]} đang được lưu trữ. Hãy khôi phục trước.`,
  });
}

export function assertNotArchived(
  kind: ArchivableKind,
  doc: { archivedAt?: Date | null } | null | undefined,
): void {
  if (doc?.archivedAt) throw recordArchived(kind);
}
