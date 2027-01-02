import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model, Types } from 'mongoose';
import { Cron, CronExpression } from '@nestjs/schedule';
import {
  ClassEntity,
  ClassDocument,
  type MidTermFeePolicy,
} from './schemas/class.schema';
import { exactEnrollment } from './enrollment-dates';
import {
  EnrollmentFeesService,
  type FeeResult,
  type LeaveResult,
} from './enrollment-fees.service';
import type { LeaveClassDto } from './dto/enroll-students.dto';
import type { LeaveReason } from './schemas/enrollment-history.schema';
import type {
  LeaveCharge,
  LeaveChoice,
} from '../payment-requests/enrollment-charges.service';
import { reactivateStudents } from '../users/learning-status';
import {
  CLASS_BUSY,
  CLASS_BUSY_MESSAGE,
  CLASS_FULL,
  EnrollFailure,
  assertCapacity,
  classBusyError,
  classFullError,
  classFullMessage,
  maxStudentsOf,
  remainingSeats,
} from './capacity';
import {
  ScheduleConflictDetail,
  ScheduledClass,
  datesOverlap,
  describeConflicts,
  slotConflicts,
} from './schedule-conflicts';
import { CreateClassDto } from './dto/create-class.dto';
import { UpdateClassDto } from './dto/update-class.dto';
import { ListClassesDto } from './dto/list-classes.dto';
import { Page, emptyPage, paginate } from '../common/pagination/page-query';
import { searchIn, searchPattern } from '../common/pagination/search';
import { Branch, BranchDocument } from '../branches/schemas/branch.schema';
import {
  ArchiveListQuery,
  NOT_ARCHIVED,
  archiveFilter,
  assertNotArchived,
  recordArchived,
} from '../common/archive/archive';
import {
  assertClassTeacherUsable,
  assertTeacherAccount,
} from '../users/teacher-account';
import { UserRole } from '../common/enums/role.enum';
import { NotificationsService } from '../notifications/notifications.service';
import { findClassRecipients } from '../notifications/student-parent-recipients';
import {
  FIXED_SCHEDULE_CHANGED_TITLE,
  type FixedSlot,
  type NotifyPreview,
  countTargets,
  fixedScheduleBody,
  isSameSchedule,
  scheduleNoticeTargets,
} from '../notifications/schedule-change';
import { recordJobRun } from '../job-runs/job-runs';
import { User, UserDocument } from '../users/schemas/user.schema';
import { Session, SessionDocument } from '../sessions/schemas/session.schema';
import {
  TaughtClass,
  findClassTeacherConflicts,
  sessionsOfClassTeacher,
  teacherConflictError,
} from '../sessions/teacher-conflicts';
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

export const STUDENT_SCHEDULE_CONFLICT = 'STUDENT_SCHEDULE_CONFLICT';
/** Lý do ghi khi gỡ học sinh bằng đường không hỏi lý do. */
const NO_REASON = 'Không ghi lý do';
/** Chỉ admin được đọc. */
const ADMIN_FIELDS = '+midTermFeePolicy';
/** Số lần thử ghi lại khi danh sách lớp bị sửa giữa chừng. */
const ENROLL_MAX_ATTEMPTS = 20;

/** Admin/GV: đủ thông tin để quản lý lớp. */
const FULL_POPULATE = [
  { path: 'teacherId', select: 'name email' },
  { path: 'branchId', select: 'name' },
  { path: 'studentIds', select: 'name email role branchId archivedAt' },
];
/** HS/PH: chỉ tên, không lộ email bạn cùng lớp hay GV (G2-8, G2-15). */
const LIMITED_POPULATE = [
  { path: 'teacherId', select: 'name' },
  { path: 'branchId', select: 'name' },
  { path: 'studentIds', select: 'name archivedAt' },
];

/** Học sinh không được thêm vào lớp vì trùng lịch hoặc lớp hết chỗ (conflicts rỗng). */
export interface RejectedStudent {
  studentId: string;
  studentName: string;
  code: typeof STUDENT_SCHEDULE_CONFLICT | EnrollFailure;
  message: string;
  conflicts: ScheduleConflictDetail[];
}

export interface AddStudentsResult {
  class: ClassEntity;
  added: string[];
  alreadyInClass: string[];
  rejected: RejectedStudent[];
  feeResult: FeeResult;
}

/** Khoản chưa đóng theo từng lớp nếu em rời mọi lớp (ACC-06). */
export interface ClassLeavePreview {
  blocked: boolean;
  classes: Array<{ classId: string; className: string; unpaid: LeaveCharge[] }>;
  remainingTotal: number;
}

/** Lớp trong danh sách theo trang: số học sinh thay cho danh sách học sinh. */
export type ClassListItem = Omit<ClassEntity, 'studentIds'> & {
  studentCount: number;
};

type ScheduleConflictResult = {
  hasConflict: boolean;
  conflictingClasses: string[];
  conflicts: ScheduleConflictDetail[];
};

@Injectable()
export class ClassesService {
  private readonly logger = new Logger(ClassesService.name);

  constructor(
    @InjectModel(ClassEntity.name)
    private readonly classModel: Model<ClassDocument>,
    @InjectModel(Session.name)
    private readonly sessionModel: Model<SessionDocument>,
    @InjectModel(User.name)
    private readonly userModel: Model<UserDocument>,
    @InjectModel(Branch.name)
    private readonly branchModel: Model<BranchDocument>,
    private readonly authz: AccessPolicyService,
    private readonly fees: EnrollmentFeesService,
    private readonly notifications: NotificationsService,
  ) {}

  private populateFor(actor: Actor) {
    return actor.role === UserRole.Admin || actor.role === UserRole.Teacher
      ? FULL_POPULATE
      : LIMITED_POPULATE;
  }

  /** Chỉ ghi danh tài khoản học sinh (G2-14). */
  private async assertAllStudents(studentIds: string[]): Promise<void> {
    const unique = [...new Set(studentIds)];
    if (unique.length === 0) return;
    const count = await this.userModel
      .countDocuments({
        _id: { $in: unique.map((id) => new Types.ObjectId(id)) },
        role: UserRole.Student,
      })
      .exec();
    if (count !== unique.length) {
      throw new BadRequestException({
        statusCode: 400,
        code: 'CLASS_INVALID_STUDENT',
        message: 'Chỉ ghi danh được tài khoản học sinh',
      });
    }
  }

  /** Không ghi danh hay phân công người đã lưu trữ. */
  private async assertUsersNotArchived(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const archived = await this.userModel
      .exists({ _id: { $in: ids }, archivedAt: { $ne: null } })
      .exec();
    if (archived) throw recordArchived('user');
  }

  /**
   * Gỡ học sinh khỏi lớp, khớp cả id lưu dạng chuỗi (dữ liệu cũ, G2-V2).
   * Dùng thẳng collection vì Mongoose ép kiểu điều kiện $pull về ObjectId.
   */
  /** Trả true nếu HS thực sự đang ở trong lớp và lần gọi này gỡ ra. */
  private async pullStudent(
    classId: string,
    studentId: string,
  ): Promise<boolean> {
    // Bỏ cả dòng ngày vào lớp: vào lại sau thì nhận ngày mới.
    const res = await this.classModel.collection.updateOne(
      {
        _id: new Types.ObjectId(classId),
        studentIds: { $in: idVariants(studentId) },
      } as Record<string, unknown>,
      {
        $pull: {
          studentIds: { $in: idVariants(studentId) },
          enrollments: { studentId: { $in: idVariants(studentId) } },
        },
      } as Record<string, unknown>,
    );
    return res.modifiedCount > 0;
  }

  /** HS đã có trong lớp (khớp cả id lưu dạng chuỗi). */
  private memberIds(classDoc: { studentIds?: unknown[] }): Set<string> {
    return new Set((classDoc.studentIds ?? []).map((id) => String(id)));
  }

  // ---------- Đọc theo quyền người gọi (SEC-04) ----------

  /** GV: lớp mình dạy; HS: lớp mình học; PH: rỗng (dùng ?studentId=). */
  private async ownClassIds(actor: Actor): Promise<string[]> {
    switch (actor.role) {
      case UserRole.Teacher:
        return [...(await this.authz.getTaughtClassIds(actor))];
      case UserRole.Student:
        return [...(await this.authz.getEnrolledClassIds(actor.id))];
      default:
        return [];
    }
  }

  /** Lớp của một học sinh: người xem phải xem được HS đó; GV chỉ thấy lớp mình dạy. */
  private async classIdsOfStudent(
    actor: Actor,
    studentId: string,
  ): Promise<string[]> {
    if (!isObjectIdString(studentId)) {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }
    await this.authz.assertCanViewStudent(actor, studentId);
    const ids = [...(await this.authz.getEnrolledClassIds(studentId))];
    if (actor.role !== UserRole.Teacher) return ids;
    const taught = await this.authz.getTaughtClassIds(actor);
    return ids.filter((id) => taught.has(id));
  }

  /** Các lớp người gọi được xem, dùng chung cho cả hai cách gọi; `null` = không có lớp nào. */
  private async visibleFilter(
    actor: Actor,
    query: { studentId?: string } & ArchiveListQuery,
  ): Promise<FilterQuery<ClassDocument> | null> {
    const isAdmin = this.authz.isAdmin(actor);
    const archived = archiveFilter(isAdmin ? query : undefined);
    if (isAdmin && !query.studentId) return archived;
    const ids = query.studentId
      ? await this.classIdsOfStudent(actor, query.studentId)
      : await this.ownClassIds(actor);
    if (ids.length === 0) return null;
    return {
      _id: { $in: ids.map((id) => new Types.ObjectId(id)) },
      ...archived,
    };
  }

  async findForActor(
    actor: Actor,
    query: { studentId?: string } & ArchiveListQuery,
  ): Promise<ClassEntity[]> {
    const visible = await this.visibleFilter(actor, query);
    if (!visible) return [];
    return this.classModel
      .find(visible)
      .select(this.authz.isAdmin(actor) ? ADMIN_FIELDS : '')
      .populate(this.populateFor(actor))
      .exec();
  }

  async findPageForActor(
    actor: Actor,
    query: ListClassesDto,
  ): Promise<Page<ClassListItem>> {
    const visible = await this.visibleFilter(actor, query);
    if (!visible) return emptyPage(query);
    const { branchId, teacherId, status } = query;
    const page = await paginate(
      this.classModel
        .find(visible)
        .select(this.authz.isAdmin(actor) ? ADMIN_FIELDS : '')
        .and([
          branchId ? { branchId } : {},
          teacherId ? { teacherId } : {},
          status ? { status } : {},
          await this.searchFilter(query.q),
        ])
        .populate(
          // studentIds: chỉ để đếm, bỏ được tài khoản đã xoá mà id còn trong lớp.
          this.populateFor(actor).map((p) =>
            p.path === 'studentIds' ? { ...p, select: '_id' } : p,
          ),
        ),
      query,
    );
    return {
      ...page,
      items: page.items.map((cls) => {
        const { studentIds, ...rest } = cls.toObject();
        return { ...rest, studentCount: studentIds.length };
      }),
    };
  }

  /** Tìm theo tên lớp, môn, tên giáo viên, tên cơ sở. */
  private async searchFilter(q?: string): Promise<FilterQuery<ClassDocument>> {
    const name = searchPattern(q);
    if (!name) return {};
    const [teacherIds, branchIds] = await Promise.all([
      this.userModel.distinct('_id', { role: UserRole.Teacher, name }).exec(),
      this.branchModel.distinct('_id', { name }).exec(),
    ]);
    return {
      $or: [
        searchIn(q, ['name', 'subject']),
        { teacherId: { $in: teacherIds } },
        { branchId: { $in: branchIds } },
      ],
    };
  }

  /** Chi tiết lớp: chỉ thành viên lớp (admin, GV của lớp, HS trong lớp, PH có con trong lớp). */
  async findOneForActor(actor: Actor, id: string): Promise<ClassEntity> {
    if (!isObjectIdString(id)) throw new NotFoundException(NOT_FOUND_MESSAGE);
    await this.authz.assertClassMember(actor, id);
    const doc = await this.classModel
      .findById(id)
      // Lý do và người lưu trữ là ghi chú nội bộ của admin.
      .select(
        this.authz.isAdmin(actor)
          ? ADMIN_FIELDS
          : { archivedBy: 0, archiveReason: 0 },
      )
      .populate(this.populateFor(actor))
      .exec();
    if (!doc) throw new NotFoundException(NOT_FOUND_MESSAGE);
    return doc;
  }

  /**
   * Tự động chuyển trạng thái các khoá học đã kết thúc sang "completed".
   * Chạy mỗi ngày lúc 2:00 sáng.
   */
  @Cron(CronExpression.EVERY_DAY_AT_2AM)
  async handleExpiredClasses(): Promise<void> {
    if (process.env.DISABLE_CRON === 'true') return;
    await recordJobRun(this.classModel.db, 'class-auto-complete', () =>
      this.completeExpiredClasses(),
    );
  }

  /** Một lớp lỗi thì vẫn làm hết các lớp còn lại, rồi mới báo lỗi cho cả lượt. */
  private async completeExpiredClasses(): Promise<void> {
    const twoDaysAgo = new Date();
    twoDaysAgo.setDate(twoDaysAgo.getDate() - 2);
    twoDaysAgo.setHours(23, 59, 59, 999);

    const expiredClasses = await this.classModel
      .find({
        endDate: { $exists: true, $lte: twoDaysAgo },
        status: 'active',
      })
      .exec();

    if (expiredClasses.length === 0) return;

    this.logger.log(
      `Tìm thấy ${expiredClasses.length} khoá học hết hạn quá 2 ngày, đang chuyển sang trạng thái "đã kết thúc"...`,
    );

    const failedIds: string[] = [];
    for (const cls of expiredClasses) {
      const classId = String(cls._id);
      try {
        await this.classModel
          .findByIdAndUpdate(classId, { status: 'completed' })
          .exec();
        this.logger.log(
          `Đã chuyển trạng thái khoá học: ${cls.name} (${classId}) → completed`,
        );
      } catch (error) {
        failedIds.push(classId);
        this.logger.error(
          `Lỗi khi cập nhật khoá học ${cls.name} (${classId}): ${error.message}`,
        );
      }
    }

    if (failedIds.length > 0) {
      throw new Error(
        `Không đóng được ${failedIds.length}/${expiredClasses.length} khoá học hết hạn: ${failedIds.join(', ')}`,
      );
    }
    this.logger.log(
      `Hoàn tất cập nhật ${expiredClasses.length} khoá học hết hạn.`,
    );
  }

  async create(dto: CreateClassDto): Promise<ClassEntity> {
    await this.assertAllStudents(dto.studentIds ?? []);
    if (dto.teacherId)
      await assertTeacherAccount(this.userModel, dto.teacherId);
    await this.assertUsersNotArchived(dto.studentIds ?? []);
    // Convert string IDs to ObjectId
    const data: any = { ...dto };
    if (dto.teacherId) {
      data.teacherId = new Types.ObjectId(dto.teacherId);
    }
    if (dto.branchId) {
      data.branchId = new Types.ObjectId(dto.branchId);
    }
    if (dto.studentIds && dto.studentIds.length > 0) {
      data.studentIds = dto.studentIds.map((id) => new Types.ObjectId(id));
    }
    // Ngày vào lớp do server ghi, không nhận từ client.
    const now = new Date();
    data.enrollments = [...new Set(dto.studentIds ?? [])].map((id) =>
      exactEnrollment(id, now),
    );

    const doc = new this.classModel(data);
    assertCapacity(
      { maxStudents: doc.maxStudents },
      new Set(dto.studentIds ?? []).size,
    );
    await this.assertNoScheduleConflict(doc, [
      ...new Set(dto.studentIds ?? []),
    ]);
    await this.assertTeacherFree(null, doc.toObject());
    await doc.save();
    await reactivateStudents(
      this.userModel,
      (dto.studentIds ?? []).map((studentId) => ({ studentId, joinedAt: now })),
    );
    await doc.populate([
      { path: 'teacherId', select: 'name email' },
      { path: 'branchId', select: 'name' },
      { path: 'studentIds', select: 'name email role branchId' },
    ]);
    return doc;
  }

  /** Dùng nội bộ (approvals, imports...), không kiểm quyền. Route dùng findOneForActor. */
  async findOne(id: string): Promise<ClassEntity> {
    if (!isObjectIdString(id))
      throw new NotFoundException('Không tìm thấy lớp học');
    const doc = await this.classModel
      .findById(id)
      .select(ADMIN_FIELDS)
      .populate('teacherId', 'name email')
      .populate('branchId', 'name')
      .populate('studentIds', 'name email role branchId')
      .exec();
    if (!doc) throw new NotFoundException('Không tìm thấy lớp học');
    return doc;
  }

  async update(
    id: string,
    dto: UpdateClassDto,
    adminId?: string,
  ): Promise<ClassEntity> {
    if (!isObjectIdString(id))
      throw new NotFoundException('Không tìm thấy lớp học');
    const existing = await this.classModel
      .findById(id)
      .select(
        'archivedAt status teacherId studentIds name schedule startDate endDate maxStudents',
      )
      .lean()
      .exec();
    if (!existing) throw new NotFoundException('Không tìm thấy lớp học');
    // Lớp đã lưu trữ chỉ đổi được giáo viên: giáo viên cũ đã nghỉ thì phải đổi rồi mới khôi phục.
    const changed = Object.entries(dto).filter(([, v]) => v !== undefined);
    if (!dto.teacherId || changed.length > 1) {
      assertNotArchived('class', existing);
    }
    if (dto.status === 'active' && existing.status !== 'active') {
      await assertClassTeacherUsable(
        this.userModel,
        dto.teacherId ?? existing.teacherId,
      );
    }
    await this.assertAllStudents(dto.studentIds ?? []);
    // Người đang ở sẵn trong lớp mà đã lưu trữ thì giữ nguyên được, chỉ chặn thêm mới.
    const members = this.memberIds(existing);
    const newTeacherId =
      dto.teacherId && !sameId(dto.teacherId, existing.teacherId)
        ? dto.teacherId
        : undefined;
    if (newTeacherId) await assertTeacherAccount(this.userModel, newTeacherId);
    await this.assertUsersNotArchived(
      (dto.studentIds ?? []).filter((sid) => !members.has(sid)),
    );
    if (dto.studentIds) {
      const wanted = [...new Set(dto.studentIds)];
      const staying = wanted.filter((sid) => members.has(sid));
      assertCapacity(
        {
          maxStudents: dto.maxStudents ?? existing.maxStudents,
          studentIds: staying,
        },
        wanted.length - staying.length,
      );
    }
    const next = {
      ...existing,
      schedule: dto.schedule ?? existing.schedule,
      startDate: dto.startDate ?? existing.startDate,
      endDate: dto.endDate ?? existing.endDate,
    };
    await this.assertNoScheduleConflict(
      next,
      [...new Set(dto.studentIds ?? [])].filter((sid) => !members.has(sid)),
    );
    await this.assertTeacherFree(existing, {
      ...next,
      teacherId: dto.teacherId ?? existing.teacherId,
      status: dto.status ?? existing.status,
    });
    // Trường undefined (vd. "" ở ô chọn để trống) = không đổi, không được ghi thành null.
    const data: any = Object.fromEntries(
      Object.entries(dto).filter(([, value]) => value !== undefined),
    );
    if (dto.teacherId) {
      data.teacherId = new Types.ObjectId(dto.teacherId);
    }
    if (dto.branchId) {
      data.branchId = new Types.ObjectId(dto.branchId);
    }
    if (dto.studentIds && dto.studentIds.length > 0) {
      data.studentIds = dto.studentIds.map((sid) => new Types.ObjectId(sid));
    }
    delete data.enrollments;
    if (dto.studentIds !== undefined) {
      await this.leaveRemoved(id, members, new Set(dto.studentIds), adminId);
    }
    if (dto.studentIds !== undefined) {
      // Thay cả danh sách: HS mới nhận ngày hôm nay, HS giữ nguyên giữ ngày cũ (dữ liệu cũ
      // chưa có dòng thì để trống, vẫn suy như trước), HS bị bỏ ra thì xoá dòng.
      const current = await this.classModel
        .findById(id)
        .select('studentIds +enrollments')
        .lean()
        .exec();
      if (!current) throw new NotFoundException('Không tìm thấy lớp học');
      const before = this.memberIds(current);
      const rowOf = new Map(
        (current.enrollments ?? []).map((r) => [String(r.studentId), r]),
      );
      const now = new Date();
      const enrollments: ClassEntity['enrollments'] = [];
      for (const sid of new Set(dto.studentIds)) {
        if (!before.has(sid)) {
          enrollments.push({ ...exactEnrollment(sid, now), feePending: true });
        }
        else if (rowOf.has(sid)) enrollments.push(rowOf.get(sid)!);
      }
      data.enrollments = enrollments;
    }

    // Chuyển buổi TRƯỚC khi đổi GV của lớp: dừng giữa chừng thì lớp vẫn là GV cũ, nên gửi lại đúng
    // yêu cầu này sẽ chuyển nốt các buổi còn lại.
    if (newTeacherId) {
      await this.sessionModel
        .updateMany(
          {
            ...sessionsOfClassTeacher(existing),
            // Buổi chưa gắn ai tự đi theo GV của lớp, không cần ghi.
            teacherId: { $in: idVariants(existing.teacherId) },
          },
          { teacherId: new Types.ObjectId(newTeacherId) },
        )
        .exec();
    }

    // Lấy lịch cũ ngay trong lệnh ghi: bấm lưu hai lần thì lần sau thấy lịch đã mới, không báo lại.
    const before = await this.classModel
      .findByIdAndUpdate(id, data)
      .select('schedule')
      .lean()
      .exec();
    const updated = await this.classModel
      .findById(id)
      .select(ADMIN_FIELDS)
      .populate('teacherId', 'name email')
      .populate('branchId', 'name')
      .populate('studentIds', 'name email role branchId')
      .exec();
    if (!before || !updated)
      throw new NotFoundException('Không tìm thấy lớp học');
    if (dto.studentIds !== undefined) await this.fees.settleJoins(id);
    if (dto.schedule && !isSameSchedule(before.schedule, dto.schedule)) {
      await this.notifyScheduleChanged(id, before.schedule, dto.schedule);
    }
    return updated;
  }

  /**
   * NTF-21: lịch cố định của lớp đang mở vừa đổi: báo HS, PH và GV của lớp. Lỗi chỉ ghi log, không
   * làm hỏng thao tác lưu lớp.
   */
  private async notifyScheduleChanged(
    classId: string,
    before: FixedSlot[] | undefined,
    after: FixedSlot[],
  ): Promise<void> {
    try {
      const { name, targets } = await this.scheduleNotice(classId);
      const savedAt = new Date();
      const body = fixedScheduleBody(name, before, after, savedAt);
      await this.notifications.createManyOnce(
        targets.map(({ userId, studentId, key }) => ({
          dto: {
            userId,
            ...(studentId ? { studentId } : {}),
            title: FIXED_SCHEDULE_CHANGED_TITLE,
            body,
            type: 'info',
            link: '/(tabs)/schedule',
          },
          dedupeKey: `class:schedule:${classId}:${savedAt.toISOString()}:${key}`,
        })),
      );
    } catch (error) {
      this.logger.warn(
        `Không gửi được thông báo đổi lịch cố định: ${(error as Error).message}`,
      );
    }
  }

  /** Lớp đã đóng hoặc đã lưu trữ thì không báo ai. */
  private async scheduleNotice(classId: string) {
    const cls = await this.classModel
      .findById(classId)
      .select('name teacherId status archivedAt')
      .lean()
      .exec();
    if (!cls) throw new NotFoundException('Không tìm thấy lớp học');
    const isOpen = (!cls.status || cls.status === 'active') && !cls.archivedAt;
    return {
      name: cls.name,
      targets: isOpen
        ? scheduleNoticeTargets(
            await findClassRecipients(this.classModel, this.userModel, classId),
            toIdString(cls.teacherId),
          )
        : [],
    };
  }

  /** Số người sẽ nhận nếu đổi lịch cố định của lớp. */
  async notifyPreview(id: string): Promise<NotifyPreview> {
    if (!isObjectIdString(id))
      throw new NotFoundException('Không tìm thấy lớp học');
    return countTargets((await this.scheduleNotice(id)).targets);
  }

  /** Em không còn trong danh sách mới: rời lớp như bấm gỡ từng em. */
  private async leaveRemoved(
    classId: string,
    members: Set<string>,
    wanted: Set<string>,
    adminId?: string,
  ): Promise<void> {
    const removed = [...members].filter(
      (id) => !wanted.has(id) && isObjectIdString(id),
    );
    await this.fees.assertNoCashPending(classId, removed);
    for (const studentId of removed) {
      await this.fees.leave(
        { classId, studentId, reason: 'other', note: NO_REASON, adminId },
        () => this.pullStudent(classId, studentId),
      );
    }
  }

  /**
   * Lịch trùng của từng học sinh nếu vào lớp `target` (CLS-03). Dùng chung cho mọi đường thêm HS.
   * Chỉ xét lớp đang hoạt động, chưa lưu trữ, có khoảng ngày giao với `target` từ hôm nay trở đi.
   * Một truy vấn cho cả danh sách; khớp cả studentIds cũ lưu dạng chuỗi.
   */
  private async scheduleConflicts(
    target: ScheduledClass,
    studentIds: string[],
    excludeClassId?: string,
  ): Promise<Map<string, ScheduleConflictDetail[]>> {
    const result = new Map<string, ScheduleConflictDetail[]>();
    if (!target.schedule?.length || studentIds.length === 0) return result;

    const others = await this.classModel.collection
      .find({
        studentIds: { $in: idVariantsOf(studentIds) },
        status: 'active',
        ...NOT_ARCHIVED,
      } as Record<string, unknown>)
      .project<ScheduledClass & { studentIds?: unknown[] }>({
        name: 1,
        subject: 1,
        schedule: 1,
        startDate: 1,
        endDate: 1,
        studentIds: 1,
      })
      .toArray();

    const now = new Date();
    const wanted = new Set(studentIds);
    const skip = new Set([String(target._id), excludeClassId]);
    for (const other of others) {
      if (skip.has(String(other._id))) continue;
      if (!datesOverlap(target, other, now)) continue;
      const conflicts = slotConflicts(target, other);
      if (conflicts.length === 0) continue;
      for (const id of this.memberIds(other)) {
        if (!wanted.has(id)) continue;
        result.set(id, [...(result.get(id) ?? []), ...conflicts]);
      }
    }
    return result;
  }

  /** Học sinh trong `studentIds` không vào được lớp vì trùng lịch, kèm tên để hiện cho admin. */
  private async rejectedBySchedule(
    target: ScheduledClass,
    studentIds: string[],
    excludeClassId?: string,
  ): Promise<RejectedStudent[]> {
    const conflicts = await this.scheduleConflicts(
      target,
      studentIds,
      excludeClassId,
    );
    if (conflicts.size === 0) return [];
    const users = await this.userModel
      .find({ _id: { $in: [...conflicts.keys()] } })
      .select('name')
      .lean()
      .exec();
    const nameOf = new Map(users.map((u) => [String(u._id), u.name]));
    return [...conflicts].map(([studentId, list]) => ({
      studentId,
      studentName: nameOf.get(studentId) ?? '',
      code: STUDENT_SCHEDULE_CONFLICT,
      message: describeConflicts(list),
      conflicts: list,
    }));
  }

  /** Đường thêm HS không nhận kết quả từng phần: có HS trùng lịch thì từ chối cả yêu cầu. */
  private async assertNoScheduleConflict(
    target: ScheduledClass,
    studentIds: string[],
    excludeClassId?: string,
  ): Promise<void> {
    const rejected = await this.rejectedBySchedule(
      target,
      studentIds,
      excludeClassId,
    );
    if (rejected.length === 0) return;
    throw new BadRequestException({
      statusCode: 400,
      code: STUDENT_SCHEDULE_CONFLICT,
      message:
        studentIds.length === 1
          ? rejected[0].message
          : rejected.map((r) => `${r.studentName}: ${r.message}`).join('\n'),
      rejected,
    });
  }

  /** Chặn lịch hoặc GV mới của lớp làm GV trùng giờ với lớp, buổi khác (409 TEACHER_CONFLICT). */
  private async assertTeacherFree(
    before: TaughtClass | null,
    after: TaughtClass,
  ): Promise<void> {
    const conflicts = await findClassTeacherConflicts(
      { session: this.sessionModel, class: this.classModel },
      before,
      after,
    );
    if (conflicts.length > 0) throw teacherConflictError(conflicts);
  }

  /** Kiểm trùng lịch khi định thêm học sinh vào lớp, không ghi gì. */
  async checkStudentScheduleConflict(
    studentId: string,
    classId: string,
    excludeClassId?: string,
  ): Promise<ScheduleConflictResult> {
    if (!isObjectIdString(classId) || !isObjectIdString(studentId)) {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }
    const target = await this.classModel.findById(classId).lean().exec();
    const conflicts = target
      ? ((
          await this.scheduleConflicts(target, [studentId], excludeClassId)
        ).get(studentId) ?? [])
      : [];
    return {
      hasConflict: conflicts.length > 0,
      conflictingClasses: [...new Set(conflicts.map((c) => c.className))],
      conflicts,
    };
  }

  /**
   * Ghi HS vào lớp, không bao giờ vượt sĩ số (CLS-02): điều kiện còn chỗ nằm ngay trong câu ghi
   * nên nhiều admin thêm cùng lúc vẫn đúng. Hết chỗ thì nhận theo thứ tự trong `studentIds`.
   * Danh sách HS và ngày vào lớp ghi trong cùng một câu: hoặc có cả hai, hoặc không có gì.
   * Dùng collection gốc: Mongoose ép kiểu điều kiện nên dữ liệu cũ (vd. maxStudents dạng chuỗi)
   * không bao giờ khớp. `added` không gồm HS đã được thao tác khác thêm vào trước.
   */
  private async enroll(
    classId: string,
    studentIds: string[],
    feePolicy?: MidTermFeePolicy,
  ): Promise<{ added: string[]; left: string[]; reason: EnrollFailure }> {
    let waiting = studentIds;
    for (let attempt = 0; attempt < ENROLL_MAX_ATTEMPTS; attempt++) {
      const cls = await this.classModel
        .findById(classId)
        .select('studentIds maxStudents archivedAt')
        .lean()
        .exec();
      if (!cls) throw new NotFoundException('Không tìm thấy lớp học');
      assertNotArchived('class', cls);
      const members = this.memberIds(cls);
      waiting = waiting.filter((id) => !members.has(id));
      let seats = maxStudentsOf(cls);
      if (waiting.length > remainingSeats(cls)) {
        // Dữ liệu cũ: tài khoản đã bị xoá mà id còn trong lớp. Admin không thấy nên không tính chỗ.
        seats += await this.countMissingUsers([...members]);
      }
      const batch = waiting.slice(
        0,
        Math.max(0, seats - (cls.studentIds?.length ?? 0)),
      );
      if (batch.length === 0) {
        return { added: [], left: waiting, reason: CLASS_FULL };
      }
      const now = new Date();
      const res = await this.classModel.collection.updateOne(
        {
          _id: cls._id,
          ...NOT_ARCHIVED,
          maxStudents: cls.maxStudents ?? null,
          studentIds: { $nin: idVariantsOf(batch) },
          // Phần tử thứ (sĩ số - số thêm) chưa có = vẫn đủ chỗ cho cả nhóm.
          [`studentIds.${seats - batch.length}`]: { $exists: false },
        } as Record<string, unknown>,
        [
          {
            $set: {
              studentIds: {
                $concatArrays: [
                  { $ifNull: ['$studentIds', []] },
                  batch.map((id) => new Types.ObjectId(id)),
                ],
              },
              // Dòng cũ còn sót của HS (bị gỡ bằng đường khác) được thay bằng dòng mới.
              enrollments: {
                $concatArrays: [
                  {
                    $filter: {
                      input: { $ifNull: ['$enrollments', []] },
                      cond: {
                        $not: {
                          $in: ['$$this.studentId', idVariantsOf(batch)],
                        },
                      },
                    },
                  },
                  // feePending: bước tạo khoản thu ngay sau đây chưa xong (settleJoins).
                  batch.map((id) => ({
                    ...exactEnrollment(id, now),
                    feePending: true,
                    ...(feePolicy ? { feePolicy } : {}),
                  })),
                ],
              },
              updatedAt: now,
            },
          },
        ],
      );
      if (res.modifiedCount > 0) {
        return {
          added: batch,
          left: waiting.slice(batch.length),
          reason: CLASS_FULL,
        };
      }
      // Lớp vừa đổi giữa chừng: đọc lại rồi thử tiếp.
    }
    return { added: [], left: waiting, reason: CLASS_BUSY };
  }

  private async countMissingUsers(ids: string[]): Promise<number> {
    const known = await this.userModel
      .countDocuments({ _id: { $in: ids.filter(isObjectIdString) } })
      .exec();
    return ids.length - known;
  }

  /**
   * Đường thêm một HS: không vào được lớp thì báo lỗi.
   * Trả false khi HS đã được thao tác khác thêm vào trước.
   */
  private async enrollOne(
    classId: string,
    studentId: string,
    feePolicy?: MidTermFeePolicy,
  ): Promise<boolean> {
    const { added, left, reason } = await this.enroll(
      classId,
      [studentId],
      feePolicy,
    );
    if (left.length === 0) return added.length > 0;
    if (reason === CLASS_BUSY) throw classBusyError();
    const cls = await this.classModel
      .findById(classId)
      .select('studentIds maxStudents')
      .lean()
      .exec();
    throw classFullError(cls ?? {});
  }

  // Thêm học sinh vào lớp
  async addStudentToClass(
    classId: string,
    rawStudentId: string,
    feePolicy?: MidTermFeePolicy,
  ): Promise<ClassEntity & { feeResult: FeeResult }> {
    const studentId = rawStudentId.toLowerCase();
    if (!isObjectIdString(classId))
      throw new NotFoundException('Không tìm thấy lớp học');
    const classDoc = await this.classModel
      .findById(classId)
      .select('+enrollments')
      .exec();
    if (!classDoc) throw new NotFoundException('Không tìm thấy lớp học');
    assertNotArchived('class', classDoc);
    await this.assertAllStudents([studentId]);
    await this.assertUsersNotArchived([studentId]);

    // Kiểm tra học sinh đã trong lớp chưa
    const isAlreadyInClass = classDoc.studentIds?.some(
      (id) => id.toString() === studentId,
    );

    // Lần thêm trước dừng khi chưa tạo xong khoản thu: làm nốt thay vì báo đã có.
    const unfinished = classDoc.enrollments?.some(
      (r) => r.feePending && sameId(r.studentId, studentId),
    );
    if (isAlreadyInClass && !unfinished) {
      throw new BadRequestException('Học sinh đã có trong lớp này');
    }

    if (!isAlreadyInClass) {
      await this.assertNoScheduleConflict(classDoc, [studentId]);
      await this.enrollOne(classId, studentId, feePolicy);
    }
    const fees = await this.fees.settleJoins(classId);

    const updated = (await this.findOne(classId)) as ClassDocument;
    return {
      ...updated.toObject<ClassEntity>(),
      feeResult: fees.get(studentId) ?? { createdCount: 0, total: 0 },
    };
  }

  // ---------- Học phí khi vào, rời lớp (FIN-05) ----------

  async previewJoinFees(
    classId: string,
    studentId: string,
    policy?: MidTermFeePolicy,
  ) {
    if (!isObjectIdString(studentId)) {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }
    await this.assertAllStudents([studentId]);
    return this.fees.previewJoin(classId, studentId.toLowerCase(), policy);
  }

  async previewLeave(classId: string, studentId: string, leftAt?: string) {
    if (!isObjectIdString(studentId)) {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }
    return this.fees.previewLeave(classId, studentId.toLowerCase(), leftAt);
  }

  async leaveClass(
    classId: string,
    rawStudentId: string,
    { charges, ...dto }: LeaveClassDto,
    adminId: string,
  ): Promise<LeaveResult> {
    if (!isObjectIdString(rawStudentId)) {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }
    const studentId = rawStudentId.toLowerCase();
    return this.fees.leaveClass(
      { ...dto, classId, studentId, choices: charges, adminId },
      () => this.pullStudent(classId, studentId),
    );
  }

  // ---------- Rời mọi lớp đang học (ACC-06) ----------

  /** Lớp em đang học. Lớp đã kết thúc hoặc đã lưu trữ thì để nguyên. */
  private studyingClasses(studentId: string) {
    return this.classModel.collection
      .find<{ _id: Types.ObjectId; name: string }>(
        {
          studentIds: { $in: idVariants(studentId) },
          status: { $ne: 'completed' },
          archivedAt: null,
        },
        { projection: { name: 1 } },
      )
      .sort({ _id: 1 })
      .toArray();
  }

  async previewLeaveAll(
    studentId: string,
    leftAt?: string,
  ): Promise<ClassLeavePreview> {
    const result: ClassLeavePreview = {
      blocked: false,
      classes: [],
      remainingTotal: 0,
    };
    for (const { _id, name } of await this.studyingClasses(studentId)) {
      const classId = String(_id);
      const one = await this.fees.previewLeave(classId, studentId, leftAt);
      result.blocked ||= one.blocked;
      result.remainingTotal += one.remainingTotal;
      result.classes.push({ classId, className: name, unpaid: one.unpaid });
    }
    return result;
  }

  /**
   * Rời mọi lớp đang học. Kiểm hết các lớp trước khi đổi lớp đầu tiên. Dừng giữa chừng thì gọi lại
   * chỉ làm các lớp còn lại; lựa chọn của lớp đã rời được bỏ qua.
   */
  async leaveAll(
    input: {
      studentId: string;
      leftAt: string;
      reason: LeaveReason;
      note?: string;
      adminId: string;
    },
    choices: LeaveChoice[] = [],
  ): Promise<Array<LeaveResult & { classId: string; className: string }>> {
    const { studentId } = input;
    const classes = await this.studyingClasses(studentId);
    const plans: Array<{
      classId: string;
      className: string;
      own: LeaveChoice[];
    }> = [];
    for (const { _id, name } of classes) {
      const classId = String(_id);
      const own = await this.fees.checkLeave({ ...input, classId }, choices);
      plans.push({ classId, className: name, own });
    }
    await this.fees.assertChoicesSettled(
      choices.filter((c) => !plans.some((p) => p.own.includes(c))),
      studentId,
      classes.map((c) => c._id),
    );

    const left: Array<LeaveResult & { classId: string; className: string }> =
      [];
    for (const { classId, className, own } of plans) {
      const result = await this.fees.leave(
        { ...input, classId, choices: own },
        () => this.pullStudent(classId, studentId),
      );
      if (result) left.push({ ...result, classId, className });
    }
    return left;
  }

  // Xóa học sinh khỏi lớp
  async removeStudentFromClass(
    classId: string,
    studentId: string,
    adminId?: string,
  ): Promise<ClassEntity> {
    if (!isObjectIdString(classId))
      throw new NotFoundException('Không tìm thấy lớp học');
    const classDoc = await this.classModel.findById(classId).exec();
    if (!classDoc) throw new NotFoundException('Không tìm thấy lớp học');
    assertNotArchived('class', classDoc);

    if (isObjectIdString(studentId)) {
      const id = studentId.toLowerCase();
      await this.fees.leave(
        { classId, studentId: id, reason: 'other', note: NO_REASON, adminId },
        () => this.pullStudent(classId, id),
      );
    }

    return this.findOne(classId);
  }

  /** Thêm nhiều học sinh: HS trùng lịch hoặc hết chỗ bị từ chối riêng, HS còn lại vẫn vào lớp. */
  async addStudentsToClass(
    classId: string,
    studentIds: string[],
  ): Promise<AddStudentsResult> {
    if (!isObjectIdString(classId))
      throw new NotFoundException('Không tìm thấy lớp học');
    const classDoc = await this.classModel.findById(classId).exec();
    if (!classDoc) throw new NotFoundException('Không tìm thấy lớp học');
    assertNotArchived('class', classDoc);
    const ids = [...new Set(studentIds.map((id) => id.toLowerCase()))];
    await this.assertAllStudents(ids);

    // HS đã trong lớp (kể cả dữ liệu cũ chưa có dòng ghi danh) giữ nguyên.
    const members = this.memberIds(classDoc);
    const alreadyInClass = ids.filter((id) => members.has(id));
    const newIds = ids.filter((id) => !members.has(id));
    await this.assertUsersNotArchived(newIds);
    const rejected = await this.rejectedBySchedule(classDoc, newIds);
    const rejectedIds = new Set(rejected.map((r) => r.studentId));
    const { added, left, reason } = await this.enroll(
      classId,
      newIds.filter((id) => !rejectedIds.has(id)),
    );
    const fees = await this.fees.settleJoins(classId);
    const feeResult = ids.reduce<FeeResult>(
      (sum, id) => ({
        createdCount: sum.createdCount + (fees.get(id)?.createdCount ?? 0),
        total: sum.total + (fees.get(id)?.total ?? 0),
      }),
      { createdCount: 0, total: 0 },
    );
    const updated = await this.findOne(classId);
    if (left.length > 0) {
      const users = await this.userModel
        .find({ _id: { $in: left } })
        .select('name')
        .lean()
        .exec();
      const nameOf = new Map(users.map((u) => [String(u._id), u.name]));
      rejected.push(
        ...left.map((studentId) => ({
          studentId,
          studentName: nameOf.get(studentId) ?? '',
          code: reason,
          message:
            reason === CLASS_BUSY
              ? CLASS_BUSY_MESSAGE
              : classFullMessage(updated),
          conflicts: [],
        })),
      );
    }
    return {
      class: updated,
      added,
      alreadyInClass,
      rejected,
      feeResult,
    };
  }

  async getStudentScheduleConflicts(
    classId: string,
    studentId: string,
    excludeClassId?: string,
  ) {
    return this.checkStudentScheduleConflict(
      studentId,
      classId,
      excludeClassId,
    );
  }

  /**
   * DAT-04: chuyển HS sang lớp khác. Không dùng transaction (môi trường standalone không có),
   * nên THÊM vào lớp mới trước rồi mới GỠ khỏi lớp cũ: dừng giữa chừng thì HS tạm ở cả 2 lớp,
   * không bao giờ mất khỏi cả hai, và gọi lại sẽ làm nốt. Bước gỡ là bước quyết định: 2 yêu cầu
   * khác nhau cùng chuyển HS ra khỏi một lớp thì chỉ một bên thắng, bên kia hoàn tác.
   * Hai lần gọi cho cùng một HS không được chạy song song (xem ApprovalsService.claimTransfer).
   * `beforeEnroll` chạy ngay trước khi thêm HS vào lớp mới, không chạy khi HS đã ở đó sẵn.
   */
  async transferStudentBetweenClasses(
    fromClassId: string,
    toClassId: string,
    studentId: string,
    beforeEnroll?: () => Promise<void>,
    adminId?: string,
  ): Promise<ClassEntity> {
    const fromClass = await this.classModel.findById(fromClassId).exec();
    if (!fromClass) throw new NotFoundException('Lớp hiện tại không tồn tại');

    const toClass = await this.classModel.findById(toClassId).exec();
    if (!toClass) throw new NotFoundException('Lớp chuyển đến không tồn tại');
    assertNotArchived('class', toClass);
    await this.assertUsersNotArchived([studentId]);

    const inFromClass = fromClass.studentIds?.some(
      (id) => id.toString() === studentId,
    );
    const inToClass = this.memberIds(toClass).has(studentId);
    // Lần trước đã chuyển xong nhưng dừng trước khi ghi kết quả: không còn gì phải làm.
    if (!inFromClass && inToClass) {
      await this.fees.settleJoins(toClassId, { transfer: true });
      return this.findOne(toClassId);
    }
    assertNotArchived('class', fromClass);
    if (!inFromClass) {
      throw new BadRequestException('Học sinh không thuộc lớp hiện tại');
    }

    await this.assertNoScheduleConflict(toClass, [studentId], fromClassId);
    await this.fees.assertNoCashPending(fromClassId, [studentId]);

    // Chỉ hoàn tác phần do chính lần gọi này thêm vào.
    if (!inToClass) await beforeEnroll?.();
    const added = !inToClass && (await this.enrollOne(toClassId, studentId));

    let left: LeaveResult | null;
    try {
      left = await this.fees.leave(
        {
          classId: fromClassId,
          studentId,
          reason: 'other',
          note: `Chuyển sang lớp ${toClass.name}`,
          adminId,
          transfer: true,
        },
        () => this.pullStudent(fromClassId, studentId),
      );
    } catch (error) {
      // Câu gỡ có thể đã chạy mà mất phản hồi: chỉ hoàn tác khi HS chắc chắn còn ở lớp cũ.
      // Không đọc lại được thì để HS ở cả hai lớp, duyệt lại sẽ làm nốt.
      const source = await this.classModel
        .findById(fromClassId)
        .select('studentIds')
        .lean()
        .exec();
      if (added && source && this.memberIds(source).has(studentId)) {
        await this.undoTransferEnrollment(toClassId, studentId);
      }
      throw error;
    }
    if (!left) {
      // HS vừa bị gỡ khỏi lớp cũ bởi thao tác khác (vd. một yêu cầu chuyển lớp khác).
      if (added) await this.undoTransferEnrollment(toClassId, studentId);
      throw new BadRequestException('Học sinh không thuộc lớp hiện tại');
    }
    await this.fees.settleJoins(toClassId, { transfer: true });

    return this.findOne(toClassId);
  }

  /** Các lớp trong hai lớp này mà HS đang ở. */
  async transferPlaces(
    fromClassId: string,
    toClassId: string,
    studentId: string,
  ): Promise<{ inFrom: boolean; inTo: boolean }> {
    const rows = await this.classModel
      .find({ _id: { $in: [fromClassId, toClassId] } })
      .select('studentIds')
      .lean()
      .exec();
    const isIn = (classId: string) =>
      rows.some(
        (c) => sameId(c._id, classId) && this.memberIds(c).has(studentId),
      );
    return { inFrom: isIn(fromClassId), inTo: isIn(toClassId) };
  }

  /** Gỡ HS khỏi lớp mới khi lần chuyển dở dang bị từ chối. HS vẫn ở lớp cũ. */
  async undoTransferEnrollment(
    toClassId: string,
    studentId: string,
  ): Promise<void> {
    await this.fees.undoJoin(toClassId, studentId);
    await this.pullStudent(toClassId, studentId);
  }
}
