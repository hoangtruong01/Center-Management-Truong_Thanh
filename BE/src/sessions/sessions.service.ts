import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { NotificationsService } from '../notifications/notifications.service';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model, Types } from 'mongoose';
import {
  MoveRequest,
  Session,
  SessionDocument,
} from './schemas/session.schema';
import {
  CreateSessionDto,
  SessionStatus,
  SessionType,
} from './dto/create-session.dto';
import { UpdateSessionDto } from './dto/update-session.dto';
import {
  CancelAndMakeupSessionDto,
  MakeupConflictPolicy,
} from './dto/cancel-and-makeup-session.dto';
import {
  ScheduleQueryDto,
  GenerateSessionsDto,
  CheckConflictDto,
  BulkCreateSessionsDto,
  MyRequestsQueryDto,
} from './dto/schedule-query.dto';
import { User, UserDocument } from '../users/schemas/user.schema';
import { ClassEntity, ClassDocument } from '../classes/schemas/class.schema';
import {
  Attendance,
  AttendanceDocument,
  AttendanceSource,
} from '../attendance/schemas/attendance.schema';
import {
  FixedScheduleClass,
  SlottedSession,
  TimeRange,
  closestSlot,
  fixedSlotsOf,
  heldSlotsOf,
  holdsSlot,
  ownSlotOf,
  rangesOverlap,
  slotsBetween,
} from './fixed-schedule';
import {
  addMovedSlots,
  assertNotMoved,
  assertOldSlotNotRestored,
  isRegular,
  movedReason,
  slotsTakenBy,
  syncMovedSlots,
} from './moved-slots';
import {
  PlannedSession,
  TeacherConflict,
  busyFixedSlots,
  findTeacherConflicts,
  taughtClasses,
  teacherBusyFilter,
  teacherConflictError,
} from './teacher-conflicts';
import { SkipOccurrenceDto } from './dto/skip-occurrence.dto';
import { ListSessionsDto } from './dto/list-sessions.dto';
import { Page, emptyPage, paginate } from '../common/pagination/page-query';
import { searchIn, searchPattern } from '../common/pagination/search';
import { vnDateRangeFilter } from '../common/vn-date-range';
import { isDuplicateKeyError } from '../utils/mongo-errors';
import { assertTeacherAccount } from '../users/teacher-account';
import {
  ArchiveListQuery,
  NOT_ARCHIVED,
  archiveFilter,
  assertNotArchived,
} from '../common/archive/archive';
import { UserRole } from '../common/enums/role.enum';
import {
  AccessPolicyService,
  Actor,
  NOT_FOUND_MESSAGE,
  idVariants,
  isObjectIdString,
  sameId,
  toIdString,
} from '../common/authz';
import { findClassRecipients } from '../notifications/student-parent-recipients';
import {
  NotifyPreview,
  SESSION_MOVED_TITLE,
  countTargets,
  scheduleNoticeTargets,
  sessionMovedBody,
} from '../notifications/schedule-change';
import {
  ClassForEnrollment,
  loadEnrollmentMarks,
} from '../classes/enrollment-dates';
import {
  addDaysToDateKey,
  formatVnDate,
  normalizeTimeKey,
  vnDateKey,
  vnDateTime,
  vnDayOfWeek,
  vnTimeKey,
} from '../utils/vn-time';

/** Số ngày khi admin xem buổi cả trung tâm theo trang mà không gửi đủ khoảng ngày. */
const DEFAULT_RANGE_DAYS = 30;

type SessionListQuery = {
  classId?: string;
  studentId?: string;
} & ArchiveListQuery;

const DUPLICATE_SLOT_MESSAGE =
  'Lớp đã có buổi học thường vào đúng ngày giờ này. Hãy sửa buổi có sẵn hoặc chọn giờ khác.';

/**
 * Mã lỗi để web/mobile hiển thị đúng thông báo (BE-02, chính sách (a)):
 * buổi do giáo viên tạo luôn chờ admin duyệt.
 */
export const SESSION_ERROR = {
  /** GV tạo hoặc dời buổi vào thời điểm đã qua. 400 */
  IN_PAST: 'SESSION_IN_PAST',
  /** Giờ kết thúc không sau giờ bắt đầu. 400 */
  INVALID_RANGE: 'SESSION_INVALID_RANGE',
  /** GV tạo buổi mà không chọn lớp. 400 */
  CLASS_REQUIRED: 'SESSION_CLASS_REQUIRED',
  /** GV đổi trạng thái, lớp, giáo viên hoặc cờ xung đột của buổi. 403 */
  FIELD_ADMIN_ONLY: 'SESSION_FIELD_ADMIN_ONLY',
  /** Gửi cancelReason mà không đổi status sang "cancelled". 400 */
  REASON_WITHOUT_CANCEL: 'SESSION_REASON_WITHOUT_CANCEL',
  /** originalSessionId không cùng lớp, hoặc buổi gốc chưa huỷ và chưa qua. 400 */
  INVALID_ORIGINAL: 'SESSION_INVALID_ORIGINAL',
  /** skip-occurrence: ngày/giờ không khớp lịch cố định của lớp. 400 */
  NOT_IN_SCHEDULE: 'SESSION_NOT_IN_SCHEDULE',
  /** skip-occurrence: buổi đã bắt đầu hoặc đã có điểm danh. 409 */
  ALREADY_HELD: 'SESSION_ALREADY_HELD',
  /** cancel-and-makeup: buổi đã nghỉ (kể cả bấm hai lần). 409 */
  ALREADY_CANCELLED: 'SESSION_ALREADY_CANCELLED',
  /** Buổi bị nhiều người sửa cùng lúc, thử lại vẫn không ghi được. 409 */
  BUSY: 'SESSION_BUSY',
  /** generate: khoảng ngày quá dài. 400 */
  RANGE_TOO_LARGE: 'SESSION_RANGE_TOO_LARGE',
} as const;

const ALREADY_HELD_MESSAGE = 'Buổi đã diễn ra, không cho nghỉ được';

/** Buổi vừa bị người khác đổi giữa lúc đọc và ghi thì đọc lại rồi làm lại, tối đa số lần này. */
const WRITE_MAX_ATTEMPTS = 10;
const sessionBusy = () =>
  new ConflictException({
    statusCode: 409,
    code: SESSION_ERROR.BUSY,
    message: 'Buổi học vừa được người khác thay đổi, vui lòng thử lại',
  });

/** Lý do nghỉ (HS, PH thấy) khi yêu cầu dời không được duyệt mà không về được giờ cũ. */
const MOVE_REJECTED_REASON = {
  past: 'Yêu cầu dời giờ không được duyệt',
  busy: 'Yêu cầu dời giờ không được duyệt, giáo viên bận giờ cũ',
  taken: 'Yêu cầu dời giờ không được duyệt, giờ cũ đã có buổi khác',
} as const;
const MOVE_WITHDRAWN_REASON = 'Giáo viên đã rút yêu cầu dời giờ';

/** Kết quả khi yêu cầu dời không được duyệt: buổi về giờ cũ, hoặc nghỉ ở giờ cũ và vì sao. */
type UndoneMove =
  | { status: SessionStatus.Approved }
  | {
      status: SessionStatus.Cancelled;
      why: keyof typeof MOVE_REJECTED_REASON;
    };

/** Chỉ cho admin và GV của buổi: giờ đã duyệt trước khi GV xin dời, và người xin. */
const MOVE_REQUEST_POPULATE = {
  path: 'moveRequest.requestedBy',
  select: 'name',
};

/**
 * Buổi GV đang xin dời mà bị cho nghỉ: ghi nghỉ ở giờ đã duyệt, là giờ HS và PH đang thấy.
 * Trả {} khi buổi không có yêu cầu dời.
 */
const backToApprovedTime = (request?: MoveRequest) =>
  request
    ? {
        startTime: request.startTime,
        endTime: request.endTime,
        fixedStart: request.fixedStart ?? null,
        ...(request.type ? { type: request.type } : {}),
        $unset: { moveRequest: 1 },
      }
    : {};

/** Màn lịch học trên app (HS/PH xem buổi bù). */
const SCHEDULE_LINK = '/(tabs)/schedule';
/** Màn "Yêu cầu học bù" của GV trên app. */
const MAKEUP_REQUESTS_LINK = '/makeup';
const MY_REQUESTS_LIMIT = 100;
/** generate: số ngày tối đa mỗi lần. */
const GENERATE_MAX_DAYS = 180;
const DAY_MS = 24 * 3600 * 1000;
/** check-conflict: số buổi trùng tối đa trả về cho mỗi HS (chỉ admin nhận chi tiết). */
const STUDENT_CONFLICT_SESSIONS_MAX = 5;

/** studentConflicts trong POST /sessions/check-conflict (chỉ có khi gửi classId). */
type StudentConflictsResult = {
  /** Số HS bị trùng (không phải số buổi). */
  total: number;
  items: Array<{
    studentId: string;
    studentName: string;
    /** Chỉ admin có key này. */
    sessions?: Array<{
      sessionId: string;
      classId: string;
      className: string;
      teacherName: string | null;
      startTime: Date;
      endTime: Date;
      status: SessionStatus.Approved | SessionStatus.Pending;
    }>;
  }>;
};

/** Buổi bị bỏ qua khi tạo hàng loạt với skipConflicts. */
export interface SkippedSession extends TimeRange {
  code: 'TEACHER_CONFLICT' | 'SESSION_SLOT_TAKEN';
  conflicts: TeacherConflict[];
}

export const sessionNotificationKey = {
  /** Mỗi người nhận 1 lần cho mỗi giờ bắt đầu: dời giờ rồi duyệt lại thì báo lại. */
  makeupApproved: (sessionId: string, startTime: Date, recipientKey: string) =>
    `session:makeup:${sessionId}:${startTime.toISOString()}:${recipientKey}`,
  /** Mỗi người nhận (theo HS hoặc GV) 1 lần cho mỗi buổi bị huỷ. */
  cancelled: (sessionId: string, recipientKey: string) =>
    `session:cancelled:${sessionId}:${recipientKey}`,
  /** Có lúc ghi nên dời đi, dời về rồi lại dời đi thì lần nào cũng báo. */
  moved: (sessionId: string, savedAt: Date, recipientKey: string) =>
    `session:moved:${sessionId}:${savedAt.toISOString()}:${recipientKey}`,
};

/** Trường của buổi học chỉ admin được đổi. */
const ADMIN_ONLY_SESSION_FIELDS = [
  'status',
  'classId',
  'teacherId',
  'conflictResolutionRequired',
  'conflictResolutionStatus',
  'cancelReason',
] as const;

/**
 * Trạng thái ban đầu của buổi mới theo người tạo: admin tự tạo thì đã duyệt luôn
 * (ghi approvedBy/approvedAt, không gửi thông báo duyệt); GV tạo thì chờ admin duyệt.
 */
function initialApproval(
  creatorId: string,
  creatorIsAdmin: boolean,
): {
  status: SessionStatus;
  approvedBy?: Types.ObjectId;
  approvedAt?: Date;
} {
  if (!creatorIsAdmin) return { status: SessionStatus.Pending };
  return {
    status: SessionStatus.Approved,
    approvedBy: new Types.ObjectId(creatorId),
    approvedAt: new Date(),
  };
}

/** Populate cho HS/PH: chỉ tên, không email, không danh sách học sinh. */
const LIMITED_CLASS_POPULATE = {
  path: 'classId',
  select: 'name subject teacherId',
  populate: { path: 'teacherId', select: 'name' },
};

/** Đổi lỗi trùng khoá (lớp + ngày + giờ) thành 409 dễ hiểu. */
async function withSlotConflict<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new ConflictException(DUPLICATE_SLOT_MESSAGE);
    }
    throw error;
  }
}

type StudentConflictDetail = {
  studentId: string;
  studentName: string;
  conflictingClassId: string;
  conflictingClassName: string;
  conflictingSessionId: string;
  conflictingStartTime: Date;
  conflictingEndTime: Date;
};

type MakeupConflictReport = {
  classId: string;
  totalStudents: number;
  conflictStudents: StudentConflictDetail[];
  conflictingStudentCount: number;
  conflictingStudentIds: string[];
  conflictRate: number;
  teacherConflicts: TeacherConflict[];
  roomConflicts: Array<{
    sessionId: string;
    room: string;
    startTime: Date;
    endTime: Date;
  }>;
  policyDecision: {
    policy: MakeupConflictPolicy;
    canCreate: boolean;
    requiresManualResolution: boolean;
    thresholdUsed?: number;
    reason?: string;
  };
};

@Injectable()
export class SessionsService {
  private readonly logger = new Logger(SessionsService.name);

  constructor(
    @InjectModel(Session.name) private model: Model<SessionDocument>,
    @InjectModel(ClassEntity.name) private classModel: Model<ClassDocument>,
    @InjectModel(User.name) private userModel: Model<UserDocument>,
    @InjectModel(Attendance.name)
    private attendanceModel: Model<AttendanceDocument>,
    private readonly authz: AccessPolicyService,
    private readonly notifications: NotificationsService,
  ) {}

  // ---------- Kiểm quyền (SEC-04 / BE-02) ----------

  private notFound(): never {
    throw new NotFoundException(NOT_FOUND_MESSAGE);
  }

  private isStaff(actor: Actor): boolean {
    return actor.role === UserRole.Admin || actor.role === UserRole.Teacher;
  }

  private assertRange(start: Date, end: Date): void {
    if (
      Number.isNaN(start.getTime()) ||
      Number.isNaN(end.getTime()) ||
      end.getTime() <= start.getTime()
    ) {
      throw new BadRequestException({
        statusCode: 400,
        code: SESSION_ERROR.INVALID_RANGE,
        message: 'Giờ kết thúc phải sau giờ bắt đầu',
      });
    }
  }

  /** Giáo viên không tạo hoặc dời buổi vào thời điểm đã qua (G2-V1). */
  private assertNotPastForTeacher(actor: Actor, start: Date): void {
    if (actor.role === UserRole.Teacher && start.getTime() <= Date.now()) {
      throw new BadRequestException({
        statusCode: 400,
        code: SESSION_ERROR.IN_PAST,
        message: 'Giáo viên không tạo hoặc dời buổi học vào thời điểm đã qua',
      });
    }
  }

  /**
   * Buổi gốc của buổi bù: phải tồn tại, cùng lớp với buổi bù, và đã huỷ hoặc đã bắt đầu.
   * Sai thì 400 SESSION_INVALID_ORIGINAL (không phân biệt "không có" với "khác lớp").
   */
  private async assertValidOriginal(
    originalSessionId: string,
    classId: unknown,
    selfId?: string,
  ): Promise<Types.ObjectId> {
    const invalid = () =>
      new BadRequestException({
        statusCode: 400,
        code: SESSION_ERROR.INVALID_ORIGINAL,
        message: 'Buổi gốc phải cùng lớp và đã huỷ hoặc đã qua',
      });
    if (
      !isObjectIdString(originalSessionId) ||
      sameId(originalSessionId, selfId)
    ) {
      throw invalid();
    }
    const original = await this.model
      .findById(originalSessionId, { classId: 1, status: 1, startTime: 1 })
      .lean<{ classId?: unknown; status?: SessionStatus; startTime?: Date }>()
      .exec();
    if (!original || !classId || !sameId(original.classId, classId)) {
      throw invalid();
    }
    const started =
      !!original.startTime &&
      new Date(original.startTime).getTime() <= Date.now();
    if (original.status !== SessionStatus.Cancelled && !started)
      throw invalid();
    return new Types.ObjectId(originalSessionId);
  }

  private toObjectIds(ids: Iterable<string>): Types.ObjectId[] {
    return [...ids].map((id) => new Types.ObjectId(id));
  }

  /** Lớp mà HS đang học, hoặc lớp của các con (PH). Vai trò khác: rỗng. */
  private async viewerClassIds(actor: Actor): Promise<Set<string>> {
    if (actor.role === UserRole.Student) {
      return new Set(await this.authz.getEnrolledClassIds(actor.id));
    }
    if (actor.role === UserRole.Parent) {
      const result = new Set<string>();
      for (const childId of await this.authz.getChildIds(actor)) {
        for (const id of await this.authz.getEnrolledClassIds(childId)) {
          result.add(id);
        }
      }
      return result;
    }
    return new Set();
  }

  /** Lớp của một học sinh mà người gọi được xem; GV chỉ giữ lớp mình dạy. */
  private async studentClassIdsFor(
    actor: Actor,
    studentId: string,
  ): Promise<string[]> {
    if (!isObjectIdString(studentId)) this.notFound();
    await this.authz.assertCanViewStudent(actor, studentId);
    let ids = [...(await this.authz.getEnrolledClassIds(studentId))];
    if (actor.role === UserRole.Teacher) {
      const taught = await this.authz.getTaughtClassIds(actor);
      ids = ids.filter((id) => taught.has(id));
    }
    return ids;
  }

  /** Admin | GV của lớp hoặc GV dạy thay | HS/PH thuộc lớp của buổi. */
  private async canViewSession(
    actor: Actor,
    s: { classId?: unknown; teacherId?: unknown },
  ): Promise<boolean> {
    if (this.authz.isAdmin(actor)) return true;
    if (actor.role === UserRole.Teacher) {
      return this.authz.canTeachSession(actor, {
        teacherId: s.teacherId,
        classId: s.classId,
      });
    }
    const classId = toIdString(s.classId);
    return !!classId && this.authz.isClassMember(actor, classId);
  }

  private appendCancelReason(note: string | undefined, reason: string): string {
    const cancelNote = `Cancelled reason: ${reason}`;
    if (!note) return cancelNote;
    return `${note}\n${cancelNote}`;
  }

  private buildOverlapFilter(
    startTime: Date,
    endTime: Date,
    excludeSessionId: string,
  ) {
    return {
      _id: { $ne: new Types.ObjectId(excludeSessionId) },
      status: { $ne: 'cancelled' },
      startTime: { $lt: endTime },
      endTime: { $gt: startTime },
    };
  }

  private evaluatePolicy(
    report: Omit<MakeupConflictReport, 'policyDecision'>,
    policy: MakeupConflictPolicy,
    maxConflictRate: number,
  ): MakeupConflictReport['policyDecision'] {
    if (report.teacherConflicts.length > 0) {
      return {
        policy,
        canCreate: false,
        requiresManualResolution: false,
        reason: 'Giáo viên đã có lịch khác vào giờ này',
      };
    }

    if (report.roomConflicts.length > 0) {
      return {
        policy,
        canCreate: false,
        requiresManualResolution: false,
        reason: 'Phòng học đã có buổi khác vào giờ này',
      };
    }

    if (policy === MakeupConflictPolicy.BlockAll) {
      return {
        policy,
        canCreate: report.conflictingStudentCount === 0,
        requiresManualResolution: false,
        reason:
          report.conflictingStudentCount > 0
            ? `Có ${report.conflictingStudentCount} học sinh trùng lịch vào giờ này`
            : undefined,
      };
    }

    if (policy === MakeupConflictPolicy.AllowWithThreshold) {
      return {
        policy,
        canCreate: report.conflictRate <= maxConflictRate,
        requiresManualResolution: false,
        thresholdUsed: maxConflictRate,
        reason:
          report.conflictRate > maxConflictRate
            ? `Có ${Math.round(report.conflictRate * 100)}% học sinh trùng lịch, vượt ngưỡng ${Math.round(maxConflictRate * 100)}%`
            : undefined,
      };
    }

    return {
      policy,
      canCreate: true,
      requiresManualResolution: report.conflictingStudentCount > 0,
      reason:
        report.conflictingStudentCount > 0
          ? `Có ${report.conflictingStudentCount} học sinh trùng lịch, cần xử lý thủ công`
          : undefined,
    };
  }

  private async analyzeMakeupConflicts(
    originalSession: SessionDocument,
    classDoc: ClassDocument,
    makeupStartTime: Date,
    makeupEndTime: Date,
    policy: MakeupConflictPolicy,
    maxConflictRate: number,
  ): Promise<MakeupConflictReport> {
    const overlapFilter = this.buildOverlapFilter(
      makeupStartTime,
      makeupEndTime,
      originalSession._id.toString(),
    );
    const classId = classDoc._id.toString();

    const teacherId = originalSession.teacherId || classDoc.teacherId;
    const [teacherConflicts] = await this.conflictsOfTeacher(
      toIdString(teacherId),
      [
        {
          startTime: makeupStartTime,
          endTime: makeupEndTime,
          classId: classDoc._id,
          type: SessionType.Makeup,
        },
      ],
      { exceptSession: originalSession._id },
    );

    let roomConflicts: MakeupConflictReport['roomConflicts'] = [];
    if (originalSession.room) {
      const roomConflictDocs = await this.model
        .find({
          ...overlapFilter,
          room: originalSession.room,
        })
        .select('_id room startTime endTime')
        .lean()
        .exec();

      roomConflicts = roomConflictDocs.map((doc: any) => ({
        sessionId: doc._id.toString(),
        room: doc.room,
        startTime: doc.startTime,
        endTime: doc.endTime,
      }));
    }

    const classStudentIds = (classDoc.studentIds || []).map((id) =>
      id.toString(),
    );
    const totalStudents = classStudentIds.length;
    const classStudentIdSet = new Set(classStudentIds);

    const conflictStudents: StudentConflictDetail[] = [];
    if (totalStudents > 0) {
      const otherClasses = await this.classModel
        .find({
          _id: { $ne: classDoc._id },
          studentIds: { $in: classDoc.studentIds },
        })
        .select('_id name studentIds')
        .lean()
        .exec();

      if (otherClasses.length > 0) {
        const otherClassIds = otherClasses.map((item: any) => item._id);
        const otherClassMap = new Map(
          otherClasses.map((item: any) => [item._id.toString(), item]),
        );

        const conflictSessionDocs = await this.model
          .find({
            ...overlapFilter,
            classId: { $in: otherClassIds },
          })
          .select('_id classId startTime endTime')
          .lean()
          .exec();

        if (conflictSessionDocs.length > 0) {
          const studentDocs = await this.userModel
            .find({ _id: { $in: classDoc.studentIds } })
            .select('_id name')
            .lean()
            .exec();
          const studentNameMap = new Map(
            studentDocs.map((student: any) => [
              student._id.toString(),
              student.name,
            ]),
          );

          for (const conflictSession of conflictSessionDocs as any[]) {
            const relatedClass = otherClassMap.get(
              conflictSession.classId.toString(),
            );
            if (!relatedClass?.studentIds?.length) continue;

            for (const sid of relatedClass.studentIds as Types.ObjectId[]) {
              const sidStr = sid.toString();
              if (!classStudentIdSet.has(sidStr)) continue;

              conflictStudents.push({
                studentId: sidStr,
                studentName: studentNameMap.get(sidStr) || 'Không rõ tên',
                conflictingClassId: relatedClass._id.toString(),
                conflictingClassName: relatedClass.name,
                conflictingSessionId: conflictSession._id.toString(),
                conflictingStartTime: conflictSession.startTime,
                conflictingEndTime: conflictSession.endTime,
              });
            }
          }
        }
      }
    }

    const uniqueConflictStudents = Array.from(
      new Map(
        conflictStudents.map((item) => [
          `${item.studentId}-${item.conflictingSessionId}`,
          item,
        ]),
      ).values(),
    );
    const conflictingStudentIds = [
      ...new Set(uniqueConflictStudents.map((item) => item.studentId)),
    ];
    const conflictingStudentCount = conflictingStudentIds.length;
    const conflictRate =
      totalStudents > 0 ? conflictingStudentCount / totalStudents : 0;

    const baseReport = {
      classId,
      totalStudents,
      conflictStudents: uniqueConflictStudents,
      conflictingStudentCount,
      conflictingStudentIds,
      conflictRate,
      teacherConflicts,
      roomConflicts,
    };

    return {
      ...baseReport,
      policyDecision: this.evaluatePolicy(baseReport, policy, maxConflictRate),
    };
  }

  async cancelAndCreateMakeupSession(
    user: UserDocument,
    sessionId: string,
    dto: CancelAndMakeupSessionDto,
  ) {
    const originalSession = await this.model
      .findById(sessionId)
      .select('+moveRequest')
      .exec();
    if (!originalSession) {
      throw new NotFoundException('Không tìm thấy buổi học');
    }

    assertNotArchived('session', originalSession);

    if (!originalSession.classId) {
      throw new BadRequestException(
        'Chỉ tạo được buổi bù cho buổi học của lớp',
      );
    }

    const alreadyCancelled = () =>
      new ConflictException({
        statusCode: 409,
        code: SESSION_ERROR.ALREADY_CANCELLED,
        message:
          'Buổi này đã nghỉ, không tạo thêm buổi bù. Vui lòng tải lại lịch để xem.',
      });
    if (originalSession.status === SessionStatus.Cancelled) {
      throw alreadyCancelled();
    }

    const classDoc = await this.classModel
      .findById(originalSession.classId)
      .exec();
    if (!classDoc) {
      throw new NotFoundException('Không tìm thấy lớp học');
    }

    const makeupStartTime = new Date(dto.makeupStartTime);
    const makeupEndTime = new Date(dto.makeupEndTime);
    if (makeupEndTime <= makeupStartTime) {
      throw new BadRequestException(
        'Giờ kết thúc buổi bù phải sau giờ bắt đầu',
      );
    }

    const policy = dto.policy || MakeupConflictPolicy.BlockAll;
    const maxConflictRate = dto.maxConflictRate ?? 0.15;
    const report = await this.analyzeMakeupConflicts(
      originalSession,
      classDoc,
      makeupStartTime,
      makeupEndTime,
      policy,
      maxConflictRate,
    );

    if (dto.dryRun) {
      return {
        previewOnly: true,
        originalSessionId: originalSession._id.toString(),
        proposedMakeup: {
          startTime: makeupStartTime,
          endTime: makeupEndTime,
        },
        report,
      };
    }

    if (report.teacherConflicts.length > 0) {
      throw teacherConflictError(report.teacherConflicts, { report });
    }
    if (!report.policyDecision.canCreate) {
      throw new BadRequestException({
        message: report.policyDecision.reason || 'Không tạo được buổi bù',
        report,
      });
    }

    // Có điều kiện: bấm hai lần cùng lúc thì chỉ một lần huỷ được và tạo buổi bù.
    const cancelled = await this.model
      .findOneAndUpdate(
        {
          _id: originalSession._id,
          status: { $ne: SessionStatus.Cancelled },
          startTime: originalSession.startTime,
          ...NOT_ARCHIVED,
        },
        {
          ...backToApprovedTime(originalSession.toObject().moveRequest),
          status: SessionStatus.Cancelled,
          cancelledBy: user._id,
          cancelledAt: new Date(),
          cancelReason: dto.reason,
          note: this.appendCancelReason(originalSession.note, dto.reason),
        },
      )
      .exec();
    if (!cancelled) {
      const now = await this.model
        .findById(originalSession._id, { status: 1 })
        .lean()
        .exec();
      throw now?.status === SessionStatus.Cancelled
        ? alreadyCancelled()
        : sessionBusy();
    }
    await syncMovedSlots(this.model, originalSession._id);

    const createdMakeupSession = await new this.model({
      classId: originalSession.classId,
      teacherId: originalSession.teacherId || classDoc.teacherId,
      subject: originalSession.subject,
      title: originalSession.title,
      room: originalSession.room,
      startTime: makeupStartTime,
      endTime: makeupEndTime,
      type: SessionType.Makeup,
      // Admin tạo buổi bù: đã duyệt, trừ khi còn xung đột lịch phải xử lý tay.
      ...(report.policyDecision.requiresManualResolution
        ? { status: SessionStatus.Pending }
        : initialApproval(user._id.toString(), user.role === UserRole.Admin)),
      note: `Make-up for session ${originalSession._id.toString()}`,
      createdBy: user._id,
      originalSessionId: originalSession._id,
      conflictResolutionRequired:
        report.policyDecision.requiresManualResolution,
      conflictResolutionStatus: report.policyDecision.requiresManualResolution
        ? 'pending'
        : 'resolved',
    }).save();
    await this.notifyMakeupApproved(createdMakeupSession);

    return {
      previewOnly: false,
      message: 'Đã báo nghỉ và tạo buổi bù',
      originalSessionId: originalSession._id.toString(),
      makeupSessionId: createdMakeupSession._id.toString(),
      report,
      makeupSession: createdMakeupSession,
    };
  }

  // ---------- Trùng lịch giáo viên (CLS-01, CLS-09) ----------

  private conflictsOfTeacher(
    teacherId: string | null,
    planned: PlannedSession[],
    options?: Parameters<typeof findTeacherConflicts>[3],
  ): Promise<TeacherConflict[][]> {
    return findTeacherConflicts(
      { session: this.model, class: this.classModel },
      teacherId,
      planned,
      options,
    );
  }

  /** Người dạy của buổi: GV được gán, không có thì GV của lớp. */
  private async teacherOf(
    teacherId: unknown,
    classId: unknown,
  ): Promise<string | null> {
    const own = toIdString(teacherId);
    if (own || !classId) return own;
    const cls = await this.classModel
      .findById(classId, { teacherId: 1 })
      .lean<{ teacherId?: unknown }>()
      .exec();
    return toIdString(cls?.teacherId);
  }

  /**
   * Chặn buổi trùng giờ với buổi khác, hoặc ô lịch cố định, của người dạy (409 TEACHER_CONFLICT).
   * Trùng đúng ô buổi thường của chính lớp đó thì giữ câu báo "Lớp đã có buổi học thường...".
   */
  private async assertTeacherFree(
    actor: Actor,
    session: PlannedSession & { teacherId?: unknown },
    excludeSessionId?: string,
  ): Promise<void> {
    const teacherId = await this.teacherOf(session.teacherId, session.classId);
    const [conflicts] = await this.conflictsOfTeacher(teacherId, [session], {
      exceptSession: excludeSessionId,
    });
    if (conflicts.length === 0) return;
    if (isRegular(session)) {
      const taken = await this.takenSlots(
        session.classId,
        [session],
        excludeSessionId,
      );
      if (taken.size > 0) throw new ConflictException(DUPLICATE_SLOT_MESSAGE);
    }
    // GV sửa buổi đã giao người khác dạy thay: không lộ lịch riêng của người đó.
    throw teacherConflictError(
      this.authz.isAdmin(actor) || sameId(teacherId, actor.id)
        ? conflicts
        : conflicts.map((c) => ({
            ...c,
            sessionId: null,
            classId: null,
            className: '',
          })),
    );
  }

  /** Giờ bắt đầu (ms) đã có buổi thường đang hoạt động của lớp. */
  private async takenSlots(
    classId: unknown,
    ranges: TimeRange[],
    excludeSessionId?: string,
  ): Promise<Set<number>> {
    const id = toIdString(classId);
    if (!id) return new Set();
    const rows = await this.model
      .find({
        classId: new Types.ObjectId(id),
        type: SessionType.Regular,
        isActive: true,
        startTime: { $in: ranges.map((r) => r.startTime) },
        ...(excludeSessionId
          ? { _id: { $ne: new Types.ObjectId(excludeSessionId) } }
          : {}),
      })
      .select('startTime')
      .lean()
      .exec();
    return new Set(rows.map((r) => r.startTime.getTime()));
  }

  /**
   * Kiểm cả lô trước khi ghi. Có buổi trùng thì báo lỗi và không ghi gì, trừ khi skipConflicts:
   * bỏ các buổi trùng và trả danh sách đã bỏ. Hai buổi trong cùng lô trùng nhau thì giữ buổi trước.
   */
  private async planBatch<T extends TimeRange & { type: SessionType }>(
    classId: string,
    teacherId: string | null,
    items: T[],
    skipConflicts: boolean,
  ): Promise<{ accepted: T[]; skipped: SkippedSession[] }> {
    const [taken, busy] = await Promise.all([
      this.takenSlots(classId, items),
      this.conflictsOfTeacher(
        teacherId,
        items.map(({ startTime, endTime, type }) => ({
          startTime,
          endTime,
          type,
          classId,
        })),
      ),
    ]);
    const accepted: T[] = [];
    const skipped: SkippedSession[] = [];
    items.forEach((item, i) => {
      const { startTime, endTime } = item;
      const regular = item.type === SessionType.Regular;
      const skip = (
        code: SkippedSession['code'],
        conflicts: TeacherConflict[],
      ) => skipped.push({ startTime, endTime, code, conflicts });
      if (regular && taken.has(startTime.getTime())) {
        return skip('SESSION_SLOT_TAKEN', []);
      }
      const conflicts = [...busy[i]];
      for (const other of accepted) {
        if (!rangesOverlap(other, item)) continue;
        if (
          regular &&
          other.type === SessionType.Regular &&
          other.startTime.getTime() === startTime.getTime()
        ) {
          return skip('SESSION_SLOT_TAKEN', []);
        }
        if (!teacherId) continue;
        conflicts.push({
          requestedStart: startTime,
          requestedEnd: endTime,
          sessionId: null,
          classId,
          className: '',
          startTime: other.startTime,
          endTime: other.endTime,
        });
      }
      if (conflicts.length > 0) return skip('TEACHER_CONFLICT', conflicts);
      accepted.push(item);
    });
    if (skipped.length > 0 && !skipConflicts) {
      if (skipped.some((x) => x.code === 'SESSION_SLOT_TAKEN')) {
        throw new ConflictException(DUPLICATE_SLOT_MESSAGE);
      }
      throw teacherConflictError(skipped.flatMap((x) => x.conflicts));
    }
    return { accepted, skipped };
  }

  private async assertClassNotArchived(classId: string): Promise<void> {
    if (!isObjectIdString(classId)) return;
    const cls = await this.classModel
      .findById(classId, { archivedAt: 1 })
      .lean()
      .exec();
    assertNotArchived('class', cls);
  }

  /**
   * Tạo buổi học. Admin tạo thì đã duyệt luôn; GV tạo thì chờ admin duyệt.
   * Giáo viên: bắt buộc lớp mình dạy, teacherId ép về chính mình, không tạo buổi trong quá khứ.
   */
  async create(actor: Actor, dto: CreateSessionDto) {
    const startTime = new Date(dto.startTime);
    const endTime = new Date(dto.endTime);
    this.assertRange(startTime, endTime);
    if (dto.classId && !isObjectIdString(dto.classId)) {
      throw new BadRequestException('Lớp không hợp lệ');
    }
    if (dto.teacherId && !isObjectIdString(dto.teacherId)) {
      throw new BadRequestException('Giáo viên không hợp lệ');
    }

    let teacherId = dto.teacherId;
    if (actor.role === UserRole.Teacher) {
      if (!dto.classId) {
        throw new BadRequestException({
          statusCode: 400,
          code: SESSION_ERROR.CLASS_REQUIRED,
          message: 'Giáo viên cần chọn lớp mình dạy khi tạo buổi học',
        });
      }
      await this.authz.assertCanTeachClass(actor, dto.classId);
      this.assertNotPastForTeacher(actor, startTime);
      teacherId = actor.id;
    }

    if (dto.teacherId && this.authz.isAdmin(actor)) {
      await assertTeacherAccount(this.userModel, dto.teacherId);
    }
    if (dto.classId) await this.assertClassNotArchived(dto.classId);

    const originalSessionId = dto.originalSessionId
      ? await this.assertValidOriginal(dto.originalSessionId, dto.classId)
      : undefined;

    const type =
      dto.type ??
      (originalSessionId ? SessionType.Makeup : SessionType.Regular);
    await this.assertTeacherFree(actor, {
      startTime,
      endTime,
      classId: dto.classId,
      teacherId,
      type,
    });

    const doc = new this.model({
      ...dto,
      classId: dto.classId ? new Types.ObjectId(dto.classId) : undefined,
      teacherId: teacherId ? new Types.ObjectId(teacherId) : undefined,
      startTime,
      endTime,
      type,
      ...(originalSessionId ? { originalSessionId } : {}),
      ...initialApproval(actor.id, this.authz.isAdmin(actor)),
      createdBy: new Types.ObjectId(actor.id),
    });
    const saved = await withSlotConflict(() => doc.save());
    await this.notifyMakeupApproved(saved);
    return saved;
  }

  /**
   * GET /sessions/my-requests (chỉ GV): buổi bù / kiểm tra do chính GV tạo,
   * mới nhất trước, tối đa 100. Kèm tên lớp, lý do huỷ và buổi gốc.
   */
  async getMyRequests(actor: Actor, query: MyRequestsQueryDto) {
    const filter: Record<string, unknown> = {
      createdBy: { $in: idVariants(actor.id) },
      type: { $in: [SessionType.Makeup, SessionType.Exam] },
      ...NOT_ARCHIVED,
    };
    if (query.status) filter.status = query.status;
    return this.model
      .find(filter)
      .select(
        'classId teacherId subject title room startTime endTime type status note ' +
          'cancelReason cancelledBy cancelledAt originalSessionId createdBy approvedAt ' +
          'createdAt updatedAt',
      )
      .populate('classId', 'name subject')
      .sort({ createdAt: -1, _id: -1 })
      .limit(MY_REQUESTS_LIMIT)
      .lean()
      .exec();
  }

  /**
   * GET /sessions
   * - classId: phải thuộc lớp (thành viên hoặc GV của lớp).
   * - studentId: phải xem được học sinh; GV chỉ thấy lớp mình dạy.
   * - Không tham số: admin tất cả; GV lớp mình + buổi được gán dạy thay;
   *   HS lớp mình học; PH lớp của các con.
   */
  /** Các buổi người gọi được xem, dùng chung cho cả hai cách gọi; `null` = không có buổi nào. */
  private async visibleFilter(
    actor: Actor,
    query: SessionListQuery,
  ): Promise<FilterQuery<SessionDocument> | null> {
    const archived = archiveFilter(
      this.authz.isAdmin(actor) ? query : undefined,
    );
    if (query.classId) {
      if (!isObjectIdString(query.classId)) this.notFound();
      if (!(await this.canViewSession(actor, { classId: query.classId }))) {
        this.notFound();
      }
      return { classId: new Types.ObjectId(query.classId), ...archived };
    }

    if (query.studentId) {
      const classIds = await this.studentClassIdsFor(actor, query.studentId);
      if (classIds.length === 0) return null;
      return { classId: { $in: this.toObjectIds(classIds) }, ...archived };
    }

    if (this.authz.isAdmin(actor)) return archived;
    if (actor.role === UserRole.Teacher) {
      const taught = await this.authz.getTaughtClassIds(actor);
      return {
        $or: [
          { classId: { $in: this.toObjectIds(taught) } },
          { teacherId: new Types.ObjectId(actor.id) },
        ],
        ...archived,
      };
    }
    const classIds = await this.viewerClassIds(actor);
    if (classIds.size === 0) return null;
    return { classId: { $in: this.toObjectIds(classIds) }, ...archived };
  }

  async findForActor(
    actor: Actor,
    query: SessionListQuery,
  ): Promise<SessionDocument[]> {
    const visible = await this.visibleFilter(actor, query);
    if (!visible) return [];
    return this.model.find(visible).sort({ startTime: 1 }).exec();
  }

  async findPageForActor(
    actor: Actor,
    query: ListSessionsDto,
  ): Promise<Page<SessionDocument>> {
    const startTime = this.pageRange(actor, query);
    const visible = await this.visibleFilter(actor, query);
    if (!visible) return emptyPage(query);
    const name = searchPattern(query.q);
    return paginate(
      this.model.find(visible).and([
        Object.keys(startTime).length > 0 ? { startTime } : {},
        name
          ? {
              $or: [
                searchIn(query.q, ['title', 'subject', 'room']),
                {
                  classId: {
                    $in: await this.classModel.distinct('_id', { name }).exec(),
                  },
                },
              ],
            }
          : {},
      ]),
      query,
    );
  }

  /**
   * Admin xem buổi của cả trung tâm luôn có khoảng ngày: thiếu cả hai đầu thì 30 ngày kể từ
   * hôm nay, thiếu một đầu thì đủ 30 ngày tính từ đầu kia. Còn lại chỉ lọc theo ngày đã gửi.
   */
  private pageRange(actor: Actor, { from, to, ...query }: ListSessionsDto) {
    const given = vnDateRangeFilter({ from, to });
    const wholeCenter =
      this.authz.isAdmin(actor) && !query.classId && !query.studentId;
    if (!wholeCenter || (from && to)) return given;
    const span = DEFAULT_RANGE_DAYS - 1;
    const first =
      from ?? (to ? addDaysToDateKey(to, -span) : vnDateKey(new Date()));
    return vnDateRangeFilter({
      from: first,
      to: to ?? addDaysToDateKey(first, span),
    });
  }

  /**
   * Lấy lịch theo khoảng thời gian với filter.
   * - Admin: lọc tuỳ ý.
   * - GV: teacherId luôn là chính mình, bỏ qua branchId.
   * - HS/PH: chỉ lớp mình học hoặc lớp của con; bỏ qua teacherId/branchId; chỉ thấy tên.
   */
  async getSchedule(actor: Actor, query: ScheduleQueryDto) {
    const { startDate, endDate, classId, status } = query;
    let { teacherId, branchId } = query;

    if (classId && !isObjectIdString(classId)) return [];
    if (teacherId && !isObjectIdString(teacherId)) return [];
    if (branchId && !isObjectIdString(branchId)) return [];

    const filter: any = {
      ...archiveFilter(this.authz.isAdmin(actor) ? query : undefined),
      startTime: {
        $gte: new Date(startDate),
        $lte: new Date(endDate),
      },
    };

    if (status) {
      filter.status = status;
    }

    if (!this.isStaff(actor)) {
      const allowed = await this.viewerClassIds(actor);
      if (classId && !allowed.has(classId)) return [];
      const ids = classId ? [classId] : [...allowed];
      if (ids.length === 0) return [];
      filter.classId = { $in: this.toObjectIds(ids) };
      return this.model
        .find(filter)
        .populate(LIMITED_CLASS_POPULATE)
        .populate('teacherId', 'name')
        .sort({ startTime: 1 })
        .exec();
    }

    if (actor.role === UserRole.Teacher) {
      teacherId = actor.id;
      branchId = undefined;
    }

    if (classId) {
      filter.classId = new Types.ObjectId(classId);
    }

    const all: Record<string, unknown>[] = [];
    if (teacherId) {
      // Buổi của lớp GV phụ trách và buổi được gán dạy thay ở lớp khác, giống lịch chính GV thấy.
      const taught = this.toObjectIds(await this.taughtClassIdsOf(teacherId));
      all.push({
        $or: [
          { classId: { $in: taught } },
          { teacherId: new Types.ObjectId(teacherId) },
        ],
      });
    }
    if (branchId) {
      const ofBranch = await this.classModel
        .find({ branchId })
        .select('_id')
        .lean()
        .exec();
      const inBranch = { classId: { $in: ofBranch.map((c) => c._id) } };
      // Buổi không gắn lớp không thuộc cơ sở nào: vẫn hiện khi lọc theo GV.
      all.push(teacherId ? { $or: [inBranch, { classId: null }] } : inBranch);
    }
    if (all.length > 0) filter.$and = all;

    const sessions = await this.model
      .find(filter)
      .populate({
        path: 'classId',
        select: 'name subject teacherId schedule',
        populate: {
          path: 'teacherId',
          select: 'name email subjects',
        },
      })
      .select('+moveRequest')
      .populate('teacherId', 'name email subjects')
      .populate('createdBy', 'name email')
      .populate('approvedBy', 'name email')
      .populate(MOVE_REQUEST_POPULATE)
      .sort({ startTime: 1 })
      .exec();

    return sessions;
  }

  /**
   * Kiểm tra xung đột lịch. GV chỉ kiểm lịch của chính mình (G2-12).
   * - hasConflict / conflicts: CHỈ lịch giáo viên (giữ nguyên nghĩa cho app cũ). Ô lịch cố định
   *   chưa tạo buổi nằm cuối danh sách, không có _id; ô của chính lớp đang xếp thì không báo, vì
   *   ở đây không biết buổi sắp tạo có thay cho ô đó không.
   * - studentConflicts: chỉ có khi gửi classId; HS của lớp đó trùng lịch lớp khác.
   *   Chỉ để cảnh báo, không chặn tạo/duyệt buổi.
   * Admin gửi classId mà không có teacherId (lớp chưa gán GV) thì bỏ qua phần GV.
   */
  async checkConflict(actor: Actor, dto: CheckConflictDto) {
    const { startTime, endTime, excludeSessionId, classId } = dto;
    const teacherId =
      actor.role === UserRole.Teacher ? actor.id : dto.teacherId;
    if (!teacherId && !classId) {
      throw new BadRequestException('Cần chọn giáo viên để kiểm tra lịch');
    }

    // Kiểm phạm vi lớp trước: GV gửi lớp ngoài phạm vi thì 404 cho cả request.
    const classDoc = classId
      ? await this.conflictScopeClass(actor, classId)
      : null;

    const teacherPart = teacherId
      ? await this.teacherConflicts(
          teacherId,
          startTime,
          endTime,
          excludeSessionId,
          classId,
        )
      : { hasConflict: false, conflicts: [] };

    if (!classDoc) return teacherPart;
    return {
      ...teacherPart,
      studentConflicts: await this.studentConflicts(
        actor,
        classDoc,
        new Date(startTime),
        new Date(endTime),
        excludeSessionId,
      ),
    };
  }

  /** Lớp trong phạm vi của actor (+enrollments); ngoài phạm vi hoặc không có thì 404. */
  private async conflictScopeClass(actor: Actor, classId: string) {
    const scope = await this.authz.classScopeFilter(actor);
    const classDoc = await this.classModel
      .findOne({ _id: new Types.ObjectId(classId), ...scope })
      .select('_id name studentIds +enrollments')
      .lean()
      .exec();
    if (!classDoc) {
      throw new NotFoundException({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: NOT_FOUND_MESSAGE,
      });
    }
    return classDoc;
  }

  private async teacherConflicts(
    teacherId: string,
    startTime: string,
    endTime: string,
    excludeSessionId?: string,
    classId?: string,
  ) {
    const classes = await taughtClasses(this.classModel, teacherId);
    const conflictFilter: any = {
      ...teacherBusyFilter(teacherId, classes),
      startTime: { $lt: new Date(endTime) },
      endTime: { $gt: new Date(startTime) },
    };

    if (excludeSessionId) {
      conflictFilter._id = { $ne: new Types.ObjectId(excludeSessionId) };
    }

    const own =
      classId ??
      (excludeSessionId
        ? (
            await this.model
              .findById(excludeSessionId, { classId: 1 })
              .lean()
              .exec()
          )?.classId
        : undefined);
    const [sessions, [slots]] = await Promise.all([
      this.model
        .find(conflictFilter)
        .populate('classId', 'name subject')
        .exec(),
      busyFixedSlots(
        this.model,
        classes,
        [
          {
            startTime: new Date(startTime),
            endTime: new Date(endTime),
            classId: own,
          },
        ],
        excludeSessionId,
      ),
    ]);
    const conflicts = [
      ...sessions,
      ...slots.map(({ cls, startTime, endTime }) => ({
        classId: { _id: cls._id, name: cls.name, subject: cls.subject },
        startTime,
        endTime,
      })),
    ];

    return {
      hasConflict: conflicts.length > 0,
      conflicts,
    };
  }

  /**
   * HS của lớp X có buổi của lớp khác (đã duyệt hoặc chờ duyệt) giao giờ [start, end).
   * - Chỉ HS đang trong cả X và lớp kia (studentIds hiện tại).
   * - Buổi lớp kia chỉ tính nếu bắt đầu từ mốc HS vào lớp đó; buổi mới chỉ tính nếu
   *   bắt đầu từ mốc HS vào X. Chỉ để cảnh báo nên mốc suy từ createdAt cũng dùng; ở đây
   *   không đọc lần duyệt chuyển lớp, mốc có thể sớm hơn thực tế (cảnh báo thừa, không sót).
   * - Admin nhận chi tiết buổi trùng (tối đa STUDENT_CONFLICT_SESSIONS_MAX mỗi HS);
   *   GV chỉ nhận studentId, studentName (không có key sessions).
   * Số truy vấn cố định, không tăng theo sĩ số.
   */
  private async studentConflicts(
    actor: Actor,
    classDoc: {
      _id: Types.ObjectId;
      studentIds?: unknown[];
      enrollments?: ClassForEnrollment['enrollments'];
    },
    start: Date,
    end: Date,
    excludeSessionId?: string,
  ): Promise<StudentConflictsResult> {
    const empty: StudentConflictsResult = { total: 0, items: [] };
    const classKey = classDoc._id.toString();
    const studentIds = [
      ...new Set((classDoc.studentIds ?? []).map((id) => String(id))),
    ].filter(isObjectIdString);
    if (studentIds.length === 0) return empty;
    const studentSet = new Set(studentIds);
    const studentOids = studentIds.map((id) => new Types.ObjectId(id));

    const otherClasses = await this.classModel
      .find({ _id: { $ne: classDoc._id }, studentIds: { $in: studentOids } })
      .select('_id name teacherId studentIds +enrollments')
      .lean()
      .exec();
    if (otherClasses.length === 0) return empty;

    const sessionFilter: Record<string, unknown> = {
      classId: { $in: otherClasses.map((c) => c._id) },
      status: { $in: [SessionStatus.Approved, SessionStatus.Pending] },
      startTime: { $lt: end },
      endTime: { $gt: start },
    };
    if (excludeSessionId) {
      sessionFilter._id = { $ne: new Types.ObjectId(excludeSessionId) };
    }
    const overlapping = await this.model
      .find(sessionFilter)
      .select('_id classId teacherId startTime endTime status')
      .sort({ startTime: 1 })
      .lean()
      .exec();
    if (overlapping.length === 0) return empty;

    // Mốc vào lớp, chỉ cho HS của X (bớt việc suy mốc cho HS khác của lớp kia).
    const onlyX = (ids?: unknown[]) =>
      (ids ?? []).filter((id) => studentSet.has(String(id)));
    const marks = await loadEnrollmentMarks(
      [
        { ...classDoc, studentIds: onlyX(classDoc.studentIds) },
        ...otherClasses.map((c) => ({ ...c, studentIds: onlyX(c.studentIds) })),
      ],
      {
        userCreatedAt: async (ids) => {
          const users = await this.userModel
            .find({ _id: { $in: ids.map((id) => new Types.ObjectId(id)) } })
            .select('createdAt')
            .lean<Array<{ _id: Types.ObjectId; createdAt?: Date }>>()
            .exec();
          const map = new Map<string, Date>();
          for (const u of users) {
            if (u.createdAt) map.set(u._id.toString(), u.createdAt);
          }
          return map;
        },
        transferApprovals: () => Promise.resolve([]),
      },
    );
    const inClassAt = (cid: string, sid: string, at: Date) => {
      const mark = marks.get(cid)?.get(sid);
      return !!mark && at.getTime() >= mark.at.getTime();
    };

    const classById = new Map(otherClasses.map((c) => [c._id.toString(), c]));
    const hits = new Map<string, typeof overlapping>();
    for (const s of overlapping) {
      const cls = classById.get(String(s.classId));
      if (!cls) continue;
      const cid = cls._id.toString();
      for (const raw of cls.studentIds ?? []) {
        const sid = String(raw);
        if (!studentSet.has(sid)) continue;
        if (!inClassAt(classKey, sid, start)) continue;
        if (!inClassAt(cid, sid, s.startTime)) continue;
        const list = hits.get(sid) ?? [];
        if (!list.some((x) => x._id.equals(s._id))) list.push(s);
        hits.set(sid, list);
      }
    }
    if (hits.size === 0) return empty;

    const isAdmin = this.authz.isAdmin(actor);
    const teacherIdOf = (s: (typeof overlapping)[number]) =>
      s.teacherId ?? classById.get(String(s.classId))?.teacherId;
    const nameIds = [
      ...hits.keys(),
      ...(isAdmin ? [...hits.values()].flat().map((s) => teacherIdOf(s)) : []),
    ]
      .map((id) => (id ? String(id) : ''))
      .filter(isObjectIdString);
    const people = await this.userModel
      .find({
        _id: { $in: [...new Set(nameIds)].map((id) => new Types.ObjectId(id)) },
      })
      .select('name')
      .lean()
      .exec();
    const nameOf = new Map(people.map((u) => [u._id.toString(), u.name ?? '']));

    const items = [...hits.entries()].map(([sid, list]) => {
      const base = { studentId: sid, studentName: nameOf.get(sid) ?? '' };
      if (!isAdmin) return base;
      return {
        ...base,
        sessions: list.slice(0, STUDENT_CONFLICT_SESSIONS_MAX).map((s) => {
          const cls = classById.get(String(s.classId));
          const tid = teacherIdOf(s);
          return {
            sessionId: s._id.toString(),
            classId: cls?._id.toString() ?? String(s.classId),
            className: cls?.name ?? '',
            teacherName: tid ? (nameOf.get(String(tid)) ?? null) : null,
            startTime: s.startTime,
            endTime: s.endTime,
            status: s.status as SessionStatus.Approved | SessionStatus.Pending,
          };
        }),
      };
    });
    items.sort((a, b) => a.studentName.localeCompare(b.studentName, 'vi'));
    return { total: items.length, items };
  }

  /**
   * Tạo buổi từ lịch cố định của lớp, trong khoảng ngày yêu cầu giao với khoảng ngày của lớp.
   * Ô đã có buổi (kể cả buổi đã huỷ) thì không tạo lại.
   */
  async generateSessions(
    user: UserDocument,
    dto: GenerateSessionsDto,
    skipConflicts = false,
  ) {
    const { classId, startDate, endDate, type = SessionType.Regular } = dto;
    // Ngày và giờ trong lịch lớp đều hiểu theo giờ VN, không theo múi giờ máy chủ.
    const startKey = vnDateKey(startDate);
    const endKey = vnDateKey(endDate);
    if (
      (Date.parse(endKey) - Date.parse(startKey)) / DAY_MS >=
      GENERATE_MAX_DAYS
    ) {
      throw new BadRequestException({
        statusCode: 400,
        code: SESSION_ERROR.RANGE_TOO_LARGE,
        message: `Mỗi lần chỉ tạo buổi học trong tối đa ${GENERATE_MAX_DAYS} ngày`,
        maxDays: GENERATE_MAX_DAYS,
      });
    }

    const classDoc = await this.classModel.findById(classId).exec();
    if (!classDoc) {
      throw new NotFoundException('Không tìm thấy lớp học');
    }

    assertNotArchived('class', classDoc);

    if (!classDoc.schedule || classDoc.schedule.length === 0) {
      throw new BadRequestException('Lớp chưa có lịch học cố định');
    }

    const inRange = {
      $gte: vnDateTime(startKey),
      $lt: vnDateTime(addDaysToDateKey(endKey, 1)),
    };
    const existing = await this.model
      .find({
        classId: classDoc._id,
        $or: [{ startTime: inRange }, { 'moveRequest.startTime': inRange }],
        ...NOT_ARCHIVED,
      })
      .select('startTime endTime fixedStart type status +moveRequest')
      .lean()
      .exec();
    const seen = new Set(existing.map((s) => s.startTime.getTime()));
    // Buổi thường xê dịch trong ô, hoặc GV xin dời mà còn chờ duyệt, vẫn giữ ô cố định của nó.
    const held = existing.flatMap((s) => slotsTakenBy(classDoc, s));

    const items: Array<TimeRange & { type: SessionType; room?: string }> = [];
    for (const slot of slotsBetween(classDoc, startKey, endKey)) {
      if (seen.has(slot.startTime.getTime())) continue;
      if (
        type === SessionType.Regular &&
        held.some((s) => rangesOverlap(s, slot))
      ) {
        continue;
      }
      seen.add(slot.startTime.getTime());
      items.push({ ...slot, type });
    }

    const { accepted, skipped } = await this.planBatch(
      classId,
      toIdString(classDoc.teacherId),
      items,
      skipConflicts,
    );
    const docs = accepted.map(
      ({ room, ...item }) =>
        new this.model({
          ...item,
          classId: classDoc._id,
          ...initialApproval(user._id.toString(), user.role === UserRole.Admin),
          createdBy: user._id,
          room,
          note: room ? `Phòng: ${room}` : undefined,
        }),
    );
    let sessions: SessionDocument[] = docs;
    try {
      if (docs.length > 0)
        await this.model.insertMany(docs, { ordered: false });
    } catch (error) {
      // Request khác vừa tạo đúng buổi này: bỏ qua thay vì báo lỗi.
      if (!isDuplicateKeyError(error)) throw error;
      sessions = await this.model
        .find({ _id: { $in: docs.map((d) => d._id) } })
        .sort({ startTime: 1 })
        .exec();
    }

    return {
      message: `Generated ${sessions.length} sessions`,
      sessions,
      skipped,
    };
  }

  /**
   * Tạo nhiều buổi cùng lúc: ghi hết hoặc không ghi gì.
   * skipConflicts: bỏ buổi trùng, trả { created, skipped } thay cho mảng buổi.
   */
  async bulkCreate(
    actor: Actor,
    dto: BulkCreateSessionsDto,
    skipConflicts = false,
  ) {
    const { classId, sessions: sessionData } = dto;

    if (actor.role === UserRole.Teacher) {
      await this.authz.assertCanTeachClass(actor, classId);
    }
    const classDoc = await this.classModel
      .findById(classId, { teacherId: 1, archivedAt: 1 })
      .lean()
      .exec();
    if (!classDoc) {
      throw new NotFoundException('Không tìm thấy lớp học');
    }
    assertNotArchived('class', classDoc);

    // Kiểm hết trước khi ghi, để không tạo dở một nửa
    const items = sessionData.map((item) => {
      const startTime = new Date(item.startTime);
      const endTime = new Date(item.endTime);
      this.assertRange(startTime, endTime);
      this.assertNotPastForTeacher(actor, startTime);
      return {
        startTime,
        endTime,
        type: item.type || SessionType.Regular,
        note: item.note,
      };
    });
    const isTeacher = actor.role === UserRole.Teacher;
    const { accepted, skipped } = await this.planBatch(
      classId,
      isTeacher ? actor.id : toIdString(classDoc.teacherId),
      items,
      skipConflicts,
    );

    const created = accepted.map(
      (item) =>
        new this.model({
          ...item,
          classId: new Types.ObjectId(classId),
          ...(isTeacher ? { teacherId: new Types.ObjectId(actor.id) } : {}),
          ...initialApproval(actor.id, this.authz.isAdmin(actor)),
          createdBy: new Types.ObjectId(actor.id),
        }),
    );
    if (created.length > 0) {
      try {
        await withSlotConflict(() => this.model.insertMany(created));
      } catch (error) {
        // Request khác vừa chiếm một ô: gỡ các buổi của lô này đã kịp ghi.
        await this.model
          .deleteMany({ _id: { $in: created.map((d) => d._id) } })
          .exec();
        throw error;
      }
    }

    return skipConflicts ? { created, skipped } : created;
  }

  /** GET /sessions/teacher/:teacherId: admin, hoặc chính giáo viên đó. */
  async getTeacherScheduleForActor(
    actor: Actor,
    teacherId: string,
    startDate: string,
    endDate: string,
  ) {
    if (!isObjectIdString(teacherId)) this.notFound();
    if (!this.authz.isAdmin(actor) && !sameId(actor.id, teacherId)) {
      this.notFound();
    }
    return this.getTeacherSchedule(teacherId, startDate, endDate);
  }

  /** Lớp GV phụ trách, tính như khi chính GV đó xem. */
  private taughtClassIdsOf(teacherId: string): Promise<ReadonlySet<string>> {
    return this.authz.getTaughtClassIds({
      id: teacherId,
      role: UserRole.Teacher,
      branchId: null,
      childrenIds: [],
      childEmail: null,
    });
  }

  // Lấy lịch của một giáo viên (lớp mình dạy + buổi được gán dạy thay)
  async getTeacherSchedule(
    teacherId: string,
    startDate: string,
    endDate: string,
  ) {
    const classIds = this.toObjectIds(await this.taughtClassIdsOf(teacherId));

    const sessions = await this.model
      .find({
        $or: [
          { classId: { $in: classIds } },
          { teacherId: new Types.ObjectId(teacherId) },
        ],
        startTime: { $gte: new Date(startDate) },
        endTime: { $lte: new Date(endDate) },
        status: { $ne: 'cancelled' },
      })
      .populate('classId', 'name subject')
      .populate('teacherId', 'name email subjects')
      .sort({ startTime: 1 })
      .exec();

    return sessions;
  }

  // Lấy lịch của người dùng hiện tại (student hoặc teacher)
  async getMySessions(actor: Actor) {
    // Mặc định lấy lịch từ 7 ngày trước đến 30 ngày sau
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - 7);
    const endDate = new Date();
    endDate.setDate(endDate.getDate() + 30);

    const userId = actor.id;
    const role = actor.role;

    if (role === UserRole.Teacher) {
      return this.getTeacherSchedule(
        userId,
        startDate.toISOString(),
        endDate.toISOString(),
      );
    } else if (role === UserRole.Student) {
      return this.getStudentSchedule(
        userId,
        startDate.toISOString(),
        endDate.toISOString(),
      );
    }

    // Phụ huynh: lịch của các con (childrenIds + childEmail, chính sách SEC-04)
    const childIds =
      role === UserRole.Parent
        ? [...(await this.authz.getChildIds(actor))]
        : [];
    if (childIds.length) {
      const allSessions: SessionDocument[] = [];
      for (const childId of childIds) {
        const childSessions = await this.getStudentSchedule(
          childId,
          startDate.toISOString(),
          endDate.toISOString(),
        );
        allSessions.push(...childSessions);
      }
      // Loại bỏ sessions trùng lặp dựa trên _id
      const uniqueSessions = allSessions.filter(
        (session, index, self) =>
          index ===
          self.findIndex((s) => s._id.toString() === session._id.toString()),
      );
      return uniqueSessions.sort(
        (a, b) =>
          new Date(a.startTime).getTime() - new Date(b.startTime).getTime(),
      );
    }

    return [];
  }

  /** GET /sessions/student/:studentId: người gọi phải xem được học sinh; GV chỉ lớp mình dạy. */
  async getStudentScheduleForActor(
    actor: Actor,
    studentId: string,
    startDate: string,
    endDate: string,
  ) {
    const classIds = await this.studentClassIdsFor(actor, studentId);
    if (classIds.length === 0) return [];
    return this.getStudentSchedule(studentId, startDate, endDate, classIds);
  }

  // Lấy lịch của một học sinh. onlyClassIds: giới hạn thêm theo lớp (dùng cho GV).
  async getStudentSchedule(
    studentId: string,
    startDate: string,
    endDate: string,
    onlyClassIds?: string[],
  ) {
    const classIds = this.toObjectIds(
      onlyClassIds ?? (await this.authz.getEnrolledClassIds(studentId)),
    );

    const sessions = await this.model
      .find({
        classId: { $in: classIds },
        startTime: { $gte: new Date(startDate) },
        endTime: { $lte: new Date(endDate) },
        status: { $ne: 'cancelled' },
      })
      .populate({
        path: 'classId',
        select: 'name subject teacherId',
        populate: {
          path: 'teacherId',
          select: 'name',
        },
      })
      // Lịch của học sinh hiện cho HS/PH: không trả email giáo viên
      .populate('teacherId', 'name subjects')
      .sort({ startTime: 1 })
      .exec();

    return sessions;
  }

  // Thống kê sessions
  async getStatistics(startDate: string, endDate: string, branchId?: string) {
    const matchStage: any = {
      ...NOT_ARCHIVED,
      startTime: { $gte: new Date(startDate) },
      endTime: { $lte: new Date(endDate) },
      // Ô cũ của buổi đã dời: buổi học đó đã được đếm ở giờ mới.
      oldSlotOf: { $exists: false },
    };

    const stats = await this.model.aggregate([
      { $match: matchStage },
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 },
        },
      },
    ]);

    const total = await this.model.countDocuments(matchStage);

    return {
      total,
      byStatus: stats.reduce(
        (acc, item) => {
          acc[item._id] = item.count;
          return acc;
        },
        {} as Record<string, number>,
      ),
    };
  }

  /**
   * Sửa buổi học.
   * - Admin: như cũ; đổi trạng thái thì ghi approvedBy.
   * - GV: chỉ buổi của lớp mình hoặc buổi được gán dạy thay (không thì 404).
   *   Không đổi status/classId/teacherId/cờ xung đột (403 SESSION_FIELD_ADMIN_ONLY),
   *   trừ { status: "cancelled", cancelReason? } cho buổi đang chờ duyệt do chính GV tạo.
   *   Không dời vào quá khứ (400 SESSION_IN_PAST). Dời giờ một buổi đã duyệt
   *   thì buổi quay về "chờ duyệt" để admin duyệt lại.
   * - Khôi phục ô cũ của buổi đã dời mà buổi đó còn mở: 409 SESSION_MOVED.
   * - Báo GV kết quả duyệt chỉ khi admin duyệt / không duyệt (GV tự huỷ thì không báo).
   */
  async update(
    actor: Actor,
    id: string,
    dto: UpdateSessionDto,
  ): Promise<SessionDocument> {
    for (let attempt = 0; attempt < WRITE_MAX_ATTEMPTS; attempt++) {
      const updated = await this.tryUpdate(actor, id, dto);
      if (updated) return updated;
    }
    throw sessionBusy();
  }

  /** Trả null khi buổi vừa bị người khác đổi giờ, trạng thái hoặc lưu trữ: đọc lại rồi làm lại. */
  private async tryUpdate(
    actor: Actor,
    id: string,
    dto: UpdateSessionDto,
  ): Promise<SessionDocument | null> {
    if (!isObjectIdString(id)) this.notFound();
    const current = await this.model
      .findById(id, {
        classId: 1,
        teacherId: 1,
        status: 1,
        startTime: 1,
        endTime: 1,
        createdBy: 1,
        type: 1,
        archivedAt: 1,
        cancelReason: 1,
        room: 1,
        approvedBy: 1,
        approvedAt: 1,
        moveRequest: 1,
        oldSlotOf: 1,
        restoredSlotOf: 1,
        fixedStart: 1,
      })
      .lean<{
        _id: Types.ObjectId;
        classId?: unknown;
        teacherId?: unknown;
        status?: SessionStatus;
        type?: SessionType;
        startTime: Date;
        endTime: Date;
        createdBy?: unknown;
        archivedAt?: Date;
        cancelReason?: string;
        room?: string;
        approvedBy?: Types.ObjectId;
        approvedAt?: Date;
        moveRequest?: MoveRequest;
        oldSlotOf?: Types.ObjectId;
        restoredSlotOf?: Types.ObjectId;
        fixedStart?: Date | null;
      }>()
      .exec();
    if (!current) this.notFound();

    const updatePayload: any = { ...dto };
    const unset: Record<string, 1> = {};
    const start = dto.startTime ? new Date(dto.startTime) : current.startTime;
    const end = dto.endTime ? new Date(dto.endTime) : current.endTime;
    if (dto.startTime || dto.endTime) {
      this.assertRange(new Date(start), new Date(end));
    }
    const timeChanged =
      new Date(start).getTime() !== current.startTime.getTime() ||
      new Date(end).getTime() !== current.endTime.getTime();
    /** GV đã xin dời buổi này và admin chưa xử lý. */
    const request =
      current.status === SessionStatus.Pending
        ? current.moveRequest
        : undefined;

    if (actor.role === UserRole.Teacher) {
      const canTeach = await this.authz.canTeachSession(actor, {
        teacherId: current.teacherId,
        classId: current.classId,
      });
      if (!canTeach) this.notFound();
      // GV được tự huỷ yêu cầu của mình khi admin chưa xử lý (kèm lý do nếu muốn).
      const cancelsOwnPending =
        dto.status === SessionStatus.Cancelled &&
        current.status === SessionStatus.Pending &&
        (sameId(current.createdBy, actor.id) ||
          sameId(request?.requestedBy, actor.id));
      const locked = ADMIN_ONLY_SESSION_FIELDS.filter(
        (field) =>
          dto[field] !== undefined &&
          !(
            cancelsOwnPending &&
            (field === 'status' || field === 'cancelReason')
          ),
      );
      if (locked.length > 0) {
        throw new ForbiddenException({
          statusCode: 403,
          code: SESSION_ERROR.FIELD_ADMIN_ONLY,
          message: `Giáo viên không được đổi ${locked.join(', ')} của buổi học. Hãy liên hệ admin.`,
          fields: locked,
        });
      }
      if (timeChanged) {
        this.assertNotPastForTeacher(actor, new Date(start));
        const by = {
          requestedBy: new Types.ObjectId(actor.id),
          requestedAt: new Date(),
        };
        if (current.status === SessionStatus.Approved) {
          updatePayload.status = SessionStatus.Pending;
          updatePayload.approvedBy = null;
          updatePayload.approvedAt = null;
          updatePayload.moveRequest = {
            startTime: current.startTime,
            endTime: current.endTime,
            type: current.type,
            room: current.room,
            fixedStart: current.fixedStart,
            approvedBy: current.approvedBy,
            approvedAt: current.approvedAt,
            ...by,
          };
        } else if (request) {
          // Xin dời tiếp khi chưa duyệt: vẫn nhớ giờ đã duyệt gần nhất.
          updatePayload.moveRequest = { ...request, ...by };
        }
      }
    } else if (dto.status) {
      updatePayload.approvedBy = new Types.ObjectId(actor.id);
      if (dto.status === SessionStatus.Approved) {
        updatePayload.approvedAt = new Date();
      }
    }

    assertNotArchived('session', current);
    // Lớp đã lưu trữ: không mở lại hay chuyển buổi vào lớp đó.
    const targetClass = dto.classId ?? toIdString(current.classId);
    if (targetClass && dto.status !== SessionStatus.Cancelled) {
      await this.assertClassNotArchived(targetClass);
    }

    if (dto.teacherId && !sameId(dto.teacherId, current.teacherId)) {
      await assertTeacherAccount(this.userModel, dto.teacherId);
    }

    if (dto.cancelReason !== undefined) {
      if (dto.status !== SessionStatus.Cancelled) {
        throw new BadRequestException({
          statusCode: 400,
          code: SESSION_ERROR.REASON_WITHOUT_CANCEL,
          message: 'Chỉ nhập lý do khi huỷ hoặc không duyệt buổi học.',
        });
      }
      const reason = dto.cancelReason.trim();
      if (reason) updatePayload.cancelReason = reason;
      else delete updatePayload.cancelReason;
    }
    if (
      dto.status === SessionStatus.Cancelled &&
      current.status !== SessionStatus.Cancelled
    ) {
      updatePayload.cancelledBy = new Types.ObjectId(actor.id);
      updatePayload.cancelledAt = new Date();
    }
    if (dto.startTime) updatePayload.startTime = new Date(dto.startTime);
    if (dto.endTime) updatePayload.endTime = new Date(dto.endTime);
    for (const field of ['classId', 'teacherId'] as const) {
      const value = dto[field];
      if (!value) continue;
      if (!isObjectIdString(value)) {
        throw new BadRequestException(`${field} không hợp lệ`);
      }
      updatePayload[field] = new Types.ObjectId(value);
    }
    if (dto.originalSessionId !== undefined) {
      updatePayload.originalSessionId = await this.assertValidOriginal(
        dto.originalSessionId,
        dto.classId ?? current.classId,
        id,
      );
    }

    const next = {
      startTime: new Date(start),
      endTime: new Date(end),
      classId: dto.classId || current.classId,
      teacherId: dto.teacherId || current.teacherId,
      type: dto.type ?? current.type,
    };
    // Admin từ chối, hoặc GV rút yêu cầu dời: buổi về giờ đã duyệt gần nhất, không mất buổi.
    const undone =
      request &&
      dto.status === SessionStatus.Cancelled &&
      sameId(next.classId, current.classId)
        ? await this.undoMove(current, request, next.teacherId)
        : null;
    if (undone && request) {
      next.startTime = request.startTime;
      next.endTime = request.endTime;
      next.type = request.type ?? next.type;
      Object.assign(updatePayload, {
        startTime: next.startTime,
        endTime: next.endTime,
        type: next.type,
        status: undone.status,
      });
      for (const field of ['room', 'approvedBy', 'approvedAt'] as const) {
        delete updatePayload[field];
        if (request[field]) updatePayload[field] = request[field];
        else unset[field] = 1;
      }
      if (undone.status === SessionStatus.Cancelled) {
        updatePayload.cancelReason = this.authz.isAdmin(actor)
          ? MOVE_REJECTED_REASON[undone.why]
          : MOVE_WITHDRAWN_REASON;
      } else {
        delete updatePayload.cancelReason;
        delete updatePayload.cancelledBy;
        delete updatePayload.cancelledAt;
      }
    }
    const nextStatus: SessionStatus | undefined =
      updatePayload.status ?? current.status;
    const reopened =
      current.status === SessionStatus.Cancelled &&
      nextStatus !== SessionStatus.Cancelled;
    const moved =
      next.startTime.getTime() !== new Date(current.startTime).getTime() ||
      next.endTime.getTime() !== new Date(current.endTime).getTime();
    const classChanged = !sameId(next.classId, current.classId);
    // Ô cũ của buổi đã dời còn mở: không khôi phục, cũng không dời chính buổi nghỉ này đi.
    if (reopened || moved || classChanged) {
      await assertNotMoved(this.model, {
        classId: current.classId,
        // Ô cũ đã khôi phục rồi lại nghỉ: buổi đã dời đang mở thì không mở lại được lần nữa.
        oldSlotOf:
          current.oldSlotOf ?? (reopened ? current.restoredSlotOf : undefined),
      });
    }
    if (nextStatus !== SessionStatus.Cancelled && (reopened || classChanged)) {
      await assertOldSlotNotRestored(this.model, {
        _id: current._id,
        classId: next.classId,
      });
    }
    const approving =
      current.status === SessionStatus.Pending &&
      nextStatus === SessionStatus.Approved;
    // Dời giờ, đổi người dạy hoặc lớp, duyệt, mở lại buổi đã nghỉ. Sửa ghi chú thì không kiểm lại.
    if (
      nextStatus !== SessionStatus.Cancelled &&
      !undone &&
      (reopened ||
        approving ||
        moved ||
        (!!dto.teacherId && !sameId(dto.teacherId, current.teacherId)) ||
        classChanged)
    ) {
      await this.assertTeacherFree(actor, next, id);
    }

    // Buổi nghỉ được mở lại (kể cả buổi nghỉ do dời lịch) thành buổi thật, không còn đi theo buổi khác.
    if (reopened) {
      updatePayload.movedToSessionId = null;
      if (current.oldSlotOf) updatePayload.restoredSlotOf = current.oldSlotOf;
      unset.oldSlotOf = 1;
    }
    // Đã xử lý xong yêu cầu dời, hoặc buổi sang lớp khác: giờ cũ không còn ý nghĩa.
    if (
      current.moveRequest &&
      (undone || nextStatus === SessionStatus.Approved || classChanged)
    ) {
      delete updatePayload.moveRequest;
      unset.moveRequest = 1;
    }
    if (Object.keys(unset).length > 0) updatePayload.$unset = unset;
    const slotsTouched =
      moved ||
      nextStatus !== current.status ||
      classChanged ||
      updatePayload.cancelReason !== undefined;
    let keepOldSlots = async () => {};
    if (slotsTouched) {
      const { cls, leave, fixedStart } = await this.slotsLeftBy(
        current,
        next,
        nextStatus,
      );
      if (moved || classChanged) updatePayload.fixedStart = fixedStart;
      keepOldSlots = () =>
        addMovedSlots(this.model, cls, leave, {
          sessionId: current._id,
          classId: current.classId,
          teacherId: current.teacherId,
          reason: movedReason({
            startTime: next.startTime,
            status: nextStatus!,
            cancelReason: updatePayload.cancelReason ?? current.cancelReason,
          }),
          by: actor.id,
        });
      // Ghi buổi nghỉ ở ô cũ TRƯỚC khi dời: dừng giữa chừng thì buổi thật vẫn nằm ở ô cũ và được
      // ưu tiên hiện, HS không bao giờ mất cả hai.
      await keepOldSlots();
    }

    let updated: SessionDocument | null;
    try {
      updated = await withSlotConflict(() =>
        this.model
          .findOneAndUpdate(
            {
              _id: current._id,
              status: current.status ?? null,
              startTime: current.startTime,
              endTime: current.endTime,
              ...NOT_ARCHIVED,
            },
            updatePayload,
            { new: true },
          )
          .exec(),
      );
      // Yêu cầu khác có thể vừa gỡ buổi nghỉ này vì còn thấy buổi ở ô cũ.
      if (updated) await keepOldSlots();
    } finally {
      if (slotsTouched) await syncMovedSlots(this.model, id);
    }
    if (!updated) return null;

    // NTF-21: giờ HS, PH đang thấy vừa đổi. Yêu cầu dời chưa duyệt thì họ vẫn thấy giờ đã duyệt.
    const shownBefore =
      current.status === SessionStatus.Approved ? current : request;
    const isMoved =
      this.authz.isAdmin(actor) &&
      updated.status === SessionStatus.Approved &&
      !undone &&
      !classChanged &&
      !!shownBefore &&
      (shownBefore.startTime.getTime() !== updated.startTime.getTime() ||
        shownBefore.endTime.getTime() !== updated.endTime.getTime());
    if (isMoved) {
      // GV của buổi nhận kết quả yêu cầu dời rồi.
      await this.notifySessionMoved(updated, shownBefore, !!request);
    }

    // Buổi bù vừa được duyệt, hoặc admin đổi sang buổi bù: báo HS/PH.
    // Khoá có giờ bắt đầu nên duyệt lại cùng giờ không báo trùng.
    if (
      !isMoved &&
      this.authz.isAdmin(actor) &&
      (current.status !== SessionStatus.Approved ||
        current.type !== SessionType.Makeup ||
        new Date(current.startTime).getTime() !== updated.startTime.getTime())
    ) {
      await this.notifyMakeupApproved(updated);
    }

    if (
      request &&
      !classChanged &&
      (undone || updated.status === SessionStatus.Approved)
    ) {
      await this.notifyMoveResult(
        actor,
        updated,
        request,
        undone,
        dto.cancelReason?.trim(),
      );
    } else if (
      this.authz.isAdmin(actor) &&
      current.status === SessionStatus.Pending &&
      (updated.status === SessionStatus.Approved ||
        updated.status === SessionStatus.Cancelled) &&
      dto.status === updated.status
    ) {
      await this.notifyReviewResult(updated);
    }

    // Admin huỷ buổi đã duyệt: báo HS, PH và GV (trước đây không báo ai).
    if (
      this.authz.isAdmin(actor) &&
      current.status === SessionStatus.Approved &&
      updated.status === SessionStatus.Cancelled
    ) {
      await this.notifySessionCancelled(updated);
    }
    return updated;
  }

  /**
   * Yêu cầu dời không được duyệt (hoặc GV rút lại): buổi về giờ đã duyệt. Về dưới dạng nghỉ khi:
   * - taken: ô cũ đã có buổi khác của lớp, hoặc admin đã cho nghỉ ô đó.
   * - past: giờ cũ đã tới mà chưa ai điểm danh. Để là đã duyệt thì cron ghi vắng cả lớp.
   * - busy: GV đã có buổi khác vào giờ cũ (không tính ô lịch cố định chưa tạo buổi).
   * Buổi đã điểm danh thì giữ nguyên là buổi đã học.
   */
  private async undoMove(
    current: { _id: Types.ObjectId; classId?: unknown },
    request: MoveRequest,
    teacherId: unknown,
  ): Promise<UndoneMove> {
    const cancelled = (why: keyof typeof MOVE_REJECTED_REASON) =>
      ({ status: SessionStatus.Cancelled, why }) as const;
    const [attended, others] = await Promise.all([
      this.attendanceModel.exists({
        sessionId: current._id,
        source: { $ne: AttendanceSource.Auto },
      }),
      this.othersInPlace(current, request),
    ]);
    if (attended ? others.sameStart : others.any) return cancelled('taken');
    if (attended) return { status: SessionStatus.Approved };
    if (request.startTime.getTime() <= Date.now()) return cancelled('past');
    const [busy] = await this.conflictsOfTeacher(
      await this.teacherOf(teacherId, current.classId),
      [request],
      // Về lại giờ đã duyệt: lớp đang trùng lịch cố định từ trước thì không vì thế mà mất buổi.
      { exceptSession: current._id, sessionsOnly: true },
    );
    return busy.length > 0
      ? cancelled('busy')
      : { status: SessionStatus.Approved };
  }

  /** Buổi thường khác của lớp ở giờ cũ: đang mở đúng giờ đó, hoặc giữ ô đó (kể cả đã nghỉ). */
  private async othersInPlace(
    current: { _id: Types.ObjectId; classId?: unknown },
    place: MoveRequest,
  ): Promise<{ sameStart: boolean; any: boolean }> {
    const none = { sameStart: false, any: false };
    if (!isRegular(place)) return none;
    const cls = await this.fixedScheduleOf(current.classId);
    if (!cls) return none;
    const others = await this.model
      .find({
        _id: { $ne: current._id },
        classId: current.classId,
        type: SessionType.Regular,
        startTime: { $lt: place.endTime },
        endTime: { $gt: place.startTime },
        ...NOT_ARCHIVED,
      })
      .select('startTime endTime fixedStart status')
      .lean<Array<SlottedSession & { status?: SessionStatus }>>()
      .exec();
    const sameStart = others.some(
      (s) =>
        s.status !== SessionStatus.Cancelled &&
        s.startTime.getTime() === place.startTime.getTime(),
    );
    const slots = heldSlotsOf(cls, place);
    return {
      sameStart,
      any:
        sameStart ||
        others.some((s) => slots.some((slot) => holdsSlot(cls, s, slot))),
    };
  }

  private async fixedScheduleOf(
    classId: unknown,
  ): Promise<FixedScheduleClass | null> {
    if (!classId) return null;
    return this.classModel
      .findById(classId, { schedule: 1, startDate: 1, endDate: 1 })
      .lean<FixedScheduleClass>()
      .exec();
  }

  /**
   * Ô cố định bị bỏ trống khi buổi thường đổi giờ, cần ghi buổi nghỉ ngay (`leave`). GV xin dời mà
   * chưa duyệt thì chưa bỏ ô nào; duyệt rồi thì ô bị bỏ là ô của giờ đã duyệt trước đó, không tính
   * các giờ GV xin rồi đổi ý.
   */
  private async slotsLeftBy(
    current: SlottedSession & {
      _id: Types.ObjectId;
      classId?: unknown;
      type?: SessionType;
      status?: SessionStatus;
      moveRequest?: MoveRequest;
    },
    next: TimeRange & { classId?: unknown; type?: SessionType },
    nextStatus?: SessionStatus,
  ): Promise<{
    cls: FixedScheduleClass;
    leave: TimeRange[];
    /** Giờ của ô gốc nếu buổi vẫn còn trong ô mà lệch giờ. */
    fixedStart: Date | null;
  }> {
    const cls =
      current.classId && sameId(current.classId, next.classId)
        ? await this.fixedScheduleOf(current.classId)
        : null;
    if (!cls) return { cls: {}, leave: [], fixedStart: null };
    const isLeft = (slot: TimeRange) => !rangesOverlap(slot, next);
    const place = current.moveRequest ?? current;
    let home: TimeRange | null = null;
    if (isRegular(next) && fixedSlotsOf(cls, next).length > 0) {
      const own = isRegular(place) ? ownSlotOf(cls, place) : null;
      home =
        own && !isLeft(own)
          ? own
          : // Dời về lại ô đã rời đi.
            closestSlot(
              await this.model
                .find({ oldSlotOf: current._id, classId: current.classId })
                .select('startTime endTime')
                .lean<TimeRange[]>()
                .exec(),
              next,
            );
    }
    const fixedStart =
      home && home.startTime.getTime() !== next.startTime.getTime()
        ? home.startTime
        : null;

    // Buổi đã duyệt hoặc đã nghỉ mà bị huỷ cùng lúc dời: ô cũ cũng nghỉ.
    const settled =
      nextStatus === SessionStatus.Approved ||
      (nextStatus === SessionStatus.Cancelled &&
        current.status !== SessionStatus.Pending);
    // Buổi GV tạo còn chờ duyệt thì chưa giữ ô nào.
    const official =
      !!current.moveRequest || current.status !== SessionStatus.Pending;
    const leave =
      settled && official && isRegular(place)
        ? heldSlotsOf(cls, place).filter(isLeft)
        : [];
    return { cls, leave, fixedStart };
  }

  /**
   * POST /sessions/skip-occurrence (chỉ admin): cho lớp nghỉ 1 buổi trong lịch cố định.
   * - Ô (lớp, ngày, giờ bắt đầu) đã có buổi thường đang hoạt động → chuyển sang cancelled (kể cả
   *   buổi đã xê dịch trong ô). Buổi đã bắt đầu hoặc đã điểm danh → 409.
   * - Chưa có → tạo buổi thường rồi huỷ ngay, để HS/PH/GV và lượt quét điểm danh thấy buổi nghỉ.
   * - Gọi lại khi ô đã nghỉ → trả buổi đã huỷ, không tạo thêm, không báo lại.
   * Nguyên tử nhờ unique index buổi thường đang hoạt động (uniq_active_regular_session_slot):
   * 2 request song song không thể cùng chèn buổi mới cho 1 ô.
   * Khôi phục: PATCH /sessions/:id {status: "approved"} (có kiểm trùng ô).
   */
  async skipOccurrence(actor: Actor, dto: SkipOccurrenceDto) {
    const classId = new Types.ObjectId(dto.classId);
    const cls = await this.classModel
      .findById(classId, {
        schedule: 1,
        startDate: 1,
        endDate: 1,
        archivedAt: 1,
      })
      .lean<Pick<
        ClassEntity,
        'schedule' | 'startDate' | 'endDate' | 'archivedAt'
      > | null>()
      .exec();
    if (!cls) this.notFound();
    assertNotArchived('class', cls);

    const slot = normalizeTimeKey(dto.startTime);
    let start: Date | null = null;
    try {
      start = slot ? vnDateTime(dto.date, slot) : null;
    } catch {
      start = null;
    }
    // Ngày không có thật (VD 2026-02-30) thì vnDateTime tràn sang ngày khác.
    const realDate = !!start && vnDateKey(start) === dto.date;
    const sched = realDate
      ? (cls.schedule ?? []).find(
          (s) =>
            Number(s.dayOfWeek) === vnDayOfWeek(dto.date) &&
            normalizeTimeKey(s.startTime) === slot,
        )
      : undefined;
    const endSlot = sched ? normalizeTimeKey(sched.endTime) : null;
    const notInSchedule = () =>
      new BadRequestException({
        statusCode: 400,
        code: SESSION_ERROR.NOT_IN_SCHEDULE,
        message: 'Ngày giờ này không có trong lịch cố định của lớp.',
      });
    if (!start || !slot || !realDate || (sched && !endSlot)) {
      throw notInSchedule();
    }
    const alreadyHeld = () =>
      new ConflictException({
        statusCode: 409,
        code: SESSION_ERROR.ALREADY_HELD,
        message: ALREADY_HELD_MESSAGE,
      });
    const now = new Date();
    if (sched && start <= now) throw alreadyHeld();

    const slotEnd = endSlot ? vnDateTime(dto.date, endSlot) : start;
    const isStart = (time?: Date) => time?.getTime() === start.getTime();
    /**
     * Buổi thường của ô, buổi đúng giờ trước. Buổi đã xê dịch (ô 18:00, buổi 18:30) vẫn là của ô đó,
     * nhưng buổi của ca kế bên lấn sang vài phút thì không. Gửi giờ của buổi đã xê dịch cũng được.
     */
    const sessionsInSlot = async () => {
      const rows = await this.model
        .find({
          classId,
          type: SessionType.Regular,
          // Ô có giờ kết thúc không sau giờ bắt đầu (qua nửa đêm, gõ nhầm) thì chỉ khớp đúng giờ.
          $or: [
            { startTime: start },
            { startTime: { $lt: slotEnd }, endTime: { $gt: start } },
          ],
          ...NOT_ARCHIVED,
        })
        .select('startTime endTime fixedStart status +moveRequest')
        .lean<
          Array<
            SlottedSession & {
              _id: Types.ObjectId;
              status?: SessionStatus;
              moveRequest?: MoveRequest;
            }
          >
        >()
        .exec();
      const own = rows.filter((s) =>
        sched
          ? isStart(s.startTime) || isStart(ownSlotOf(cls, s)?.startTime)
          : isStart(s.startTime) && ownSlotOf(cls, s) !== null,
      );
      return [
        ...own.filter((s) => isStart(s.startTime)),
        ...own.filter((s) => !isStart(s.startTime)),
      ];
    };

    for (let attempt = 0; attempt < WRITE_MAX_ATTEMPTS; attempt++) {
      const own = await sessionsInSlot();
      if (!sched && own.length === 0) throw notInSchedule();
      const active = own.filter((s) => s.status !== SessionStatus.Cancelled);
      if (
        active.some((s) => s.startTime <= now) ||
        (own.length > 0 &&
          (await this.attendanceModel.exists({
            sessionId: { $in: own.map((s) => s._id) },
          })))
      ) {
        throw alreadyHeld();
      }

      // Ô đã nghỉ từ trước (gọi lại): không tạo thêm, không báo lại.
      if (active.length === 0 && own.length > 0) {
        return this.model.findById(own[0]._id).exec();
      }
      // Chưa có buổi nào: chèn buổi đã duyệt (unique index chặn chèn trùng), vòng sau huỷ như buổi thật.
      if (active.length === 0) {
        try {
          await this.model
            .updateOne(
              {
                classId,
                dateKey: dto.date,
                slotKey: slot,
                type: SessionType.Regular,
                ...NOT_ARCHIVED,
              },
              {
                $setOnInsert: {
                  startTime: start,
                  endTime: slotEnd,
                  ...initialApproval(actor.id, true),
                  createdBy: new Types.ObjectId(actor.id),
                  ...(sched?.room ? { room: sched.room } : {}),
                },
              },
              { upsert: true },
            )
            .exec();
        } catch (error) {
          // Request song song vừa chèn buổi cho ô này: vòng sau sẽ thấy buổi đó.
          if (!isDuplicateKeyError(error)) throw error;
        }
        continue;
      }

      let result: SessionDocument | null = null;
      for (const s of active) {
        // GV xin dời trong chính ô này: nghỉ ở giờ đã duyệt. Xin dời từ ô khác tới thì ô kia vẫn học.
        const wasHere =
          s.moveRequest && isStart(ownSlotOf(cls, s.moveRequest)?.startTime);
        const before = await this.model
          .findOneAndUpdate(
            {
              _id: s._id,
              startTime: s.startTime,
              status: { $ne: SessionStatus.Cancelled },
              ...NOT_ARCHIVED,
            },
            {
              ...(wasHere
                ? backToApprovedTime(s.moveRequest)
                : { $unset: { moveRequest: 1 } }),
              status: SessionStatus.Cancelled,
              cancelReason: dto.reason,
              cancelledBy: new Types.ObjectId(actor.id),
              cancelledAt: new Date(),
            },
          )
          .exec();
        // Vừa bị dời hoặc đã nghỉ bởi yêu cầu khác: bên đó đã báo.
        if (!before) continue;
        await syncMovedSlots(this.model, before._id);
        const cancelled = await this.model.findById(before._id).exec();
        // Buổi chờ duyệt không hiện cho HS, PH: họ đang thấy ô lịch cố định, nên báo theo giờ của ô.
        if (cancelled) {
          const seen =
            before.status === SessionStatus.Approved ? null : ownSlotOf(cls, s);
          await this.notifySessionCancelled(cancelled, seen ?? cancelled);
        }
        result ??= cancelled;
      }
      if (result) return result;
    }
    throw sessionBusy();
  }

  /**
   * Buổi đã duyệt bị huỷ (admin cho nghỉ): báo HS, PH của lớp và GV của buổi.
   * Chỉ báo buổi chưa bắt đầu. Khoá: session:cancelled:<sessionId>:<studentId | teacherId>.
   * Lỗi chỉ ghi log, không làm hỏng thao tác huỷ.
   */
  private async notifySessionCancelled(
    session: SessionDocument,
    time: TimeRange = session,
    /** GV đã được báo bằng thông báo khác. */
    skipTeacher = false,
  ): Promise<number> {
    if (
      session.status !== SessionStatus.Cancelled ||
      new Date(time.startTime).getTime() <= Date.now()
    ) {
      return 0;
    }
    const classId = toIdString(session.classId);
    if (!classId) return 0;
    let created = 0;
    try {
      const sessionId = session._id.toString();
      const start = new Date(time.startTime);
      const cls = await this.classModel
        .findById(classId, { name: 1, teacherId: 1 })
        .lean<{ name?: string; teacherId?: unknown }>()
        .exec();
      const reason = session.cancelReason?.trim();
      const body =
        `${cls?.name ? `Lớp ${cls.name} ` : 'Lớp '}nghỉ buổi ` +
        `${vnTimeKey(start)}–${vnTimeKey(time.endTime)} ngày ${formatVnDate(start)}.` +
        `${reason ? ` Lý do: ${reason}` : ''}`;
      const content = {
        title: 'Lớp nghỉ học',
        body,
        type: 'warning',
        link: SCHEDULE_LINK,
      };

      const targets: Array<{
        userId: string;
        studentId?: string;
        key: string;
      }> = (
        await findClassRecipients(this.classModel, this.userModel, classId)
      ).map((r) => ({ ...r, key: r.studentId }));
      const teacherId =
        toIdString(session.teacherId) ?? toIdString(cls?.teacherId);
      if (teacherId && !skipTeacher) {
        targets.push({ userId: teacherId, key: teacherId });
      }

      for (const t of targets) {
        const key = sessionNotificationKey.cancelled(sessionId, t.key);
        try {
          const ok = await this.notifications.createOnce(
            {
              ...content,
              userId: t.userId,
              ...(t.studentId ? { studentId: t.studentId } : {}),
            },
            key,
          );
          if (ok) created++;
        } catch (error) {
          this.logger.warn(
            `Không tạo được thông báo ${key} cho ${t.userId}: ${(error as Error).message}`,
          );
        }
      }
    } catch (error) {
      this.logger.warn(
        `Không gửi được thông báo lớp nghỉ: ${(error as Error).message}`,
      );
    }
    return created;
  }

  /**
   * Báo GV của buổi khi admin duyệt / không duyệt buổi đang chờ.
   * Dedupe theo buổi + trạng thái. Lỗi chỉ ghi log, không làm hỏng PATCH.
   */
  private async notifyReviewResult(session: SessionDocument): Promise<void> {
    try {
      const sessionId = session._id.toString();
      const cls = session.classId
        ? await this.classModel
            .findById(session.classId, { name: 1, teacherId: 1 })
            .lean<{ name?: string; teacherId?: unknown }>()
            .exec()
        : null;
      const teacherId =
        toIdString(session.teacherId) ?? toIdString(cls?.teacherId);
      if (!teacherId) return;

      const label = [
        'Buổi',
        cls?.name,
        `${vnTimeKey(session.startTime)} ${formatVnDate(session.startTime)}`,
      ]
        .filter(Boolean)
        .join(' ');
      const approved = session.status === SessionStatus.Approved;
      const reason = session.cancelReason?.trim();
      await this.notifications.createOnce(
        {
          userId: teacherId,
          title: approved
            ? 'Buổi học đã được duyệt'
            : 'Buổi học không được duyệt',
          body: approved
            ? `${label} đã được duyệt.`
            : `${label} không được duyệt.${reason ? ` Lý do: ${reason}` : ''}`,
          type: approved ? 'success' : 'warning',
          // Buổi bù / kiểm tra mở màn "Yêu cầu học bù" của GV; buổi thường mở lịch.
          link:
            session.type === SessionType.Makeup ||
            session.type === SessionType.Exam
              ? MAKEUP_REQUESTS_LINK
              : SCHEDULE_LINK,
        },
        `session:${sessionId}:${session.status}`,
      );
    } catch (error) {
      this.logger.warn(
        `Không gửi được thông báo duyệt buổi: ${(error as Error).message}`,
      );
    }
  }

  /**
   * Kết quả yêu cầu dời buổi: báo GV của buổi và người xin dời. Buổi phải nghỉ mà cần xếp bù thì
   * báo cả admin. Buổi sắp tới phải nghỉ vì GV bận thì báo thêm HS, PH: họ đang thấy vẫn học.
   * Mỗi yêu cầu dời báo một lần. Lỗi chỉ ghi log, không làm hỏng PATCH.
   */
  private async notifyMoveResult(
    actor: Actor,
    session: SessionDocument,
    request: MoveRequest,
    undone: UndoneMove | null,
    note?: string,
  ): Promise<void> {
    const why =
      undone?.status === SessionStatus.Cancelled ? undone.why : undefined;
    if (why === 'busy')
      await this.notifySessionCancelled(session, session, true);
    try {
      const cls = session.classId
        ? await this.classModel
            .findById(session.classId, { name: 1, teacherId: 1 })
            .lean<{ name?: string; teacherId?: unknown }>()
            .exec()
        : null;
      const when = (time: Date) =>
        `${vnTimeKey(time)} ngày ${formatVnDate(time)}`;
      const label = ['Buổi', cls?.name, when(request.startTime)]
        .filter(Boolean)
        .join(' ');
      const withdrawn = !!undone && !this.authz.isAdmin(actor);
      const becauseOf = {
        past: 'giờ cũ đã qua mà chưa điểm danh',
        busy: 'giáo viên đã có lịch khác vào giờ cũ',
        taken: 'giờ cũ đã có buổi khác hoặc đã cho nghỉ',
      };
      const makeup =
        why === 'past' || why === 'busy' ? ' Cần xếp buổi bù.' : '';
      const outcome = !undone
        ? `${label} được dời sang ${when(session.startTime)}.`
        : why
          ? `${label} chuyển thành nghỉ vì ${becauseOf[why]}.${makeup}`
          : `${label} giữ nguyên giờ cũ.`;
      const dedupeKey = `session:${session._id.toString()}:move:${new Date(request.requestedAt).toISOString()}:${session.status}`;

      const teachers = new Set(
        [
          toIdString(session.teacherId) ?? toIdString(cls?.teacherId),
          toIdString(request.requestedBy),
        ].filter((id): id is string => !!id && !sameId(id, actor.id)),
      );
      for (const userId of teachers) {
        await this.notifications.createOnce(
          {
            userId,
            title: !undone
              ? 'Yêu cầu dời buổi đã được duyệt'
              : withdrawn
                ? 'Yêu cầu dời buổi đã được rút'
                : 'Yêu cầu dời buổi không được duyệt',
            body: `${outcome}${undone && note ? ` Lý do: ${note}` : ''}`,
            type: undone ? 'warning' : 'success',
            link: SCHEDULE_LINK,
          },
          dedupeKey,
        );
      }
      if (makeup) {
        await this.notifications.notifyAdmins(
          {
            title: 'Cần xếp buổi bù',
            body: `${withdrawn ? 'Giáo viên rút yêu cầu dời giờ' : 'Yêu cầu dời giờ không được duyệt'}. ${outcome}`,
            type: 'warning',
          },
          { dedupeKey },
        );
      }
    } catch (error) {
      this.logger.warn(
        `Không gửi được thông báo kết quả dời buổi: ${(error as Error).message}`,
      );
    }
  }

  /**
   * Buổi bù đã duyệt và chưa diễn ra: báo HS và PH của lớp ("Lịch học bù").
   * Báo cả GV của buổi nếu GV không phải người gửi yêu cầu (GV gửi thì đã nhận thông báo duyệt).
   * Khoá: session:makeup:<sessionId>:<startTime ISO>:<studentId | teacherId>.
   * Lỗi chỉ ghi log, không làm hỏng thao tác lưu buổi.
   */
  private async notifyMakeupApproved(
    session: SessionDocument,
  ): Promise<number> {
    if (
      session.type !== SessionType.Makeup ||
      session.status !== SessionStatus.Approved ||
      new Date(session.startTime).getTime() <= Date.now()
    ) {
      return 0;
    }
    const classId = toIdString(session.classId);
    if (!classId) return 0;
    let created = 0;
    try {
      const sessionId = session._id.toString();
      const start = new Date(session.startTime);
      const cls = await this.classModel
        .findById(classId, { name: 1, teacherId: 1 })
        .lean<{ name?: string; teacherId?: unknown }>()
        .exec();
      const room = session.room?.trim();
      const body =
        `${cls?.name ? `Lớp ${cls.name}: ` : ''}học bù ` +
        `${vnTimeKey(start)}–${vnTimeKey(session.endTime)} ngày ${formatVnDate(start)}` +
        `${room ? `, phòng ${room}` : ''}.`;
      const content = {
        title: 'Lịch học bù',
        body,
        type: 'info',
        link: SCHEDULE_LINK,
      };

      const targets: Array<{
        userId: string;
        studentId?: string;
        key: string;
      }> = (
        await findClassRecipients(this.classModel, this.userModel, classId)
      ).map((r) => ({ ...r, key: r.studentId }));
      const teacherId =
        toIdString(session.teacherId) ?? toIdString(cls?.teacherId);
      if (teacherId && !sameId(teacherId, session.createdBy)) {
        targets.push({ userId: teacherId, key: teacherId });
      }

      for (const t of targets) {
        const key = sessionNotificationKey.makeupApproved(
          sessionId,
          start,
          t.key,
        );
        try {
          const ok = await this.notifications.createOnce(
            {
              ...content,
              userId: t.userId,
              ...(t.studentId ? { studentId: t.studentId } : {}),
            },
            key,
          );
          if (ok) created++;
        } catch (error) {
          this.logger.warn(
            `Không tạo được thông báo ${key} cho ${t.userId}: ${(error as Error).message}`,
          );
        }
      }
    } catch (error) {
      this.logger.warn(
        `Không gửi được thông báo học bù: ${(error as Error).message}`,
      );
    }
    return created;
  }

  /**
   * NTF-21: buổi đã duyệt, sắp học, vừa đổi ngày giờ: báo HS, PH của lớp và GV của buổi.
   * Lỗi chỉ ghi log, không làm hỏng thao tác dời.
   */
  private async notifySessionMoved(
    session: SessionDocument,
    from: TimeRange,
    skipTeacher: boolean,
  ): Promise<void> {
    const classId = toIdString(session.classId);
    if (!classId || session.startTime.getTime() <= Date.now()) return;
    try {
      const sessionId = session._id.toString();
      const savedAt =
        (session.get('updatedAt') as Date | undefined) ?? new Date();
      const cls = await this.classModel
        .findById(classId, { name: 1 })
        .lean()
        .exec();
      const body = sessionMovedBody(cls?.name, from, session, session.room);
      // Mở lịch đúng ngày mới, kể cả khi buổi dời sang tuần khác.
      const link = `${SCHEDULE_LINK}?date=${vnDateKey(session.startTime)}`;
      const targets = await this.movedTargets(session, skipTeacher);
      await this.notifications.createManyOnce(
        targets.map(({ userId, studentId, key }) => ({
          dto: {
            userId,
            ...(studentId ? { studentId } : {}),
            title: SESSION_MOVED_TITLE,
            body,
            type: 'info',
            link,
          },
          dedupeKey: sessionNotificationKey.moved(sessionId, savedAt, key),
        })),
      );
    } catch (error) {
      this.logger.warn(
        `Không gửi được thông báo đổi lịch: ${(error as Error).message}`,
      );
    }
  }

  private async movedTargets(
    session: { classId?: unknown; teacherId?: unknown },
    skipTeacher: boolean,
  ) {
    const classId = toIdString(session.classId)!;
    const [recipients, cls] = await Promise.all([
      findClassRecipients(this.classModel, this.userModel, classId),
      this.classModel.findById(classId, { teacherId: 1 }).lean().exec(),
    ]);
    return scheduleNoticeTargets(
      recipients,
      skipTeacher
        ? null
        : (toIdString(session.teacherId) ?? toIdString(cls?.teacherId)),
    );
  }

  /**
   * Số người sẽ nhận nếu dời buổi này, hoặc duyệt yêu cầu dời của GV (GV đã nhận kết quả riêng nên
   * không tính). Buổi đã nghỉ hoặc chưa từng được duyệt thì không báo ai.
   */
  async notifyPreview(id: string): Promise<NotifyPreview> {
    if (!isObjectIdString(id)) this.notFound();
    const session = await this.model
      .findById(id)
      .select('classId teacherId status +moveRequest')
      .lean()
      .exec();
    if (!session) this.notFound();
    const asked =
      session.status === SessionStatus.Pending && !!session.moveRequest;
    const isShown = session.status === SessionStatus.Approved || asked;
    return countTargets(
      isShown && session.classId ? await this.movedTargets(session, asked) : [],
    );
  }

  /** GET /sessions/:id: admin, GV của lớp/GV dạy thay, HS/PH thuộc lớp (HS/PH chỉ thấy tên). */
  async findByIdForActor(actor: Actor, id: string) {
    if (!isObjectIdString(id)) this.notFound();
    const raw = await this.model
      .findById(id, { classId: 1, teacherId: 1 })
      .lean()
      .exec();
    if (!raw || !(await this.canViewSession(actor, raw))) this.notFound();
    if (this.isStaff(actor)) {
      const doc = await this.findById(id);
      if (this.authz.isAdmin(actor)) return doc;
      // Lý do và người lưu trữ là ghi chú nội bộ của admin.
      doc.set({ archivedBy: undefined, archiveReason: undefined });
      return doc;
    }

    const session = await this.model
      .findById(id)
      .populate(LIMITED_CLASS_POPULATE)
      .populate('teacherId', 'name')
      .select('-createdBy -approvedBy -cancelledBy -archivedBy -archiveReason')
      .exec();
    if (!session) this.notFound();
    return session;
  }

  async findById(id: string) {
    const session = await this.model
      .findById(id)
      .populate({
        path: 'classId',
        select: 'name subject teacherId studentIds',
        populate: {
          path: 'teacherId',
          select: 'name email subjects',
        },
      })
      .select('+moveRequest')
      .populate('teacherId', 'name email subjects')
      .populate('createdBy', 'name email')
      .populate('approvedBy', 'name email')
      .populate(MOVE_REQUEST_POPULATE)
      .exec();

    if (!session) throw new NotFoundException('Không tìm thấy buổi học');
    return session;
  }
}
