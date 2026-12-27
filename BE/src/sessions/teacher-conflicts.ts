import { ConflictException } from '@nestjs/common';
import { Model, Types } from 'mongoose';
import type { ClassDocument } from '../classes/schemas/class.schema';
import { idVariants, sameId } from '../common/authz';
import { formatVnDate, vnTimeKey } from '../utils/vn-time';
import { SessionStatus } from './dto/create-session.dto';
import { TimeRange, rangesOverlap } from './fixed-schedule';
import type { SessionDocument } from './schemas/session.schema';

export const TEACHER_CONFLICT = 'TEACHER_CONFLICT';
/** Số buổi trùng nêu trong câu báo lỗi (danh sách đầy đủ nằm ở `conflicts`). */
const MAX_IN_MESSAGE = 3;

/** Một buổi GV đã có, trùng giờ với buổi đang định tạo hoặc dời. */
export interface TeacherConflict {
  requestedStart: Date;
  requestedEnd: Date;
  /** null: trùng với một buổi khác trong cùng yêu cầu. */
  sessionId: string | null;
  classId: string | null;
  className: string;
  startTime: Date;
  endTime: Date;
}

/**
 * Buổi chưa huỷ mà GV phải dạy: buổi gán thẳng cho GV (kể cả dạy thay ở lớp khác), hoặc buổi của
 * lớp GV dạy mà chưa gán ai. Buổi lớp mình đã gán GV khác dạy thay thì GV gốc rảnh, không tính.
 */
export async function teacherBusyFilter(
  classModel: Model<ClassDocument>,
  teacherId: string,
): Promise<Record<string, unknown>> {
  const classes = await classModel
    .find({ teacherId: { $in: idVariants(teacherId) } })
    .select('_id')
    .lean()
    .exec();
  return {
    $or: [
      { teacherId: { $in: idVariants(teacherId) } },
      ...(classes.length > 0
        ? [{ classId: { $in: classes.map((c) => c._id) }, teacherId: null }]
        : []),
    ],
    status: { $ne: SessionStatus.Cancelled },
  };
}

/** Các buổi của GV trùng giờ với từng khoảng trong `ranges` (cùng thứ tự). Một truy vấn cho cả lô. */
export async function findTeacherConflicts(
  models: { session: Model<SessionDocument>; class: Model<ClassDocument> },
  teacherId: string | null | undefined,
  ranges: TimeRange[],
  excludeSessionId?: unknown,
): Promise<TeacherConflict[][]> {
  if (!teacherId || ranges.length === 0) return ranges.map(() => []);
  const from = new Date(Math.min(...ranges.map((r) => +r.startTime)));
  const to = new Date(Math.max(...ranges.map((r) => +r.endTime)));
  const busy = await models.session
    .find({
      ...(await teacherBusyFilter(models.class, teacherId)),
      startTime: { $lt: to },
      endTime: { $gt: from },
    })
    .select('classId title startTime endTime')
    .populate('classId', 'name')
    .sort({ startTime: 1 })
    .lean()
    .exec();
  return ranges.map((range) =>
    busy
      .filter(
        (s) => !sameId(s._id, excludeSessionId) && rangesOverlap(s, range),
      )
      .map((s) => {
        const cls = s.classId as unknown as {
          _id: Types.ObjectId;
          name: string;
        } | null;
        return {
          requestedStart: range.startTime,
          requestedEnd: range.endTime,
          sessionId: s._id.toString(),
          classId: cls ? cls._id.toString() : null,
          className: cls?.name ?? s.title ?? '',
          startTime: s.startTime,
          endTime: s.endTime,
        };
      }),
  );
}

export function teacherConflictError(
  conflicts: TeacherConflict[],
  extra: object = {},
): ConflictException {
  const list = conflicts
    .slice(0, MAX_IN_MESSAGE)
    .map(
      (c) =>
        `${c.className ? `${c.className} ` : ''}${vnTimeKey(c.startTime)}–${vnTimeKey(c.endTime)} ngày ${formatVnDate(c.startTime)}`,
    )
    .join('; ');
  const more = conflicts.length - MAX_IN_MESSAGE;
  return new ConflictException({
    statusCode: 409,
    code: TEACHER_CONFLICT,
    message: `Giáo viên đã có buổi dạy trùng giờ: ${list}${more > 0 ? ` và ${more} buổi khác` : ''}.`,
    conflicts,
    ...extra,
  });
}
