import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { AnyBulkWriteOperation, Connection, Model, Types } from 'mongoose';
import {
  Attendance,
  AttendanceChange,
  AttendanceDocument,
  AttendanceSource,
  AUTO_ABSENT_NOTES,
} from './schemas/attendance.schema';
import {
  AttendanceStatus,
  CreateAttendanceDto,
} from './dto/create-attendance.dto';
import { UpdateAttendanceDto } from './dto/update-attendance.dto';
import {
  TimetableAttendanceDto,
  TimetableMatchedBy,
} from './dto/timetable-attendance.dto';
import { Session, SessionDocument } from '../sessions/schemas/session.schema';
import { SessionStatus, SessionType } from '../sessions/dto/create-session.dto';
import { ClassEntity, ClassDocument } from '../classes/schemas/class.schema';
import {
  ClassForEnrollment,
  EnrollmentMark,
  isTrustedEnrollmentMark,
  loadEnrollmentMarks,
} from '../classes/enrollment-dates';
import {
  ApprovalRequest,
  ApprovalRequestDocument,
  ApprovalStatus,
  ApprovalType,
} from '../approvals/schemas/approval-request.schema';
import { Cron } from '@nestjs/schedule';
import {
  NotificationsService,
  OnceNotification,
} from '../notifications/notifications.service';
import { findStudentParentRecipients } from '../notifications/student-parent-recipients';
import { User, UserDocument } from '../users/schemas/user.schema';
import { UserRole } from '../common/enums/role.enum';
import {
  addDaysToDateKey,
  formatVnDate,
  normalizeTimeKey,
  timeKeyToMinutes,
  vnDateKey,
  vnDateTime,
  vnDayOfWeek,
  vnDayRange,
  vnTimeKey,
} from '../utils/vn-time';
import { isDuplicateKeyError } from '../utils/mongo-errors';
import { runWithJobLock } from '../utils/job-lock';
import { recordJobRun } from '../job-runs/job-runs';
import { NOT_ARCHIVED } from '../common/archive/archive';
import {
  LeaveLookupService,
  LeaveRow,
  SessionRef,
  leaveKey,
} from '../leave-requests/leave-lookup.service';
import {
  LessonClass,
  lessonsOf,
  loadLessonSessions,
} from '../leave-requests/leave-lessons';
import { LeaveStatus } from '../leave-requests/schemas/leave-request.schema';
import {
  FixedScheduleClass,
  SlottedSession,
  classRunsOn,
} from '../sessions/fixed-schedule';
import { isRegular, slotsTakenBy } from '../sessions/moved-slots';
import {
  AccessPolicyService,
  Actor,
  NOT_FOUND_MESSAGE,
  idVariants,
  idVariantsOf,
  isObjectIdString,
  sameId,
  toIdString,
} from '../common/authz';
import {
  ABSENT_RATE_ALERT_PERCENT,
  ALERTS_DEFAULT_LIMIT,
  ALERTS_MAX_LIMIT,
  ALERT_WINDOW_DAYS,
  CONSECUTIVE_ABSENT_ALERT,
  MIN_ABSENCES_FOR_RATE_ALERT,
} from './attendance-thresholds';
import {
  activeMinutesBefore,
  attendanceRules,
  autoAbsentAt,
  markingOf,
  reminderDue,
  type LessonTime,
  type Marking,
} from './attendance-rules';
import { MaintenanceService } from '../maintenance/maintenance.service';

type MarkInput = { studentId: string; status: AttendanceStatus };
/** Một em trong lượt điểm danh: trạng thái đang có (kể cả vắng đang tính tạm) và trạng thái mới. */
type PlannedMark = {
  studentId: string;
  from?: AttendanceStatus;
  to: AttendanceStatus;
};
type MarkText = { note?: string; reason?: string };
/** Tuỳ chọn khi ghi điểm danh thủ công. */
export type MarkOptions = {
  /** ?notify=1: gửi cảnh báo vắng/muộn cho HS và PH, bất kể ATTENDANCE_NOTIFY_ON_MARK. */
  notify?: boolean;
};

type ScheduleSlot = {
  startTime: string;
  endTime?: string | null;
  room?: string;
};

/** Mã lỗi để web/mobile hiển thị đúng thông báo. Lọc theo khoảng ngày: 400. */
export const ATTENDANCE_ERROR = {
  INVALID_DATE: 'ATTENDANCE_INVALID_DATE',
  INVALID_RANGE: 'ATTENDANCE_INVALID_RANGE',
  RANGE_TOO_LARGE: 'ATTENDANCE_RANGE_TOO_LARGE',
  PER_STUDENT_NEEDS_CLASS: 'ATTENDANCE_PER_STUDENT_NEEDS_CLASS',
  /** Điểm danh đúng giờ của buổi đã nghỉ. 409 */
  SESSION_CANCELLED: 'SESSION_CANCELLED',
  /** Giáo viên ghi ngoài giờ điểm danh. 409, kèm state, nextOpenAt, lockedAt */
  CLOSED: 'ATTENDANCE_CLOSED',
  /** Admin đổi trạng thái đã có mà không ghi lý do. 400 */
  REASON_REQUIRED: 'ATTENDANCE_REASON_REQUIRED',
  /** "Có phép" mà không có đơn đã duyệt. 400 */
  EXCUSED_BY_LEAVE_ONLY: 'ATTENDANCE_EXCUSED_BY_LEAVE_ONLY',
} as const;

/** Khoảng ngày tối đa khi lọc điểm danh theo from/to. */
const MAX_RANGE_DAYS = 366;

type SessionLike = {
  _id: Types.ObjectId;
  classId?: Types.ObjectId | null;
  startTime: Date;
};

/** Buổi đang được điểm danh tay. */
type MarkedSession = SessionLike &
  Pick<Session, 'endTime' | 'status'> & {
    /** Buổi do chính lượt điểm danh này tạo: trước đó chưa nơi nào tính em nào là vắng. */
    justOpened?: boolean;
  };

const markedSession = (
  session: SessionDocument,
  startTime: Date = session.startTime,
): MarkedSession => ({
  _id: session._id,
  classId: session.classId,
  startTime,
  endTime: session.endTime,
  status: session.status,
});

const excusedByLeaveOnly = () =>
  new BadRequestException({
    statusCode: 400,
    code: ATTENDANCE_ERROR.EXCUSED_BY_LEAVE_ONLY,
    message:
      '"Có phép" chỉ dùng cho em có đơn xin nghỉ đã duyệt. Hãy duyệt đơn của em trước.',
  });

type ClassLike = FixedScheduleClass & {
  _id: Types.ObjectId;
  name: string;
  teacherId?: Types.ObjectId;
  studentIds?: unknown[];
};

/** Buổi thường đang giữ một ô lịch cố định. */
type SlotHolder = SlottedSession &
  Pick<Session, 'teacherId' | 'type' | 'status' | 'moveRequest'> & {
    _id: Types.ObjectId;
    /** Buổi GV đang xin dời khỏi ô này: giờ đã duyệt, là giờ HS và PH đang thấy. */
    approvedStart?: Date;
  };

const ALERT_STATUSES = new Set<AttendanceStatus>([
  AttendanceStatus.Absent,
  AttendanceStatus.Late,
]);

const AUTO_ABSENT_NOTE =
  'Hệ thống tự động đánh vắng do giáo viên không điểm danh.';

const LEAVE_NOTE = 'Nghỉ có phép theo đơn xin nghỉ.';
const LEAVE_FIELDS = '+leaveRequestId +leaveReason';
/** Mỗi lượt quét áp lại các đơn duyệt trong chừng này, phòng lúc duyệt ghi điểm danh bị lỗi. */
const LEAVE_RESYNC_MS = 24 * 3600 * 1000;

/** Cron bù vắng tự động cho các buổi kết thúc trong chừng này ngày gần nhất. */
const AUTO_ABSENT_BACKFILL_DAYS = 30;

type GapSession = {
  _id: Types.ObjectId | string;
  classId?: Types.ObjectId | string | null;
  startTime: Date;
  endTime: Date;
  status?: string;
};

const DAY_MS = 24 * 3600 * 1000;
/** Số buổi xử lý mỗi nhóm khi cron gửi cảnh báo vắng. */
const SCAN_SESSION_BATCH = 50;

/** Lớp trong phạm vi của endpoint tổng hợp (cảnh báo / tỉ lệ theo lớp). */
type ScopeClass = ClassForEnrollment & {
  _id: Types.ObjectId;
  name: string;
  branchId?: Types.ObjectId | string | null;
  studentIds?: unknown[];
};

type MatrixSession = {
  _id: Types.ObjectId;
  classId: Types.ObjectId;
  startTime: Date;
  endTime: Date;
};

/** Trạng thái 1 HS ở 1 buổi (bản ghi thật, hoặc vắng nếu chưa điểm danh). */
type MatrixEntry = { status: AttendanceStatus; startTime: Date };

/** HS -> các khoảng (ms) tài khoản bị lưu trữ. Buổi học trong khoảng đó không tính vắng. */
type ArchivedPeriods = Map<string, Array<{ from: number; to: number }>>;

const wasArchived = (periods: ArchivedPeriods, id: string, at: number) =>
  (periods.get(id) ?? []).some((p) => at >= p.from && at < p.to);

/** Giờ của buổi sắp được tạo. */
type NewLesson = { startTime: Date; endTime: Date };

/** Một HS chưa có bản ghi ở một buổi đã kết thúc (chưa ghi DB). */
type AutoAbsentGap = {
  sessionId: Types.ObjectId;
  studentId: string;
  startTime?: Date;
  /** Vắng, hoặc có phép khi em có đơn đã duyệt cho buổi này. */
  status: AttendanceStatus.Absent | AttendanceStatus.Excused;
  leave?: LeaveRow;
};

/** Buổi vừa kết thúc mà cron đang quét, kèm tên lớp. */
type ScanSession = GapSession & { className: string };

/** Khoá chống trùng cho thông báo điểm danh. */
export const attendanceNotificationKey = {
  alert: (status: AttendanceStatus, sessionId: string, studentId: string) =>
    `attendance:${status}:${sessionId}:${studentId}`,
  correction: (
    status: AttendanceStatus,
    sessionId: string,
    studentId: string,
  ) => `attendance:correction:${status}:${sessionId}:${studentId}`,
  chronic: (sessionId: string, studentId: string) =>
    `attendance:chronic:${sessionId}:${studentId}`,
  /** lessonKey giữ nguyên khi ô lịch chưa có bản ghi buổi rồi mới có. Dời sang giờ khác thì nhắc lại. */
  remind: (lessonKey: string, startTime: Date, round: 1 | 2) =>
    `attendance:remind:${lessonKey}:${startTime.toISOString()}:${round}`,
};

const STATUS_LABEL: Record<AttendanceStatus, string> = {
  [AttendanceStatus.Present]: 'có mặt',
  [AttendanceStatus.Absent]: 'vắng mặt',
  [AttendanceStatus.Late]: 'đi muộn',
  [AttendanceStatus.Excused]: 'nghỉ có phép',
};

@Injectable()
export class AttendanceService {
  private readonly logger = new Logger(AttendanceService.name);

  constructor(
    @InjectModel(Attendance.name)
    private readonly model: Model<AttendanceDocument>,
    @InjectModel(Session.name)
    private readonly sessionModel: Model<SessionDocument>,
    @InjectModel(ClassEntity.name)
    private readonly classModel: Model<ClassDocument>,
    @InjectModel(User.name)
    private readonly userModel: Model<UserDocument>,
    @InjectModel(ApprovalRequest.name)
    private readonly approvalModel: Model<ApprovalRequestDocument>,
    private readonly notificationsService: NotificationsService,
    @InjectConnection()
    private readonly connection: Connection,
    private readonly authz: AccessPolicyService,
    private readonly leaves: LeaveLookupService,
    private readonly maintenance: MaintenanceService,
  ) {}

  // ==================== KIỂM QUYỀN (SEC-04 / BE-02) ====================

  private notFound(): never {
    throw new NotFoundException(NOT_FOUND_MESSAGE);
  }

  /** Admin, hoặc GV của lớp / GV được gán dạy thay buổi đó. */
  private async assertCanMarkSession(
    actor: Actor,
    session: { teacherId?: unknown; classId?: unknown },
  ): Promise<void> {
    if (this.authz.isAdmin(actor)) return;
    const ok = await this.authz.canTeachSession(actor, {
      teacherId: session.teacherId,
      classId: session.classId,
    });
    if (!ok) this.notFound();
  }

  /** Người xem được cả buổi: admin, GV của lớp/dạy thay, HS/PH thuộc lớp. */
  private async canViewSession(
    actor: Actor,
    session: { teacherId?: unknown; classId?: unknown },
  ): Promise<boolean> {
    if (this.authz.isAdmin(actor)) return true;
    if (actor.role === UserRole.Teacher) {
      return this.authz.canTeachSession(actor, {
        teacherId: session.teacherId,
        classId: session.classId,
      });
    }
    const classId = toIdString(session.classId);
    return !!classId && this.authz.isClassMember(actor, classId);
  }

  /** HS: chỉ mình; PH: chỉ các con; GV/admin: null (không giới hạn). */
  private async ownStudentIds(actor: Actor): Promise<Set<string> | null> {
    if (actor.role === UserRole.Student) return new Set([actor.id]);
    if (actor.role === UserRole.Parent) {
      return new Set(await this.authz.getChildIds(actor));
    }
    return null;
  }

  /**
   * Học sinh được hỏi: không truyền thì HS lấy của mình; người gọi phải xem được HS đó.
   * Trả kèm bộ lọc buổi cho GV (chỉ buổi thuộc lớp mình dạy hoặc dạy thay).
   */
  private async resolveStudentScope(
    actor: Actor,
    studentId?: string,
  ): Promise<{ studentId: string; sessionIds: Types.ObjectId[] | null }> {
    const target =
      studentId || (actor.role === UserRole.Student ? actor.id : undefined);
    if (!target || !isObjectIdString(target)) this.notFound();
    await this.authz.assertCanViewStudent(actor, target);
    if (actor.role !== UserRole.Teacher) {
      return { studentId: target, sessionIds: null };
    }
    const taught = [...(await this.authz.getTaughtClassIds(actor))].map(
      (id) => new Types.ObjectId(id),
    );
    const sessions = await this.sessionModel
      .find({
        $or: [
          { classId: { $in: taught } },
          { teacherId: new Types.ObjectId(actor.id) },
        ],
      })
      .select('_id')
      .lean()
      .exec();
    return { studentId: target, sessionIds: sessions.map((s) => s._id) };
  }

  /**
   * Gửi thông báo vắng/muộn cho phụ huynh ngay khi giáo viên điểm danh.
   * Mặc định TẮT vì app mobile hiện vẫn tự gửi từ client; bật (=true) cùng lúc
   * với bản mobile gỡ phần gửi từ client để phụ huynh không nhận 2 lần.
   */
  private notifyOnManualMark() {
    return process.env.ATTENDANCE_NOTIFY_ON_MARK === 'true';
  }

  // ==================== GHI ĐIỂM DANH ====================

  async mark(actor: Actor, dto: CreateAttendanceDto, opts: MarkOptions = {}) {
    if (!isObjectIdString(dto.sessionId) || !isObjectIdString(dto.studentId)) {
      this.notFound();
    }
    const session = await this.sessionModel.findById(dto.sessionId).exec();
    if (!session || !session.classId) this.notFound();
    await this.assertCanMarkSession(actor, session);
    if (
      !(await this.authz.isStudentInClass(
        dto.studentId,
        toIdString(session.classId)!,
        actor,
      ))
    ) {
      this.notFound();
    }

    const [record] = await this.applyManualMarks(
      actor,
      markedSession(session),
      [{ studentId: dto.studentId, status: dto.status }],
      dto,
      opts.notify,
    );
    return record;
  }

  async update(actor: Actor, id: string, dto: UpdateAttendanceDto) {
    if (!isObjectIdString(id)) this.notFound();
    const existing = await this.model.findById(id).exec();
    if (!existing) this.notFound();

    const session = await this.sessionModel.findById(existing.sessionId).exec();
    if (!session || !session.classId) this.notFound();
    await this.assertCanMarkSession(actor, session);

    // Chỉ cho sửa trạng thái/ghi chú. Đổi sessionId/studentId của bản ghi có sẵn
    // sẽ phá ràng buộc 1 học sinh - 1 bản ghi mỗi buổi.
    if (dto.status === undefined) {
      if (dto.note === undefined || dto.note === existing.note) return existing;
      this.assertMarkingOpen(actor, await this.approvedTime(session));
      existing.note = dto.note;
      return existing.save();
    }

    const [record] = await this.applyManualMarks(
      actor,
      markedSession(session),
      [{ studentId: existing.studentId.toString(), status: dto.status }],
      dto,
    );
    return record;
  }

  /** Giáo viên chỉ ghi được trong hai lượt điểm danh của buổi (ATT-06). Admin ghi lúc nào cũng được. */
  private assertMarkingOpen(
    actor: Actor,
    lesson: LessonTime,
    now: Date = new Date(),
  ): void {
    if (this.authz.isAdmin(actor)) return;
    const { state, windows, nextOpenAt } = markingOf(lesson, now);
    if (state === 'open') return;
    const lockedAt = windows.at(-1)!.closesAt;
    const when = this.sessionWhen(nextOpenAt ?? lockedAt);
    throw new ConflictException({
      statusCode: 409,
      code: ATTENDANCE_ERROR.CLOSED,
      message: {
        not_open: `Chưa tới giờ điểm danh. Mở lúc ${when}.`,
        paused: `Đã hết lượt điểm danh đầu. Mở lại lúc ${when} để sửa.`,
        locked: `Điểm danh đã khoá lúc ${when}. Cần sửa thì báo admin.`,
      }[state],
      state,
      nextOpenAt,
      lockedAt,
    });
  }

  /** Giờ học đang áp dụng. Giáo viên xin dời mà chưa duyệt thì vẫn là giờ đã duyệt. */
  private async approvedTime(
    session: LessonTime & { _id: Types.ObjectId; status?: string },
  ): Promise<LessonTime> {
    if (session.status !== (SessionStatus.Pending as string)) return session;
    const row = await this.sessionModel
      .findById(session._id)
      .select('+moveRequest')
      .lean()
      .exec();
    return row?.moveRequest ?? session;
  }

  /** Lịch sử sửa của một em ở một buổi. `by` null là hệ thống. */
  async getHistory(sessionId: string, studentId: string) {
    if (!isObjectIdString(sessionId) || !isObjectIdString(studentId)) {
      this.notFound();
    }
    const record = await this.model
      .findOne({
        sessionId: new Types.ObjectId(sessionId),
        studentId: new Types.ObjectId(studentId),
      })
      .select('+history')
      .populate('history.by', 'name')
      .lean()
      .exec();
    return record?.history ?? [];
  }

  /**
   * Điểm danh theo thời khoá biểu (web + mobile, kể cả hàng đợi offline gửi lại).
   * Idempotent: gửi cùng payload nhiều lần, kể cả song song, cho ra đúng 1 buổi,
   * mỗi học sinh 1 bản ghi và không gửi thông báo trùng.
   * Không trả 4xx khi startTime không khớp: tự đoán buổi và gắn cờ needsReview nếu mơ hồ.
   */
  async markFromTimetable(
    actor: Actor,
    dto: TimetableAttendanceDto,
    opts: MarkOptions = {},
  ) {
    const startedAt = new Date();
    if (!isObjectIdString(dto.classId)) this.notFound();
    const classDoc = await this.classModel
      .findById(dto.classId)
      .select('_id name teacherId studentIds schedule startDate endDate')
      .lean<ClassLike>()
      .exec();
    if (!classDoc) this.notFound();

    const dateKey = vnDateKey(dto.date);
    // GV của lớp được tạo buổi theo TKB. GV dạy thay chỉ điểm danh được
    // buổi đã có trong ngày và được gán cho chính mình (không tự tạo buổi).
    const teachesClass = await this.authz.canTeachClass(actor, {
      _id: classDoc._id,
      teacherId: classDoc.teacherId,
      studentIds: classDoc.studentIds,
    });
    if (!teachesClass && actor.role !== UserRole.Teacher) this.notFound();

    // Học sinh không thuộc lớp: bỏ qua và báo lại, không từ chối cả lô
    // (hàng đợi offline của mobile coi 4xx là bị từ chối và bỏ dữ liệu).
    const members = new Set(
      (classDoc.studentIds ?? [])
        .map((s) => toIdString(s))
        .filter((s): s is string => !!s),
    );
    const accepted = dto.records.filter((r) => members.has(r.studentId));
    const skippedStudentIds = [
      ...new Set(
        dto.records
          .filter((r) => !members.has(r.studentId))
          .map((r) => r.studentId),
      ),
    ];

    const requestedSlot = normalizeTimeKey(dto.startTime);
    const resolved = await this.resolveTimetableSession(
      classDoc,
      dateKey,
      requestedSlot,
      actor,
      !teachesClass,
      (lesson) =>
        this.assertCanOpenLesson(actor, classDoc._id, lesson, accepted),
    );
    await this.assertCanMarkSession(actor, resolved.session);

    let session = resolved.session;
    if (resolved.needsReview) {
      session =
        (await this.sessionModel
          .findByIdAndUpdate(
            session._id,
            {
              $set: {
                needsReview: true,
                reviewReason: resolved.reviewReason,
              },
            },
            { new: true },
          )
          .exec()) ?? session;
    }

    const startTime = resolved.approvedStart ?? session.startTime;
    const attendanceRecords = await this.applyManualMarks(
      actor,
      {
        ...markedSession(session, startTime),
        justOpened: (session.get('createdAt') as Date) >= startedAt,
      },
      accepted,
      dto,
      opts.notify,
    );

    return {
      session,
      attendanceRecords,
      sessionId: session._id.toString(),
      startTime: vnTimeKey(startTime),
      matchedBy: resolved.matchedBy,
      needsReview: resolved.needsReview,
      skippedStudentIds,
    };
  }

  /**
   * Kiểm trước khi tạo bản ghi buổi cho ô lịch chưa có. Từ chối sau khi đã tạo thì buổi trống còn
   * lại và hệ thống sẽ ghi vắng cả lớp.
   */
  private async assertCanOpenLesson(
    actor: Actor,
    classId: Types.ObjectId,
    lesson: NewLesson,
    records: MarkInput[],
  ): Promise<void> {
    this.assertMarkingOpen(actor, lesson);
    const { startTime } = lesson;
    const excused = records.filter(
      (r) => r.status === AttendanceStatus.Excused,
    );
    if (excused.length === 0) return;
    const onLeave = new Set(
      (await this.leaves.onDay(String(classId), vnDateKey(startTime)))
        .filter(
          ({ leave, lesson }) =>
            leave.status === LeaveStatus.Approved &&
            +lesson.startTime === +startTime,
        )
        .map(({ leave }) => String(leave.studentId)),
    );
    if (excused.some((r) => !onLeave.has(r.studentId))) {
      throw excusedByLeaveOnly();
    }
  }

  /**
   * Chọn buổi học cho một lần điểm danh theo thời khoá biểu.
   * - exact: có buổi đúng giờ startTime gửi lên (hoặc tạo mới đúng giờ đó). GV xin dời mà chưa duyệt
   *   thì tính theo giờ đã duyệt, là giờ HS, PH đang thấy.
   * - fallback: không khớp giờ / không gửi giờ, nhưng trong ngày chỉ có 1 lựa chọn hợp lý.
   * - ambiguous: nhiều lựa chọn; vẫn ghi nhận vào buổi đoán được và gắn needsReview.
   * Giờ gửi lên đúng một buổi đã nghỉ, và không còn buổi nào ở giờ đó: 409 SESSION_CANCELLED, không
   * đoán sang buổi khác và cũng không tạo lại buổi. Buổi dời sang giờ khác trong ngày thì vào buổi đó.
   * Giờ gửi lên đúng một ô lịch cố định thì chỉ xét ô đó, không đoán sang buổi khác trong ngày: vào
   * buổi thường đang giữ ô (xê dịch trong ô, hoặc GV xin dời đi mà chưa duyệt), chưa có thì tạo.
   * assignedOnly (GV dạy thay): chỉ chọn trong các buổi gán cho GV, không tạo buổi. Giờ gửi lên
   * đúng buổi của GV khác, hoặc ô cố định chưa có buổi, thì 404, không ghi nhầm sang buổi của mình.
   */
  private async resolveTimetableSession(
    classDoc: ClassLike,
    dateKey: string,
    requestedSlot: string | null,
    actor: Actor,
    assignedOnly: boolean,
    beforeCreate: (lesson: NewLesson) => Promise<void>,
  ): Promise<{
    session: SessionDocument;
    matchedBy: TimetableMatchedBy;
    needsReview: boolean;
    reviewReason?: string;
    approvedStart?: Date;
  }> {
    const { start, end } = vnDayRange(dateKey);
    const inDay = { $gte: start, $lte: end };
    // Đọc MỘT lần, kèm buổi GV đang xin dời khỏi ngày này. Đọc hai lần thì buổi do người khác vừa
    // tạo hoặc dời giữa hai lần sẽ có ở lần này mà không có ở lần kia.
    const rows = await this.sessionModel
      .find({
        classId: classDoc._id,
        $or: [{ startTime: inDay }, { 'moveRequest.startTime': inDay }],
        ...NOT_ARCHIVED,
      })
      .select('+moveRequest')
      .sort({ startTime: 1 })
      .lean<SlotHolder[]>()
      .exec();
    // moveRequest không nằm trong buổi trả về cho client.
    const sessions = rows.map((row) =>
      this.sessionModel.hydrate({ ...row, moveRequest: undefined }),
    );
    const allOfDay = sessions.filter(
      (s) => s.startTime >= start && s.startTime <= end,
    );
    const isOff = (s: { status?: SessionStatus }) =>
      s.status === SessionStatus.Cancelled;
    const sessionsOfDay = allOfDay.filter((s) => !isOff(s));
    const canMark = (s: { teacherId?: unknown }) =>
      !assignedOnly || sameId(s.teacherId, actor.id);
    const candidates = sessionsOfDay.filter(canMark);

    const scheduleSlots = this.scheduleSlotsFor(classDoc, dateKey);
    // Buổi bù, buổi kiểm tra bị nghỉ không làm nghỉ ô lịch cố định cùng giờ.
    const inSchedule = scheduleSlots.some((s) => s.startTime === requestedSlot);
    const offAtSlot = requestedSlot
      ? allOfDay.filter(
          (s) =>
            isOff(s) &&
            [s.startTime, s.fixedStart].some(
              (time) => !!time && vnTimeKey(time) === requestedSlot,
            ) &&
            (!inSchedule || isRegular(s)),
        )
      : [];

    if (requestedSlot) {
      const atSlot = (s: SessionDocument) =>
        vnTimeKey(s.startTime) === requestedSlot;
      const exact = candidates.filter(atSlot);
      if (exact.length === 0 && assignedOnly && sessionsOfDay.some(atSlot)) {
        this.notFound();
      }
      if (exact.length > 0) {
        return {
          session: exact.find(isRegular) ?? exact[0],
          matchedBy: 'exact',
          needsReview: false,
        };
      }
    }

    const fixedSlot = classRunsOn(classDoc, dateKey)
      ? scheduleSlots.find((s) => s.startTime === requestedSlot)
      : undefined;
    const holders = fixedSlot
      ? this.slotHolders(
          classDoc,
          vnDateTime(dateKey, fixedSlot.startTime),
          rows,
        )
      : [];
    if (
      assignedOnly &&
      ![...candidates, ...offAtSlot, ...holders].some(canMark)
    ) {
      this.notFound();
    }
    const cancelled = () =>
      new ConflictException({
        statusCode: 409,
        code: ATTENDANCE_ERROR.SESSION_CANCELLED,
        message: `Buổi học lúc ${requestedSlot} ngày ${formatVnDate(start).slice(0, 5)} đã được cho nghỉ, không điểm danh được.`,
      });

    if (offAtSlot.length > 0) {
      const movedTo = candidates.find((s) =>
        offAtSlot.some((off) => sameId(off.movedToSessionId, s._id)),
      );
      if (movedTo) {
        return { session: movedTo, matchedBy: 'fallback', needsReview: false };
      }
      throw cancelled();
    }

    if (fixedSlot) {
      const open = holders.filter((s) => !isOff(s));
      if (holders.length > 0 && open.length === 0) throw cancelled();
      const mine = open.filter(canMark);
      if (mine.length === 0) {
        if (assignedOnly) this.notFound();
        return {
          session: await this.findOrCreateTimetableSession(
            classDoc,
            dateKey,
            fixedSlot,
            actor,
            beforeCreate,
          ),
          matchedBy: 'exact',
          needsReview: false,
        };
      }
      const pick = this.pickClosestSession(mine, requestedSlot, []);
      const found = {
        session: sessions.find((s) => sameId(s._id, pick._id))!,
        approvedStart: pick.approvedStart,
      };
      if (mine.length === 1) {
        const onTime =
          vnTimeKey(pick.approvedStart ?? pick.startTime) === requestedSlot;
        return {
          ...found,
          matchedBy: onTime ? 'exact' : 'fallback',
          needsReview: false,
        };
      }
      return {
        ...found,
        matchedBy: 'ambiguous',
        needsReview: true,
        reviewReason: `Ca ${fixedSlot.startTime} ngày ${formatVnDate(start)} có ${mine.length} buổi; hệ thống đã gắn điểm danh vào buổi ${vnTimeKey(pick.startTime)}.`,
      };
    }

    if (candidates.length === 1) {
      return {
        session: candidates[0],
        matchedBy: 'fallback',
        needsReview: false,
      };
    }

    if (candidates.length > 1) {
      const pick = this.pickClosestSession(
        candidates,
        requestedSlot,
        scheduleSlots.map((s) => s.startTime),
      );
      return {
        session: pick,
        matchedBy: 'ambiguous',
        needsReview: true,
        reviewReason: requestedSlot
          ? `Điểm danh gửi giờ ${requestedSlot} nhưng ngày ${formatVnDate(start)} có ${candidates.length} buổi không khớp giờ; hệ thống đã gắn vào buổi ${vnTimeKey(pick.startTime)}.`
          : `Ngày ${formatVnDate(start)} có ${candidates.length} buổi, điểm danh không gửi giờ; hệ thống đã gắn vào buổi ${vnTimeKey(pick.startTime)}.`,
      };
    }

    // Chưa có buổi nào trong ngày: tạo buổi theo giờ gửi lên, hoặc theo lịch lớp.
    const slot: ScheduleSlot = requestedSlot
      ? (scheduleSlots.find((s) => s.startTime === requestedSlot) ?? {
          startTime: requestedSlot,
        })
      : (scheduleSlots[0] ?? { startTime: '12:00' });
    const session = await this.findOrCreateTimetableSession(
      classDoc,
      dateKey,
      slot,
      actor,
      beforeCreate,
    );

    if (requestedSlot) {
      return { session, matchedBy: 'exact', needsReview: false };
    }
    if (scheduleSlots.length > 1) {
      return {
        session,
        matchedBy: 'ambiguous',
        needsReview: true,
        reviewReason: `Lịch lớp ngày ${formatVnDate(start)} có ${scheduleSlots.length} ca, điểm danh không gửi giờ; hệ thống đã tạo buổi ${slot.startTime}.`,
      };
    }
    return { session, matchedBy: 'fallback', needsReview: false };
  }

  /**
   * Buổi thường của lớp đang giữ ô lịch cố định, kể cả buổi đã nghỉ và buổi GV xin dời sang ngày
   * khác mà chưa duyệt.
   */
  private slotHolders(
    classDoc: ClassLike,
    slotStart: Date,
    sessions: SlotHolder[],
  ): SlotHolder[] {
    const holds = (place: Parameters<typeof slotsTakenBy>[1]) =>
      slotsTakenBy(classDoc, place).some(
        (slot) => slot.startTime.getTime() === slotStart.getTime(),
      );
    return sessions.filter(holds).map((s) => {
      const approved =
        s.status === SessionStatus.Pending ? s.moveRequest : undefined;
      return {
        ...s,
        approvedStart:
          approved && holds(approved) ? approved.startTime : undefined,
      };
    });
  }

  /** Các ca trong lịch lớp ứng với thứ của dateKey, sắp theo giờ. */
  private scheduleSlotsFor(
    classDoc: ClassLike,
    dateKey: string,
  ): ScheduleSlot[] {
    const dow = vnDayOfWeek(dateKey);
    const slots: ScheduleSlot[] = [];
    for (const s of classDoc.schedule || []) {
      if (Number(s.dayOfWeek) !== dow) continue;
      const startTime = normalizeTimeKey(s.startTime);
      if (!startTime) continue;
      slots.push({
        startTime,
        endTime: normalizeTimeKey(s.endTime),
        room: s.room,
      });
    }
    return slots.sort((a, b) => a.startTime.localeCompare(b.startTime));
  }

  /** Ưu tiên buổi gần giờ gửi lên nhất; nếu không có giờ thì buổi đúng lịch lớp; cuối cùng là buổi sớm nhất. */
  private pickClosestSession<T extends { startTime: Date }>(
    candidates: T[],
    requestedSlot: string | null,
    scheduleTimes: string[],
  ): T {
    if (requestedSlot) {
      const target = timeKeyToMinutes(requestedSlot);
      return [...candidates].sort(
        (a, b) =>
          Math.abs(timeKeyToMinutes(vnTimeKey(a.startTime)) - target) -
          Math.abs(timeKeyToMinutes(vnTimeKey(b.startTime)) - target),
      )[0];
    }
    const bySchedule = candidates.find((s) =>
      scheduleTimes.includes(vnTimeKey(s.startTime)),
    );
    return bySchedule ?? candidates[0];
  }

  /** Tạo buổi thường (idempotent nhờ unique index lớp + ngày + giờ). */
  private async findOrCreateTimetableSession(
    classDoc: ClassLike,
    dateKey: string,
    slot: ScheduleSlot,
    actor: Actor,
    beforeCreate: (lesson: NewLesson) => Promise<void>,
  ): Promise<SessionDocument> {
    const startTime = vnDateTime(dateKey, slot.startTime);
    const endTime =
      slot.endTime &&
      timeKeyToMinutes(slot.endTime) > timeKeyToMinutes(slot.startTime)
        ? vnDateTime(dateKey, slot.endTime)
        : new Date(startTime.getTime() + 90 * 60 * 1000);

    const filter = {
      classId: classDoc._id,
      dateKey,
      slotKey: slot.startTime,
      type: SessionType.Regular,
      isActive: true,
    };

    const opened = await this.sessionModel.findOne(filter).exec();
    if (opened) return opened;
    await beforeCreate({ startTime, endTime });

    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const session = await this.sessionModel
          .findOneAndUpdate(
            filter,
            {
              $setOnInsert: {
                startTime,
                endTime,
                status: SessionStatus.Approved,
                teacherId: classDoc.teacherId,
                room: slot.room,
                note: 'Buổi học theo thời khóa biểu',
                createdBy: new Types.ObjectId(actor.id),
              },
            },
            { upsert: true, new: true },
          )
          .exec();
        if (session) return session;
      } catch (error) {
        if (!isDuplicateKeyError(error)) throw error;
        // Request song song vừa tạo xong: đọc lại bản đã có.
        const existing = await this.sessionModel.findOne(filter).exec();
        if (existing) return existing;
      }
    }
    throw new Error('Không tạo được buổi học theo thời khoá biểu');
  }

  /**
   * Ghi điểm danh thủ công (upsert theo sessionId + studentId), rồi gửi thông báo
   * cho các học sinh có trạng thái thực sự thay đổi. Em có đơn đã duyệt mà bị ghi vắng thì
   * thành có phép. Một em không hợp lệ thì từ chối cả lượt, chưa ghi gì.
   */
  private async applyManualMarks(
    actor: Actor,
    session: MarkedSession,
    records: MarkInput[],
    { note, reason }: MarkText,
    /** Client yêu cầu BE gửi cảnh báo vắng/muộn (?notify=1), bất kể cờ env. */
    notify = false,
  ): Promise<AttendanceDocument[]> {
    const now = new Date();
    const plans = await this.planMarks(session, records, now);
    if (plans.length === 0) return [];
    const studentIds = plans.map((p) => new Types.ObjectId(p.studentId));
    const readAll = () =>
      this.model
        .find({ sessionId: session._id, studentId: { $in: studentIds } })
        .exec();

    const edits = plans.filter((p) => p.from !== p.to);
    if (!this.authz.isAdmin(actor)) {
      const lesson = await this.approvedTime(session);
      // App gửi lại lượt đã lưu từ trước khi đóng: không có gì đổi nên không báo lỗi, không ghi.
      if (edits.length > 0) this.assertMarkingOpen(actor, lesson, now);
      else if (markingOf(lesson, now).state !== 'open') return readAll();
    }
    if (
      this.authz.isAdmin(actor) &&
      !reason &&
      edits.some((p) => p.from !== undefined)
    ) {
      throw new BadRequestException({
        statusCode: 400,
        code: ATTENDANCE_ERROR.REASON_REQUIRED,
        message: 'Vui lòng ghi lý do khi sửa điểm danh đã có',
      });
    }

    await this.bulkWriteWithRetry(
      plans.map((plan) =>
        this.manualMarkOp(session._id, plan, {
          at: now,
          by: new Types.ObjectId(actor.id),
          note,
          reason,
        }),
      ),
    );
    await this.excuseByLeave(
      [session],
      plans.map((p) => p.studentId),
    );

    const results = await readAll();
    const previous = new Map(plans.map((p) => [p.studentId, p.recorded]));

    const changes = results
      .map((r) => ({
        studentId: r.studentId.toString(),
        from: previous.get(r.studentId.toString()),
        to: r.status,
      }))
      .filter((c) => c.from !== c.to);
    if (changes.length > 0) {
      await this.notifyStatusChanges(session, changes, notify).catch((error) =>
        this.logger.error(
          `Gửi thông báo điểm danh lỗi (session ${session._id.toString()})`,
          error instanceof Error ? error.stack : String(error),
        ),
      );
    }

    return results;
  }

  /**
   * Trạng thái đang có và trạng thái sẽ ghi của từng em. Em đang bị tính vắng tạm (buổi đã hết
   * khoảng chờ, chưa ai điểm danh) thì coi như đã có trạng thái vắng, trừ buổi vừa được tạo bởi
   * chính lượt điểm danh này. `recorded` là trạng thái trong database, dùng cho thông báo.
   */
  private async planMarks(
    session: MarkedSession,
    records: MarkInput[],
    now: Date,
  ): Promise<Array<PlannedMark & { recorded?: AttendanceStatus }>> {
    // Nếu payload có 1 học sinh xuất hiện 2 lần, lấy lần sau cùng.
    const wanted = new Map(records.map((r) => [r.studentId, r.status]));
    if (wanted.size === 0) return [];
    const studentIds = [...wanted.keys()];
    const [existing, gaps, leaves] = await Promise.all([
      this.model
        .find({
          sessionId: session._id,
          studentId: { $in: studentIds.map((id) => new Types.ObjectId(id)) },
        })
        .select('studentId status')
        .lean()
        .exec(),
      session.justOpened
        ? Promise.resolve<AutoAbsentGap[]>([])
        : this.findAutoAbsentGaps([session], now),
      this.leaves.forSessions([session], {
        statuses: [LeaveStatus.Approved],
        studentIds,
      }),
    ]);
    const recorded = new Map(
      existing.map((r) => [
        r.studentId.toString(),
        r.status as AttendanceStatus,
      ]),
    );
    const assumed = new Map(gaps.map((g) => [g.studentId, g.status]));
    return studentIds.map((studentId) => {
      const status = wanted.get(studentId)!;
      const onLeave = leaves.has(leaveKey(session._id, studentId));
      const from = recorded.get(studentId) ?? assumed.get(studentId);
      if (
        status === AttendanceStatus.Excused &&
        from !== AttendanceStatus.Excused &&
        !onLeave
      ) {
        throw excusedByLeaveOnly();
      }
      return {
        studentId,
        from,
        recorded: recorded.get(studentId),
        to:
          status === AttendanceStatus.Absent && onLeave
            ? AttendanceStatus.Excused
            : status,
      };
    });
  }

  /**
   * Ghi một em. Dòng lịch sử lấy trạng thái cũ ngay trong lệnh ghi, nên hai người sửa cùng lúc thì
   * cả hai lần đều có dòng đúng.
   */
  private manualMarkOp(
    sessionId: Types.ObjectId,
    { studentId, from, to }: PlannedMark,
    { at, by, note, reason }: MarkText & { at: Date; by: Types.ObjectId },
  ): AnyBulkWriteOperation<Attendance> {
    const old = { $ifNull: ['$status', from ?? null] };
    return {
      updateOne: {
        filter: { sessionId, studentId: new Types.ObjectId(studentId) },
        update: [
          {
            $set: {
              history: {
                $cond: [
                  { $in: [old, [null, to]] },
                  { $ifNull: ['$history', '$$REMOVE'] },
                  {
                    $concatArrays: [
                      { $ifNull: ['$history', []] },
                      [
                        {
                          from: old,
                          to,
                          at,
                          by,
                          reason: { $literal: reason ?? null },
                          source: 'manual',
                        },
                      ],
                    ],
                  },
                ],
              },
              status: to,
              markedBy: by,
              source: AttendanceSource.Manual,
              ...(note !== undefined ? { note: { $literal: note } } : {}),
              createdAt: { $ifNull: ['$createdAt', at] },
              updatedAt: at,
              __v: { $ifNull: ['$__v', 0] },
            },
          },
          { $unset: ['leaveRequestId', 'leaveReason'] },
        ],
        upsert: true,
        timestamps: false,
      },
    };
  }

  /**
   * Upsert song song trên cùng khoá unique có thể ném E11000 cho request về sau;
   * chạy lại 1 lần thì upsert sẽ khớp bản ghi vừa tạo và chuyển thành update.
   */
  private async bulkWriteWithRetry(ops: AnyBulkWriteOperation<Attendance>[]) {
    if (ops.length === 0) return;
    try {
      await this.model.bulkWrite(ops, { ordered: false });
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
      await this.model.bulkWrite(ops, { ordered: false });
    }
  }

  // ==================== ĐƠN XIN NGHỈ (ATT-01) ====================

  /**
   * Đổi vắng thành có phép cho em có đơn đã duyệt ở các buổi này. Không đụng tới có mặt, đi muộn.
   * Luôn gọi SAU khi ghi vắng: duyệt đơn xen vào lúc nào thì một trong hai bên cũng thấy bên kia.
   * Trả về các lượt vừa đổi từ vắng.
   */
  private async excuseByLeave(
    sessions: SessionRef[],
    studentIds?: string[],
  ): Promise<Array<{ sessionId: string; studentId: string }>> {
    const leaves = await this.leaves.forSessions(sessions, {
      statuses: [LeaveStatus.Approved],
      studentIds,
    });
    if (leaves.size === 0) return [];
    const records = await this.model
      .find({
        sessionId: { $in: sessions.map((s) => new Types.ObjectId(s._id)) },
        studentId: { $in: [...leaves.values()].map((l) => l.studentId) },
        status: { $in: [AttendanceStatus.Absent, AttendanceStatus.Excused] },
        leaveRequestId: null,
      })
      .select('sessionId studentId status note')
      .lean()
      .exec();
    const changed: Array<{ sessionId: string; studentId: string }> = [];
    for (const r of records) {
      const leave = leaves.get(leaveKey(r.sessionId, r.studentId));
      if (!leave) continue;
      const res = await this.model
        .updateOne(
          // GV vừa đổi sang trạng thái khác thì giữ theo GV.
          { _id: r._id, status: r.status },
          {
            $set: {
              status: AttendanceStatus.Excused,
              leaveRequestId: leave._id,
              leaveReason: leave.reason,
              ...(r.note && AUTO_ABSENT_NOTES.includes(r.note)
                ? { note: LEAVE_NOTE }
                : {}),
            },
            ...((r.status as AttendanceStatus) === AttendanceStatus.Absent
              ? { $push: { history: this.leaveChange() } }
              : {}),
          },
        )
        .exec();
      if (
        res.modifiedCount > 0 &&
        (r.status as AttendanceStatus) === AttendanceStatus.Absent
      ) {
        changed.push({
          sessionId: r.sessionId.toString(),
          studentId: r.studentId.toString(),
        });
      }
    }
    return changed;
  }

  private leaveChange(): AttendanceChange {
    return {
      from: AttendanceStatus.Absent,
      to: AttendanceStatus.Excused,
      at: new Date(),
      by: null,
      reason: null,
      source: 'leave',
    };
  }

  /**
   * Đơn vừa duyệt: buổi đang ghi vắng thành có phép, ai đã nhận báo vắng thì nhận đính chính.
   * Buổi chưa điểm danh thì không ghi gì. Gọi lại nhiều lần không đổi thêm.
   */
  async applyApprovedLeave(leave: LeaveRow): Promise<void> {
    const sessions = await this.leaves.sessionsOf(leave);
    const changed = await this.excuseByLeave(sessions, [
      leave.studentId.toString(),
    ]);
    for (const { sessionId, studentId } of changed) {
      await this.notifyStatusChanges(
        sessions.find((s) => sameId(s._id, sessionId))!,
        [
          {
            studentId,
            from: AttendanceStatus.Absent,
            to: AttendanceStatus.Excused,
          },
        ],
      );
    }
  }

  /**
   * Giờ bắt đầu các buổi trong đơn đang tính là vắng: đã ghi vắng, hoặc hết khoảng chờ mà chưa
   * điểm danh.
   */
  async absencesIn(leave: LeaveRow, now: Date = new Date()): Promise<Date[]> {
    const sessions = await this.leaves.sessionsOf(leave);
    const records = await this.model
      .find({
        sessionId: { $in: sessions.map((s) => s._id) },
        studentId: leave.studentId,
      })
      .select('sessionId status')
      .lean()
      .exec();
    const statusOf = new Map(
      records.map((r) => [
        r.sessionId.toString(),
        r.status as AttendanceStatus,
      ]),
    );
    return sessions
      .filter((s) => {
        const status = statusOf.get(s._id.toString());
        return status
          ? status === AttendanceStatus.Absent
          : !s.unapproved && autoAbsentAt(s) <= now;
      })
      .map((s) => s.startTime);
  }

  /**
   * Các lượt vắng không báo: đơn còn chờ, đơn vừa được duyệt (sắp thành có phép), hoặc đơn bị từ
   * chối sau khi buổi đã tính vắng (kết quả đơn đã nói điều đó). Khoá là leaveKey.
   */
  private async quietAbsences(
    sessions: Array<SessionRef & { startTime: Date; endTime?: Date }>,
    studentIds: string[],
  ): Promise<Set<string>> {
    const leaves = await this.leaves.forSessions(sessions, {
      statuses: [
        LeaveStatus.Pending,
        LeaveStatus.Approved,
        LeaveStatus.Rejected,
      ],
      studentIds,
    });
    const sessionOf = new Map(sessions.map((s) => [String(s._id), s]));
    return new Set(
      [...leaves].flatMap(([key, leave]) => {
        const session = sessionOf.get(key.split('_')[0]);
        const quiet =
          leave.status !== LeaveStatus.Rejected ||
          (!!leave.reviewedAt &&
            !!session?.endTime &&
            leave.reviewedAt >=
              autoAbsentAt({ ...session, endTime: session.endTime }));
        return quiet ? [key] : [];
      }),
    );
  }

  /**
   * Đơn chờ và đã duyệt của một lớp trong ngày, để hiện sẵn khi điểm danh. GV dạy thay chỉ biết em
   * nào có phép ở buổi mình dạy, không thấy đơn chờ và lý do.
   */
  async leavesForMarking(actor: Actor, classId: string, date: string) {
    if (!isObjectIdString(classId)) this.notFound();
    if (typeof date !== 'string' || Number.isNaN(Date.parse(date))) {
      throw new BadRequestException({
        statusCode: 400,
        code: ATTENDANCE_ERROR.INVALID_DATE,
        message: 'Ngày không hợp lệ (dùng dạng YYYY-MM-DD)',
      });
    }
    const { dateKey, start, end } = vnDayRange(date);
    const teachesClass = await this.authz.canTeachClass(actor, classId);
    if (
      !teachesClass &&
      !(await this.sessionModel.exists({
        classId: new Types.ObjectId(classId),
        teacherId: new Types.ObjectId(actor.id),
        startTime: { $gte: start, $lte: end },
      }))
    ) {
      this.notFound();
    }
    return (await this.leaves.onDay(classId, dateKey)).flatMap(
      ({ leave, lesson }) => {
        const mine =
          teachesClass || sameId(lesson.session?.teacherId, actor.id);
        const view = mine ? this.leaveView(leave, teachesClass) : null;
        return view
          ? [
              {
                studentId: leave.studentId.toString(),
                ...view,
                startTime: lesson.startTime,
                sessionId: toIdString(lesson.session?._id),
              },
            ]
          : [];
      },
    );
  }

  /** Đơn chờ hoặc đã duyệt trên màn điểm danh; null khi người gọi không được biết. */
  private leaveView(leave: LeaveRow | undefined, teachesClass: boolean) {
    if (!leave) return null;
    if (teachesClass) {
      return {
        requestId: leave._id.toString(),
        status: leave.status,
        reason: leave.reason,
      };
    }
    return leave.status === LeaveStatus.Approved
      ? { requestId: null, status: leave.status, reason: null }
      : null;
  }

  /** GV dạy thay không được xem lý do nghỉ. */
  private async hidesLeave(actor: Actor, classId: unknown): Promise<boolean> {
    return (
      actor.role === UserRole.Teacher &&
      !(await this.authz.isTeacherOfClass(actor, String(classId)))
    );
  }

  // ==================== THÔNG BÁO ====================

  /** Phụ huynh của HS: theo childrenIds hoặc childEmail (như AccessPolicy). */
  private async parentIdsOf(studentId: string): Promise<string[]> {
    if (!isObjectIdString(studentId)) return [];
    const rows = await findStudentParentRecipients(this.userModel, [studentId]);
    return [
      ...new Set(
        rows.filter((r) => r.userId !== studentId).map((r) => r.userId),
      ),
    ];
  }

  private async notifyStatusChanges(
    session: SessionLike,
    changes: {
      studentId: string;
      from?: AttendanceStatus;
      to: AttendanceStatus;
    }[],
    forceAlert = false,
  ) {
    const sessionId = session._id.toString();
    const classDoc = session.classId
      ? await this.classModel
          .findById(session.classId)
          .select('name')
          .lean<{ name: string }>()
          .exec()
      : null;
    const className = classDoc?.name ?? '';
    const when = this.sessionWhen(session.startTime);
    const absentIds = changes
      .filter((c) => c.to === AttendanceStatus.Absent)
      .map((c) => c.studentId);
    const quiet =
      absentIds.length && (forceAlert || this.notifyOnManualMark())
        ? await this.quietAbsences(
            [
              {
                _id: session._id,
                classId: session.classId,
                startTime: session.startTime,
                endTime: await this.endTimeOf(session._id),
              },
            ],
            absentIds,
          )
        : new Set<string>();

    for (const change of changes) {
      const student = await this.userModel
        .findById(change.studentId)
        .select('name')
        .lean<{ name: string }>()
        .exec();
      if (!student) continue;
      const recipients = [
        ...(await this.parentIdsOf(change.studentId)),
        change.studentId,
      ];

      // 1. Cảnh báo vắng/muộn: client gửi ?notify=1, hoặc bật cờ env (xem notifyOnManualMark).
      if (
        ALERT_STATUSES.has(change.to) &&
        (forceAlert || this.notifyOnManualMark()) &&
        !(
          change.to === AttendanceStatus.Absent &&
          quiet.has(leaveKey(sessionId, change.studentId))
        )
      ) {
        // Mỗi người đúng 1 lần cho mỗi buổi.
        await this.notificationsService.createManyOnce(
          recipients.map((userId) =>
            this.alertNotification(
              userId,
              change.to,
              sessionId,
              change.studentId,
              student.name,
              className,
              when,
            ),
          ),
        );
      }

      // 2. Đính chính: chỉ gửi cho người đã thực sự nhận cảnh báo của trạng thái cũ.
      if (change.from && ALERT_STATUSES.has(change.from)) {
        const oldKey = attendanceNotificationKey.alert(
          change.from,
          sessionId,
          change.studentId,
        );
        for (const userId of recipients) {
          if (!(await this.notificationsService.hasDeduped(userId, oldKey))) {
            continue;
          }
          const isStudent = userId === change.studentId;
          await this.notificationsService.createOnce(
            {
              userId,
              title: 'Đính chính điểm danh',
              body: isStudent
                ? `Điểm danh buổi học lớp ${className} lúc ${when} đã được cập nhật: bạn ${STATUS_LABEL[change.to]}.`
                : `Đính chính: học sinh ${student.name} ${STATUS_LABEL[change.to]} trong buổi học lớp ${className} lúc ${when} (trước đó báo ${STATUS_LABEL[change.from]}).`,
              type: 'info',
              studentId: change.studentId,
            },
            attendanceNotificationKey.correction(
              change.to,
              sessionId,
              change.studentId,
            ),
          );
        }
      }
    }
  }

  private async endTimeOf(id: Types.ObjectId): Promise<Date | undefined> {
    const session = await this.sessionModel
      .findById(id)
      .select('endTime')
      .lean()
      .exec();
    return session?.endTime;
  }

  private sessionWhen(startTime: Date): string {
    return `${vnTimeKey(startTime)} ngày ${formatVnDate(startTime)}`;
  }

  /** Nội dung cảnh báo vắng/muộn cho một người nhận (chính HS hoặc phụ huynh). */
  private alertNotification(
    userId: string,
    status: AttendanceStatus,
    sessionId: string,
    studentId: string,
    studentName: string,
    className: string,
    when: string,
  ): OnceNotification {
    const label = STATUS_LABEL[status];
    const isStudent = userId === studentId;
    return {
      dto: {
        userId,
        title: isStudent
          ? `⚠️ Bạn đã ${label}`
          : status === AttendanceStatus.Absent
            ? '⚠️ Cảnh báo vắng học'
            : '⚠️ Thông báo đi muộn',
        body: isStudent
          ? `Bạn được ghi nhận ${label} trong buổi học lớp ${className} lúc ${when}. Vui lòng liên hệ giáo viên nếu có nhầm lẫn.`
          : `Học sinh ${studentName} ${label} trong buổi học lớp ${className} lúc ${when}.`,
        type: 'warning',
        studentId,
      },
      dedupeKey: attendanceNotificationKey.alert(status, sessionId, studentId),
    };
  }

  // ==================== ĐỌC DỮ LIỆU ====================

  /** Điểm danh của một buổi. HS/PH chỉ thấy bản ghi của mình/của con. */
  async listBySessionForActor(actor: Actor, sessionId: string) {
    if (!isObjectIdString(sessionId)) this.notFound();
    const session = await this.sessionModel.findById(sessionId).exec();
    if (!session || !(await this.canViewSession(actor, session))) {
      this.notFound();
    }
    const own = await this.ownStudentIds(actor);
    const filter: Record<string, unknown> = { sessionId: session._id };
    if (own) {
      filter.studentId = {
        $in: [...own].map((id) => new Types.ObjectId(id)),
      };
    }
    const studentFields = own ? 'name' : 'name email';
    const now = new Date();
    const hideLeave = await this.hidesLeave(actor, session.classId);
    const [records, gaps] = await Promise.all([
      this.model
        .find(filter)
        .select(hideLeave ? {} : LEAVE_FIELDS)
        .populate('studentId', studentFields)
        .exec(),
      this.findAutoAbsentGaps([session], now),
    ]);
    const visibleGaps = own ? gaps.filter((g) => own.has(g.studentId)) : gaps;
    if (visibleGaps.length === 0) return records;

    const students = await this.usersById(
      visibleGaps.map((g) => g.studentId),
      studentFields,
    );
    return [
      ...records,
      ...visibleGaps.map((g) =>
        this.virtualAbsent(
          g,
          now,
          { studentId: students.get(g.studentId) ?? null },
          hideLeave,
        ),
      ),
    ];
  }

  /**
   * HS đang học của lớp kèm trạng thái ở buổi này, để điểm danh: admin, GV của lớp, GV được gán
   * dạy thay. GV dạy thay không quản lý lớp nên chỉ có tên và mã HS, không có thông tin liên hệ.
   * status null: chưa điểm danh. source 'auto': hệ thống tự ghi.
   * leave: đơn xin nghỉ chờ hoặc đã duyệt của em cho buổi này.
   * marking: giờ điểm danh của giáo viên. locked: người gọi không còn lượt nào để sửa; lockedAt: lúc
   * đóng lượt cuối.
   * autoAbsentAt: lúc em chưa được điểm danh bắt đầu tính là vắng; null khi buổi không tự ghi vắng.
   */
  async listStudentsForActor(actor: Actor, sessionId: string) {
    if (!isObjectIdString(sessionId)) this.notFound();
    const session = await this.sessionModel.findById(sessionId).exec();
    if (!session || !session.classId) this.notFound();
    await this.assertCanMarkSession(actor, session);

    const cls = await this.classModel
      .findById(session.classId, { studentIds: 1 })
      .lean<Pick<ClassLike, 'studentIds'>>()
      .exec();
    const ids = (cls?.studentIds ?? [])
      .map((s) => toIdString(s))
      .filter((s): s is string => !!s);
    const teachesClass = !(await this.hidesLeave(actor, session.classId));
    const [users, leaves, records, gaps] = await Promise.all([
      this.usersById(ids, 'name studentCode archivedAt'),
      this.leaves.forSessions([session], {
        statuses: [LeaveStatus.Pending, LeaveStatus.Approved],
      }),
      this.model
        .find({ sessionId: session._id })
        .select('studentId status source')
        .lean()
        .exec(),
      this.findAutoAbsentGaps([session], new Date()),
    ]);
    const marks = new Map<
      string,
      { status: AttendanceStatus; source: AttendanceSource }
    >([
      ...gaps.map(
        (g) =>
          [
            g.studentId,
            { status: g.status, source: AttendanceSource.Auto },
          ] as const,
      ),
      ...records.map(
        (r) =>
          [
            r.studentId.toString(),
            {
              status: r.status as AttendanceStatus,
              source: r.source ?? AttendanceSource.Manual,
            },
          ] as const,
      ),
    ]);

    const marking = markingOf(await this.approvedTime(session));
    const lockedAt = marking.windows.at(-1)!.closesAt;
    return {
      sessionId: session._id.toString(),
      marking,
      locked: !this.authz.isAdmin(actor) && marking.state === 'locked',
      lockedAt,
      autoAbsentAt: session.status === SessionStatus.Approved ? lockedAt : null,
      students: ids.flatMap((id) => {
        const user = users.get(id);
        const mark = marks.get(id);
        // HS đã lưu trữ chỉ hiện khi buổi này đã có điểm danh của em đó.
        if (!user || (user.archivedAt && !mark)) return [];
        return [
          {
            _id: id,
            name: user.name,
            studentCode: user.studentCode ?? null,
            status: mark?.status ?? null,
            source: mark?.source ?? null,
            leave: this.leaveView(
              leaves.get(leaveKey(session._id, id)),
              teachesClass,
            ),
          },
        ];
      }),
    };
  }

  /**
   * Giờ điểm danh của một buổi theo lớp, ngày và giờ bắt đầu, dùng khi ô lịch tuần chưa có bản ghi
   * buổi. Chỉ đọc, không tạo buổi. GV dạy thay chỉ hỏi được buổi gán cho mình.
   */
  async markingForSlot(
    actor: Actor,
    classId: string,
    date: string,
    startTime: string,
  ): Promise<{ sessionId: string | null; marking: Marking }> {
    if (!isObjectIdString(classId)) this.notFound();
    const slot = normalizeTimeKey(startTime);
    if (
      !slot ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      Number.isNaN(Date.parse(date))
    ) {
      throw new BadRequestException({
        statusCode: 400,
        code: ATTENDANCE_ERROR.INVALID_DATE,
        message: 'Ngày hoặc giờ không hợp lệ (dùng dạng YYYY-MM-DD và HH:mm)',
      });
    }
    const cls = await this.classModel
      .findById(classId)
      .select('teacherId status schedule startDate endDate')
      .lean<LessonClass & Pick<ClassLike, 'teacherId'>>()
      .exec();
    if (!cls) this.notFound();
    const teachesClass = await this.authz.canTeachClass(actor, classId);
    const sessions = await loadLessonSessions(
      this.sessionModel,
      [cls._id],
      date,
      date,
    );
    const lessons = lessonsOf(cls, sessions, date, date).filter(
      (l) =>
        !l.off &&
        vnTimeKey(l.startTime) === slot &&
        (teachesClass || sameId(l.session?.teacherId, actor.id)),
    );
    const lesson =
      lessons.find((l) => l.type === SessionType.Regular) ?? lessons[0];
    if (!lesson) this.notFound();
    return {
      sessionId: toIdString(lesson.session?._id),
      marking: markingOf(lesson),
    };
  }

  /**
   * Điểm danh của một học sinh. GV chỉ thấy các buổi thuộc lớp mình dạy/dạy thay.
   * Tuỳ chọn: classId (phải thuộc lớp), from/to (ngày VN theo giờ bắt đầu buổi).
   */
  async listByStudentForActor(
    actor: Actor,
    studentId?: string,
    opts: { classId?: string; from?: string; to?: string } = {},
  ) {
    const scope = await this.resolveStudentScope(actor, studentId);
    const sessionIds = await this.narrowSessions(actor, scope.sessionIds, opts);
    const filter: Record<string, unknown> = {
      studentId: new Types.ObjectId(scope.studentId),
    };
    if (sessionIds) filter.sessionId = { $in: sessionIds };
    const sessionPopulate = {
      path: 'classId',
      select: 'name _id',
    };
    const now = new Date();
    const [records, gaps] = await Promise.all([
      this.model
        .find(filter)
        .select(LEAVE_FIELDS)
        .populate({
          path: 'sessionId',
          select: 'startTime endTime classId status',
          populate: sessionPopulate,
        })
        .sort({ createdAt: -1 })
        .exec(),
      this.studentAutoAbsentGaps(scope.studentId, sessionIds, now),
    ]);
    if (gaps.length === 0) return records;

    const sessions = await this.sessionModel
      .find({ _id: { $in: gaps.map((g) => g.sessionId) } })
      .select('startTime endTime classId status')
      .populate(sessionPopulate)
      .lean()
      .exec();
    const sessionById = new Map(sessions.map((s) => [s._id.toString(), s]));
    // createdAt = now nên bản ghi tạm đứng đầu (sắp xếp mới nhất trước).
    return [
      ...gaps.map((g) =>
        this.virtualAbsent(g, now, {
          sessionId: sessionById.get(g.sessionId.toString()) ?? null,
        }),
      ),
      ...records,
    ];
  }

  // Get attendance by class and date (ngày theo giờ VN)
  // GV của lớp thấy mọi buổi; GV dạy thay chỉ thấy buổi được gán cho mình.
  async getByClassAndDate(actor: Actor, classId: string, dateStr: string) {
    if (!isObjectIdString(classId)) this.notFound();
    const { start, end } = vnDayRange(dateStr);

    const filter: Record<string, unknown> = {
      classId: new Types.ObjectId(classId),
      startTime: { $gte: start, $lte: end },
    };
    if (!(await this.authz.canTeachClass(actor, classId))) {
      if (actor.role !== UserRole.Teacher) this.notFound();
      filter.teacherId = new Types.ObjectId(actor.id);
    }

    const sessions = await this.sessionModel.find(filter).exec();

    if (sessions.length === 0) {
      if (filter.teacherId) this.notFound();
      return [];
    }

    const sessionIds = sessions.map((s) => s._id);
    const now = new Date();
    const hideLeave = !!filter.teacherId;
    const isAdmin = this.authz.isAdmin(actor);
    const [found, gaps] = await Promise.all([
      this.model
        .find({ sessionId: { $in: sessionIds } })
        .select(
          hideLeave ? {} : isAdmin ? `${LEAVE_FIELDS} +history` : LEAVE_FIELDS,
        )
        .populate('studentId', 'name email')
        .exec(),
      this.findAutoAbsentGaps(sessions, now),
    ]);
    // Admin chỉ nhận số lần sửa; nội dung ở GET /attendance/history.
    const records = isAdmin
      ? found.map((r) => {
          const { history, ...record } = r.toObject();
          return { ...record, editCount: history?.length ?? 0 };
        })
      : found;
    if (gaps.length === 0) return records;

    const students = await this.usersById(
      gaps.map((g) => g.studentId),
      'name email',
    );
    return [
      ...records,
      ...gaps.map((g) =>
        this.virtualAbsent(
          g,
          now,
          {
            studentId: students.get(g.studentId) ?? null,
            ...(isAdmin ? { editCount: 0 } : {}),
          },
          hideLeave,
        ),
      ),
    ];
  }

  // ==================== TỰ ĐÁNH VẮNG ====================

  // GET chỉ đọc: học sinh chưa được điểm danh ở buổi đã duyệt và đã hết lượt điểm danh cuối được
  // trả về như một bản ghi "vắng tự động" tạm (virtual: true), không ghi DB.
  // Cron attendance-scan (15 phút/lần) là nơi duy nhất ghi bản ghi vắng tự động.

  /** Các buổi đã duyệt, đã kết thúc của các lớp HS đang học. */
  private async endedSessionsOfStudent(
    studentId: string,
    now: Date,
  ): Promise<GapSession[]> {
    // getEnrolledClassIds bắt được cả lớp lưu studentIds dạng chuỗi (dữ liệu cũ).
    const enrolled = await this.authz.getEnrolledClassIds(studentId);
    if (enrolled.size === 0) return [];
    return this.sessionModel
      .find({
        classId: { $in: [...enrolled].map((id) => new Types.ObjectId(id)) },
        endTime: { $lte: now },
        // Chỉ buổi đã duyệt mới tự đánh vắng (buổi GV tạo còn chờ duyệt thì không).
        status: SessionStatus.Approved,
      })
      .select('_id classId startTime endTime status')
      .lean<GapSession[]>()
      .exec();
  }

  /** Khoảng trống vắng tự động của 1 HS, giới hạn theo sessionIds nếu có. Chỉ đọc. */
  private async studentAutoAbsentGaps(
    studentId: string,
    sessionIds: Types.ObjectId[] | null | undefined,
    now: Date,
  ): Promise<AutoAbsentGap[]> {
    let sessions = await this.endedSessionsOfStudent(studentId, now);
    if (sessionIds) {
      const allowed = new Set(sessionIds.map((id) => id.toString()));
      sessions = sessions.filter((s) => allowed.has(s._id.toString()));
    }
    return this.findAutoAbsentGaps(sessions, now, studentId);
  }

  /** Mốc vào lớp của HS trong các lớp: classId -> studentId -> mốc. */
  private enrollmentMarks(
    classes: ClassForEnrollment[],
  ): Promise<Map<string, Map<string, EnrollmentMark>>> {
    return loadEnrollmentMarks(classes, {
      userCreatedAt: async (studentIds) => {
        const users = await this.userModel
          .find({
            _id: { $in: studentIds.map((id) => new Types.ObjectId(id)) },
          })
          .select('createdAt')
          .lean<Array<{ _id: Types.ObjectId; createdAt?: Date }>>()
          .exec();
        const map = new Map<string, Date>();
        for (const u of users) {
          if (u.createdAt) map.set(u._id.toString(), u.createdAt);
        }
        return map;
      },
      transferApprovals: async (classIds, studentIds) => {
        const rows = await this.approvalModel
          .find({
            type: ApprovalType.ClassTransfer,
            status: ApprovalStatus.Approved,
            'metadata.toClassId': { $in: classIds },
            'metadata.studentId': { $in: studentIds },
          })
          .select('metadata')
          .lean()
          .exec();
        return rows.flatMap((r) => {
          const m = r.metadata ?? {};
          return m.approvedAt && m.studentId && m.toClassId
            ? [
                {
                  studentId: String(m.studentId),
                  toClassId: String(m.toClassId),
                  approvedAt: new Date(m.approvedAt as string),
                },
              ]
            : [];
        });
      },
    });
  }

  /**
   * Chỉ đọc: các cặp (buổi, HS) mà buổi đã duyệt, đã khoá điểm danh nhưng HS chưa có bản ghi.
   * `beforeLock`: lấy cả buổi chưa khoá (để nhắc GV, không tính là vắng).
   * Cron dùng kết quả này để ghi; GET dùng để trả bản ghi tạm.
   * Chỉ tính buổi bắt đầu từ lúc HS vào lớp. `trustedOnly`: bỏ các cặp có mốc vào lớp
   * chỉ là đoán từ createdAt (dùng khi bù vắng vào DB, không ghi vắng hàng loạt theo mốc đoán).
   * Em có đơn đã duyệt cho buổi đó thì là có phép, không phải vắng.
   */
  private async findAutoAbsentGaps(
    sessions: GapSession[],
    now: Date,
    onlyStudentId?: string,
    opts: { trustedOnly?: boolean; beforeLock?: boolean } = {},
  ): Promise<AutoAbsentGap[]> {
    const eligible = sessions.filter(
      (session) =>
        !!session.classId &&
        session.status === SessionStatus.Approved &&
        (opts.beforeLock || autoAbsentAt(session) <= now),
    );
    if (eligible.length === 0) return [];

    const classIds = [
      ...new Set(eligible.map((s) => s.classId!.toString())),
    ].map((id) => new Types.ObjectId(id));
    const classes = await this.classModel
      .find({ _id: { $in: classIds } })
      .select('_id studentIds +enrollments')
      .lean()
      .exec();
    const marks = await this.enrollmentMarks(classes);

    const studentIdsByClass = new Map<string, string[]>();
    for (const classDoc of classes) {
      const studentIds = (classDoc.studentIds || [])
        .map((id) => String(id))
        .filter(isObjectIdString);
      studentIdsByClass.set(
        classDoc._id.toString(),
        onlyStudentId
          ? studentIds.filter((id) => id === onlyStudentId)
          : studentIds,
      );
    }

    const existingFilter: Record<string, unknown> = {
      sessionId: {
        $in: eligible.map((s) => new Types.ObjectId(s._id.toString())),
      },
    };
    if (onlyStudentId) {
      existingFilter.studentId = new Types.ObjectId(onlyStudentId);
    }
    const existing = await this.model
      .find(existingFilter)
      .select('sessionId studentId')
      .lean()
      .exec();
    const seen = new Set(
      existing.map(
        (r) => `${r.sessionId.toString()}_${r.studentId.toString()}`,
      ),
    );

    const archived = await this.archivedPeriods(
      [...studentIdsByClass.values()].flat(),
    );

    const leaves = await this.leaves.forSessions(eligible, {
      statuses: [LeaveStatus.Approved],
      ...(onlyStudentId ? { studentIds: [onlyStudentId] } : {}),
    });

    const gaps: AutoAbsentGap[] = [];
    for (const session of eligible) {
      const classKey = session.classId!.toString();
      const studentIds = studentIdsByClass.get(classKey);
      const startedAt = new Date(session.startTime).getTime();
      for (const studentId of studentIds ?? []) {
        const mark = marks.get(classKey)?.get(studentId);
        // Không có mốc (tài khoản không còn) hoặc buổi diễn ra trước khi HS vào lớp.
        if (!mark || startedAt < mark.at.getTime()) continue;
        if (wasArchived(archived, studentId, startedAt)) continue;
        if (opts.trustedOnly && !isTrustedEnrollmentMark(mark)) continue;
        const key = `${session._id.toString()}_${studentId}`;
        if (seen.has(key)) continue;
        seen.add(key);
        gaps.push({
          sessionId: new Types.ObjectId(session._id.toString()),
          studentId,
          startTime: session.startTime,
          status: leaves.has(key)
            ? AttendanceStatus.Excused
            : AttendanceStatus.Absent,
          leave: leaves.get(key),
        });
      }
    }
    return gaps;
  }

  /**
   * Bản ghi vắng (hoặc có phép theo đơn) tạm cho GET. Cùng dạng với bản ghi thật, thêm virtual: true;
   * _id không phải ObjectId (PATCH /attendance/:id với id này trả 404).
   */
  private virtualAbsent(
    gap: AutoAbsentGap,
    now: Date,
    populated: {
      sessionId?: unknown;
      studentId?: unknown;
      editCount?: number;
    },
    hideLeave = false,
  ) {
    return {
      _id: `auto-${gap.sessionId.toString()}-${gap.studentId}`,
      sessionId: gap.sessionId,
      studentId: gap.studentId,
      status: gap.status,
      source: AttendanceSource.Auto,
      note: gap.leave ? LEAVE_NOTE : AUTO_ABSENT_NOTE,
      ...(gap.leave && !hideLeave
        ? { leaveRequestId: gap.leave._id, leaveReason: gap.leave.reason }
        : {}),
      virtual: true,
      createdAt: now,
      updatedAt: now,
      ...populated,
    };
  }

  /** Các khoảng HS bị lưu trữ, gồm cả các lần đã khôi phục. */
  private async archivedPeriods(ids: string[]): Promise<ArchivedPeriods> {
    const users = await this.userModel
      .find({
        _id: { $in: [...new Set(ids)] },
        $or: [
          { archivedAt: { $ne: null } },
          { 'archivedPeriods.0': { $exists: true } },
        ],
      })
      .select('archivedAt +archivedPeriods')
      .lean()
      .exec();
    return new Map(
      users.map((u) => [
        String(u._id),
        [
          ...(u.archivedPeriods ?? []).map((p) => ({
            from: +p.from,
            to: +p.to,
          })),
          ...(u.archivedAt ? [{ from: +u.archivedAt, to: Infinity }] : []),
        ],
      ]),
    );
  }

  private async usersById(ids: string[], select: string) {
    const users = await this.userModel
      .find({
        _id: { $in: [...new Set(ids)].map((id) => new Types.ObjectId(id)) },
      })
      .select(select)
      .lean()
      .exec();
    return new Map(users.map((u) => [u._id.toString(), u]));
  }

  /** Ghi vắng tự động cho các khoảng trống, em có đơn đã duyệt thì thành có phép. Chỉ cron gọi. */
  private async writeAutoAbsent(gaps: AutoAbsentGap[], sessions: GapSession[]) {
    if (gaps.length === 0) return;
    await this.bulkWriteWithRetry(
      gaps.map((g) => this.autoAbsentOp(g.sessionId, g.studentId)),
    );
    const written = new Set(gaps.map((g) => g.sessionId.toString()));
    await this.excuseByLeave(
      sessions.filter((s) => written.has(s._id.toString())),
    );
  }

  /**
   * Bù vắng tự động cho các buổi kết thúc trong AUTO_ABSENT_BACKFILL_DAYS ngày, trước
   * mốc `before` (cron lỡ lượt, hoặc dữ liệu trước khi GET thôi ghi). Không gửi thông báo.
   * Chỉ ghi cho cặp có mốc vào lớp chắc chắn (exact / approval); cặp có mốc đoán từ
   * createdAt vẫn chỉ hiện bản ghi tạm ở GET.
   */
  async backfillAutoAbsent(before: Date, now: Date = new Date()) {
    const since = new Date(
      now.getTime() - AUTO_ABSENT_BACKFILL_DAYS * 24 * 3600 * 1000,
    );
    const ended = await this.sessionModel
      .find({
        endTime: { $gte: since, $lt: before },
        status: SessionStatus.Approved,
        classId: { $exists: true, $ne: null },
      })
      .select('_id classId startTime endTime status')
      .lean<GapSession[]>()
      .exec();
    const sessions = ended.filter((s) => autoAbsentAt(s) <= before);
    const gaps = await this.findAutoAbsentGaps(sessions, now, undefined, {
      trustedOnly: true,
    });
    await this.writeAutoAbsent(gaps, sessions);
    return gaps.length;
  }

  private autoAbsentOp(
    sessionId: Types.ObjectId | string,
    studentId: string,
  ): AnyBulkWriteOperation<Attendance> {
    const sid = new Types.ObjectId(sessionId.toString());
    const stid = new Types.ObjectId(studentId);
    return {
      updateOne: {
        filter: { sessionId: sid, studentId: stid },
        update: {
          $setOnInsert: {
            status: AttendanceStatus.Absent,
            source: AttendanceSource.Auto,
            note: AUTO_ABSENT_NOTE,
          },
        },
        upsert: true,
      },
    };
  }

  // Cron 15 phút/lần. Dùng chuỗi cron vì @nestjs/schedule 6.x không có
  // CronExpression.EVERY_15_MINUTES (undefined làm app không khởi động được).
  @Cron('0 */15 * * * *', { name: 'attendance-scan' })
  async handleScheduledAttendanceScan() {
    if (process.env.DISABLE_CRON === 'true') return;
    // PLT-20: bảo trì thì nghỉ. Hết bảo trì, lượt sau quét bù đủ vì không đếm thời gian bảo trì.
    if ((await this.maintenance.current()).enabled) return;
    // Nhiều instance BE: chỉ 1 instance chạy mỗi lượt. Thông báo vẫn có dedupeKey
    // nên kể cả khoá hết hạn giữa chừng cũng không gửi trùng.
    await runWithJobLock(
      this.connection,
      'attendance-scan',
      10 * 60 * 1000,
      () =>
        recordJobRun(this.connection, 'attendance-scan', () =>
          this.runAttendanceScan(),
        ),
    );
  }

  /**
   * Quét các buổi vừa khoá điểm danh: đánh vắng tự động học sinh chưa được điểm danh và báo phụ
   * huynh. Chạy lại bao nhiêu lần cũng chỉ tạo 1 bản ghi và 1 thông báo.
   */
  async runAttendanceScan(now: Date = new Date()) {
    // Cửa sổ 60 phút (cron 15 phút) để không bỏ sót nếu 1-2 lượt bị lỡ.
    const windowStart = activeMinutesBefore(now, 60);

    const startedAt = Date.now();
    const rows = await this.sessionModel
      .find({
        // Lọc thô theo giờ tan. Bảo trì trong giờ học cũng làm lùi giờ khoá, nên lấy dư một ngày.
        endTime: {
          $gte: new Date(
            activeMinutesBefore(
              now,
              60 + attendanceRules().closeAfterEndMinutes,
            ).getTime() - DAY_MS,
          ),
          $lte: now,
        },
        status: SessionStatus.Approved,
        classId: { $exists: true, $ne: null },
      })
      .select('_id classId startTime endTime status')
      .populate('classId', 'name')
      .lean()
      .exec();
    const sessions: ScanSession[] = rows.flatMap((row) => {
      const cls = row.classId as unknown as {
        _id: Types.ObjectId;
        name: string;
      } | null;
      const lockedAt = autoAbsentAt(row);
      return cls && lockedAt > windowStart && lockedAt <= now
        ? [{ ...row, classId: cls._id, className: cls.name }]
        : [];
    });

    // 1. Đánh vắng tự động cho HS chưa có bản ghi, chỉ ở buổi bắt đầu từ lúc HS vào lớp
    // (cùng logic với bản ghi tạm của GET). Buổi vừa khoá: ghi cho mọi mốc vào lớp.
    const windowGaps = await this.findAutoAbsentGaps(sessions, now);
    await this.writeAutoAbsent(windowGaps, sessions);

    // Đơn vừa duyệt mà lúc đó ghi điểm danh bị lỗi: áp lại trước khi báo vắng.
    for (const leave of await this.leaves.approvedSince(
      new Date(now.getTime() - LEAVE_RESYNC_MS),
    )) {
      await this.applyApprovedLeave(leave).catch((error) =>
        this.logger.error(
          `Chưa ghi có phép cho đơn ${leave._id.toString()}`,
          error instanceof Error ? error.stack : String(error),
        ),
      );
    }

    // 2 + 3. Báo theo nhóm buổi: dừng giữa chừng thì chỉ nhóm đang làm bị dở.
    let alerted = 0;
    for (let i = 0; i < sessions.length; i += SCAN_SESSION_BATCH) {
      alerted += await this.alertAutoAbsent(
        sessions.slice(i, i + SCAN_SESSION_BATCH),
      );
    }

    // 4. Bù vắng tự động cho buổi cũ hơn cửa sổ trên (không gửi thông báo).
    const backfilled = await this.backfillAutoAbsent(windowStart, now);

    if (sessions.length > 0 || backfilled > 0) {
      this.logger.log(
        `Quét điểm danh: ${sessions.length} buổi, ghi ${windowGaps.length} lượt vắng, ` +
          `báo ${alerted} lượt, bù ${backfilled} lượt cũ, hết ${Date.now() - startedAt} ms`,
      );
    }
  }

  // 5 phút/lần để lần nhắc đầu tới trước khi đóng lượt 1, dù buổi bắt đầu lúc mấy giờ.
  @Cron('30 */5 * * * *', { name: 'attendance-remind' })
  async handleScheduledReminders() {
    if (process.env.DISABLE_CRON === 'true') return;
    if ((await this.maintenance.current()).enabled) return;
    await runWithJobLock(
      this.connection,
      'attendance-remind',
      4 * 60 * 1000,
      () =>
        recordJobRun(this.connection, 'attendance-remind', () =>
          this.remindTeachers(),
        ),
    );
  }

  /**
   * Nhắc GV dạy buổi đó khi còn em chưa được điểm danh: lúc lượt 1 sắp đóng và lúc mở lượt 2, mỗi
   * lúc một lần. Chỉ nhắc khi đang điểm danh được nên không bao giờ nhắc dồn buổi cũ. Ô lịch tuần
   * chưa có bản ghi buổi cũng được nhắc, nhưng hệ thống không tự ghi vắng ở đó nên câu nhắc không
   * nói tới việc này.
   */
  async remindTeachers(now: Date = new Date()): Promise<void> {
    const today = vnDateKey(now);
    const yesterday = addDaysToDateKey(today, -1);
    const classes = await this.classModel
      .find(NOT_ARCHIVED)
      .select('name teacherId status schedule startDate endDate')
      .lean<Array<LessonClass & Pick<ClassLike, 'name' | 'teacherId'>>>()
      .exec();
    const sessions = await loadLessonSessions(
      this.sessionModel,
      classes.map((c) => c._id),
      yesterday,
      today,
    );
    const due = classes.flatMap((cls) =>
      lessonsOf(cls, sessions, yesterday, today)
        .flatMap((lesson) => {
          const due =
            lesson.off || lesson.unapproved ? null : reminderDue(lesson, now);
          return due ? [{ lesson, due }] : [];
        })
        .map(({ lesson, due }) => ({
          cls,
          lesson,
          due,
          teacherId: toIdString(lesson.session?.teacherId ?? cls.teacherId),
          ref: {
            _id: lesson.session?._id ?? new Types.ObjectId(),
            classId: cls._id,
            startTime: lesson.startTime,
            endTime: lesson.endTime,
            status: SessionStatus.Approved,
          },
        })),
    );
    if (due.length === 0) return;

    const unmarked = new Map<string, number>();
    for (const gap of await this.findAutoAbsentGaps(
      due.map((d) => d.ref),
      now,
      undefined,
      { beforeLock: true },
    )) {
      if (gap.status !== AttendanceStatus.Absent) continue;
      const key = gap.sessionId.toString();
      unmarked.set(key, (unmarked.get(key) ?? 0) + 1);
    }
    // Ô chưa có bản ghi thì đơn đã duyệt không tra được theo id buổi.
    for (const { cls, lesson, ref } of due) {
      const key = ref._id.toString();
      if (lesson.session || !unmarked.has(key)) continue;
      const leaves = await this.leaves.onDay(
        cls._id.toString(),
        vnDateKey(lesson.startTime),
      );
      const excused = leaves.filter(
        (l) =>
          l.leave.status === LeaveStatus.Approved &&
          l.lesson.lessonKey === lesson.lessonKey,
      ).length;
      unmarked.set(key, unmarked.get(key)! - excused);
    }

    const teachers = new Set(
      (
        await this.userModel
          .find({
            _id: { $in: due.map((d) => d.teacherId).filter(Boolean) },
            ...NOT_ARCHIVED,
          })
          .distinct('_id')
      ).map(String),
    );
    await this.notificationsService.createManyOnce(
      due.flatMap(({ cls, lesson, due: window, teacherId, ref }) => {
        const count = unmarked.get(ref._id.toString()) ?? 0;
        if (count <= 0 || !teacherId || !teachers.has(teacherId)) return [];
        const start = vnTimeKey(lesson.startTime);
        const link = new URLSearchParams({
          classId: cls._id.toString(),
          date: vnDateKey(lesson.startTime),
          startTime: start,
        });
        const auto = lesson.session?.status === SessionStatus.Approved;
        const closes = vnTimeKey(window.closesAt);
        return [
          {
            dto: {
              userId: teacherId,
              type: 'reminder',
              title: `Chưa điểm danh xong lớp ${cls.name}`,
              body:
                `Buổi ${start} - ${vnTimeKey(lesson.endTime)} ngày ${formatVnDate(lesson.startTime)} còn ${count} em chưa điểm danh.` +
                (window.reopensAt
                  ? ` Điểm danh đóng lúc ${closes}, mở lại lúc ${vnTimeKey(window.reopensAt)}.`
                  : auto
                    ? ` Điểm danh khoá lúc ${closes}, sau đó hệ thống tự ghi vắng những em này.`
                    : ` Điểm danh khoá lúc ${closes}.`),
              link: `/(tabs)/schedule?${link.toString()}`,
            },
            dedupeKey: attendanceNotificationKey.remind(
              lesson.lessonKey,
              lesson.startTime,
              window.round,
            ),
          },
        ];
      }),
    );
  }

  /**
   * Báo mọi bản ghi vắng tự động của các buổi (kể cả bản do lượt trước tạo) cho phụ huynh và
   * học sinh, rồi báo admin các em vắng nhiều. Trả số lượt (buổi, HS) vừa được báo.
   * Số truy vấn cố định cho cả nhóm buổi, không tăng theo số học sinh.
   */
  private async alertAutoAbsent(sessions: ScanSession[]): Promise<number> {
    const records = await this.model
      .find({
        sessionId: { $in: sessions.map((s) => s._id) },
        status: AttendanceStatus.Absent,
        source: AttendanceSource.Auto,
      })
      .select('sessionId studentId')
      .lean()
      .exec();
    if (records.length === 0) return 0;

    const studentIds = [...new Set(records.map((r) => r.studentId.toString()))];
    const [students, parentRows] = await Promise.all([
      this.usersById(studentIds, 'name studentCode parentPhone'),
      findStudentParentRecipients(this.userModel, studentIds),
    ]);
    const recipientsOf = new Map<string, Set<string>>(
      studentIds.map((id) => [id, new Set([id])]),
    );
    for (const row of parentRows) {
      recipientsOf.get(row.studentId)?.add(row.userId);
    }

    const sessionById = new Map(sessions.map((s) => [s._id.toString(), s]));
    const quiet = await this.quietAbsences(sessions, studentIds);
    const absences = records.flatMap((r) => {
      const session = sessionById.get(r.sessionId.toString());
      const student = students.get(r.studentId.toString());
      return session &&
        student &&
        !quiet.has(leaveKey(r.sessionId, r.studentId))
        ? [{ session, student, studentId: r.studentId.toString() }]
        : [];
    });

    const owners: number[] = [];
    const alerts = absences.flatMap(({ session, student, studentId }, index) =>
      [...recipientsOf.get(studentId)!].map((userId) => {
        owners.push(index);
        return this.alertNotification(
          userId,
          AttendanceStatus.Absent,
          session._id.toString(),
          studentId,
          student.name,
          session.className,
          this.sessionWhen(session.startTime),
        );
      }),
    );
    const created = await this.notificationsService.createManyOnce(alerts);
    const fresh = [...new Set(owners.filter((_, i) => created[i]))].map(
      (index) => absences[index],
    );
    if (fresh.length === 0) return 0; // Đã báo ở lượt trước.

    // Vắng nhiều (>= ngưỡng, xét toàn bộ lịch sử): báo admin gọi phụ huynh, 1 lần mỗi buổi.
    const totals = await this.absenceTotals(fresh.map((f) => f.studentId));
    await this.notificationsService.notifyAdminsMany(
      fresh.flatMap(({ session, student, studentId }) => {
        const { absent, total } = totals.get(studentId)!;
        if (absent < MIN_ABSENCES_FOR_RATE_ALERT || total === 0) return [];
        const absentRate = (absent / total) * 100;
        if (absentRate < ABSENT_RATE_ALERT_PERCENT) return [];
        return [
          {
            dto: {
              title: '🚨 ƯU TIÊN: CẦN GỌI ĐIỆN PHỤ HUYNH',
              body: `Học sinh ${student.name} (${student.studentCode}) lớp ${session.className} đã nghỉ ${absent}/${total} buổi (${absentRate.toFixed(1)}%). Vui lòng gọi điện cho PH: ${student.parentPhone || 'Chưa cập nhật'}.`,
              type: 'urgent',
            },
            dedupeKey: attendanceNotificationKey.chronic(
              session._id.toString(),
              studentId,
            ),
          },
        ];
      }),
    );
    return fresh.length;
  }

  /**
   * Số buổi vắng và tổng số buổi của nhiều HS, cùng cách tính với getStatistics: mọi bản ghi trừ
   * buổi đã huỷ, cộng buổi đã hết khoảng chờ của lớp đang học mà chưa ai điểm danh (tính vắng).
   */
  private async absenceTotals(
    ids: string[],
  ): Promise<Map<string, { absent: number; total: number }>> {
    const studentIds = [...new Set(ids)];
    const totals = new Map(
      studentIds.map((id) => [id, { absent: 0, total: 0 }]),
    );
    const now = new Date();
    const [cancelled, classes] = await Promise.all([
      this.sessionModel
        .distinct('_id', { status: SessionStatus.Cancelled })
        .exec(),
      // Collection gốc: khớp cả lớp cũ lưu studentIds dạng chuỗi.
      this.classModel.collection
        .find({
          studentIds: { $in: idVariantsOf(studentIds) },
        } as Record<string, unknown>)
        .project<{ _id: Types.ObjectId }>({ _id: 1 })
        .toArray(),
    ]);
    const [counts, ended] = await Promise.all([
      this.model
        .aggregate<{ _id: Types.ObjectId; absent: number; total: number }>([
          {
            $match: {
              studentId: {
                $in: studentIds.map((id) => new Types.ObjectId(id)),
              },
              sessionId: { $nin: cancelled },
            },
          },
          {
            $group: {
              _id: '$studentId',
              total: { $sum: 1 },
              absent: {
                $sum: {
                  $cond: [{ $eq: ['$status', AttendanceStatus.Absent] }, 1, 0],
                },
              },
            },
          },
        ])
        .exec(),
      this.sessionModel
        .find({
          classId: { $in: classes.map((c) => c._id) },
          endTime: { $lte: now },
          status: SessionStatus.Approved,
        })
        .select('_id classId startTime endTime status')
        .lean<GapSession[]>()
        .exec(),
    ]);
    for (const c of counts) {
      totals.set(c._id.toString(), { absent: c.absent, total: c.total });
    }
    for (const gap of await this.findAutoAbsentGaps(ended, now)) {
      const t = totals.get(gap.studentId);
      if (!t) continue;
      if (gap.status === AttendanceStatus.Absent) t.absent++;
      t.total++;
    }
    return totals;
  }

  // ==================== THỐNG KÊ ====================

  /**
   * classId: người xem phải thuộc lớp (HS trong lớp, PH có con trong lớp, GV của lớp, admin),
   * không thì 404. Chỉ tính các buổi của lớp đó.
   */
  async getStatisticsForActor(
    actor: Actor,
    studentId?: string,
    classId?: string,
  ) {
    const scope = await this.resolveStudentScope(actor, studentId);
    const sessionIds = await this.narrowSessions(actor, scope.sessionIds, {
      classId,
    });
    return this.getStatistics(scope.studentId, sessionIds);
  }

  /**
   * Thu hẹp danh sách buổi theo lớp và khoảng ngày (theo startTime, ngày giờ VN).
   * Trả null nếu không có điều kiện nào (giữ nguyên phạm vi cũ).
   */
  private async narrowSessions(
    actor: Actor,
    base: Types.ObjectId[] | null,
    opts: { classId?: string; from?: string; to?: string },
  ): Promise<Types.ObjectId[] | null> {
    const filter: Record<string, unknown> = {};
    if (opts.classId !== undefined) {
      if (!isObjectIdString(opts.classId)) this.notFound();
      await this.authz.assertClassMember(actor, opts.classId);
      filter.classId = new Types.ObjectId(opts.classId);
    }
    const range = this.parseDateRange(opts.from, opts.to);
    if (range) filter.startTime = range;
    if (Object.keys(filter).length === 0) return base;

    if (base) filter._id = { $in: base };
    const sessions = await this.sessionModel
      .find(filter)
      .select('_id')
      .lean()
      .exec();
    return sessions.map((s) => s._id);
  }

  /** from/to dạng ngày ISO, tính theo ngày giờ VN, tối đa 366 ngày. Sai => 400 có code. */
  private parseDateRange(
    from?: string,
    to?: string,
  ): { $gte?: Date; $lte?: Date } | null {
    if (from === undefined && to === undefined) return null;
    const day = (value: string) => {
      if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) {
        throw new BadRequestException({
          statusCode: 400,
          code: ATTENDANCE_ERROR.INVALID_DATE,
          message: 'Ngày không hợp lệ (dùng dạng YYYY-MM-DD)',
        });
      }
      return vnDayRange(value);
    };
    const start = from !== undefined ? day(from).start : undefined;
    const end = to !== undefined ? day(to).end : undefined;
    if (start && end) {
      if (start.getTime() > end.getTime()) {
        throw new BadRequestException({
          statusCode: 400,
          code: ATTENDANCE_ERROR.INVALID_RANGE,
          message: 'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc',
        });
      }
      const days = (end.getTime() - start.getTime()) / (24 * 3600 * 1000);
      if (days > MAX_RANGE_DAYS) {
        throw new BadRequestException({
          statusCode: 400,
          code: ATTENDANCE_ERROR.RANGE_TOO_LARGE,
          message: `Khoảng ngày tối đa ${MAX_RANGE_DAYS} ngày`,
          maxDays: MAX_RANGE_DAYS,
        });
      }
    }
    return {
      ...(start ? { $gte: start } : {}),
      ...(end ? { $lte: end } : {}),
    };
  }

  async getStreakForActor(actor: Actor, studentId?: string) {
    const scope = await this.resolveStudentScope(actor, studentId);
    return this.getStreak(scope.studentId, scope.sessionIds);
  }

  /**
   * Bản ghi điểm danh của HS được tính vào thống kê / chuỗi ngày.
   * Bỏ bản ghi của buổi sau đó bị huỷ (lớp nghỉ): buổi không diễn ra thì không tính
   * có mặt hay vắng, giống bảng điểm danh lớp chỉ lấy buổi đã duyệt.
   */
  private async studentRecordFilter(
    studentId: string,
    sessionIds?: Types.ObjectId[] | null,
  ): Promise<Record<string, unknown>> {
    const filter: Record<string, unknown> = {
      studentId: new Types.ObjectId(studentId),
    };
    if (sessionIds) filter.sessionId = { $in: sessionIds };
    const recordSessionIds = await this.model
      .distinct('sessionId', filter)
      .exec();
    if (recordSessionIds.length === 0) return filter;
    const cancelled = await this.sessionModel
      .find({ _id: { $in: recordSessionIds }, status: SessionStatus.Cancelled })
      .distinct('_id')
      .exec();
    if (cancelled.length > 0) {
      filter.sessionId = {
        ...(sessionIds ? { $in: sessionIds } : {}),
        $nin: cancelled,
      };
    }
    return filter;
  }

  // Get statistics for a student (sessionIds: giới hạn theo buổi, dùng cho GV)
  async getStatistics(studentId: string, sessionIds?: Types.ObjectId[] | null) {
    const [records, gaps] = await Promise.all([
      this.studentRecordFilter(studentId, sessionIds).then((filter) =>
        this.model.find(filter).exec(),
      ),
      this.studentAutoAbsentGaps(studentId, sessionIds, new Date()),
    ]);

    // Buổi đã hết khoảng chờ mà chưa ai điểm danh tính là vắng (cron sẽ ghi sau), có đơn thì có phép.
    const all = [...records.map((r) => r.status), ...gaps.map((g) => g.status)];
    const count = (s: AttendanceStatus) => all.filter((x) => x === s).length;
    const present = count(AttendanceStatus.Present);
    const absent = count(AttendanceStatus.Absent);
    const late = count(AttendanceStatus.Late);
    const excused = count(AttendanceStatus.Excused);
    const total = all.length;
    // Tỉ lệ đi học = (có mặt + đi muộn) / tổng buổi; buổi có phép vẫn tính ở mẫu số
    // (khớp cách tính chuỗi ngày đi học và tổng quan của admin).
    const rate = total > 0 ? Math.round(((present + late) / total) * 100) : 0;

    return { present, absent, late, excused, total, rate };
  }

  // Get attendance streak for a student
  async getStreak(studentId: string, sessionIds?: Types.ObjectId[] | null) {
    const now = new Date();
    const [stored, gaps] = await Promise.all([
      this.studentRecordFilter(studentId, sessionIds).then((filter) =>
        this.model
          .find(filter)
          .populate('sessionId', 'startTime')
          .sort({ createdAt: -1 })
          .exec(),
      ),
      this.studentAutoAbsentGaps(studentId, sessionIds, now),
    ]);
    // Bản ghi tạm (vắng, createdAt = now) đứng đầu như bản ghi mới nhất.
    const records: Array<{
      status: string;
      sessionId: unknown;
      createdAt?: Date;
    }> = [
      ...gaps.map((g) => ({
        status: g.status as string,
        sessionId: { startTime: g.startTime },
        createdAt: now,
      })),
      ...stored,
    ];

    if (records.length === 0) {
      return {
        currentStreak: 0,
        bestStreak: 0,
        totalPresent: 0,
        totalSessions: 0,
      };
    }

    // Get unique session dates (theo giờ VN) sorted descending
    const sessionDates: string[] = [];
    const statusByDate: Record<string, string> = {};

    for (const r of records) {
      const session = r.sessionId as unknown as { startTime?: Date } | null;
      const dateStr = vnDateKey(session?.startTime ?? r.createdAt!);

      if (!statusByDate[dateStr]) {
        statusByDate[dateStr] = r.status;
        sessionDates.push(dateStr);
      }
    }

    // Sort dates descending (most recent first)
    sessionDates.sort((a, b) => b.localeCompare(a));

    // Calculate current streak (consecutive present days from most recent)
    let currentStreak = 0;
    for (const date of sessionDates) {
      if (statusByDate[date] === 'present' || statusByDate[date] === 'late') {
        currentStreak++;
      } else {
        break;
      }
    }

    // Calculate best streak
    let bestStreak = 0;
    let tempStreak = 0;
    // Sort ascending for best streak calculation
    const sortedAsc = [...sessionDates].sort((a, b) => a.localeCompare(b));
    for (const date of sortedAsc) {
      if (statusByDate[date] === 'present' || statusByDate[date] === 'late') {
        tempStreak++;
        bestStreak = Math.max(bestStreak, tempStreak);
      } else {
        tempStreak = 0;
      }
    }

    const totalPresent = records.filter(
      (r) => r.status === 'present' || r.status === 'late',
    ).length;

    return {
      currentStreak,
      bestStreak,
      totalPresent,
      totalSessions: records.length,
    };
  }

  // ==================== CẢNH BÁO VẮNG & TỈ LỆ THEO LỚP ====================

  /** 404 có code, cho các endpoint tổng hợp (lớp ngoài phạm vi / id sai). */
  private notFoundWithCode(): never {
    throw new NotFoundException({
      statusCode: 404,
      code: 'NOT_FOUND',
      message: NOT_FOUND_MESSAGE,
    });
  }

  /**
   * Lớp trong phạm vi người xem. Admin: mọi lớp, lọc theo chi nhánh nếu có. GV: lớp mình
   * là teacherId; branchId chỉ thu hẹp thêm. Không truyền classId thì chỉ lấy lớp đang
   * hoạt động; classId ngoài phạm vi (hoặc sai định dạng) => 404 có code.
   */
  private async summaryScopeClasses(
    actor: Actor,
    branchId?: string,
    classId?: string,
  ): Promise<ScopeClass[]> {
    const filter: Record<string, unknown> = {
      ...(await this.authz.classScopeFilter(actor)),
    };
    if (this.authz.isAdmin(actor)) {
      if (branchId !== undefined && branchId !== '' && branchId !== 'ALL') {
        if (!isObjectIdString(branchId)) {
          throw new ForbiddenException('Chi nhánh không hợp lệ');
        }
        filter.branchId = { $in: idVariants(branchId) };
      }
    } else if (
      branchId !== undefined &&
      branchId !== '' &&
      branchId !== 'ALL'
    ) {
      // GV: chỉ thu hẹp; chi nhánh sai định dạng => không có lớp nào.
      filter.branchId = isObjectIdString(branchId)
        ? { $in: idVariants(branchId) }
        : { $in: [] };
    }
    if (classId !== undefined && classId !== '') {
      if (!isObjectIdString(classId)) this.notFoundWithCode();
      filter._id = new Types.ObjectId(classId);
    } else {
      filter.status = 'active';
    }
    const classes = await this.classModel
      .find(filter)
      .select('_id name branchId studentIds +enrollments')
      .lean<ScopeClass[]>()
      .exec();
    if (classId !== undefined && classId !== '' && classes.length === 0) {
      this.notFoundWithCode();
    }
    return classes;
  }

  /**
   * Điểm danh từng cặp (lớp, HS hiện tại) ở các buổi đã duyệt, đã kết thúc, bắt đầu trong
   * [from, to]. Buổi đã hết khoảng chờ mà chưa điểm danh tính là vắng (như bản ghi tạm), chỉ từ
   * khi HS vào lớp;
   * bản ghi thật thì luôn tính. Mỗi danh sách sắp theo thời gian buổi tăng dần.
   */
  private async classAttendanceMatrix(
    classes: ScopeClass[],
    from: Date,
    to: Date,
    now: Date,
  ) {
    const sessionsByClass = new Map<string, MatrixSession[]>();
    const entries = new Map<string, Map<string, MatrixEntry[]>>();
    if (classes.length === 0) {
      return {
        sessionsByClass,
        entries,
        archived: new Map() as ArchivedPeriods,
      };
    }

    const end = to.getTime() < now.getTime() ? to : now;
    const sessions = await this.sessionModel
      .find({
        classId: { $in: classes.map((c) => c._id) },
        status: SessionStatus.Approved,
        startTime: { $gte: from, $lte: end },
        endTime: { $lte: now },
      })
      .select('_id classId startTime endTime')
      .sort({ startTime: 1 })
      .lean<MatrixSession[]>()
      .exec();
    for (const s of sessions) {
      const key = String(s.classId);
      const list = sessionsByClass.get(key) ?? [];
      list.push(s);
      sessionsByClass.set(key, list);
    }

    const records = sessions.length
      ? await this.model
          .find({ sessionId: { $in: sessions.map((s) => s._id) } })
          .select('sessionId studentId status')
          .lean()
          .exec()
      : [];
    const statusOf = new Map(
      records.map((r) => [
        `${r.sessionId.toString()}_${r.studentId.toString()}`,
        r.status as AttendanceStatus,
      ]),
    );
    const [leaves, marks, archived] = await Promise.all([
      this.leaves.forSessions(sessions, { statuses: [LeaveStatus.Approved] }),
      this.enrollmentMarks(classes),
      this.archivedPeriods(
        classes
          .flatMap((c) => (c.studentIds ?? []).map((id) => String(id)))
          .filter(isObjectIdString),
      ),
    ]);

    for (const cls of classes) {
      const classKey = cls._id.toString();
      const perStudent = new Map<string, MatrixEntry[]>();
      entries.set(classKey, perStudent);
      const classSessions = sessionsByClass.get(classKey) ?? [];
      const studentIds = [
        ...new Set((cls.studentIds ?? []).map((id) => String(id))),
      ].filter(isObjectIdString);
      for (const studentId of studentIds) {
        const mark = marks.get(classKey)?.get(studentId);
        const list: MatrixEntry[] = [];
        for (const s of classSessions) {
          const recorded = statusOf.get(`${s._id.toString()}_${studentId}`);
          const startedAt = new Date(s.startTime);
          if (recorded) {
            list.push({ status: recorded, startTime: startedAt });
          } else if (
            mark &&
            autoAbsentAt(s) <= now &&
            startedAt.getTime() >= mark.at.getTime() &&
            !wasArchived(archived, studentId, startedAt.getTime())
          ) {
            list.push({
              status: leaves.has(leaveKey(s._id, studentId))
                ? AttendanceStatus.Excused
                : AttendanceStatus.Absent,
              startTime: startedAt,
            });
          }
        }
        perStudent.set(studentId, list);
      }
    }
    return { sessionsByClass, entries, archived };
  }

  private static countStatuses(list: MatrixEntry[]) {
    const count = (s: AttendanceStatus) =>
      list.filter((e) => e.status === s).length;
    return {
      present: count(AttendanceStatus.Present),
      late: count(AttendanceStatus.Late),
      absent: count(AttendanceStatus.Absent),
      excused: count(AttendanceStatus.Excused),
      total: list.length,
    };
  }

  /** (có mặt + muộn) / tổng lượt, làm tròn; không có lượt nào thì null. */
  private static summaryRate(c: {
    present: number;
    late: number;
    total: number;
  }) {
    return c.total > 0
      ? Math.round(((c.present + c.late) / c.total) * 100)
      : null;
  }

  /**
   * SĐT tài khoản phụ huynh đã liên kết của từng HS (bỏ phụ huynh đã lưu trữ hoặc chưa có số).
   * Có nhiều phụ huynh thì lấy người có tài khoản tạo sớm nhất.
   */
  private async linkedParentPhones(
    studentIds: string[],
  ): Promise<Map<string, string>> {
    const phones = new Map<string, string>();
    const links = (
      await findStudentParentRecipients(this.userModel, [
        ...new Set(studentIds),
      ])
    ).filter((link) => link.userId !== link.studentId);
    if (links.length === 0) return phones;
    const parents = await this.usersById(
      links.map((link) => link.userId),
      'phone',
    );
    links.sort((a, b) => a.userId.localeCompare(b.userId));
    for (const { studentId, userId } of links) {
      const phone = parents.get(userId)?.phone?.trim();
      if (phone && !phones.has(studentId)) phones.set(studentId, phone);
    }
    return phones;
  }

  /**
   * GET /attendance/alerts: HS vắng >= 3 buổi liên tiếp (buổi có phép bỏ qua, không cắt
   * chuỗi) hoặc vắng >= 20% (ít nhất 2 buổi) trong 30 ngày, theo từng cặp (lớp, HS).
   * total / byClass đếm trên toàn bộ kết quả trước khi cắt theo limit.
   */
  async getAlertsForActor(
    actor: Actor,
    query: { branchId?: string; classId?: string; limit?: string },
    now: Date = new Date(),
  ) {
    const classes = await this.summaryScopeClasses(
      actor,
      query.branchId,
      query.classId,
    );
    const from = new Date(now.getTime() - ALERT_WINDOW_DAYS * DAY_MS);
    const { entries, archived } = await this.classAttendanceMatrix(
      classes,
      from,
      now,
      now,
    );

    type Alert = {
      studentId: string;
      classId: string;
      className: string;
      branchId: string | null;
      reasons: Array<'consecutive' | 'rate'>;
      consecutiveAbsences: number;
      lastAbsentAt: string | null;
      absent: number;
      total: number;
      absentRate: number;
      attendanceRate: number;
    };
    const alerts: Alert[] = [];
    for (const cls of classes) {
      const classKey = cls._id.toString();
      for (const [studentId, list] of entries.get(classKey) ?? []) {
        // HS đã lưu trữ thì không còn ai để gọi.
        if (
          list.length === 0 ||
          wasArchived(archived, studentId, now.getTime())
        )
          continue;
        const c = AttendanceService.countStatuses(list);
        let consecutive = 0;
        for (let i = list.length - 1; i >= 0; i--) {
          const st = list[i].status;
          if (st === AttendanceStatus.Absent) consecutive++;
          else if (st === AttendanceStatus.Excused) continue;
          else break;
        }
        const absentRate = Math.round((c.absent / c.total) * 1000) / 10;
        const reasons: Alert['reasons'] = [];
        if (consecutive >= CONSECUTIVE_ABSENT_ALERT)
          reasons.push('consecutive');
        if (
          c.absent >= MIN_ABSENCES_FOR_RATE_ALERT &&
          absentRate >= ABSENT_RATE_ALERT_PERCENT
        ) {
          reasons.push('rate');
        }
        if (reasons.length === 0) continue;
        const lastAbsent = [...list]
          .reverse()
          .find((e) => e.status === AttendanceStatus.Absent);
        alerts.push({
          studentId,
          classId: classKey,
          className: cls.name,
          branchId: cls.branchId ? String(cls.branchId) : null,
          reasons,
          consecutiveAbsences: consecutive,
          lastAbsentAt: lastAbsent ? lastAbsent.startTime.toISOString() : null,
          absent: c.absent,
          total: c.total,
          absentRate,
          attendanceRate: Math.round(((c.present + c.late) / c.total) * 100),
        });
      }
    }

    const isAdmin = this.authz.isAdmin(actor);
    const users = await this.usersById(
      alerts.map((a) => a.studentId),
      isAdmin ? 'name studentCode parentPhone' : 'name studentCode',
    );
    const phoneOf = (id: string) =>
      (
        users.get(id) as { parentPhone?: string } | undefined
      )?.parentPhone?.trim();
    const linkedPhones = isAdmin
      ? await this.linkedParentPhones(
          alerts.map((a) => a.studentId).filter((id) => !phoneOf(id)),
        )
      : new Map<string, string>();
    const withStudent = alerts.map((a) => {
      const u = users.get(a.studentId) as
        | { name?: string; studentCode?: string }
        | undefined;
      return {
        studentId: a.studentId,
        studentName: u?.name ?? '',
        studentCode: u?.studentCode ?? null,
        // Chỉ admin có trường này; GV không nhận trường (không phải null).
        ...(isAdmin
          ? {
              parentPhone:
                phoneOf(a.studentId) || linkedPhones.get(a.studentId) || null,
            }
          : {}),
        classId: a.classId,
        className: a.className,
        branchId: a.branchId,
        reasons: a.reasons,
        consecutiveAbsences: a.consecutiveAbsences,
        lastAbsentAt: a.lastAbsentAt,
        absent: a.absent,
        total: a.total,
        absentRate: a.absentRate,
        attendanceRate: a.attendanceRate,
      };
    });

    withStudent.sort((a, b) => {
      const ca = a.reasons.includes('consecutive') ? 1 : 0;
      const cb = b.reasons.includes('consecutive') ? 1 : 0;
      if (ca !== cb) return cb - ca;
      if (a.absentRate !== b.absentRate) return b.absentRate - a.absentRate;
      const la = a.lastAbsentAt ? Date.parse(a.lastAbsentAt) : 0;
      const lb = b.lastAbsentAt ? Date.parse(b.lastAbsentAt) : 0;
      if (la !== lb) return lb - la;
      return a.studentName.localeCompare(b.studentName, 'vi');
    });

    const byClassMap = new Map<
      string,
      { classId: string; className: string; count: number }
    >();
    for (const a of withStudent) {
      const entry = byClassMap.get(a.classId) ?? {
        classId: a.classId,
        className: a.className,
        count: 0,
      };
      entry.count++;
      byClassMap.set(a.classId, entry);
    }
    const byClass = [...byClassMap.values()].sort(
      (a, b) =>
        b.count - a.count || a.className.localeCompare(b.className, 'vi'),
    );

    return {
      windowDays: ALERT_WINDOW_DAYS,
      from: from.toISOString(),
      to: now.toISOString(),
      thresholds: {
        consecutiveAbsences: CONSECUTIVE_ABSENT_ALERT,
        absentRatePercent: ABSENT_RATE_ALERT_PERCENT,
        minAbsences: MIN_ABSENCES_FOR_RATE_ALERT,
      },
      total: withStudent.length,
      byClass,
      items: withStudent.slice(0, AttendanceService.clampLimit(query.limit)),
    };
  }

  /** limit ngoài khoảng (hoặc không phải số) thì kẹp / dùng mặc định, không báo lỗi. */
  private static clampLimit(raw?: string): number {
    const n = raw === undefined || raw === '' ? NaN : Math.floor(Number(raw));
    if (!Number.isFinite(n)) return ALERTS_DEFAULT_LIMIT;
    return Math.min(ALERTS_MAX_LIMIT, Math.max(1, n));
  }

  /**
   * GET /attendance/class-summary: tỉ lệ chuyên cần theo lớp = (có mặt + muộn) / tổng lượt
   * (buổi × HS hiện tại, buổi chưa điểm danh tính vắng từ khi HS vào lớp). Mặc định 30 ngày
   * gần nhất; from/to theo ngày giờ VN. Không có lượt nào thì rate = null.
   *
   * perStudent=1 (bắt buộc kèm classId): thêm items[i].studentStats = số theo từng HS hiện tại
   * của lớp, cùng cửa sổ ngày và cùng cách tính. HS chưa có lượt nào: total 0, rate null.
   */
  async getClassSummaryForActor(
    actor: Actor,
    query: {
      branchId?: string;
      classId?: string;
      from?: string;
      to?: string;
      perStudent?: string;
    },
    now: Date = new Date(),
  ) {
    const perStudent = query.perStudent === '1' || query.perStudent === 'true';
    if (perStudent && (query.classId === undefined || query.classId === '')) {
      throw new BadRequestException({
        statusCode: 400,
        code: ATTENDANCE_ERROR.PER_STUDENT_NEEDS_CLASS,
        message: 'perStudent chỉ dùng được khi có classId',
      });
    }
    const range = this.parseDateRange(query.from, query.to);
    const to = range?.$lte ?? now;
    const from =
      range?.$gte ?? new Date(to.getTime() - ALERT_WINDOW_DAYS * DAY_MS);
    const classes = await this.summaryScopeClasses(
      actor,
      query.branchId,
      query.classId,
    );
    const { sessionsByClass, entries } = await this.classAttendanceMatrix(
      classes,
      from,
      to,
      now,
    );

    const items = classes.map((cls) => {
      const classKey = cls._id.toString();
      const perStudentMap: Map<string, MatrixEntry[]> =
        entries.get(classKey) ?? new Map();
      const all = [...perStudentMap.values()].flat();
      const c = AttendanceService.countStatuses(all);
      return {
        classId: classKey,
        className: cls.name,
        branchId: cls.branchId ? String(cls.branchId) : null,
        sessions: (sessionsByClass.get(classKey) ?? []).length,
        students: perStudentMap.size,
        ...c,
        rate: AttendanceService.summaryRate(c),
        ...(perStudent
          ? {
              studentStats: [...perStudentMap].map(([studentId, list]) => {
                const s = AttendanceService.countStatuses(list);
                return {
                  studentId,
                  ...s,
                  rate: AttendanceService.summaryRate(s),
                };
              }),
            }
          : {}),
      };
    });
    items.sort((a, b) => a.className.localeCompare(b.className, 'vi'));

    return { from: from.toISOString(), to: to.toISOString(), items };
  }
}
