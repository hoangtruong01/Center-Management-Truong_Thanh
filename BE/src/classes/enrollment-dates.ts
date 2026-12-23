import { Types } from 'mongoose';
import {
  ENROLLMENT_SOURCE,
  EnrollmentSource,
} from './schemas/class.schema';

/** Mốc vào lớp của 1 HS: buổi bắt đầu trước mốc này không tính cho HS đó. */
export interface EnrollmentMark {
  at: Date;
  source: EnrollmentSource;
}

/** Dạng tối thiểu của lớp để tính mốc (lean doc hoặc doc native). */
export interface ClassForEnrollment {
  _id: unknown;
  studentIds?: unknown[] | null;
  enrollments?: Array<{
    studentId: unknown;
    enrolledAt: Date | string;
    enrolledAtSource: EnrollmentSource;
  }> | null;
}

/** Lần duyệt chuyển lớp vào 1 lớp (metadata của ApprovalRequest, id dạng chuỗi). */
export interface TransferApproval {
  studentId: string;
  toClassId: string;
  approvedAt: Date;
}

/** Nguồn dữ liệu cho phần suy mốc; service dùng model, script dùng collection native. */
export interface EnrollmentFallbackSource {
  /** createdAt của các tài khoản, theo id. Tài khoản không còn thì không có trong map. */
  userCreatedAt(studentIds: string[]): Promise<Map<string, Date>>;
  /** Các lần duyệt chuyển lớp vào các lớp này, của các HS này. */
  transferApprovals(
    classIds: string[],
    studentIds: string[],
  ): Promise<TransferApproval[]>;
}

const HEX24 = /^[0-9a-fA-F]{24}$/;

const idOf = (value: unknown): string | null => {
  if (value instanceof Types.ObjectId) return value.toHexString();
  if (value && typeof value === 'object' && '_id' in value) {
    return idOf((value as { _id: unknown })._id);
  }
  const s = value === null || value === undefined ? '' : String(value);
  return HEX24.test(s) ? s.toLowerCase() : null;
};

const validDate = (value: unknown): Date | null => {
  if (value === null || value === undefined) return null;
  const d = value instanceof Date ? value : new Date(value as string);
  return Number.isNaN(d.getTime()) ? null : d;
};

/** Dòng ngày vào lớp ghi lúc thêm HS (nguồn chắc chắn). */
export function exactEnrollment(studentId: string, at: Date = new Date()) {
  return {
    studentId: new Types.ObjectId(studentId),
    enrolledAt: at,
    enrolledAtSource: ENROLLMENT_SOURCE.Exact,
  };
}

/**
 * Mốc suy ra khi lớp chưa có dòng enrollment cho HS: lấy mốc muộn nhất trong các nguồn.
 * Không có nguồn nào (tài khoản không còn) thì null: không tính vắng cho HS đó.
 */
export function inferEnrollmentMark(
  createdAt?: Date | null,
  approvedAt?: Date | null,
): EnrollmentMark | null {
  const created = validDate(createdAt);
  const approved = validDate(approvedAt);
  if (approved && (!created || approved.getTime() >= created.getTime())) {
    return { at: approved, source: ENROLLMENT_SOURCE.Approval };
  }
  if (created) return { at: created, source: ENROLLMENT_SOURCE.CreatedAt };
  return null;
}

/** Mốc đủ chắc để ghi vắng thật khi bù (không phải mốc đoán từ createdAt). */
export function isTrustedEnrollmentMark(mark: EnrollmentMark): boolean {
  return mark.source !== ENROLLMENT_SOURCE.CreatedAt;
}

/**
 * Mốc vào lớp của mọi HS đang trong các lớp: classId -> studentId -> mốc.
 * Có dòng enrollments thì dùng dòng đó; thiếu thì suy từ approvedAt chuyển lớp / createdAt.
 * HS không có mốc (tài khoản không còn) thì không có trong map.
 */
export async function loadEnrollmentMarks(
  classes: ClassForEnrollment[],
  source: EnrollmentFallbackSource,
): Promise<Map<string, Map<string, EnrollmentMark>>> {
  const result = new Map<string, Map<string, EnrollmentMark>>();
  const missing: Array<{ classId: string; studentId: string }> = [];

  for (const cls of classes) {
    const classId = idOf(cls._id);
    if (!classId) continue;
    const marks = new Map<string, EnrollmentMark>();
    result.set(classId, marks);

    const rows = new Map<string, EnrollmentMark>();
    for (const row of cls.enrollments ?? []) {
      const sid = idOf(row.studentId);
      const at = validDate(row.enrolledAt);
      if (sid && at) rows.set(sid, { at, source: row.enrolledAtSource });
    }
    for (const raw of cls.studentIds ?? []) {
      const sid = idOf(raw);
      if (!sid || marks.has(sid)) continue;
      const row = rows.get(sid);
      if (row) marks.set(sid, row);
      else missing.push({ classId, studentId: sid });
    }
  }
  if (missing.length === 0) return result;

  const studentIds = [...new Set(missing.map((m) => m.studentId))];
  const classIds = [...new Set(missing.map((m) => m.classId))];
  const [createdAt, approvals] = await Promise.all([
    source.userCreatedAt(studentIds),
    source.transferApprovals(classIds, studentIds),
  ]);

  // Lần duyệt chuyển vào lớp gần nhất của từng cặp (lớp, HS).
  const latestApproval = new Map<string, Date>();
  for (const a of approvals) {
    const key = `${a.toClassId.toLowerCase()}|${a.studentId.toLowerCase()}`;
    const at = validDate(a.approvedAt);
    if (!at) continue;
    const prev = latestApproval.get(key);
    if (!prev || at.getTime() > prev.getTime()) latestApproval.set(key, at);
  }

  for (const { classId, studentId } of missing) {
    const mark = inferEnrollmentMark(
      createdAt.get(studentId),
      latestApproval.get(`${classId}|${studentId}`),
    );
    if (mark) result.get(classId)!.set(studentId, mark);
  }
  return result;
}
