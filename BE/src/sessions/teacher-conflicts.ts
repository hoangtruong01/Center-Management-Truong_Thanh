import { ConflictException } from '@nestjs/common';
import { Model, Types } from 'mongoose';
import type { ClassDocument } from '../classes/schemas/class.schema';
import { NOT_ARCHIVED } from '../common/archive/archive';
import { idVariants, sameId, toIdString } from '../common/authz';
import {
  addDaysToDateKey,
  formatVnDate,
  vnDateKey,
  vnDayOfWeek,
  vnDayRange,
  vnTimeKey,
} from '../utils/vn-time';
import { SessionStatus, SessionType } from './dto/create-session.dto';
import {
  FixedScheduleClass,
  SlottedSession,
  TimeRange,
  fixedSlotsOf,
  rangesOverlap,
  slotsBetween,
} from './fixed-schedule';
import { slotsTakenBy } from './moved-slots';
import type { Session, SessionDocument } from './schemas/session.schema';

export const TEACHER_CONFLICT = 'TEACHER_CONFLICT';
/** Số buổi trùng nêu trong câu báo lỗi (danh sách đầy đủ nằm ở `conflicts`). */
const MAX_IN_MESSAGE = 3;
/** Kiểm lịch của cả lớp: xét các ô cố định trong ngần này ngày. Lịch lặp hằng tuần nên một năm là đủ. */
const CLASS_CHECK_DAYS = 365;

/** Một buổi GV đã có, trùng giờ với buổi đang định tạo hoặc dời. */
export interface TeacherConflict {
  requestedStart: Date;
  requestedEnd: Date;
  /** null: ô lịch cố định chưa tạo buổi, hoặc trùng với một buổi khác trong cùng yêu cầu. */
  sessionId: string | null;
  classId: string | null;
  className: string;
  startTime: Date;
  endTime: Date;
}

/** Buổi định ghi. `classId` và `type` để biết có tính ô cố định của chính lớp đó không. */
export interface PlannedSession extends TimeRange {
  classId?: unknown;
  type?: SessionType;
}

/** Lớp kèm lịch cố định và những gì quyết định lịch đó có đang chạy hay không. */
export interface TaughtClass extends FixedScheduleClass {
  _id: unknown;
  name?: string;
  subject?: string;
  teacherId?: unknown;
  status?: string;
  archivedAt?: Date | null;
}

interface Models {
  session: Model<SessionDocument>;
  class: Model<ClassDocument>;
}

type ExistingSession = Pick<
  Session,
  'classId' | 'teacherId' | 'type' | 'status' | 'moveRequest'
> &
  SlottedSession & { _id: Types.ObjectId };

const isRunning = (cls: TaughtClass): boolean =>
  cls.status === 'active' && !cls.archivedAt;

export const taughtClasses = (
  classModel: Model<ClassDocument>,
  teacherId: string,
): Promise<TaughtClass[]> =>
  classModel
    .find({ teacherId: { $in: idVariants(teacherId) } })
    .select('name subject schedule startDate endDate status archivedAt')
    .lean<TaughtClass[]>()
    .exec();

/**
 * Buổi chưa huỷ mà GV phải dạy: buổi gán thẳng cho GV (kể cả dạy thay ở lớp khác), hoặc buổi của
 * lớp GV dạy mà chưa gán ai. Buổi lớp mình đã gán GV khác dạy thay thì GV gốc rảnh, không tính.
 */
export const teacherBusyFilter = (
  teacherId: string,
  classes: TaughtClass[],
): Record<string, unknown> => ({
  $or: [
    { teacherId: { $in: idVariants(teacherId) } },
    ...(classes.length > 0
      ? [{ classId: { $in: classes.map((c) => c._id) }, teacherId: null }]
      : []),
  ],
  status: { $ne: SessionStatus.Cancelled },
});

/** Buổi thường của các lớp trong những ngày có `slots`, kể cả buổi đã nghỉ và buổi đang xin dời. */
function sessionsAround(
  model: Model<SessionDocument>,
  classIds: unknown[],
  slots: TimeRange[],
): Promise<ExistingSession[]> {
  const starts = slots.map((s) => +s.startTime);
  const days = {
    $gte: vnDayRange(Math.min(...starts)).start,
    $lte: vnDayRange(Math.max(...starts)).end,
  };
  return model
    .find({
      classId: { $in: classIds },
      type: { $in: [SessionType.Regular, null] },
      $or: [{ startTime: days }, { 'moveRequest.startTime': days }],
      ...NOT_ARCHIVED,
    })
    .select('classId teacherId startTime endTime fixedStart type status')
    .select('+moveRequest')
    .lean<ExistingSession[]>()
    .exec();
}

/**
 * Ô lịch cố định trùng giờ với từng buổi định ghi (cùng thứ tự), của các lớp đang chạy và ngày đó
 * chưa có buổi thật thay cho ô. Có buổi thật thì buổi đó mới quyết định GV bận hay rảnh.
 * Ô của chính lớp đang ghi chỉ tính với buổi bù: buổi thường thay cho ô nó nằm vào (lấn vài phút
 * sang ca kế bên cũng được), buổi kiểm tra làm ngay trong giờ học.
 */
export async function busyFixedSlots(
  model: Model<SessionDocument>,
  classes: TaughtClass[],
  planned: PlannedSession[],
  exceptSession?: unknown,
): Promise<Array<Array<TimeRange & { cls: TaughtClass }>>> {
  const running = classes.filter(isRunning);
  const found = planned.map((session) =>
    running
      .filter(
        (cls) =>
          session.type === SessionType.Makeup ||
          !sameId(session.classId, cls._id),
      )
      .flatMap((cls) =>
        fixedSlotsOf(cls, session).map((slot) => ({ ...slot, cls })),
      ),
  );
  const hits = found.flat();
  if (hits.length === 0) return found;

  const classById = new Map(hits.map(({ cls }) => [String(cls._id), cls]));
  const taken = (
    await sessionsAround(
      model,
      [...classById.values()].map((c) => c._id),
      hits,
    )
  ).map((s) => ({
    ...s,
    slots: slotsTakenBy(classById.get(String(s.classId))!, s),
  }));
  return found.map((slots, i) =>
    slots.filter(
      (slot) =>
        !taken.some(
          (s) =>
            sameId(s.classId, slot.cls._id) &&
            // Buổi đang chuyển sang lớp khác thì ô ở lớp cũ lại học như thường.
            (!sameId(s._id, exceptSession) ||
              sameId(s.classId, planned[i].classId)) &&
            s.slots.some((held) => rangesOverlap(held, slot)),
        ),
    ),
  );
}

/** Các buổi và ô cố định của GV trùng giờ với từng buổi trong `planned` (cùng thứ tự). */
export async function findTeacherConflicts(
  models: Models,
  teacherId: string | null | undefined,
  planned: PlannedSession[],
  {
    exceptSession,
    exceptClass,
    sessionsOnly = false,
  }: {
    /** Buổi đang sửa: không tự trùng với chính nó. */
    exceptSession?: unknown;
    exceptClass?: unknown;
    /** Bỏ qua ô lịch cố định chưa tạo buổi. */
    sessionsOnly?: boolean;
  } = {},
): Promise<TeacherConflict[][]> {
  if (!teacherId || planned.length === 0) return planned.map(() => []);
  const classes = (await taughtClasses(models.class, teacherId)).filter(
    (c) => !sameId(c._id, exceptClass),
  );
  const from = new Date(Math.min(...planned.map((r) => +r.startTime)));
  const to = new Date(Math.max(...planned.map((r) => +r.endTime)));
  const [sessions, slots] = await Promise.all([
    models.session
      .find({
        ...teacherBusyFilter(teacherId, classes),
        startTime: { $lt: to },
        endTime: { $gt: from },
      })
      .select('classId title startTime endTime')
      .populate('classId', 'name')
      .lean()
      .exec(),
    sessionsOnly
      ? null
      : busyFixedSlots(models.session, classes, planned, exceptSession),
  ]);
  const busy = sessions
    .map((s) => {
      const cls = s.classId as unknown as {
        _id: Types.ObjectId;
        name: string;
      } | null;
      return {
        sessionId: s._id.toString(),
        classId: cls ? cls._id.toString() : null,
        className: cls?.name ?? s.title ?? '',
        startTime: s.startTime,
        endTime: s.endTime,
      };
    })
    .filter(
      (s) =>
        !sameId(s.sessionId, exceptSession) &&
        !(s.classId && sameId(s.classId, exceptClass)),
    );
  return planned.map((range, i) =>
    [
      ...busy.filter((s) => rangesOverlap(s, range)),
      ...(slots?.[i] ?? []).map(({ cls, startTime, endTime }) => ({
        sessionId: null,
        classId: String(cls._id),
        className: cls.name ?? '',
        startTime,
        endTime,
      })),
    ]
      .sort((a, b) => +a.startTime - +b.startTime)
      .map((s) => ({
        requestedStart: range.startTime,
        requestedEnd: range.endTime,
        ...s,
      })),
  );
}

/** Các ô cố định chưa tới của lớp, trong CLASS_CHECK_DAYS ngày kể từ hôm nay hoặc ngày khai giảng. */
function upcomingSlots(cls: TaughtClass, now: Date): TimeRange[] {
  if (!isRunning(cls)) return [];
  const today = vnDateKey(now);
  const opens = cls.startDate ? vnDateKey(cls.startDate) : today;
  const from = opens > today ? opens : today;
  return slotsBetween(
    cls,
    from,
    addDaysToDateKey(from, CLASS_CHECK_DAYS),
  ).filter((slot) => slot.startTime > now);
}

/**
 * Buổi sắp tới của lớp đi theo GV của lớp khi đổi GV: buổi đang gắn đúng GV đó, hoặc chưa gắn ai.
 * Buổi gắn người khác là dạy thay thật, giữ nguyên. Buổi đã bắt đầu thì người dạy vẫn là GV cũ, kể
 * cả buổi xin dời mà giờ đã duyệt đã qua.
 */
export const sessionsOfClassTeacher = (
  cls: Pick<TaughtClass, '_id' | 'teacherId'>,
  now = new Date(),
): Record<string, unknown> => ({
  classId: cls._id,
  teacherId: { $in: [null, ...idVariants(cls.teacherId)] },
  startTime: { $gt: now },
  'moveRequest.startTime': { $not: { $lte: now } },
  status: { $ne: SessionStatus.Cancelled },
  ...NOT_ARCHIVED,
});

/**
 * GV của lớp có trùng lịch không nếu lớp đổi từ `before` sang `after` (null: lớp mới, hoặc lớp
 * khôi phục từ lưu trữ). Chỉ xét phần thật sự mới, để lớp đang trùng sẵn vẫn sửa được chỗ khác:
 * - ô cố định trước đó GV này chưa phải dạy;
 * - đổi GV: cả các buổi thật sẽ chuyển sang GV mới (sessionsOfClassTeacher).
 * Mỗi ca của lớp khác chỉ báo một lần, ở ngày trùng sớm nhất.
 */
export async function findClassTeacherConflicts(
  models: Models,
  before: TaughtClass | null,
  after: TaughtClass,
): Promise<TeacherConflict[]> {
  const teacherId = toIdString(after.teacherId);
  if (!teacherId) return [];
  const now = new Date();
  const sameTeacher = !!before && sameId(before.teacherId, teacherId);
  const keyOf = (slot: TimeRange) => `${+slot.startTime}-${+slot.endTime}`;
  const already = new Set(
    sameTeacher ? upcomingSlots(before, now).map(keyOf) : [],
  );
  const slots = upcomingSlots(after, now).filter((s) => !already.has(keyOf(s)));

  const planned: PlannedSession[] = [];
  if (slots.length > 0) {
    const taken = (
      await sessionsAround(models.session, [after._id], slots)
    ).flatMap((s) => slotsTakenBy(after, s));
    planned.push(
      ...slots.filter((slot) => !taken.some((t) => rangesOverlap(t, slot))),
    );
  }
  if (before && !sameTeacher) {
    planned.push(
      ...(await models.session
        .find(sessionsOfClassTeacher(before, now))
        .select('startTime endTime')
        .lean<TimeRange[]>()
        .exec()),
    );
  }

  const conflicts = (
    await findTeacherConflicts(models, teacherId, planned, {
      exceptClass: after._id,
    })
  )
    .flat()
    .sort((a, b) => +a.startTime - +b.startTime);
  const seen = new Set<string>();
  return conflicts.filter((c) => {
    const day = vnDayOfWeek(vnDateKey(c.startTime));
    const key = [
      c.classId ?? c.sessionId,
      day,
      vnTimeKey(c.startTime),
      vnTimeKey(c.endTime),
    ].join();
    return !seen.has(key) && !!seen.add(key);
  });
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
