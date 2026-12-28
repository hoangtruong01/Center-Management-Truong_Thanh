import type { Model, Types } from 'mongoose';
import { NOT_ARCHIVED } from '../common/archive/archive';
import { sameId } from '../common/authz';
import { SessionStatus, SessionType } from '../sessions/dto/create-session.dto';
import {
  FixedScheduleClass,
  SlottedSession,
  ownSlotOf,
  slotsBetween,
} from '../sessions/fixed-schedule';
import { isRegular, slotsTakenBy } from '../sessions/moved-slots';
import type {
  Session,
  SessionDocument,
} from '../sessions/schemas/session.schema';
import { vnDateKey, vnDateTime, vnTimeKey } from '../utils/vn-time';
import type { LeaveLesson } from './schemas/leave-request.schema';

/**
 * Gắn đơn xin nghỉ với buổi học. Buổi có thể chỉ là một ô lịch tuần, chưa có bản ghi; gửi hay duyệt
 * đơn không tạo bản ghi buổi, vì việc quét điểm danh sẽ ghi vắng cả lớp ở mọi buổi có bản ghi.
 */

export type LessonClass = FixedScheduleClass & {
  _id: Types.ObjectId;
  status?: string;
};

export type LessonSession = SlottedSession &
  Pick<Session, 'type' | 'status' | 'moveRequest' | 'movedToSessionId'> & {
    _id: Types.ObjectId;
    classId: Types.ObjectId;
    teacherId?: Types.ObjectId;
    room?: string;
  };

/** Một buổi của lớp: bản ghi buổi, hoặc ô lịch tuần chưa có bản ghi (`session` null). */
export interface Lesson {
  startTime: Date;
  endTime: Date;
  lessonKey: string;
  type: SessionType;
  room?: string;
  session: LessonSession | null;
  /** Đã cho nghỉ, hoặc là ô cũ của buổi đã dời. */
  off: boolean;
  /** Giáo viên tạo buổi, admin chưa duyệt. */
  unapproved: boolean;
}

export const LESSON_SESSION_FIELDS =
  'classId teacherId startTime endTime fixedStart type status room movedToSessionId +moveRequest';

/** Giờ đang áp dụng: GV xin dời mà chưa duyệt thì vẫn là giờ đã duyệt. */
const placeOf = (s: LessonSession) =>
  s.status === SessionStatus.Pending && s.moveRequest ? s.moveRequest : s;

const slotKey = (classId: unknown, start: Date) =>
  `${String(classId)}|${vnDateKey(start)}|${vnTimeKey(start)}`;

/**
 * Buổi thường nằm ở ô lịch tuần nào thì lấy khoá của ô đó, nên khoá giống hệt lúc ô chưa có bản
 * ghi. Buổi bù, buổi kiểm tra và buổi ngoài lịch tuần lấy id của buổi.
 */
function keyOf(cls: LessonClass, session: LessonSession): string {
  const place = placeOf(session);
  const slot = isRegular(place) ? ownSlotOf(cls, place) : null;
  return slot
    ? slotKey(cls._id, slot.startTime)
    : `session|${String(session._id)}`;
}

/** Các buổi của các lớp có giờ bắt đầu trong khoảng ngày VN [from, to]. */
export function loadLessonSessions(
  model: Model<SessionDocument>,
  classIds: Types.ObjectId[],
  from: string,
  to: string,
): Promise<LessonSession[]> {
  const range = {
    $gte: vnDateTime(from),
    $lt: new Date(vnDateTime(to).getTime() + 24 * 3600 * 1000),
  };
  return model
    .find({
      classId: { $in: classIds },
      $or: [{ startTime: range }, { 'moveRequest.startTime': range }],
      ...NOT_ARCHIVED,
    })
    .select(LESSON_SESSION_FIELDS)
    .sort({ startTime: 1 })
    .lean<LessonSession[]>()
    .exec();
}

/** Mọi buổi của lớp trong khoảng ngày, xếp theo giờ. `sessions`: từ loadLessonSessions. */
export function lessonsOf(
  cls: LessonClass,
  sessions: LessonSession[],
  from: string,
  to: string,
): Lesson[] {
  const own = sessions.filter((s) => sameId(s.classId, cls._id));
  const lessons = own.flatMap((session): Lesson[] => {
    const place = placeOf(session);
    const day = vnDateKey(place.startTime);
    if (day < from || day > to) return [];
    return [
      {
        startTime: place.startTime,
        endTime: place.endTime,
        lessonKey: keyOf(cls, session),
        type: place.type ?? SessionType.Regular,
        room: place.room,
        session,
        off: session.status === SessionStatus.Cancelled,
        unapproved:
          session.status === SessionStatus.Pending && !session.moveRequest,
      },
    ];
  });
  if (!cls.status || cls.status === 'active') {
    const taken = new Set(
      own.flatMap((s) => slotsTakenBy(cls, s)).map((s) => +s.startTime),
    );
    for (const slot of slotsBetween(cls, from, to)) {
      if (taken.has(+slot.startTime)) continue;
      lessons.push({
        ...slot,
        lessonKey: slotKey(cls._id, slot.startTime),
        type: SessionType.Regular,
        session: null,
        off: false,
        unapproved: false,
      });
    }
  }
  return lessons.sort((a, b) => +a.startTime - +b.startTime);
}

/**
 * Buổi hiện tại ứng với một buổi trong đơn, chỉ xét trong cùng ngày: buổi đổi giờ trong ngày thì
 * đơn đi theo, dời sang ngày khác thì không. `lessons` là mọi buổi của lớp trong ngày đó trở lên.
 */
export function findLeaveLesson(
  leave: LeaveLesson,
  lessons: Lesson[],
): Lesson | undefined {
  const day = vnDateKey(leave.startTime);
  const ofDay = lessons.filter((l) => vnDateKey(l.startTime) === day);
  const matches = ofDay.filter(
    (l) =>
      l.lessonKey === leave.lessonKey ||
      (!!leave.sessionId && sameId(l.session?._id, leave.sessionId)),
  );
  const open = matches.find((l) => !l.off);
  if (open) return open;
  // Ô cũ đã nghỉ vì buổi dời sang giờ khác trong ngày.
  for (const { session } of matches) {
    const moved = ofDay.find(
      (l) => !l.off && sameId(l.session?._id, session?.movedToSessionId),
    );
    if (moved) return moved;
  }
  return matches[0];
}
