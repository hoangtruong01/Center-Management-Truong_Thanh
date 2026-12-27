import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection, Model, Schema, Types } from 'mongoose';
import { Attendance } from '../attendance/schemas/attendance.schema';
import { ClassEntity } from '../classes/schemas/class.schema';
import {
  ArchivableKind,
  NOT_ARCHIVED,
  recordArchived,
} from '../common/archive/archive';
import { idVariants, isObjectIdString, toIdString } from '../common/authz';
import { UserRole } from '../common/enums/role.enum';
import { UserStatus } from '../common/enums/user-status.enum';
import { isDuplicateKeyError } from '../common/mongo/duplicate-key';
import { UNPAID_STATUSES } from '../payment-requests/overdue-debt';
import { StudentPaymentRequest } from '../payment-requests/schemas/student-payment-request.schema';
import { PushToken } from '../push/schemas/push-token.schema';
import { SessionStatus, SessionType } from '../sessions/dto/create-session.dto';
import {
  FixedScheduleClass,
  SlottedSession,
  heldSlotsOf,
  holdsSlot,
} from '../sessions/fixed-schedule';
import {
  assertNotMoved,
  assertOldSlotNotRestored,
  syncClassMovedSlots,
  syncMovedSlots,
} from '../sessions/moved-slots';
import { Session } from '../sessions/schemas/session.schema';
import {
  PlannedSession,
  TaughtClass,
  findClassTeacherConflicts,
  findTeacherConflicts,
  teacherConflictError,
} from '../sessions/teacher-conflicts';
import { User } from '../users/schemas/user.schema';
import { assertClassTeacherUsable } from '../users/teacher-account';

export type ArchiveWarning = 'HAS_UNPAID_REQUESTS' | 'HAS_ATTENDANCE';

export interface ClassBrief {
  _id: string;
  name: string;
}

/** Điều cần báo admin trước và sau khi lưu trữ. */
interface Impact {
  warnings: ArchiveWarning[];
  /** Số lượt điểm danh sẽ không còn được tính (chỉ có với buổi học). */
  attendanceCount?: number;
}

export type DeleteCheck = Impact & {
  mode: 'archive' | 'delete';
  activeClasses: ClassBrief[];
  /** Có giá trị = DELETE và archive sẽ bị từ chối. */
  blockedBy: 'FIXED_SCHEDULE' | null;
};
export type ArchiveResult = Impact & { archived: true };

export const CLASS_ARCHIVED_REASON = 'Lớp đã lưu trữ';
export const SESSION_ARCHIVED_REASON = 'Buổi học đã lưu trữ';

const MODEL_NAME: Record<ArchivableKind, string> = {
  user: User.name,
  class: ClassEntity.name,
  session: Session.name,
};

/** Tham chiếu không tính là "dữ liệu phát sinh" khi quyết định xoá hẳn hay lưu trữ. */
const IGNORED_MODELS: Record<ArchivableKind, string[]> = {
  user: ['Notification', PushToken.name],
  // Buổi học xét riêng: chỉ buổi đã điểm danh mới tính.
  class: ['Notification', Session.name],
  session: ['Notification'],
};

type Raw = Record<string, unknown> & {
  _id: Types.ObjectId;
  role?: string;
  status?: string;
  archivedAt?: Date | null;
  statusBeforeArchive?: string;
  studentIds?: unknown[] | null;
  enrollments?: unknown[] | null;
  classId?: unknown;
  teacherId?: unknown;
  oldSlotOf?: unknown;
  restoredSlotOf?: unknown;
};

const conflict = (code: string, message: string, extra: object = {}) =>
  new ConflictException({ statusCode: 409, code, message, ...extra });

/** Đường dẫn trong schema (gồm mảng id) tham chiếu tới model `ref`. */
function refPaths(schema: Schema, ref: string): string[] {
  const out: string[] = [];
  schema.eachPath((path, type) => {
    const t = type as unknown as {
      options?: { ref?: unknown };
      caster?: { options?: { ref?: unknown } };
    };
    if (t.options?.ref === ref || t.caster?.options?.ref === ref)
      out.push(path);
  });
  return out;
}

/**
 * Xoá, lưu trữ, khôi phục người dùng, lớp và buổi học (DAT-03).
 * Bản ghi đã có dữ liệu phát sinh thì không bao giờ xoá hẳn, chỉ lưu trữ.
 */
@Injectable()
export class ArchiveService {
  constructor(@InjectConnection() private readonly connection: Connection) {}

  async check(kind: ArchivableKind, id: string): Promise<DeleteCheck> {
    const doc = await this.load(kind, id);
    const [hasData, activeClasses, impact, fixed] = await Promise.all([
      this.hasData(kind, doc),
      this.activeClassesOf(kind, doc),
      this.impact(kind, doc),
      this.holdsFixedSlot(kind, doc),
    ]);
    return {
      mode: hasData ? 'archive' : 'delete',
      ...impact,
      activeClasses,
      blockedBy: fixed ? 'FIXED_SCHEDULE' : null,
    };
  }

  /** Có dữ liệu phát sinh thì lưu trữ, chưa có thì xoá hẳn. */
  async remove(
    kind: ArchivableKind,
    id: string,
    adminId: string,
  ): Promise<ArchiveResult | { deleted: true }> {
    const doc = await this.load(kind, id);
    if (await this.hasData(kind, doc)) return this.archive(kind, id, adminId);
    await this.assertRemovable(kind, doc, adminId);

    // Lớp: điều kiện nằm trong câu xoá, học sinh vừa được thêm vào thì chuyển sang lưu trữ.
    const unchanged =
      kind === 'class'
        ? {
            'studentIds.0': { $exists: false },
            'enrollments.0': { $exists: false },
          }
        : this.sameTime(kind, doc);
    const res = await this.model(MODEL_NAME[kind])
      .deleteOne({ _id: id, ...unchanged })
      .exec();
    if (res.deletedCount === 0) {
      if (kind === 'class') return this.archive(kind, id, adminId);
      throw kind === 'session' ? this.changed() : this.notFound();
    }
    if (kind === 'class') {
      await this.model(Session.name)
        .deleteMany({ classId: new Types.ObjectId(id) })
        .exec();
    }
    if (kind === 'session') await syncMovedSlots(this.model(Session.name), id);
    if (kind === 'user') {
      await this.removePushTokens(id);
      // Không để PH còn trỏ tới HS không còn tồn tại.
      await this.model(User.name)
        .updateMany({ childrenIds: id }, { $pull: { childrenIds: id } })
        .exec();
    }
    return { deleted: true };
  }

  async archive(
    kind: ArchivableKind,
    id: string,
    adminId: string,
    reason?: string,
  ): Promise<ArchiveResult> {
    const doc = await this.load(kind, id);
    await this.assertRemovable(kind, doc, adminId);
    const impact = await this.impact(kind, doc);
    const now = new Date();
    const by = new Types.ObjectId(adminId);

    const set: Record<string, unknown> = {
      statusBeforeArchive: '$status',
      archivedAt: now,
      archivedBy: by,
      // $literal: lý do do người dùng nhập, không được hiểu thành biểu thức.
      archiveReason: { $literal: reason?.trim() || null },
      updatedAt: now,
    };
    if (kind === 'user') {
      set.status = UserStatus.Locked;
      // Đăng xuất mọi thiết bị.
      set.tokenVersion = { $add: [{ $ifNull: ['$tokenVersion', 0] }, 1] };
    } else if (kind === 'class') {
      set.status = 'inactive';
    } else {
      set.status = SessionStatus.Cancelled;
      set.isActive = false;
      if (doc.status !== SessionStatus.Cancelled) {
        set.cancelReason = SESSION_ARCHIVED_REASON;
        set.cancelledAt = now;
        set.cancelledBy = by;
      }
    }

    // Điều kiện status: buổi vừa đổi trạng thái giữa chừng thì không ghi đè lý do huỷ.
    const res = await this.raw(kind).updateOne(
      {
        _id: doc._id,
        ...NOT_ARCHIVED,
        status: doc.status ?? null,
        ...this.sameTime(kind, doc),
      } as object,
      [{ $set: set }] as never,
    );
    if (res.matchedCount === 0) throw this.changed();

    if (kind === 'user') await this.removePushTokens(id);
    if (kind === 'session') await syncMovedSlots(this.model(Session.name), id);
    if (kind === 'class') {
      try {
        await this.cancelFutureSessions(id, by, now);
      } catch (err) {
        await this.unarchive(kind, { ...doc, statusBeforeArchive: doc.status });
        throw err;
      }
    }
    return { archived: true, ...impact };
  }

  /** Về trạng thái trước khi lưu trữ. Buổi bị huỷ do lưu trữ lớp không tự khôi phục. */
  async restore(kind: ArchivableKind, id: string): Promise<{ restored: true }> {
    const doc = await this.load(kind, id);
    if (!doc.archivedAt) {
      throw conflict('NOT_ARCHIVED', 'Bản ghi không ở trạng thái lưu trữ');
    }
    if (kind === 'session') await this.assertSessionRestorable(doc);
    if (
      kind === 'class' &&
      (doc.statusBeforeArchive ?? 'active') === 'active'
    ) {
      await assertClassTeacherUsable(this.model(User.name), doc.teacherId);
      const busy = await findClassTeacherConflicts(this.teaching(), null, {
        ...(doc as unknown as TaughtClass),
        status: 'active',
        archivedAt: null,
      });
      if (busy.length > 0) throw teacherConflictError(busy);
    }
    try {
      if (!(await this.unarchive(kind, doc))) {
        throw conflict('NOT_ARCHIVED', 'Bản ghi không ở trạng thái lưu trữ');
      }
    } catch (err) {
      if (kind === 'session' && isDuplicateKeyError(err))
        throw this.slotTaken();
      throw err;
    }
    if (kind === 'session') await syncMovedSlots(this.model(Session.name), id);
    return { restored: true };
  }

  // ---------- Bên trong ----------

  private model(name: string): Model<any> {
    return this.connection.model(name);
  }

  private teaching() {
    return {
      session: this.model(Session.name),
      class: this.model(ClassEntity.name),
    };
  }

  /** Collection gốc: cập nhật bằng biểu thức, không qua hook tự tính của schema. */
  private raw(kind: ArchivableKind) {
    return this.model(MODEL_NAME[kind]).collection;
  }

  private notFound() {
    return new NotFoundException('Không tìm thấy');
  }

  private changed() {
    return conflict(
      'ALREADY_ARCHIVED',
      'Bản ghi vừa được thay đổi hoặc đã được lưu trữ',
    );
  }

  /** Buổi học vừa bị dời sang giờ khác thì phần kiểm lịch cố định không còn đúng: không ghi. */
  private sameTime(kind: ArchivableKind, doc: Raw): object {
    return kind === 'session' ? { startTime: doc.startTime } : {};
  }

  private async load(kind: ArchivableKind, id: string): Promise<Raw> {
    if (!isObjectIdString(id)) throw this.notFound();
    const doc = await this.raw(kind).findOne({ _id: new Types.ObjectId(id) });
    if (!doc) throw this.notFound();
    return doc as unknown as Raw;
  }

  private async unarchive(kind: ArchivableKind, doc: Raw): Promise<boolean> {
    const fallback = kind === 'session' ? SessionStatus.Pending : 'active';
    const status = doc.statusBeforeArchive ?? fallback;
    const set: Record<string, unknown> = { status, updatedAt: new Date() };
    const unset: Record<string, ''> = {
      archivedAt: '',
      archivedBy: '',
      archiveReason: '',
      statusBeforeArchive: '',
    };
    if (kind === 'session' && status !== SessionStatus.Cancelled) {
      set.isActive = true;
      Object.assign(unset, {
        cancelReason: '',
        cancelledAt: '',
        cancelledBy: '',
      });
    }
    const res = await this.raw(kind).updateOne(
      { _id: doc._id, archivedAt: { $ne: null } } as object,
      {
        $set: set,
        $unset: unset,
        // Các buổi học trong lúc lưu trữ không tính vắng, kể cả sau khi khôi phục.
        ...(kind === 'user'
          ? {
              $push: {
                archivedPeriods: { from: doc.archivedAt, to: new Date() },
              },
            }
          : {}),
      } as object,
    );
    return res.matchedCount > 0;
  }

  private async assertRemovable(
    kind: ArchivableKind,
    doc: Raw,
    adminId: string,
  ): Promise<void> {
    if (kind === 'user' && String(doc._id) === adminId) {
      throw new BadRequestException({
        statusCode: 400,
        code: 'CANNOT_ARCHIVE_SELF',
        message: 'Không thể xoá hoặc lưu trữ tài khoản đang đăng nhập',
      });
    }
    if (doc.archivedAt) {
      throw conflict('ALREADY_ARCHIVED', 'Bản ghi đã được lưu trữ');
    }
    if (await this.holdsFixedSlot(kind, doc)) {
      throw conflict(
        'SESSION_IN_FIXED_SCHEDULE',
        'Buổi này thuộc lịch cố định của lớp. Hãy dùng Cho nghỉ để báo nghỉ.',
      );
    }
    const classes = await this.activeClassesOf(kind, doc);
    if (classes.length > 0) {
      throw conflict(
        'TEACHER_HAS_ACTIVE_CLASSES',
        `Giáo viên đang dạy ${classes.length} lớp. Hãy đổi giáo viên cho các lớp này trước.`,
        { classes },
      );
    }
  }

  /**
   * Buổi thường duy nhất đang giữ một ô lịch cố định của lớp. Web và mobile dựng ô từ lịch cố định
   * khi không thấy bản ghi, nên bỏ buổi này đi thì ô hiện lại như vẫn học, kể cả buổi đã báo nghỉ.
   */
  private async holdsFixedSlot(
    kind: ArchivableKind,
    doc: Raw,
  ): Promise<boolean> {
    if (kind !== 'session' || doc.archivedAt || !doc.classId) return false;
    if ((doc.type ?? SessionType.Regular) !== SessionType.Regular) return false;
    const session = doc as unknown as SlottedSession;
    const cls = await this.model(ClassEntity.name)
      .findById(doc.classId)
      .select('schedule startDate endDate archivedAt')
      .lean<FixedScheduleClass & { archivedAt?: Date | null }>()
      .exec();
    if (!cls || cls.archivedAt) return false;
    const slots = heldSlotsOf(cls, session);
    if (slots.length === 0) return false;

    // Bản ghi trùng: ô nào cũng còn buổi thường khác giữ thì bỏ buổi này được.
    const others = await this.model(Session.name)
      .find({
        _id: { $ne: doc._id },
        classId: doc.classId,
        type: SessionType.Regular,
        startTime: {
          $lt: slots.reduce(
            (x, s) => (s.endTime > x ? s.endTime : x),
            slots[0].endTime,
          ),
        },
        endTime: {
          $gt: slots.reduce(
            (x, s) => (s.startTime < x ? s.startTime : x),
            slots[0].startTime,
          ),
        },
        ...NOT_ARCHIVED,
      })
      .select('startTime endTime fixedStart')
      .lean<SlottedSession[]>()
      .exec();
    return slots.some((slot) => !others.some((o) => holdsSlot(cls, o, slot)));
  }

  private async activeClassesOf(
    kind: ArchivableKind,
    doc: Raw,
  ): Promise<ClassBrief[]> {
    if (kind !== 'user' || doc.role !== UserRole.Teacher) return [];
    const rows = await this.raw('class')
      .find({
        teacherId: { $in: idVariants(doc._id) },
        status: 'active',
        ...NOT_ARCHIVED,
      } as object)
      .project({ name: 1 })
      .sort({ name: 1 })
      .toArray();
    return rows.map((c) => ({
      _id: String(c._id),
      name: String(c.name ?? ''),
    }));
  }

  private async impact(kind: ArchivableKind, doc: Raw): Promise<Impact> {
    if (kind === 'session') {
      const attendanceCount = await this.model(Attendance.name)
        .countDocuments({ sessionId: doc._id })
        .exec();
      return {
        warnings: attendanceCount > 0 ? ['HAS_ATTENDANCE'] : [],
        attendanceCount,
      };
    }
    if (kind === 'user' && doc.role === UserRole.Student) {
      const unpaid = await this.model(StudentPaymentRequest.name).exists({
        studentId: doc._id,
        status: { $in: UNPAID_STATUSES },
      });
      if (unpaid) return { warnings: ['HAS_UNPAID_REQUESTS'] };
    }
    return { warnings: [] };
  }

  /**
   * Còn bản ghi nào trỏ tới không. Quét mọi model đã đăng ký nên model thêm sau này tự được tính.
   */
  private async hasData(kind: ArchivableKind, doc: Raw): Promise<boolean> {
    // Lớp còn học sinh hoặc còn lịch sử ghi danh (ngày vào lớp) thì không xoá hẳn.
    if (
      kind === 'class' &&
      (doc.studentIds?.length || doc.enrollments?.length)
    ) {
      return true;
    }
    const ids = idVariants(doc._id);
    const checks: Array<Promise<boolean>> = [];
    for (const name of this.connection.modelNames()) {
      if (IGNORED_MODELS[kind].includes(name)) continue;
      const model = this.model(name);
      const paths = refPaths(model.schema, MODEL_NAME[kind]);
      if (paths.length === 0) continue;
      // Dùng collection để khớp cả dữ liệu cũ lưu id dạng chuỗi.
      checks.push(
        model.collection
          .findOne(
            { $or: paths.map((p) => ({ [p]: { $in: ids } })) } as object,
            { projection: { _id: 1 } },
          )
          .then((found) => !!found),
      );
    }
    if (kind === 'class') checks.push(this.hasAttendedSession(ids));
    return (await Promise.all(checks)).some(Boolean);
  }

  private async hasAttendedSession(
    classIds: Array<string | Types.ObjectId>,
  ): Promise<boolean> {
    const sessionIds = await this.raw('session')
      .find({ classId: { $in: classIds } } as object)
      .project({ _id: 1 })
      .toArray();
    if (sessionIds.length === 0) return false;
    return !!(await this.model(Attendance.name).exists({
      sessionId: { $in: sessionIds.map((s) => s._id) },
    }));
  }

  private async cancelFutureSessions(
    classId: string,
    by: Types.ObjectId,
    now: Date,
  ): Promise<void> {
    await this.model(Session.name)
      .updateMany(
        {
          classId: new Types.ObjectId(classId),
          startTime: { $gt: now },
          status: { $ne: SessionStatus.Cancelled },
        },
        {
          $set: {
            status: SessionStatus.Cancelled,
            cancelReason: CLASS_ARCHIVED_REASON,
            cancelledAt: now,
            cancelledBy: by,
          },
        },
      )
      .exec();
    await syncClassMovedSlots(this.model(Session.name), classId);
  }

  private slotTaken() {
    return conflict(
      'SESSION_SLOT_TAKEN',
      'Khung giờ này của lớp đã có buổi học khác',
    );
  }

  private async assertSessionRestorable(doc: Raw): Promise<void> {
    if (!doc.classId) return;
    const cls = await this.model(ClassEntity.name)
      .findById(doc.classId)
      .select('archivedAt teacherId')
      .lean<{ archivedAt?: Date | null; teacherId?: unknown }>()
      .exec();
    if (cls?.archivedAt) throw recordArchived('class');
    const cancelled = doc.statusBeforeArchive === SessionStatus.Cancelled;
    await assertNotMoved(this.model(Session.name), {
      classId: doc.classId,
      oldSlotOf: doc.oldSlotOf ?? (cancelled ? undefined : doc.restoredSlotOf),
    });
    if (cancelled) return;
    await assertOldSlotNotRestored(this.model(Session.name), doc);
    const other = await this.model(Session.name).exists({
      _id: { $ne: doc._id },
      classId: doc.classId,
      startTime: { $lt: doc.endTime },
      endTime: { $gt: doc.startTime },
      status: { $ne: SessionStatus.Cancelled },
    });
    if (other) throw this.slotTaken();
    const [busy] = await findTeacherConflicts(
      this.teaching(),
      toIdString(doc.teacherId) ?? toIdString(cls?.teacherId),
      [doc as unknown as PlannedSession],
      { exceptSession: doc._id },
    );
    if (busy.length > 0) throw teacherConflictError(busy);
  }

  private async removePushTokens(userId: string): Promise<void> {
    await this.model(PushToken.name)
      .deleteMany({ userId: new Types.ObjectId(userId) })
      .exec();
  }
}
