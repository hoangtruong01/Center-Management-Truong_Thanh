import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model, Types } from 'mongoose';
import {
  ApprovalRequest,
  ApprovalRequestDocument,
  ApprovalStatus,
  ApprovalType,
} from './schemas/approval-request.schema';
import { UsersService } from '../users/users.service';
import { UserStatus } from '../common/enums/user-status.enum';
import {
  ClassesService,
  STUDENT_SCHEDULE_CONFLICT,
} from '../classes/classes.service';
import { conflictList } from '../classes/schedule-conflicts';
import { ClassEntity } from '../classes/schemas/class.schema';
import { Branch, BranchDocument } from '../branches/schemas/branch.schema';
import { NotificationsService } from '../notifications/notifications.service';
import {
  LeaveRequestView,
  LeaveRequestsService,
  QueueRef,
} from '../leave-requests/leave-requests.service';
import { LeaveStatus } from '../leave-requests/schemas/leave-request.schema';
import { CreateClassTransferRequestDto } from './dto/create-class-transfer-request.dto';
import { Actor, isObjectIdString, toIdString } from '../common/authz';
import { isDuplicateKeyError } from '../common/mongo/duplicate-key';
import { escapeRegex } from '../common/email-match';
import {
  CLOSED_STATUSES,
  LEAVE_QUEUE_TYPE,
  ListApprovalsDto,
  QUEUE_TYPES,
  QueueType,
} from './dto/list-approvals.dto';

/**
 * Yêu cầu ở trạng thái "đang duyệt" quá lâu là do máy chủ dừng giữa chừng: cho duyệt lại.
 * Các bước duyệt đều chạy lại được (xem transferStudentBetweenClasses).
 */
export const TRANSFER_CLAIM_MS = 2 * 60_000;

const alreadyProcessed = () =>
  new ConflictException({
    statusCode: 409,
    code: 'REQUEST_ALREADY_PROCESSED',
    message: 'Yêu cầu này đã được xử lý hoặc đang được admin khác xử lý',
  });

const studentBusy = () =>
  new ConflictException({
    statusCode: 409,
    code: 'STUDENT_TRANSFER_IN_PROGRESS',
    message:
      'Học sinh này đang được chuyển lớp ở một yêu cầu khác. Vui lòng duyệt xong yêu cầu đó rồi thử lại',
  });

const transferDone = () =>
  new ConflictException({
    statusCode: 409,
    code: 'TRANSFER_ALREADY_DONE',
    message:
      'Học sinh đã được chuyển sang lớp mới. Hãy bấm duyệt để hoàn tất yêu cầu này',
  });

/**
 * Yêu cầu này đang hoặc sắp thêm HS vào lớp mới mà chưa duyệt xong. Còn cờ này khi yêu cầu về lại
 * chờ duyệt nghĩa là lần duyệt trước dừng giữa chừng, HS có thể đang ở cả hai lớp.
 */
const ADDED_TO_NEW_CLASS = 'metadata.addedToNewClass';

/** Chờ duyệt, hoặc đang duyệt dở nhưng đã quá hạn giữ chỗ. */
const claimable = (): FilterQuery<ApprovalRequestDocument> => ({
  $or: [
    { status: ApprovalStatus.Pending },
    {
      status: ApprovalStatus.Processing,
      processingAt: { $lt: new Date(Date.now() - TRANSFER_CLAIM_MS) },
    },
  ],
});

const transferOf = (req: ApprovalRequest) => ({
  studentId: req.metadata?.studentId as string,
  fromClassId: req.metadata?.fromClassId as string,
  toClassId: req.metadata?.toClassId as string,
});

/** Yêu cầu còn do chính lần gọi này giữ. */
const claimOf = (
  req: ApprovalRequestDocument,
): FilterQuery<ApprovalRequestDocument> => ({
  _id: req._id,
  status: ApprovalStatus.Processing,
  processingAt: req.processingAt,
});

type QueueRow = ApprovalRequest & {
  _id: Types.ObjectId;
  createdAt: Date;
  updatedAt?: Date;
};

/** Một dòng trong hàng duyệt. Không có dữ liệu thì null (vd. tài khoản đã bị xoá). */
export interface ApprovalQueueItem {
  _id: string;
  type: ApprovalType | typeof LEAVE_QUEUE_TYPE;
  status: ApprovalStatus | LeaveStatus;
  createdAt: Date;
  userId: string | null;
  name: string | null;
  email: string | null;
  phone: string | null;
  role: string | null;
  /** Cơ sở của tài khoản. Tên null khi cơ sở đã bị xoá. */
  branchId: string | null;
  branchName: string | null;
  contactType: string | null;
  message: string | null;
  resolvedAt: Date | null;
  resolvedByName: string | null;
  note: string | null;
  /** Chỉ có ở đơn xin nghỉ. */
  leave?: LeaveRequestView;
}

export interface ApprovalQueuePage {
  items: ApprovalQueueItem[];
  total: number;
  page: number;
  limit: number;
  pendingCounts: QueueCounts;
}

/** `total` chỉ gồm ba loại cũ: client cũ dùng số này cho huy hiệu mà không hiện được đơn xin nghỉ. */
export type QueueCounts = Record<
  QueueType | typeof LEAVE_QUEUE_TYPE | 'total',
  number
>;

/** Đơn xin nghỉ hiện như một dòng của hàng duyệt: tên học sinh, số điện thoại phụ huynh. */
const leaveItem = (leave: LeaveRequestView): ApprovalQueueItem => ({
  _id: leave._id,
  type: LEAVE_QUEUE_TYPE,
  status: leave.status,
  createdAt: leave.createdAt!,
  userId: leave.student?._id ?? null,
  name: leave.student?.name ?? null,
  email: null,
  phone: leave.sender?.phone ?? null,
  role: null,
  branchId: leave.branch?._id ?? null,
  branchName: leave.branch?.name ?? null,
  contactType: null,
  message: leave.note,
  resolvedAt: leave.reviewedAt,
  resolvedByName: leave.reviewedBy?.name ?? null,
  note: leave.rejectReason,
  leave,
});

type TransferAuditLog = {
  action: 'requested' | 'approved' | 'rejected' | 'executed';
  by?: string;
  at: Date;
  note?: string;
};

@Injectable()
export class ApprovalsService {
  private readonly logger = new Logger(ApprovalsService.name);

  constructor(
    @InjectModel(ApprovalRequest.name)
    private readonly approvalModel: Model<ApprovalRequestDocument>,
    @InjectModel(Branch.name)
    private readonly branchModel: Model<BranchDocument>,
    private readonly usersService: UsersService,
    private readonly classesService: ClassesService,
    private readonly notificationsService: NotificationsService,
    private readonly leaveRequests: LeaveRequestsService,
  ) {}

  async createRegisterRequest(userId: string) {
    return this.approvalModel.create({
      userId,
      type: ApprovalType.Register,
      status: ApprovalStatus.Pending,
    });
  }

  /**
   * Yêu cầu đặt lại mật khẩu: mỗi người chỉ có 1 yêu cầu đang chờ. Gửi lại khi đã có
   * yêu cầu chờ duyệt thì giữ nguyên yêu cầu cũ (không tạo thêm, không làm đầy hàng chờ).
   */
  async createPasswordResetRequest(userId: string, email: string) {
    return this.approvalModel.findOneAndUpdate(
      {
        userId,
        type: ApprovalType.PasswordReset,
        status: ApprovalStatus.Pending,
      },
      { $setOnInsert: { metadata: { email, requestedAt: new Date() } } },
      { upsert: true, new: true },
    );
  }

  async createContactRequest(dto: {
    name: string;
    email?: string;
    phone?: string;
    message: string;
    type: string;
  }) {
    const { email, phone, ...rest } = dto;
    return this.approvalModel.create({
      type: ApprovalType.Contact,
      status: ApprovalStatus.Pending,
      metadata: {
        ...rest,
        // Người gửi có thể chỉ để lại một trong hai: không lưu trường trống.
        ...(email ? { email } : {}),
        ...(phone ? { phone } : {}),
        requestedAt: new Date(),
      },
    });
  }

  /** Hàng duyệt chung: liên hệ, quên mật khẩu, đăng ký, đơn xin nghỉ (mới nhất trước). */
  async listQueue(
    actor: Actor,
    query: ListApprovalsDto,
  ): Promise<ApprovalQueuePage> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const status = query.status ?? ApprovalStatus.Pending;
    const types = query.type ?? QUEUE_TYPES;
    const filter: FilterQuery<ApprovalRequestDocument> = {
      type: {
        $in: query.classId ? [] : types.filter((t) => t !== LEAVE_QUEUE_TYPE),
      },
      ...(query.branchId
        ? {
            userId: {
              $in: await this.usersService.findIdsByBranch(query.branchId),
            },
          }
        : {}),
      ...(status === 'all'
        ? {}
        : { status: status === 'closed' ? { $in: CLOSED_STATUSES } : status }),
    };
    const q = query.q?.trim();
    const rx = q ? new RegExp(escapeRegex(q), 'i') : null;
    if (rx) {
      filter.$or = [
        { userId: { $in: await this.usersService.findIdsByContact(rx) } },
        ...['name', 'email', 'phone', 'message'].map((f) => ({
          [`metadata.${f}`]: rx,
        })),
      ];
    }
    // Hai bộ dữ liệu: lấy đủ tới trang này ở mỗi bên rồi trộn theo ngày tạo.
    const take = page * limit;
    const [refs, total, leaves, pendingCounts] = await Promise.all([
      this.approvalModel
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .limit(take)
        .select('createdAt')
        .lean<QueueRef[]>()
        .exec(),
      this.approvalModel.countDocuments(filter).exec(),
      (types as readonly string[]).includes(LEAVE_QUEUE_TYPE)
        ? this.leaveRequests.queueRefs({ ...query, status }, rx, take)
        : { refs: [], total: 0 },
      this.pendingCounts(),
    ]);
    const ids = [...refs, ...leaves.refs]
      .sort(
        (a, b) =>
          +(b.createdAt ?? 0) - +(a.createdAt ?? 0) ||
          (String(a._id) < String(b._id) ? 1 : -1),
      )
      .slice(take - limit, take)
      .map((r) => r._id);
    const [rows, views] = await Promise.all([
      this.approvalModel
        .find({ _id: { $in: ids } })
        .lean<QueueRow[]>()
        .exec(),
      leaves.total ? this.leaveRequests.viewsByIds(actor, ids) : [],
    ]);
    const items = new Map(
      [...(await this.toQueueItems(rows)), ...views.map(leaveItem)].map((i) => [
        i._id,
        i,
      ]),
    );
    return {
      items: ids.flatMap((id) => items.get(String(id)) ?? []),
      total: total + leaves.total,
      page,
      limit,
      pendingCounts,
    };
  }

  /** Số yêu cầu đang chờ theo loại, dùng cho huy hiệu ở menu. */
  async pendingCounts(): Promise<QueueCounts> {
    const { total: leaveRequests } = await this.leaveRequests.queueRefs(
      { status: LeaveStatus.Pending },
      null,
      1,
    );
    const rows = await this.approvalModel
      .aggregate<{ _id: QueueType; count: number }>([
        {
          $match: {
            type: { $in: [...QUEUE_TYPES] },
            status: ApprovalStatus.Pending,
          },
        },
        { $group: { _id: '$type', count: { $sum: 1 } } },
      ])
      .exec();
    const counts: QueueCounts = {
      contact: 0,
      password_reset: 0,
      register: 0,
      total: 0,
      leave_request: leaveRequests,
    };
    for (const { _id, count } of rows) {
      counts[_id] = count;
      counts.total += count;
    }
    return counts;
  }

  /** Đóng yêu cầu liên hệ hoặc quên mật khẩu. */
  async resolveRequest(
    id: string,
    adminId: string,
    note?: string,
  ): Promise<ApprovalQueueItem> {
    const notFound = () => new NotFoundException('Không tìm thấy yêu cầu');
    if (!isObjectIdString(id)) throw notFound();
    const updated = await this.approvalModel
      .findOneAndUpdate(
        {
          _id: id,
          type: { $in: [ApprovalType.Contact, ApprovalType.PasswordReset] },
          status: ApprovalStatus.Pending,
        },
        {
          $set: {
            status: ApprovalStatus.Resolved,
            approvedBy: adminId,
            resolvedAt: new Date(),
            ...(note ? { note } : {}),
          },
        },
        { new: true },
      )
      .lean<QueueRow>()
      .exec();
    if (updated) return (await this.toQueueItems([updated]))[0];

    const current = await this.approvalModel.findById(id).lean().exec();
    if (!current || !(QUEUE_TYPES as readonly string[]).includes(current.type)) {
      throw notFound();
    }
    if (current.type === ApprovalType.Register) {
      throw new BadRequestException({
        statusCode: 400,
        code: 'APPROVAL_TYPE_NOT_RESOLVABLE',
        message: 'Yêu cầu đăng ký phải duyệt hoặc từ chối',
      });
    }
    throw alreadyProcessed();
  }

  private async toQueueItems(rows: QueueRow[]): Promise<ApprovalQueueItem[]> {
    const users = await this.usersService.findBriefByIds(
      rows.flatMap((r) => [r.userId, r.approvedBy]),
    );
    const userOf = (r: QueueRow) => (r.userId ? users.get(r.userId) : undefined);
    const branchNames = await this.branchNamesOf(
      rows.map((r) => userOf(r)?.branchId),
    );
    return rows.map((r) => {
      const meta = r.metadata ?? {};
      const user = userOf(r);
      const branchId = toIdString(user?.branchId) || null;
      const text = (v: unknown) => (typeof v === 'string' && v ? v : null);
      return {
        _id: String(r._id),
        type: r.type,
        status: r.status,
        createdAt: r.createdAt,
        userId: r.userId ?? null,
        name: user?.name ?? text(meta.name),
        email: user?.email ?? text(meta.email),
        phone: user?.phone ?? text(meta.phone),
        role: user?.role ?? null,
        branchId,
        branchName: (branchId && branchNames.get(branchId)) || null,
        contactType: text(meta.type),
        message: text(meta.message),
        // Yêu cầu xử lý trước khi có resolvedAt: lấy lần sửa cuối.
        resolvedAt:
          r.resolvedAt ??
          (r.status === ApprovalStatus.Pending ? null : (r.updatedAt ?? null)),
        resolvedByName:
          (r.approvedBy && users.get(r.approvedBy)?.name) || null,
        note: r.note ?? null,
      };
    });
  }

  private async branchNamesOf(ids: unknown[]): Promise<Map<string, string>> {
    const valid = [...new Set(ids.map(toIdString))].filter(isObjectIdString);
    if (!valid.length) return new Map();
    const branches = await this.branchModel
      .find({ _id: { $in: valid } })
      .select('name')
      .lean()
      .exec();
    return new Map(branches.map((b) => [String(b._id), b.name]));
  }

  async createClassTransferRequest(
    dto: CreateClassTransferRequestDto,
    requestedBy: string,
  ) {
    if (dto.fromClassId === dto.toClassId) {
      throw new BadRequestException('Lớp chuyển đến phải khác lớp hiện tại');
    }

    const [student, fromClass, toClass] = await Promise.all([
      this.usersService.findById(dto.studentId),
      this.classesService.findOne(dto.fromClassId),
      this.classesService.findOne(dto.toClassId),
    ]);

    // findOne trả studentIds đã populate nên phải lấy _id, không so trực tiếp.
    const inFromClass = fromClass.studentIds?.some(
      (s: any) => String(s?._id ?? s) === dto.studentId,
    );
    if (!inFromClass) {
      throw new BadRequestException('Học sinh không thuộc lớp hiện tại');
    }

    const duplicatedPending = await this.approvalModel.findOne({
      type: ApprovalType.ClassTransfer,
      status: { $in: [ApprovalStatus.Pending, ApprovalStatus.Processing] },
      'metadata.studentId': dto.studentId,
      'metadata.fromClassId': dto.fromClassId,
      'metadata.toClassId': dto.toClassId,
    });

    if (duplicatedPending) {
      throw new BadRequestException('Yêu cầu chuyển lớp này đang chờ duyệt');
    }

    const conflictCheck =
      await this.classesService.checkStudentScheduleConflict(
        dto.studentId,
        dto.toClassId,
        dto.fromClassId,
      );

    const created = await this.approvalModel.create({
      type: ApprovalType.ClassTransfer,
      status: ApprovalStatus.Pending,
      metadata: {
        studentId: dto.studentId,
        studentName: student.name,
        fromClassId: dto.fromClassId,
        fromClassName: fromClass.name,
        toClassId: dto.toClassId,
        toClassName: toClass.name,
        reason: dto.reason,
        requestedBy,
        requestedAt: new Date(),
        initialConflict: conflictCheck,
        auditLogs: [
          {
            action: 'requested',
            by: requestedBy,
            at: new Date(),
            note: dto.reason,
          } satisfies TransferAuditLog,
        ],
      },
    });

    return created;
  }

  async listClassTransferRequests(status?: ApprovalStatus, keyword?: string) {
    const query: Record<string, any> = { type: ApprovalType.ClassTransfer };
    if (status) {
      query.status =
        status === ApprovalStatus.Pending
          ? { $in: [ApprovalStatus.Pending, ApprovalStatus.Processing] }
          : status;
    }

    if (keyword?.trim()) {
      const kw = escapeRegex(keyword.trim());
      query.$or = [
        { 'metadata.studentName': { $regex: kw, $options: 'i' } },
        { 'metadata.fromClassName': { $regex: kw, $options: 'i' } },
        { 'metadata.toClassName': { $regex: kw, $options: 'i' } },
      ];
    }

    const rows = await this.approvalModel
      .find(query)
      .sort({ createdAt: -1 })
      .lean();
    // Client chỉ biết 3 trạng thái: đang duyệt dở vẫn là "chờ duyệt".
    return rows.map((r) =>
      r.status === ApprovalStatus.Processing
        ? { ...r, status: ApprovalStatus.Pending }
        : r,
    );
  }

  /**
   * DAT-04: duyệt chuyển lớp đúng một lần, kể cả khi 2 admin bấm cùng lúc.
   * 1. Giữ chỗ: pending -> processing (có điều kiện). Không giữ được thì 409.
   * 2. Chuyển lớp. Lỗi thì trả yêu cầu về pending.
   * 3. processing -> approved, rồi mới gửi thông báo (gửi lỗi không làm hỏng việc duyệt).
   */
  async approveClassTransferRequest(requestId: string, adminId: string) {
    const req = await this.claimTransfer(requestId, claimable());
    const claimFilter = claimOf(req);
    const { studentId, fromClassId, toClassId } = transferOf(req);

    let result: Awaited<ReturnType<typeof this.executeTransfer>>;
    try {
      result = await this.executeTransfer(
        studentId,
        fromClassId,
        toClassId,
        async () => {
          const marked = await this.approvalModel
            .updateOne(claimFilter, { $set: { [ADDED_TO_NEW_CLASS]: true } })
            .exec();
          if (marked.matchedCount === 0) throw alreadyProcessed();
        },
        adminId,
      );
    } catch (error) {
      // Không đọc được lớp thì coi như HS còn ở lớp mới: giữ cờ để lúc từ chối kiểm lại.
      const leftBehind = await this.classesService
        .transferPlaces(fromClassId, toClassId, studentId)
        .then((places) => places.inTo)
        .catch(() => true);
      await this.releaseTransfer(req, !leftBehind);
      throw error;
    }

    const { student, fromClass, updatedClass, conflictCheck } = result;
    const studentName: string =
      req.metadata?.studentName || student.name || 'Một học sinh';
    const messages = await this.transferMessages(
      { studentId, email: student.email, name: studentName },
      fromClass,
      updatedClass,
    );

    const now = new Date();
    const done = await this.approvalModel
      .updateOne(claimFilter, {
        $set: {
          status: ApprovalStatus.Approved,
          approvedBy: adminId,
          'metadata.approvedAt': now,
          'metadata.conflictAtApproval': conflictCheck,
          'metadata.notifiedUsers': messages.map((m) => m.userId),
        },
        $unset: { processingAt: 1, [ADDED_TO_NEW_CLASS]: 1 },
        $push: {
          'metadata.auditLogs': {
            $each: [
              {
                action: 'approved',
                by: adminId,
                at: now,
              } satisfies TransferAuditLog,
              {
                action: 'executed',
                by: adminId,
                at: now,
                note: `Chuyển ${studentName}: ${fromClass.name} -> ${updatedClass.name}`,
              } satisfies TransferAuditLog,
            ],
          },
        },
      })
      .exec();
    // Mất chỗ giữ (xử lý quá lâu, admin khác đã duyệt lại): bên kia ghi kết quả và gửi thông báo.
    if (done.modifiedCount === 0) throw alreadyProcessed();

    for (const message of messages) {
      try {
        await this.notificationsService.createOnce(
          { ...message, type: 'class_transfer' },
          `class-transfer:${requestId}`,
        );
      } catch (error) {
        this.logger.warn(
          `Không gửi được thông báo chuyển lớp ${requestId}: ${(error as Error).message}`,
        );
      }
    }

    return {
      requestId,
      status: ApprovalStatus.Approved,
      classId: toClassId,
    };
  }

  /**
   * Giữ chỗ yêu cầu để duyệt. 404 nếu không có, 409 nếu đã hoặc đang được xử lý, hoặc HS đang
   * được chuyển ở yêu cầu khác (unique index uniq_processing_transfer_per_student).
   */
  private async claimTransfer(
    requestId: string,
    when: FilterQuery<ApprovalRequestDocument>,
  ): Promise<ApprovalRequestDocument> {
    const base = { _id: requestId, type: ApprovalType.ClassTransfer };
    const claimed = isObjectIdString(requestId)
      ? await this.approvalModel
          .findOneAndUpdate(
            { ...base, ...when },
            {
              $set: {
                status: ApprovalStatus.Processing,
                processingAt: new Date(),
              },
            },
            { new: true },
          )
          .exec()
          .catch((error: unknown) => {
            throw isDuplicateKeyError(error) ? studentBusy() : error;
          })
      : null;
    return claimed ?? this.throwNotClaimed(requestId);
  }

  /** Trả yêu cầu đang giữ về chờ duyệt. */
  private async releaseTransfer(
    req: ApprovalRequestDocument,
    clean: boolean,
  ): Promise<void> {
    await this.approvalModel
      .updateOne(claimOf(req), {
        $set: { status: ApprovalStatus.Pending },
        $unset: {
          processingAt: 1,
          ...(clean ? { [ADDED_TO_NEW_CLASS]: 1 } : {}),
        },
      })
      .exec();
  }

  private async throwNotClaimed(requestId: string): Promise<never> {
    const exists =
      isObjectIdString(requestId) &&
      (await this.approvalModel
        .exists({ _id: requestId, type: ApprovalType.ClassTransfer })
        .exec());
    if (exists) throw alreadyProcessed();
    throw new NotFoundException('Yêu cầu chuyển lớp không tồn tại');
  }

  private async executeTransfer(
    studentId: string,
    fromClassId: string,
    toClassId: string,
    beforeEnroll: () => Promise<void>,
    adminId: string,
  ) {
    if (!studentId || !fromClassId || !toClassId) {
      throw new BadRequestException('Dữ liệu yêu cầu chuyển lớp không hợp lệ');
    }

    const [fromClass, student] = await Promise.all([
      this.classesService.findOne(fromClassId),
      this.usersService.findById(studentId),
    ]);

    const conflictCheck =
      await this.classesService.checkStudentScheduleConflict(
        studentId,
        toClassId,
        fromClassId,
      );

    if (conflictCheck.hasConflict) {
      throw new BadRequestException({
        statusCode: 400,
        code: STUDENT_SCHEDULE_CONFLICT,
        message: `Không thể duyệt vì trùng lịch: ${conflictList(conflictCheck.conflicts)}`,
      });
    }

    const updatedClass =
      await this.classesService.transferStudentBetweenClasses(
        fromClassId,
        toClassId,
        studentId,
        beforeEnroll,
        adminId,
      );
    return { student, fromClass, updatedClass, conflictCheck };
  }

  /** Mỗi người nhận một thông báo: GV lớp mới, GV lớp cũ, phụ huynh. */
  private async transferMessages(
    student: { studentId: string; email: string; name: string },
    fromClass: ClassEntity,
    toClass: ClassEntity,
  ): Promise<Array<{ userId: string; title: string; body: string }>> {
    const teacherOf = (c: ClassEntity) => {
      const raw = c.teacherId as unknown as { _id?: unknown } | undefined;
      return toIdString(raw?._id ?? raw);
    };
    const parents = await this.usersService.findParentsForStudent(student);
    const messages = new Map<string, { title: string; body: string }>();
    const add = (id: string | null, title: string, body: string) => {
      if (id && !messages.has(id)) messages.set(id, { title, body });
    };
    add(
      teacherOf(toClass),
      'Học sinh mới tham gia lớp',
      `${student.name} đã được duyệt chuyển vào lớp ${toClass.name}.`,
    );
    add(
      teacherOf(fromClass),
      'Học sinh đã chuyển lớp',
      `${student.name} đã được duyệt chuyển khỏi lớp ${fromClass.name}.`,
    );
    for (const parent of parents) {
      add(
        toIdString((parent as unknown as { _id: unknown })._id),
        'Yêu cầu chuyển lớp đã được duyệt',
        `${student.name} đã được chuyển từ lớp ${fromClass.name} sang lớp ${toClass.name}.`,
      );
    }
    return [...messages].map(([userId, m]) => ({ userId, ...m }));
  }

  async rejectClassTransferRequest(
    requestId: string,
    adminId: string,
    reason?: string,
  ) {
    const now = new Date();
    const markRejected = async (
      filter: FilterQuery<ApprovalRequestDocument>,
    ) => {
      const res = await this.approvalModel
        .updateOne(filter, {
          $set: {
            status: ApprovalStatus.Rejected,
            approvedBy: adminId,
            'metadata.rejectedAt': now,
            ...(reason ? { 'metadata.rejectReason': reason } : {}),
          },
          $unset: { processingAt: 1, [ADDED_TO_NEW_CLASS]: 1 },
          $push: {
            'metadata.auditLogs': {
              action: 'rejected',
              by: adminId,
              at: now,
              note: reason,
            } satisfies TransferAuditLog,
          },
        })
        .exec();
      return res.modifiedCount > 0;
    };

    if (!isObjectIdString(requestId)) await this.throwNotClaimed(requestId);
    // Chỉ từ chối yêu cầu đang chờ. Yêu cầu duyệt dở có thể đã chuyển lớp rồi: phải duyệt lại.
    const waiting = { status: ApprovalStatus.Pending };
    const rejected = await markRejected({
      _id: requestId,
      type: ApprovalType.ClassTransfer,
      ...waiting,
      [ADDED_TO_NEW_CLASS]: { $ne: true },
    });
    if (!rejected) {
      // Lần duyệt trước dừng giữa chừng: gỡ HS khỏi lớp mới rồi mới từ chối.
      const req = await this.claimTransfer(requestId, waiting);
      try {
        await this.undoTransfer(req);
      } catch (error) {
        await this.releaseTransfer(req, false);
        throw error;
      }
      if (!(await markRejected(claimOf(req)))) throw alreadyProcessed();
    }

    return { requestId, status: ApprovalStatus.Rejected };
  }

  private async undoTransfer(req: ApprovalRequestDocument): Promise<void> {
    const { studentId, fromClassId, toClassId } = transferOf(req);
    const { inFrom, inTo } = await this.classesService.transferPlaces(
      fromClassId,
      toClassId,
      studentId,
    );
    if (!inTo) return;
    if (!inFrom) throw transferDone();
    await this.classesService.undoTransferEnrollment(toClassId, studentId);
  }

  async bulkApproveClassTransferRequests(
    requestIds: string[],
    adminId: string,
  ) {
    const uniqueIds = Array.from(new Set(requestIds.filter(Boolean)));
    const failures: Array<{ requestId: string; error: string }> = [];
    let success = 0;

    for (const requestId of uniqueIds) {
      try {
        await this.approveClassTransferRequest(requestId, adminId);
        success += 1;
      } catch (error) {
        failures.push({
          requestId,
          error:
            error instanceof Error ? error.message : 'Không thể duyệt yêu cầu',
        });
      }
    }

    return {
      total: uniqueIds.length,
      success,
      failed: failures.length,
      failures,
    };
  }

  async bulkRejectClassTransferRequests(
    requestIds: string[],
    adminId: string,
    reason?: string,
  ) {
    const uniqueIds = Array.from(new Set(requestIds.filter(Boolean)));
    const failures: Array<{ requestId: string; error: string }> = [];
    let success = 0;

    for (const requestId of uniqueIds) {
      try {
        await this.rejectClassTransferRequest(requestId, adminId, reason);
        success += 1;
      } catch (error) {
        failures.push({
          requestId,
          error:
            error instanceof Error
              ? error.message
              : 'Không thể từ chối yêu cầu',
        });
      }
    }

    return {
      total: uniqueIds.length,
      success,
      failed: failures.length,
      failures,
    };
  }

  async approveRegister(userId: string, adminId: string) {
    await this.decideRegister(
      userId,
      { status: ApprovalStatus.Approved, approvedBy: adminId },
      UserStatus.Active,
    );
    return { userId, status: ApprovalStatus.Approved };
  }

  /** Từ chối đăng ký: khoá tài khoản, người đăng ký không đăng nhập được. */
  async rejectRegister(userId: string, adminId: string, reason: string) {
    await this.decideRegister(
      userId,
      { status: ApprovalStatus.Rejected, approvedBy: adminId, note: reason },
      UserStatus.Locked,
    );
    return { userId, status: ApprovalStatus.Rejected };
  }

  /**
   * Chốt yêu cầu đăng ký trước (chỉ khi còn chờ, nên duyệt và từ chối cùng lúc chỉ một bên thắng),
   * rồi mới đổi trạng thái tài khoản. Đổi tài khoản lỗi thì trả yêu cầu về chờ duyệt.
   */
  private async decideRegister(
    userId: string,
    decision: {
      status: ApprovalStatus.Approved | ApprovalStatus.Rejected;
      approvedBy: string;
      note?: string;
    },
    accountStatus: UserStatus,
  ): Promise<void> {
    const mine = { userId, type: ApprovalType.Register };
    const claimed = await this.approvalModel
      .findOneAndUpdate(
        { ...mine, status: ApprovalStatus.Pending },
        { $set: { ...decision, resolvedAt: new Date() } },
      )
      .exec();
    if (!claimed) {
      const last = await this.approvalModel
        .findOne(mine)
        .sort({ createdAt: -1 })
        .lean()
        .exec();
      if (!last) throw new NotFoundException('Không tìm thấy yêu cầu đăng ký');
      // Lần trước đã chốt cùng quyết định nhưng dừng trước khi đổi tài khoản: làm nốt.
      const user = await this.usersService.findById(userId);
      const unfinished =
        last.status === decision.status && user?.status === UserStatus.Pending;
      if (!unfinished) throw alreadyProcessed();
    }
    try {
      await this.usersService.update(userId, { status: accountStatus } as any);
    } catch (err) {
      // Tài khoản đã bị xoá hoặc lưu trữ: vẫn từ chối được để yêu cầu không nằm mãi trong hàng chờ.
      if (
        (err instanceof NotFoundException || err instanceof ConflictException) &&
        decision.status === ApprovalStatus.Rejected
      ) {
        return;
      }
      if (claimed) {
        await this.approvalModel
          .updateOne(
            { _id: claimed._id, status: decision.status },
            {
              $set: { status: ApprovalStatus.Pending },
              $unset: { approvedBy: 1, resolvedAt: 1, note: 1 },
            },
          )
          .exec();
      }
      throw err;
    }
  }
}
