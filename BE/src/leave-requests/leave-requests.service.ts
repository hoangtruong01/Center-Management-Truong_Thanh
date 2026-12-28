import {
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model, Types } from 'mongoose';
import { AttendanceService } from '../attendance/attendance.service';
import { Branch, BranchDocument } from '../branches/schemas/branch.schema';
import { ClassDocument, ClassEntity } from '../classes/schemas/class.schema';
import { NOT_ARCHIVED, assertNotArchived } from '../common/archive/archive';
import {
  AccessPolicyService,
  Actor,
  NOT_FOUND_MESSAGE,
  isObjectIdString,
  sameId,
  toIdString,
} from '../common/authz';
import { UserRole } from '../common/enums/role.enum';
import type { Page } from '../common/pagination/page-query';
import { Session, SessionDocument } from '../sessions/schemas/session.schema';
import { User, UserDocument } from '../users/schemas/user.schema';
import { isDuplicateKeyError } from '../utils/mongo-errors';
import {
  addDaysToDateKey,
  formatVnDate,
  vnDateKey,
  vnDateTime,
  vnTimeKey,
} from '../utils/vn-time';
import {
  CreateLeaveRequestDto,
  LeaveLessonDto,
  LeaveLessonsQueryDto,
  ListLeaveRequestsDto,
  RejectLeaveRequestDto,
} from './dto/leave-request.dto';
import {
  LEAVE_ERROR,
  LeaveErrorCode,
  badLeave,
  leaveConflict,
} from './leave-errors';
import { LeaveImagesService, leaveImageView } from './leave-images.service';
import {
  Lesson,
  LessonClass,
  LessonSession,
  findLeaveLesson,
  lessonsOf,
  loadLessonSessions,
} from './leave-lessons';
import { LeaveNotificationsService } from './leave-notifications.service';
import type { LeaveRow } from './leave-lookup.service';
import { LeaveImage, LeaveImageDocument } from './schemas/leave-image.schema';
import {
  LeaveReason,
  LeaveRequest,
  LeaveRequestDocument,
  LeaveStatus,
} from './schemas/leave-request.schema';

/** Từ buổi đầu tới buổi cuối của một lần gửi, tính cả hai đầu. */
const LEAVE_MAX_DAYS = 14;
/** Đủ cho lịch tháng hiện 6 tuần. */
const LESSONS_RANGE_MAX_DAYS = 45;
/** Nhận đơn muộn nhất chừng này sau khi buổi bắt đầu. */
const LATE_LIMIT_MS = 2 * 3600 * 1000;

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;
const CLASS_FIELDS =
  'name teacherId branchId studentIds schedule startDate endDate status';

type ClassRow = LessonClass & {
  name: string;
  teacherId?: Types.ObjectId;
  branchId?: Types.ObjectId;
};
type UserRow = { _id: Types.ObjectId; name: string } & Partial<
  Pick<User, 'phone' | 'role'>
>;
type NamedRow = { _id: Types.ObjectId; name: string };
type LessonRef = { classId: string; startTime: Date };

export type QueueRef = { _id: Types.ObjectId; createdAt: Date };

export type LessonState = 'active' | 'cancelled' | 'moved';
export type BlockedReason =
  | 'TOO_LATE'
  | 'CANCELLED'
  | 'HAS_REQUEST'
  | 'NOT_APPROVED';

export interface PersonRef {
  _id: string;
  name: string;
}

/** Đơn trả cho client. Trường người gọi không được xem thì null hoặc rỗng. */
export interface LeaveRequestView {
  _id: string;
  status: LeaveStatus;
  student: PersonRef | null;
  class: PersonRef | null;
  branch: PersonRef | null;
  teacher: PersonRef | null;
  sender: (PersonRef & { phone: string | null }) | null;
  lessons: Array<{
    startTime: Date;
    endTime: Date;
    sessionId: string | null;
    state: LessonState;
  }>;
  reason: LeaveReason;
  note: string | null;
  images: Array<ReturnType<typeof leaveImageView>>;
  createdAt?: Date;
  reviewedBy: (PersonRef & { role: string }) | null;
  reviewedAt: Date | null;
  rejectReason: string | null;
  canCancel: boolean;
  canReview: boolean;
}

/** Một buổi trong GET /leave-requests/lessons. */
export interface LeaveLessonView {
  classId: string;
  className: string;
  teacherName: string | null;
  room: string | null;
  startTime: Date;
  endTime: Date;
  sessionId: string | null;
  type: string;
  canRequest: boolean;
  blockedReason: BlockedReason | null;
  leave: {
    requestId: string;
    status: LeaveStatus;
    reason: LeaveReason;
  } | null;
}

const idOf = (id: unknown): string | null => toIdString(id);
const person = (row?: NamedRow | null): PersonRef | null =>
  row ? { _id: String(row._id), name: row.name } : null;
const isActive = (status: LeaveStatus) =>
  status === LeaveStatus.Pending || status === LeaveStatus.Approved;
const whenOf = (time: Date) => `${vnTimeKey(time)} ngày ${formatVnDate(time)}`;

const LESSON_MESSAGE = {
  [LEAVE_ERROR.LESSON_UNAVAILABLE]:
    'đã nghỉ, đã dời hoặc không còn trong lịch. Hãy tải lại lịch học',
  [LEAVE_ERROR.TOO_LATE]:
    'đã bắt đầu quá 2 giờ, không gửi đơn được nữa. Hãy liên hệ trung tâm',
  [LEAVE_ERROR.DUPLICATE]: 'đã có đơn xin nghỉ đang chờ hoặc đã duyệt',
};
type LessonErrorCode = keyof typeof LESSON_MESSAGE;

const lessonConflict = (code: LessonErrorCode, lessons: LessonRef[]) =>
  leaveConflict(
    code as LeaveErrorCode,
    `Buổi ${lessons.map((l) => whenOf(l.startTime)).join(', ')} ${LESSON_MESSAGE[code]}.`,
    {
      lessons: lessons.map(({ classId, startTime }) => ({
        classId,
        startTime,
      })),
    },
  );

/** Đơn xin nghỉ học (ATT-01): phụ huynh gửi, giáo viên của lớp hoặc admin duyệt. */
@Injectable()
export class LeaveRequestsService implements OnApplicationBootstrap {
  private readonly logger = new Logger(LeaveRequestsService.name);

  constructor(
    @InjectModel(LeaveRequest.name)
    private readonly model: Model<LeaveRequestDocument>,
    @InjectModel(LeaveImage.name)
    private readonly imageModel: Model<LeaveImageDocument>,
    @InjectModel(ClassEntity.name)
    private readonly classModel: Model<ClassDocument>,
    @InjectModel(Session.name)
    private readonly sessionModel: Model<SessionDocument>,
    @InjectModel(User.name)
    private readonly userModel: Model<UserDocument>,
    @InjectModel(Branch.name)
    private readonly branchModel: Model<BranchDocument>,
    private readonly images: LeaveImagesService,
    private readonly attendance: AttendanceService,
    private readonly notices: LeaveNotificationsService,
    private readonly authz: AccessPolicyService,
  ) {}

  /**
   * Production tắt autoIndex. Hai collection này mới, chưa có dữ liệu cũ bị trùng, nên tự tạo index
   * ngay khi khởi động. Lỗi thì ghi log, server vẫn chạy.
   */
  async onApplicationBootstrap(): Promise<void> {
    // Script chạy trên database thật đặt biến này để không tạo collection.
    if (process.env.MONGO_AUTO_CREATE === 'false') return;
    for (const model of [this.model, this.imageModel]) {
      try {
        await model.createIndexes();
      } catch (error) {
        this.logger.error(
          `Chưa tạo được index của ${model.collection.name}: ${(error as Error).message}`,
        );
      }
    }
  }

  // ==================== BUỔI CHỌN ĐƯỢC ====================

  /** Các buổi của một học sinh trong khoảng ngày, kèm đơn và lý do không gửi được đơn. */
  async lessons(
    actor: Actor,
    query: LeaveLessonsQueryDto,
    now: Date = new Date(),
  ): Promise<LeaveLessonView[]> {
    const { from, to } = this.dateRange(query);
    const studentId =
      query.studentId ??
      (actor.role === UserRole.Student ? actor.id : undefined);
    if (!studentId) this.notFound();
    await this.authz.assertCanViewStudent(actor, studentId);

    const classes = await this.classesOfStudent(studentId);
    const [sessions, leaves] = await Promise.all([
      this.sessionsOf(classes, from, to),
      this.leavesOn(studentId, from, to),
    ]);
    const teachers = await this.usersById([
      ...classes.map((c) => c.teacherId),
      ...sessions.map((s) => s.teacherId),
    ]);
    const canSend = actor.role === UserRole.Parent;
    return classes
      .flatMap((cls) => {
        const lessons = lessonsOf(cls, sessions, from, to);
        const leaveOf = this.leavesByLesson(
          leaves.filter((l) => sameId(l.classId, cls._id)),
          lessons,
        );
        return lessons.map((lesson): LeaveLessonView => {
          const leave = leaveOf.get(lesson);
          const blockedReason = this.blockedReason(
            lesson,
            !!leave && isActive(leave.status),
            now,
          );
          const teacherId = lesson.session?.teacherId ?? cls.teacherId;
          return {
            classId: String(cls._id),
            className: cls.name,
            teacherName: teachers.get(String(teacherId))?.name ?? null,
            room: lesson.room ?? null,
            startTime: lesson.startTime,
            endTime: lesson.endTime,
            sessionId: idOf(lesson.session?._id),
            type: lesson.type,
            canRequest: canSend && !blockedReason,
            blockedReason,
            leave: leave
              ? {
                  requestId: String(leave._id),
                  status: leave.status,
                  reason: leave.reason,
                }
              : null,
          };
        });
      })
      .sort((a, b) => +a.startTime - +b.startTime);
  }

  private dateRange({ from, to }: LeaveLessonsQueryDto) {
    const valid = (day?: string): day is string => {
      if (!day || !DATE_KEY.test(day)) return false;
      const time = vnDateTime(day);
      // Ngày không có thật (30/02) bị đổi sang ngày khác.
      return !Number.isNaN(+time) && vnDateKey(time) === day;
    };
    if (
      !valid(from) ||
      !valid(to) ||
      from > to ||
      to > addDaysToDateKey(from, LESSONS_RANGE_MAX_DAYS - 1)
    ) {
      throw badLeave(
        LEAVE_ERROR.INVALID_RANGE,
        `Khoảng ngày không hợp lệ (YYYY-MM-DD, tối đa ${LESSONS_RANGE_MAX_DAYS} ngày)`,
      );
    }
    return { from, to };
  }

  private blockedReason(
    lesson: Lesson,
    hasRequest: boolean,
    now: Date,
  ): BlockedReason | null {
    if (lesson.off) return 'CANCELLED';
    if (hasRequest) return 'HAS_REQUEST';
    if (lesson.unapproved) return 'NOT_APPROVED';
    if (+now - +lesson.startTime > LATE_LIMIT_MS) return 'TOO_LATE';
    return null;
  }

  /** Đơn ứng với mỗi buổi. Buổi có nhiều đơn: lấy đơn còn hiệu lực, không có thì đơn mới nhất. */
  private leavesByLesson(leaves: LeaveRow[], lessons: Lesson[]) {
    const result = new Map<Lesson, LeaveRow>();
    for (const leave of leaves) {
      for (const item of leave.lessons) {
        const lesson = findLeaveLesson(item, lessons);
        if (!lesson) continue;
        const current = result.get(lesson);
        if (!current || (isActive(leave.status) && !isActive(current.status))) {
          result.set(lesson, leave);
        }
      }
    }
    return result;
  }

  // ==================== GỬI ĐƠN ====================

  /** Mỗi lớp một đơn. Một buổi không nhận được thì không tạo đơn nào. */
  async create(
    actor: Actor,
    dto: CreateLeaveRequestDto,
    now: Date = new Date(),
  ): Promise<{ requests: LeaveRequestView[] }> {
    const note = dto.note?.trim();
    if (!(await this.authz.isParentOf(actor, dto.studentId))) this.notFound();
    if (dto.lessons.length === 0) {
      throw badLeave(
        LEAVE_ERROR.NO_LESSONS,
        'Hãy chọn ít nhất một buổi xin nghỉ',
      );
    }
    if (dto.reason === LeaveReason.Other && !note) {
      throw badLeave(LEAVE_ERROR.NOTE_REQUIRED, 'Hãy ghi rõ lý do xin nghỉ');
    }
    const days = dto.lessons.map((l) => vnDateKey(l.startTime)).sort();
    const [from, to] = [days[0], days[days.length - 1]];
    if (to > addDaysToDateKey(from, LEAVE_MAX_DAYS - 1)) {
      throw badLeave(
        LEAVE_ERROR.TOO_LONG,
        `Mỗi lần gửi đơn tối đa ${LEAVE_MAX_DAYS} ngày`,
      );
    }
    const student = await this.userModel
      .findOne({ _id: dto.studentId, role: UserRole.Student })
      .select('archivedAt')
      .lean()
      .exec();
    if (!student) this.notFound();
    assertNotArchived('user', student);

    const picked = await this.pickLessons(dto, from, to, now);
    const studentId = new Types.ObjectId(dto.studentId);
    const submissionId = new Types.ObjectId();
    const imageIds = await this.images.claim(
      actor,
      dto.imageIds ?? [],
      submissionId,
    );
    const docs = [...picked].map(([cls, lessons]) => ({
      _id: new Types.ObjectId(),
      studentId,
      classId: cls._id,
      senderId: new Types.ObjectId(actor.id),
      lessons: lessons.map((l) => ({
        startTime: l.startTime,
        endTime: l.endTime,
        lessonKey: l.lessonKey,
        sessionId: l.session?._id ?? null,
      })),
      reason: dto.reason,
      ...(note ? { note } : {}),
      imageIds,
      status: LeaveStatus.Pending,
      active: true,
    }));
    try {
      await this.model.insertMany(docs, { ordered: true });
    } catch (error) {
      // Không dùng transaction: gỡ các đơn vừa ghi để lần gửi này không để lại đơn nào.
      await this.model.deleteMany({ _id: { $in: docs.map((d) => d._id) } });
      await this.images.release(submissionId);
      if (!isDuplicateKeyError(error)) throw error;
      const taken = await this.takenLessons(studentId, picked, from, to);
      throw lessonConflict(
        LEAVE_ERROR.DUPLICATE,
        taken.length ? taken : this.refsOf(picked),
      );
    }
    const rows = await this.model
      .find({ _id: { $in: docs.map((d) => d._id) } })
      .lean<LeaveRow[]>()
      .exec();
    const requests = await this.toViews(actor, rows);
    await this.notices.created(requests);
    return { requests };
  }

  /** Đối chiếu các buổi client gửi với lịch hiện tại, chia theo lớp. */
  private async pickLessons(
    dto: CreateLeaveRequestDto,
    from: string,
    to: string,
    now: Date,
  ): Promise<Map<ClassRow, Lesson[]>> {
    const classes = await this.classesOfStudent(dto.studentId);
    const byClass = new Map<ClassRow, LeaveLessonDto[]>();
    for (const item of dto.lessons) {
      const cls = classes.find((c) => sameId(c._id, item.classId));
      if (!cls) this.notFound();
      byClass.set(cls, [...(byClass.get(cls) ?? []), item]);
    }

    const sessions = await this.sessionsOf([...byClass.keys()], from, to);
    const picked = new Map<ClassRow, Lesson[]>();
    const unavailable: LessonRef[] = [];
    const late: LessonRef[] = [];
    for (const [cls, items] of byClass) {
      const lessons = lessonsOf(cls, sessions, from, to);
      const chosen = new Map<string, Lesson>();
      for (const { startTime, sessionId } of items) {
        const lesson = lessons.find(
          (l) =>
            +l.startTime === +startTime &&
            !l.off &&
            !l.unapproved &&
            // Ô lịch tuần vừa được tạo thành buổi sau khi client tải lịch: không có sessionId.
            (!sessionId || sameId(l.session?._id, sessionId)),
        );
        const ref = { classId: String(cls._id), startTime };
        if (!lesson) unavailable.push(ref);
        else if (this.blockedReason(lesson, false, now)) late.push(ref);
        else chosen.set(lesson.lessonKey, lesson);
      }
      picked.set(cls, [...chosen.values()]);
    }
    if (unavailable.length) {
      throw lessonConflict(LEAVE_ERROR.LESSON_UNAVAILABLE, unavailable);
    }
    if (late.length) throw lessonConflict(LEAVE_ERROR.TOO_LATE, late);
    const taken = await this.takenLessons(
      new Types.ObjectId(dto.studentId),
      picked,
      from,
      to,
      sessions,
    );
    if (taken.length) throw lessonConflict(LEAVE_ERROR.DUPLICATE, taken);
    return picked;
  }

  /** Các buổi đã nằm trong đơn chờ hoặc đã duyệt, kể cả buổi vừa đổi giờ trong ngày. */
  private async takenLessons(
    studentId: Types.ObjectId,
    picked: Map<ClassRow, Lesson[]>,
    from: string,
    to: string,
    loaded?: LessonSession[],
  ): Promise<LessonRef[]> {
    const sessions =
      loaded ?? (await this.sessionsOf([...picked.keys()], from, to));
    const leaves = (await this.leavesOn(String(studentId), from, to)).filter(
      (l) => isActive(l.status),
    );
    return [...picked].flatMap(([cls, chosen]) => {
      const lessons = lessonsOf(cls, sessions, from, to);
      const taken = this.leavesByLesson(
        leaves.filter((l) => sameId(l.classId, cls._id)),
        lessons,
      );
      const keys = new Set([...taken.keys()].map((l) => l.lessonKey));
      return chosen
        .filter((l) => keys.has(l.lessonKey))
        .map((l) => ({ classId: String(cls._id), startTime: l.startTime }));
    });
  }

  private refsOf(picked: Map<ClassRow, Lesson[]>): LessonRef[] {
    return [...picked].flatMap(([cls, lessons]) =>
      lessons.map((l) => ({
        classId: String(cls._id),
        startTime: l.startTime,
      })),
    );
  }

  // ==================== XEM ĐƠN ====================

  async list(
    actor: Actor,
    query: ListLeaveRequestsDto,
  ): Promise<Page<LeaveRequestView>> {
    const { page, limit, status = 'all' } = query;
    const filter: FilterQuery<LeaveRequestDocument> = {
      $and: [
        await this.visibleTo(actor),
        query.studentId
          ? { studentId: new Types.ObjectId(query.studentId) }
          : {},
        query.classId ? { classId: new Types.ObjectId(query.classId) } : {},
        query.branchId && this.authz.isAdmin(actor)
          ? { classId: { $in: await this.classIdsOfBranch(query.branchId) } }
          : {},
        this.byStatus(status),
      ],
    };
    const [rows, total] = await Promise.all([
      this.model
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean<LeaveRow[]>()
        .exec(),
      this.model.countDocuments(filter).exec(),
    ]);
    return { items: await this.toViews(actor, rows), total, page, limit };
  }

  async pendingCount(actor: Actor): Promise<{ count: number }> {
    const count = await this.model
      .countDocuments({
        $and: [await this.visibleTo(actor), { status: LeaveStatus.Pending }],
      })
      .exec();
    return { count };
  }

  // ==================== HÀNG DUYỆT CỦA ADMIN ====================

  /** Đơn khớp bộ lọc của hàng duyệt: `take` đơn mới nhất (chỉ id, ngày tạo) và tổng số. */
  async queueRefs(
    query: Pick<ListLeaveRequestsDto, 'branchId' | 'classId'> & {
      status: string;
    },
    search: RegExp | null,
    take: number,
  ): Promise<{ refs: QueueRef[]; total: number }> {
    const filter: FilterQuery<LeaveRequestDocument> = {
      $and: [
        this.byStatus(query.status),
        query.classId ? { classId: new Types.ObjectId(query.classId) } : {},
        query.branchId
          ? { classId: { $in: await this.classIdsOfBranch(query.branchId) } }
          : {},
        search ? await this.matching(search) : {},
      ],
    };
    const [refs, total] = await Promise.all([
      this.model
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .limit(take)
        .select('createdAt')
        .lean<QueueRef[]>()
        .exec(),
      this.model.countDocuments(filter).exec(),
    ]);
    return { refs, total };
  }

  async viewsByIds(
    actor: Actor,
    ids: Types.ObjectId[],
  ): Promise<LeaveRequestView[]> {
    if (ids.length === 0) return [];
    return this.toViews(
      actor,
      await this.model
        .find({ _id: { $in: ids } })
        .lean<LeaveRow[]>()
        .exec(),
    );
  }

  private byStatus(status: string): FilterQuery<LeaveRequestDocument> {
    if (status === 'all') return {};
    return {
      status: status === 'closed' ? { $ne: LeaveStatus.Pending } : status,
    };
  }

  /** Tìm theo tên học sinh, tên và số điện thoại phụ huynh, tên lớp, ghi chú. */
  private async matching(
    rx: RegExp,
  ): Promise<FilterQuery<LeaveRequestDocument>> {
    const [users, classes] = await Promise.all([
      this.userModel
        .find({ $or: [{ name: rx }, { email: rx }, { phone: rx }] })
        .distinct('_id')
        .exec(),
      this.classModel.find({ name: rx }).distinct('_id').exec(),
    ]);
    return {
      $or: [
        { studentId: { $in: users } },
        { senderId: { $in: users } },
        { classId: { $in: classes } },
        { note: rx },
      ],
    };
  }

  async findOne(actor: Actor, id: string): Promise<LeaveRequestView> {
    return this.view(actor, await this.load(actor, id));
  }

  /** PH: đơn của các con; HS: đơn của mình; GV: đơn của lớp mình phụ trách; admin: tất cả. */
  private async visibleTo(
    actor: Actor,
  ): Promise<FilterQuery<LeaveRequestDocument>> {
    const among = (ids: Iterable<string>) => ({
      $in: [...ids].filter(isObjectIdString).map((x) => new Types.ObjectId(x)),
    });
    if (this.authz.isAdmin(actor)) return {};
    switch (actor.role) {
      case UserRole.Parent:
        return { studentId: among(await this.authz.getChildIds(actor)) };
      case UserRole.Student:
        return { studentId: new Types.ObjectId(actor.id) };
      case UserRole.Teacher:
        return { classId: among(await this.authz.getTaughtClassIds(actor)) };
      default:
        return { _id: { $in: [] } };
    }
  }

  private async load(actor: Actor, id: string): Promise<LeaveRow> {
    const row = isObjectIdString(id)
      ? await this.model
          .findOne({
            $and: [
              { _id: new Types.ObjectId(id) },
              await this.visibleTo(actor),
            ],
          })
          .lean<LeaveRow>()
          .exec()
      : null;
    if (!row) this.notFound();
    return row;
  }

  // ==================== HUỶ, DUYỆT, TỪ CHỐI ====================

  async cancel(actor: Actor, id: string): Promise<LeaveRequestView> {
    const row = await this.load(actor, id);
    if (!sameId(row.senderId, actor.id)) this.notFound();
    return this.close(actor, row, {
      $set: { status: LeaveStatus.Cancelled, cancelledAt: new Date() },
      $unset: { active: 1 },
    });
  }

  async approve(actor: Actor, id: string): Promise<LeaveRequestView> {
    const row = await this.load(actor, id);
    const review = this.reviewer(actor);
    const view = await this.close(actor, row, {
      $set: { status: LeaveStatus.Approved, ...review },
    });
    const approved = { ...row, ...review, status: LeaveStatus.Approved };
    try {
      await this.attendance.applyApprovedLeave(approved);
    } catch (error) {
      // Đơn đã duyệt; việc quét điểm danh 15 phút một lần sẽ áp lại.
      this.logger.error(
        `Chưa ghi có phép cho đơn ${id}: ${(error as Error).message}`,
      );
    }
    await this.notices.reviewed(approved, view);
    return view;
  }

  async reject(
    actor: Actor,
    id: string,
    dto: RejectLeaveRequestDto,
  ): Promise<LeaveRequestView> {
    const row = await this.load(actor, id);
    const rejectReason = dto.reason?.trim();
    if (!rejectReason) {
      throw badLeave(
        LEAVE_ERROR.REJECT_REASON_REQUIRED,
        'Hãy ghi lý do từ chối để phụ huynh biết',
      );
    }
    const rejected = {
      status: LeaveStatus.Rejected,
      rejectReason,
      ...this.reviewer(actor),
    };
    const view = await this.close(actor, row, {
      $set: rejected,
      $unset: { active: 1 },
    });
    await this.notices.reviewed({ ...row, ...rejected }, view);
    return view;
  }

  private reviewer(actor: Actor) {
    return { reviewedBy: new Types.ObjectId(actor.id), reviewedAt: new Date() };
  }

  /** Chỉ đổi được đơn còn chờ. Nhiều người bấm cùng lúc thì một người được, còn lại nhận 409. */
  private async close(
    actor: Actor,
    { _id }: LeaveRow,
    update: { $set: Partial<LeaveRequest>; $unset?: { active: 1 } },
  ): Promise<LeaveRequestView> {
    const done = await this.model
      .findOneAndUpdate({ _id, status: LeaveStatus.Pending }, update, {
        new: true,
      })
      .lean<LeaveRow>()
      .exec();
    if (done) return this.view(actor, done);

    const current = await this.model.findById(_id).lean<LeaveRow>().exec();
    if (!current) this.notFound();
    const reviewer = (await this.usersById([current.reviewedBy])).get(
      String(current.reviewedBy),
    );
    throw leaveConflict(
      LEAVE_ERROR.ALREADY_PROCESSED,
      current.status === LeaveStatus.Cancelled
        ? 'Phụ huynh đã huỷ đơn này'
        : 'Đơn này đã được xử lý',
      {
        status: current.status,
        reviewedByName: reviewer?.name ?? null,
        reviewedAt: current.reviewedAt ?? current.cancelledAt ?? null,
      },
    );
  }

  // ==================== DỮ LIỆU TRẢ VỀ ====================

  private async view(actor: Actor, row: LeaveRow): Promise<LeaveRequestView> {
    return (await this.toViews(actor, [row]))[0];
  }

  /** Cùng thứ tự với `rows`. Số truy vấn cố định, không tăng theo số đơn. */
  async toViews(actor: Actor, rows: LeaveRow[]): Promise<LeaveRequestView[]> {
    if (rows.length === 0) return [];
    const classes = await this.classModel
      .find({ _id: { $in: rows.map((r) => r.classId) } })
      .select(CLASS_FIELDS)
      .lean<ClassRow[]>()
      .exec();
    const days = rows
      .flatMap((r) => r.lessons.map((l) => vnDateKey(l.startTime)))
      .sort();
    const [from, to] = [days[0], days[days.length - 1]];
    const [sessions, users, branches, images] = await Promise.all([
      this.sessionsOf(classes, from, to),
      this.usersById([
        ...rows.flatMap((r) => [r.studentId, r.senderId, r.reviewedBy]),
        ...classes.map((c) => c.teacherId),
      ]),
      this.branchModel
        .find({ _id: { $in: classes.flatMap((c) => c.branchId ?? []) } })
        .select('name')
        .lean<NamedRow[]>()
        .exec(),
      this.images.viewsOf(rows.flatMap((r) => r.imageIds ?? [])),
    ]);
    const openIds = await this.stillOpen(rows);
    const isStaff =
      this.authz.isAdmin(actor) || actor.role === UserRole.Teacher;
    const isStudent = actor.role === UserRole.Student;

    return rows.map((row) => {
      const cls = classes.find((c) => sameId(c._id, row.classId));
      const sender = users.get(String(row.senderId));
      const reviewer = users.get(String(row.reviewedBy));
      const isSender = sameId(row.senderId, actor.id);
      const pending = row.status === LeaveStatus.Pending;
      return {
        _id: String(row._id),
        status: row.status,
        student: person(users.get(String(row.studentId))),
        class: person(cls),
        branch: person(branches.find((b) => sameId(b._id, cls?.branchId))),
        teacher: person(users.get(String(cls?.teacherId))),
        sender: sender
          ? {
              ...person(sender)!,
              phone: (isStaff && sender.phone) || null,
            }
          : null,
        lessons: this.lessonViews(row, cls, sessions, openIds),
        reason: row.reason,
        note: (!isStudent && row.note) || null,
        images:
          isStaff || isSender
            ? (row.imageIds ?? []).flatMap((id) => images.get(String(id)) ?? [])
            : [],
        createdAt: row.createdAt,
        reviewedBy: reviewer
          ? { ...person(reviewer)!, role: String(reviewer.role) }
          : null,
        reviewedAt: row.reviewedAt ?? null,
        rejectReason: (!isStudent && row.rejectReason) || null,
        canCancel: pending && isSender,
        canReview: pending && isStaff,
      };
    });
  }

  private lessonViews(
    row: LeaveRow,
    cls: ClassRow | undefined,
    sessions: LessonSession[],
    openIds: ReadonlySet<string>,
  ): LeaveRequestView['lessons'] {
    return row.lessons.map((item) => {
      const day = vnDateKey(item.startTime);
      const lesson =
        cls && findLeaveLesson(item, lessonsOf(cls, sessions, day, day));
      const open = lesson && !lesson.off;
      const movedTo = lesson?.session?.movedToSessionId ?? item.sessionId;
      return {
        startTime: open ? lesson.startTime : item.startTime,
        endTime: open ? lesson.endTime : item.endTime,
        sessionId: idOf(open ? lesson.session?._id : item.sessionId),
        state: open
          ? 'active'
          : movedTo &&
              (lesson?.session?.movedToSessionId ||
                openIds.has(String(movedTo)))
            ? 'moved'
            : 'cancelled',
      };
    });
  }

  /** Các buổi ghi trong đơn mà vẫn còn mở, ở ngày nào cũng tính: để biết buổi đã dời hay đã nghỉ. */
  private async stillOpen(rows: LeaveRow[]): Promise<ReadonlySet<string>> {
    const ids = rows.flatMap((r) =>
      r.lessons.flatMap((l) => l.sessionId ?? []),
    );
    if (ids.length === 0) return new Set();
    const open = await this.sessionModel
      .find({
        _id: { $in: ids },
        status: { $ne: 'cancelled' },
        ...NOT_ARCHIVED,
      })
      .select('_id')
      .lean()
      .exec();
    return new Set(open.map((s) => String(s._id)));
  }

  // ==================== TRUY VẤN DÙNG CHUNG ====================

  private async classesOfStudent(studentId: string): Promise<ClassRow[]> {
    const ids = await this.authz.getEnrolledClassIds(studentId);
    if (ids.size === 0) return [];
    return this.classModel
      .find({
        _id: { $in: [...ids].map((id) => new Types.ObjectId(id)) },
        ...NOT_ARCHIVED,
      })
      .select(CLASS_FIELDS)
      .lean<ClassRow[]>()
      .exec();
  }

  private sessionsOf(classes: ClassRow[], from: string, to: string) {
    return loadLessonSessions(
      this.sessionModel,
      classes.map((c) => c._id),
      from,
      to,
    );
  }

  /** Đơn chưa huỷ của học sinh có buổi trong khoảng ngày, mới nhất trước. */
  private leavesOn(studentId: string, from: string, to: string) {
    return this.model
      .find({
        studentId: new Types.ObjectId(studentId),
        status: { $ne: LeaveStatus.Cancelled },
        lessons: {
          $elemMatch: {
            startTime: {
              $gte: vnDateTime(from),
              $lt: vnDateTime(addDaysToDateKey(to, 1)),
            },
          },
        },
      })
      .sort({ createdAt: -1, _id: -1 })
      .lean<LeaveRow[]>()
      .exec();
  }

  private async classIdsOfBranch(branchId: string) {
    const rows = await this.classModel
      .find({ branchId: new Types.ObjectId(branchId) })
      .select('_id')
      .lean()
      .exec();
    return rows.map((r) => r._id);
  }

  private async usersById(ids: unknown[]): Promise<Map<string, UserRow>> {
    const wanted = [...new Set(ids.map((id) => toIdString(id)))]
      .filter(isObjectIdString)
      .map((id) => new Types.ObjectId(id));
    if (wanted.length === 0) return new Map();
    const rows = await this.userModel
      .find({ _id: { $in: wanted } })
      .select('name phone role')
      .lean<UserRow[]>()
      .exec();
    return new Map(rows.map((r) => [String(r._id), r]));
  }

  private notFound(): never {
    throw new NotFoundException(NOT_FOUND_MESSAGE);
  }
}
