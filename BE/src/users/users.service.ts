import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model, Types } from 'mongoose';
import * as bcrypt from 'bcrypt';
import {
  LEARNING_STATUSES,
  type LearningStatus,
  User,
  UserDocument,
} from './schemas/user.schema';
import { learningStatusFilter } from './learning-status';
import {
  PushToken,
  PushTokenDocument,
} from '../push/schemas/push-token.schema';
import {
  ApprovalRequest,
  ApprovalRequestDocument,
  ApprovalStatus,
  ApprovalType,
} from '../approvals/schemas/approval-request.schema';
import { UserCodeField, UserCodesService } from './user-codes.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { UpdateMyProfileDto } from './dto/update-my-profile.dto';
import { ListUsersDto } from './dto/list-users.dto';
import { AccountScholarshipService } from '../scholarships/account-scholarship.service';
import { subjectVariants } from '../common/subject-codes';
import { Page, paginate } from '../common/pagination/page-query';
import { searchIn } from '../common/pagination/search';
import { UserRole } from '../common/enums/role.enum';
import { UserStatus } from '../common/enums/user-status.enum';
import { SUBJECT_LIST } from '../common/enums/subject.enum';
import {
  ArchiveListQuery,
  NOT_ARCHIVED,
  archiveFilter,
  assertNotArchived,
} from '../common/archive/archive';
import type { ChildLinkSource } from './parent-child-view';
import { UserExistsException, asUserExists } from './user-exists';
import { emailMatcher, normalizeEmail } from '../common/email-match';
import { vnTimeKey } from '../utils/vn-time';
import { LoginAttemptsService } from '../auth/login-attempts/login-attempts.service';
import {
  AccessPolicyService,
  NOT_FOUND_MESSAGE,
  isObjectIdString,
  toActor,
} from '../common/authz';

/** Admin khác cấp mật khẩu tạm trong khoảng này thì phải xác nhận mới cấp lại được. */
export const PASSWORD_JUST_RESET_MS = 10 * 60_000;

/** Mã HS/GV/PH bị trùng trong lỗi E11000 (undefined nếu lỗi khác, vd. trùng email/SĐT). */
function duplicateUserCodeField(err: unknown): UserCodeField | undefined {
  const e = err as { code?: number; keyPattern?: Record<string, unknown> };
  if (e?.code !== 11000 || !e.keyPattern) return undefined;
  return (['studentCode', 'teacherCode', 'parentCode'] as const).find(
    (k) => k in e.keyPattern!,
  );
}

type LearningCounts = Record<LearningStatus, number>;

interface FindAllFilters extends ArchiveListQuery {
  role?: string;
  status?: string;
  branchId?: string;
  subject?: string; // Lọc giáo viên theo môn dạy
  learningStatus?: LearningStatus;
}

/** Hồ sơ con kèm nguồn liên kết với phụ huynh (ACC-01). */
export type ChildWithLink = User & {
  _id: Types.ObjectId;
  linkSource: ChildLinkSource;
};

@Injectable()
export class UsersService {
  constructor(
    @InjectModel(User.name) private userModel: Model<UserDocument>,
    @InjectModel(PushToken.name)
    private pushTokenModel: Model<PushTokenDocument>,
    private readonly policy: AccessPolicyService,
    private readonly loginAttempts: LoginAttemptsService,
    private readonly userCodes: UserCodesService,
    @InjectModel(ApprovalRequest.name)
    private readonly approvalModel: Model<ApprovalRequestDocument>,
    private readonly accountScholarships: AccountScholarshipService,
  ) {}

  // Sinh mã số tự động cho học sinh, giáo viên, phụ huynh
  private async generateUserCode(
    role: UserRole,
    childEmail?: string,
  ): Promise<string | undefined> {
    if (role === UserRole.Student) return this.userCodes.next('studentCode');
    if (role === UserRole.Teacher) return this.userCodes.next('teacherCode');

    if (role === UserRole.Parent) {
      // Không có email con thì không đặt mã (trước đây đặt "" => phụ huynh thứ 2 lỗi 500 E11000).
      if (!childEmail) return undefined;
      // Tìm học sinh theo email để lấy mã
      const student = await this.userModel.findOne({
        email: childEmail.toLowerCase().trim(),
        role: UserRole.Student,
      });
      if (student && student.studentCode) {
        // Lấy số từ mã học sinh (HS0001 -> 0001). Bố/mẹ thứ 2 của cùng con: PH0001-2, PH0001-3...
        const studentNumber = student.studentCode.replace('HS', '');
        return this.uniqueParentCode(`PH${studentNumber}`);
      }
      // Không tìm thấy học sinh: cấp số mới, lớn hơn mọi mã PH đang có (kể cả mã đặt theo mã con).
      await this.userCodes.syncWithExisting('parentCode');
      return this.uniqueParentCode(await this.userCodes.next('parentCode'));
    }

    return undefined;
  }

  /** Trả `base` nếu chưa ai dùng, nếu không thì `base-2`, `base-3`... Mã cũ giữ nguyên. */
  private async uniqueParentCode(base: string): Promise<string> {
    for (let n = 1; n <= 100; n++) {
      const code = n === 1 ? base : `${base}-${n}`;
      const taken = await this.userModel.exists({ parentCode: code });
      if (!taken) return code;
    }
    throw new ConflictException('Không sinh được mã phụ huynh');
  }

  async create(dto: CreateUserDto): Promise<User> {
    // Controller sinh mật khẩu tạm khi admin không nhập; tới đây phải luôn có mật khẩu.
    if (!dto.password) throw new BadRequestException('Thiếu mật khẩu');
    // Băm trước khi kiểm trùng: đăng ký công khai bằng email đã có tài khoản không được trả lời
    // nhanh hơn hẳn email mới.
    const passwordHash = await bcrypt.hash(dto.password, 10);
    const taken = await Promise.all([
      this.userModel.exists({ email: dto.email }),
      dto.phone ? this.userModel.exists({ phone: dto.phone }) : null,
    ]);
    const fields = (['email', 'phone'] as const).filter((_, i) => taken[i]);
    if (fields.length > 0) throw new UserExistsException(fields);

    if (dto.childEmail !== undefined) {
      dto = { ...dto, childEmail: normalizeEmail(dto.childEmail) as string };
    }

    // Mã vừa cấp có thể đã có người dùng (dữ liệu nhập thẳng vào database, 2 PH cùng một con):
    // thử lại với mã mới thay vì lỗi 500.
    for (let attempt = 1; ; attempt++) {
      const userData: any = { ...dto, passwordHash };
      // Tạo mã số theo role
      const userCode = await this.generateUserCode(
        dto.role || UserRole.Student,
        dto.childEmail,
      );
      // Gán mã số theo role (không có mã thì bỏ trống, không dùng "")
      if (userCode) {
        if (dto.role === UserRole.Student) {
          userData.studentCode = userCode;
        } else if (dto.role === UserRole.Teacher) {
          userData.teacherCode = userCode;
        } else if (dto.role === UserRole.Parent) {
          userData.parentCode = userCode;
        }
      }
      try {
        return await new this.userModel(userData).save();
      } catch (err) {
        const field = duplicateUserCodeField(err);
        if (!field || attempt >= 3) throw asUserExists(err);
        await this.userCodes.syncWithExisting(field);
      }
    }
  }

  private listFilter(filters?: FindAllFilters): FilterQuery<UserDocument> {
    const query: any = archiveFilter(filters);

    if (filters?.role) {
      query.role = filters.role;
    }
    if (filters?.status) {
      query.status = filters.status;
    }
    if (filters?.branchId) {
      query.branchId = filters.branchId;
    }
    // Lọc giáo viên theo môn dạy
    if (filters?.subject) {
      query.subjects = { $in: subjectVariants(filters.subject) };
    }
    if (filters?.learningStatus) {
      query.role ??= UserRole.Student;
      Object.assign(query, learningStatusFilter(filters.learningStatus));
    }

    return query;
  }

  findAll(filters?: FindAllFilters): Promise<User[]> {
    return this.userModel
      .find(this.listFilter(filters))
      .select('-passwordHash')
      .exec();
  }

  /** Lọc `role=student` thì kèm số em theo trạng thái học tập, tính theo các bộ lọc còn lại. */
  async findPage(
    query: ListUsersDto,
  ): Promise<Page<UserDocument> & { learningStatusCounts?: LearningCounts }> {
    const others: FilterQuery<UserDocument>[] = [
      await this.accountScholarships.userFilter(query),
      searchIn(query.q, [
        'name',
        'email',
        'phone',
        'studentCode',
        'teacherCode',
        'parentCode',
      ]),
    ];
    const [page, counts] = await Promise.all([
      paginate<UserDocument>(
        this.userModel
          .find(this.listFilter(query))
          .and(others)
          .select('-passwordHash'),
        query,
      ),
      query.role === UserRole.Student
        ? Promise.all(
            LEARNING_STATUSES.map(
              async (learningStatus): Promise<[LearningStatus, number]> => [
                learningStatus,
                await this.userModel
                  .find(this.listFilter({ ...query, learningStatus }))
                  .and(others)
                  .countDocuments(),
              ],
            ),
          )
        : null,
    ]);
    return counts
      ? {
          ...page,
          learningStatusCounts: Object.fromEntries(counts) as LearningCounts,
        }
      : page;
  }

  async findById(id: string): Promise<User> {
    const user = await this.userModel
      .findById(id)
      .select('-passwordHash')
      .exec();
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  async findByEmail(email: string): Promise<UserDocument | null> {
    return this.userModel.findOne({ email }).exec();
  }

  /**
   * Phụ huynh của 1 học sinh: CHỈ theo childrenIds + childEmail (chính sách SEC-04).
   * Không ghép theo SĐT (PH tự đổi được SĐT => nhận thông báo của HS khác).
   * childEmail cũ có thể khác hoa thường / thừa khoảng trắng => so không phân biệt.
   */
  async findParentsForStudent(student: {
    studentId: string;
    email?: string;
  }): Promise<User[]> {
    const orConditions: Record<string, unknown>[] = [
      { childrenIds: { $in: [student.studentId] } },
    ];
    if (student.email) {
      orConditions.push({ childEmail: emailMatcher(student.email) });
    }

    return this.userModel
      .find({
        role: UserRole.Parent,
        $or: orConditions,
        ...NOT_ARCHIVED,
      })
      .select('-passwordHash')
      .exec();
  }

  /**
   * Phụ huynh có childEmail thuộc danh sách. Chỉ lấy trường công khai
   * (không lấy passwordHash) vì kết quả được trả thẳng ra API chat.
   */
  async findByEmails(emails: string[]): Promise<UserDocument[]> {
    return this.userModel
      .find({ childEmail: { $in: emails.map(emailMatcher) } })
      .select('_id name role email')
      .exec();
  }

  /**
   * SEC-03 (3.2): đổi mật khẩu hoặc chuyển sang locked/pending thì tăng tokenVersion
   * (thu hồi mọi phiên). keepSessions: lần đổi mật khẩu bắt buộc, không thu hồi.
   */
  async update(
    id: string,
    dto: UpdateUserDto,
    opts: {
      keepSessions?: boolean;
      /** Điều kiện kèm thêm khi ghi; không khớp thì báo như không tìm thấy. */
      when?: FilterQuery<UserDocument>;
      /** Trường do server đặt, không có trong DTO. */
      set?: Partial<User>;
    } = {},
  ): Promise<User> {
    const current = await this.userModel
      .findById(id)
      .select('archivedAt')
      .lean()
      .exec();
    assertNotArchived('user', current);
    // Tính trước: dto.password bị xoá khỏi dto ngay bên dưới (đổi thành passwordHash).
    const passwordChanged = Boolean(dto.password);
    const revoke =
      !opts.keepSessions &&
      (passwordChanged ||
        dto.status === UserStatus.Locked ||
        dto.status === UserStatus.Pending);
    if (dto.childEmail !== undefined) {
      dto.childEmail = normalizeEmail(dto.childEmail) as string;
    }
    if (dto.password) {
      const passwordHash = await bcrypt.hash(dto.password, 10);
      (dto as any).passwordHash = passwordHash;
      delete (dto as any).password;
    }
    const updated = await this.userModel
      .findOneAndUpdate(
        { ...opts.when, _id: id },
        {
          ...dto,
          ...opts.set,
          ...(revoke ? { $inc: { tokenVersion: 1 } } : {}),
        },
        { new: true },
      )
      .select('-passwordHash')
      .exec()
      .catch((err: unknown) => {
        throw asUserExists(err);
      });
    if (!updated) throw new NotFoundException('User not found');
    // Phiên bị thu hồi: máy đã bị đăng xuất không được nhận thông báo đẩy nữa.
    if (revoke) await this.removePushTokens(id);
    // SEC-03 (3.3): đặt mật khẩu mới (admin reset / đổi mật khẩu) hoặc mở khoá → bỏ khoá đăng nhập.
    if (passwordChanged || dto.status === UserStatus.Active) {
      await this.loginAttempts.clear(updated.email);
    }
    return updated;
  }

  /**
   * Admin cấp mật khẩu tạm. Admin khác vừa cấp xong thì báo 409 PASSWORD_JUST_RESET, vì cấp lại
   * làm mật khẩu họ vừa đưa cho người dùng hết dùng được; `force` để vẫn cấp.
   */
  async setTempPassword(
    id: string,
    password: string,
    adminId: string,
    force = false,
  ): Promise<void> {
    const now = Date.now();
    const justReset = {
      passwordResetAt: { $gt: new Date(now - PASSWORD_JUST_RESET_MS) },
      passwordResetBy: { $ne: adminId },
    };
    try {
      await this.update(
        id,
        { password, mustChangePassword: true },
        {
          when: force ? {} : { $nor: [justReset] },
          set: { passwordResetAt: new Date(now), passwordResetBy: adminId },
        },
      );
    } catch (err) {
      const last =
        err instanceof NotFoundException
          ? await this.userModel
              .findOne({ ...justReset, _id: id })
              .select('+passwordResetAt +passwordResetBy')
              .lean()
              .exec()
          : null;
      if (!last?.passwordResetAt || !last.passwordResetBy) throw err;
      const admin = (await this.findBriefByIds([last.passwordResetBy])).get(
        last.passwordResetBy,
      );
      throw new ConflictException({
        statusCode: 409,
        code: 'PASSWORD_JUST_RESET',
        message: `Admin ${admin?.name ?? 'khác'} vừa cấp mật khẩu tạm cho tài khoản này lúc ${vnTimeKey(last.passwordResetAt)}. Nếu cấp lại, mật khẩu đó sẽ hết dùng được.`,
        resetAt: last.passwordResetAt,
        resetByName: admin?.name ?? null,
      });
    }
  }

  /** Admin vừa đặt lại mật khẩu: đóng yêu cầu quên mật khẩu đang chờ của người đó. */
  async resolvePasswordResetRequests(
    userId: string,
    adminId: string,
  ): Promise<void> {
    await this.approvalModel
      .updateMany(
        {
          userId,
          type: ApprovalType.PasswordReset,
          status: ApprovalStatus.Pending,
        },
        {
          $set: {
            status: ApprovalStatus.Resolved,
            approvedBy: adminId,
            resolvedAt: new Date(),
            note: 'Đã đặt lại mật khẩu',
          },
        },
      )
      .exec();
  }

  /** Id (chuỗi) của người có tên, email hoặc số điện thoại khớp. */
  async findIdsByContact(pattern: RegExp): Promise<string[]> {
    const rows = await this.userModel
      .find({ $or: [{ name: pattern }, { email: pattern }, { phone: pattern }] })
      .select('_id')
      .lean()
      .exec();
    return rows.map((u) => String(u._id));
  }

  async findIdsByBranch(branchId: string): Promise<string[]> {
    const rows = await this.userModel
      .find({ branchId })
      .select('_id')
      .lean()
      .exec();
    return rows.map((u) => String(u._id));
  }

  /** Thông tin tối thiểu theo id; id trống, sai dạng hoặc không còn thì không có trong Map. */
  async findBriefByIds(
    ids: Array<string | undefined>,
  ): Promise<
    Map<string, Pick<User, 'name' | 'email' | 'phone' | 'role' | 'branchId'>>
  > {
    const valid = [...new Set(ids.filter(isObjectIdString))];
    if (!valid.length) return new Map();
    const rows = await this.userModel
      .find({ _id: { $in: valid } })
      .select('name email phone role branchId')
      .lean()
      .exec();
    return new Map(rows.map((u) => [String(u._id), u]));
  }

  /** SEC-03 (3.2): thu hồi mọi phiên của user (đăng xuất mọi thiết bị). */
  async bumpTokenVersion(id: string): Promise<void> {
    const res = await this.userModel
      .updateOne({ _id: id }, { $inc: { tokenVersion: 1 } })
      .exec();
    if (res.matchedCount === 0) throw new NotFoundException('User not found');
    await this.removePushTokens(id);
  }

  /**
   * SEC-03: thu hồi phiên → xoá mọi push token của user. Máy còn dùng (vd. vừa tự đổi
   * mật khẩu) tự đăng ký lại push sau khi lưu token mới.
   */
  private async removePushTokens(userId: string): Promise<void> {
    await this.pushTokenModel.deleteMany({ userId }).exec();
  }

  /**
   * Người dùng tự sửa hồ sơ (name, phone, avatarUrl). phone "" => xoá hẳn (unset),
   * vì phone là unique sparse: lưu "" thì người thứ 2 xoá số sẽ trùng.
   * SĐT đã có người dùng => 409 thay vì 500.
   */
  async updateMyProfile(id: string, dto: UpdateMyProfileDto): Promise<User> {
    const $set: Record<string, string> = {};
    const $unset: Record<string, 1> = {};
    if (dto.name !== undefined) $set.name = dto.name;
    if (dto.avatarUrl !== undefined) $set.avatarUrl = dto.avatarUrl;
    if (dto.phone !== undefined) {
      if (dto.phone === '') $unset.phone = 1;
      else $set.phone = dto.phone;
    }
    const update: Record<string, unknown> = {};
    if (Object.keys($set).length) update.$set = $set;
    if (Object.keys($unset).length) update.$unset = $unset;

    try {
      const updated = await this.userModel
        .findByIdAndUpdate(id, update, { new: true, runValidators: true })
        .select('-passwordHash')
        .exec();
      if (!updated) throw new NotFoundException(NOT_FOUND_MESSAGE);
      return updated;
    } catch (err) {
      const e = err as { code?: number; keyPattern?: Record<string, unknown> };
      if (e?.code === 11000 && e.keyPattern && 'phone' in e.keyPattern) {
        throw new ConflictException('Số điện thoại này đã được sử dụng');
      }
      throw err;
    }
  }

  // Lấy danh sách giáo viên theo môn học
  async findTeachersBySubject(subject: string): Promise<User[]> {
    return this.userModel
      .find({
        role: UserRole.Teacher,
        subjects: { $in: subjectVariants(subject) },
        ...NOT_ARCHIVED,
      })
      .select('-passwordHash')
      .exec();
  }

  // Lấy danh sách tất cả môn học có trong hệ thống
  getAvailableSubjects(): string[] {
    return SUBJECT_LIST;
  }

  // Lấy thống kê giáo viên theo môn học
  async getTeacherStatsBySubject(): Promise<
    Array<{ subject: string; count: number }>
  > {
    const stats = await this.userModel.aggregate([
      { $match: { role: UserRole.Teacher, ...NOT_ARCHIVED } },
      { $unwind: '$subjects' },
      {
        $group: {
          _id: '$subjects',
          count: { $sum: 1 },
        },
      },
      {
        $project: {
          subject: '$_id',
          count: 1,
          _id: 0,
        },
      },
      { $sort: { count: -1 } },
    ]);

    return stats;
  }

  // Tìm học sinh theo email (để phụ huynh liên kết)
  async findStudentByEmail(email: string): Promise<User | null> {
    return this.userModel
      .findOne({
        email: email.toLowerCase().trim(),
        role: UserRole.Student,
      })
      .select('-passwordHash')
      .exec();
  }

  // Lấy thông tin con của phụ huynh (dựa trên childEmail hoặc các tiêu chí khác)
  /**
   * Con của phụ huynh: CHỈ theo childrenIds (admin đặt) + học sinh có email = childEmail,
   * dùng chung AccessPolicyService.getChildIds. Không ghép theo SĐT, tên hay số trong mã
   * (PH tự đổi được SĐT/tên => xem được HS khác).
   * Thứ tự: con theo childEmail trước, rồi theo thứ tự childrenIds.
   */
  async getParentChildren(parentId: string): Promise<ChildWithLink[]> {
    const parent = isObjectIdString(parentId)
      ? await this.userModel.findById(parentId).lean()
      : null;
    if (!parent) throw new NotFoundException(NOT_FOUND_MESSAGE);
    if (parent.role !== UserRole.Parent) return [];

    const actor = toActor(parent);
    const ids = [...(await this.policy.getChildIds(actor))];
    if (ids.length === 0) return [];

    const children = await this.userModel
      .find({ _id: { $in: ids }, role: UserRole.Student })
      .select('-passwordHash')
      .exec();
    const rank = (c: UserDocument) => {
      if (actor.childEmail && c.email === actor.childEmail) return -1;
      const i = actor.childrenIds.indexOf(c._id.toString());
      return i < 0 ? Number.MAX_SAFE_INTEGER : i;
    };
    return children
      .sort((a, b) => rank(a) - rank(b))
      .map((c) => ({
        ...c.toObject(),
        linkSource: actor.childrenIds.includes(c._id.toString())
          ? 'admin'
          : 'email',
      }));
  }

  /**
   * Tìm học sinh theo email. Phụ huynh chỉ tìm được con của mình (childrenIds + childEmail),
   * không phải con => 404 như không tồn tại. Admin: như cũ (không có => null).
   */
  async findChildByEmail(
    email: string,
    currentUser: UserDocument,
  ): Promise<User | null> {
    const normalized =
      typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!normalized) throw new NotFoundException(NOT_FOUND_MESSAGE);

    const student = await this.userModel
      .findOne({ email: normalized, role: UserRole.Student })
      .select('-passwordHash')
      .exec();

    if (currentUser.role === UserRole.Parent) {
      const childIds = await this.policy.getChildIds(toActor(currentUser));
      if (!student || !childIds.has(student._id.toString())) {
        throw new NotFoundException(NOT_FOUND_MESSAGE);
      }
    }
    return student;
  }
}
