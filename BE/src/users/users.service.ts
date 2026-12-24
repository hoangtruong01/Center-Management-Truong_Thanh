import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import * as bcrypt from 'bcrypt';
import { User, UserDocument } from './schemas/user.schema';
import {
  PushToken,
  PushTokenDocument,
} from '../push/schemas/push-token.schema';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { UpdateMyProfileDto } from './dto/update-my-profile.dto';
import { UserRole } from '../common/enums/role.enum';
import { UserStatus } from '../common/enums/user-status.enum';
import { SUBJECT_LIST } from '../common/enums/subject.enum';
import { emailMatcher, normalizeEmail } from '../common/email-match';
import { LoginAttemptsService } from '../auth/login-attempts/login-attempts.service';
import {
  AccessPolicyService,
  NOT_FOUND_MESSAGE,
  isObjectIdString,
  toActor,
} from '../common/authz';

/** Lỗi E11000 trên mã HS/GV/PH (không phải email/SĐT). */
function isDuplicateUserCode(err: unknown): boolean {
  const e = err as { code?: number; keyPattern?: Record<string, unknown> };
  if (e?.code !== 11000 || !e.keyPattern) return false;
  return ['studentCode', 'teacherCode', 'parentCode'].some(
    (k) => k in e.keyPattern!,
  );
}

interface FindAllFilters {
  role?: string;
  status?: string;
  branchId?: string;
  subject?: string; // Lọc giáo viên theo môn dạy
}

@Injectable()
export class UsersService {
  constructor(
    @InjectModel(User.name) private userModel: Model<UserDocument>,
    @InjectModel(PushToken.name)
    private pushTokenModel: Model<PushTokenDocument>,
    private readonly policy: AccessPolicyService,
    private readonly loginAttempts: LoginAttemptsService,
  ) {}

  // Sinh mã số tự động cho học sinh, giáo viên, phụ huynh
  private async generateUserCode(
    role: UserRole,
    childEmail?: string,
  ): Promise<string | undefined> {
    if (role === UserRole.Student) {
      // Tìm mã số học sinh cao nhất hiện có
      const lastStudent = await this.userModel
        .findOne({
          role: UserRole.Student,
          studentCode: { $exists: true, $ne: null },
        })
        .sort({ studentCode: -1 })
        .select('studentCode')
        .lean();

      let nextNumber = 1;
      if (lastStudent && lastStudent.studentCode) {
        const currentNumber = parseInt(
          lastStudent.studentCode.replace('HS', ''),
          10,
        );
        nextNumber = currentNumber + 1;
      }
      return `HS${nextNumber.toString().padStart(4, '0')}`;
    }

    if (role === UserRole.Teacher) {
      // Tìm mã số giáo viên cao nhất hiện có
      const lastTeacher = await this.userModel
        .findOne({
          role: UserRole.Teacher,
          teacherCode: { $exists: true, $ne: null },
        })
        .sort({ teacherCode: -1 })
        .select('teacherCode')
        .lean();

      let nextNumber = 1;
      if (lastTeacher && lastTeacher.teacherCode) {
        const currentNumber = parseInt(
          lastTeacher.teacherCode.replace('GV', ''),
          10,
        );
        nextNumber = currentNumber + 1;
      }
      return `GV${nextNumber.toString().padStart(4, '0')}`;
    }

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
      // Nếu không tìm thấy học sinh, tìm mã phụ huynh cao nhất
      const lastParent = await this.userModel
        .findOne({
          role: UserRole.Parent,
          parentCode: { $exists: true, $ne: null },
        })
        .sort({ parentCode: -1 })
        .select('parentCode')
        .lean();

      let nextNumber = 1;
      if (lastParent && lastParent.parentCode) {
        const currentNumber = parseInt(
          lastParent.parentCode.replace('PH', ''),
          10,
        );
        if (Number.isFinite(currentNumber)) nextNumber = currentNumber + 1;
      }
      return this.uniqueParentCode(
        `PH${nextNumber.toString().padStart(4, '0')}`,
      );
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
    const or: any[] = [{ email: dto.email }];
    if (dto.phone) {
      or.push({ phone: dto.phone });
    }
    const exists = await this.userModel.findOne({ $or: or }).lean();
    if (exists) {
      throw new ConflictException('User already exists');
    }

    // Controller sinh mật khẩu tạm khi admin không nhập; tới đây phải luôn có mật khẩu.
    if (!dto.password) throw new BadRequestException('Thiếu mật khẩu');
    if (dto.childEmail !== undefined) {
      dto = { ...dto, childEmail: normalizeEmail(dto.childEmail) as string };
    }
    const passwordHash = await bcrypt.hash(dto.password, 10);

    // Tính ngày hết hạn (5 năm sau)
    const expiresAt = new Date();
    expiresAt.setFullYear(expiresAt.getFullYear() + 5);

    // Hai yêu cầu tạo cùng lúc có thể sinh trùng mã: thử lại với mã mới thay vì lỗi 500.
    for (let attempt = 1; ; attempt++) {
      const userData: any = { ...dto, passwordHash, expiresAt };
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
        if (attempt < 3 && isDuplicateUserCode(err)) continue;
        throw err;
      }
    }
  }

  findAll(filters?: FindAllFilters): Promise<User[]> {
    const query: any = {};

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
      query.subjects = { $in: [filters.subject] };
    }

    return this.userModel.find(query).select('-passwordHash').exec();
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
    opts: { keepSessions?: boolean } = {},
  ): Promise<User> {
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
      .findByIdAndUpdate(
        id,
        revoke ? { ...dto, $inc: { tokenVersion: 1 } } : dto,
        { new: true },
      )
      .select('-passwordHash')
      .exec();
    if (!updated) throw new NotFoundException('User not found');
    // Phiên bị thu hồi: máy đã bị đăng xuất không được nhận thông báo đẩy nữa.
    if (revoke) await this.removePushTokens(id);
    // SEC-03 (3.3): đặt mật khẩu mới (admin reset / đổi mật khẩu) hoặc mở khoá → bỏ khoá đăng nhập.
    if (passwordChanged || dto.status === UserStatus.Active) {
      await this.loginAttempts.clear(updated.email);
    }
    return updated;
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

  async remove(id: string): Promise<void> {
    const res = await this.userModel.findByIdAndDelete(id).exec();
    if (!res) throw new NotFoundException('User not found');
  }

  // Xóa các tài khoản đã hết hạn (5 năm)
  async removeExpiredAccounts(): Promise<number> {
    const now = new Date();
    const result = await this.userModel.deleteMany({
      expiresAt: { $lte: now },
      role: { $in: [UserRole.Student, UserRole.Parent] }, // Chỉ xóa học sinh và phụ huynh
    });
    return result.deletedCount;
  }

  // Lấy danh sách giáo viên theo môn học
  async findTeachersBySubject(subject: string): Promise<User[]> {
    return this.userModel
      .find({
        role: UserRole.Teacher,
        subjects: { $in: [subject] },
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
      { $match: { role: UserRole.Teacher } },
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
  async getParentChildren(parentId: string): Promise<User[]> {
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
    return children.sort((a, b) => rank(a) - rank(b));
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
