import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Logger,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { UsersService } from './users.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { UpdateMyProfileDto } from './dto/update-my-profile.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { ListUsersDto } from './dto/list-users.dto';
import { PagedQuery } from '../common/pagination/page-query';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { UserRole } from '../common/enums/role.enum';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import {
  type LearningStatus,
  type User,
  type UserDocument,
} from './schemas/user.schema';
import { generateTempPassword } from '../common/security/temp-password';
import { NOT_FOUND_MESSAGE, isObjectIdString, sameId } from '../common/authz';
import { AccountScholarshipService } from '../scholarships/account-scholarship.service';
import { learningStatusOf } from './learning-status';
import { toTeacherUserView } from './teacher-user-view';
import { toParentChildView } from './parent-child-view';

/** Học sinh luôn có đủ ba trường trạng thái học tập, kể cả tài khoản cũ (ACC-06). */
const withLearning = <T extends object>(user: T) =>
  (user as { role?: UserRole }).role === UserRole.Student
    ? { ...user, ...learningStatusOf(user) }
    : user;

@ApiTags('Users')
@ApiBearerAuth()
@Controller('users')
@UseGuards(JwtAuthGuard, RolesGuard)
export class UsersController {
  private readonly logger = new Logger(UsersController.name);

  constructor(
    private readonly usersService: UsersService,
    private readonly accountScholarships: AccountScholarshipService,
  ) {}

  @Post()
  @Roles(UserRole.Admin)
  @Header('Cache-Control', 'no-store')
  async create(
    @Body() dto: CreateUserDto,
    @CurrentUser() currentUser: UserDocument,
  ) {
    // SEC-03 (3.1): admin không nhập mật khẩu thì sinh mật khẩu tạm ngẫu nhiên, trả về
    // đúng 1 lần trong phản hồi (tempPassword). Admin tự nhập thì không trả lại.
    const tempPassword = dto.password ? undefined : generateTempPassword();
    // SEC-07: tài khoản do admin tạo luôn phải đổi mật khẩu ở lần đăng nhập đầu.
    // Ghi đè giá trị client gửi, không cho tắt.
    const created = await this.usersService.create({
      ...dto,
      password: dto.password ?? tempPassword!,
      mustChangePassword: true,
    });
    if (created.role === UserRole.Student) {
      await this.accountScholarships.adoptNew(
        created,
        String(currentUser._id),
        'Nhập khi tạo tài khoản',
      );
    }
    // Không trả passwordHash ra ngoài (các route đọc khác đều đã select('-passwordHash')).
    const plain = (
      created as unknown as { toObject?: () => Record<string, unknown> }
    ).toObject?.() ?? { ...(created as unknown as Record<string, unknown>) };
    delete plain.passwordHash;
    return tempPassword ? { ...plain, tempPassword } : plain;
  }

  /**
   * SEC-03 (3.1): admin đặt lại mật khẩu bằng mật khẩu tạm ngẫu nhiên (trả 1 lần).
   * Người dùng phải đổi mật khẩu ở lần đăng nhập kế tiếp. id sai / không có => 404.
   * Admin khác vừa cấp => 409 PASSWORD_JUST_RESET, gửi `force: true` để vẫn cấp lại.
   */
  @Post(':id/reset-password')
  @Roles(UserRole.Admin)
  @Header('Cache-Control', 'no-store')
  async resetPassword(
    @Param('id') id: string,
    @Body() dto: ResetPasswordDto,
    @CurrentUser() admin: UserDocument,
  ) {
    if (!isObjectIdString(id)) throw new NotFoundException(NOT_FOUND_MESSAGE);
    const tempPassword = generateTempPassword();
    await this.usersService.setTempPassword(
      id,
      tempPassword,
      String(admin._id),
      dto.force,
    );
    // Mật khẩu đã đổi: đóng yêu cầu lỗi thì vẫn phải trả mật khẩu tạm cho admin.
    await this.usersService
      .resolvePasswordResetRequests(id, String(admin._id))
      .catch((err: unknown) =>
        this.logger.error(
          `Không đóng được yêu cầu quên mật khẩu: ${String(err)}`,
        ),
      );
    return { userId: id, tempPassword, mustChangePassword: true };
  }

  // SEC-04 (a): danh sách user chỉ dành cho admin. Web/mobile của GV không còn gọi
  // (thông báo điểm danh cho PH đã chuyển sang BE). GV xem 1 người qua GET /users/:id.
  @Get()
  @Roles(UserRole.Admin)
  async findAll(
    @PagedQuery(ListUsersDto) paged: ListUsersDto | undefined,
    @Query('role') role?: UserRole,
    @Query('status') status?: string,
    @Query('branchId') branchId?: string,
    @Query('subject') subject?: string,
    @Query('includeArchived') includeArchived?: string,
    @Query('archivedOnly') archivedOnly?: string,
    @Query('learningStatus') learningStatus?: LearningStatus,
  ) {
    if (paged) {
      const page = await this.usersService.findPage(paged);
      return {
        ...page,
        items: await this.adminViews(page.items),
      };
    }
    const users = await this.usersService.findAll({
      role,
      status,
      branchId,
      subject,
      includeArchived,
      archivedOnly,
      learningStatus,
    });
    return this.adminViews(users);
  }

  // Lấy danh sách môn học có sẵn
  @Get('subjects/list')
  @Roles(UserRole.Admin, UserRole.Teacher)
  getSubjects() {
    return this.usersService.getAvailableSubjects();
  }

  // Thống kê giáo viên theo môn học
  @Get('teachers/stats-by-subject')
  @Roles(UserRole.Admin)
  getTeacherStatsBySubject() {
    return this.usersService.getTeacherStatsBySubject();
  }

  // Lấy giáo viên theo môn học
  @Get('teachers/by-subject/:subject')
  @Roles(UserRole.Admin)
  findTeachersBySubject(@Param('subject') subject: string) {
    return this.usersService.findTeachersBySubject(subject);
  }

  // Lấy thông tin con của phụ huynh
  @Get('parent/:parentId/children')
  @Roles(UserRole.Admin, UserRole.Parent)
  async getParentChildren(
    @Param('parentId') parentId: string,
    @CurrentUser() currentUser: UserDocument,
  ) {
    if (currentUser.role === UserRole.Parent) {
      // Phụ huynh chỉ hỏi được chính mình; id người khác => 404 như không tồn tại.
      if (currentUser._id.toString() !== parentId) {
        throw new NotFoundException(NOT_FOUND_MESSAGE);
      }
      const children = await this.usersService.getParentChildren(parentId);
      return children.map(toParentChildView);
    }
    return this.adminViews(
      await this.usersService.getParentChildren(parentId),
    );
  }

  // Cập nhật profile cá nhân (tất cả role đều được phép)
  @Patch('me/profile')
  @Roles(UserRole.Admin, UserRole.Teacher, UserRole.Student, UserRole.Parent)
  async updateMyProfile(
    @CurrentUser() currentUser: UserDocument,
    @Body() dto: UpdateMyProfileDto,
  ) {
    return this.selfView(
      await this.usersService.updateMyProfile(currentUser._id.toString(), dto),
    );
  }

  // Cho phép parent tìm child bằng email
  @Get('child-by-email')
  @Roles(UserRole.Admin, UserRole.Parent)
  async findChildByEmail(
    @Query('email') email: string,
    @CurrentUser() currentUser: UserDocument,
  ) {
    const child = await this.usersService.findChildByEmail(email, currentUser);
    if (child && currentUser.role === UserRole.Parent) {
      return toParentChildView(child);
    }
    return child && (await this.adminViews([child]))[0];
  }

  @Get(':id')
  @Roles(UserRole.Admin, UserRole.Teacher, UserRole.Student, UserRole.Parent)
  async findOne(
    @Param('id') id: string,
    @CurrentUser() currentUser: UserDocument,
  ) {
    if (currentUser.role === UserRole.Admin) {
      return this.forAdmin(await this.usersService.findById(id));
    }

    // Ai cũng xem được hồ sơ của chính mình, trừ loại học bổng.
    if (currentUser._id.toString() === id) {
      return this.selfView(
        await this.usersService.findById(id),
      );
    }

    // SEC-04 (d): giáo viên xem người khác cùng chi nhánh, chỉ trường tối thiểu.
    // Khác chi nhánh / không có chi nhánh / id sai đều trả 404 như không tồn tại.
    if (currentUser.role === UserRole.Teacher) {
      const ownBranchId = currentUser.branchId;
      if (!ownBranchId || !isObjectIdString(id)) {
        throw new NotFoundException(NOT_FOUND_MESSAGE);
      }
      const target = await this.usersService.findById(id).catch(() => null);
      if (!target || !sameId(target.branchId, ownBranchId)) {
        throw new NotFoundException(NOT_FOUND_MESSAGE);
      }
      return toTeacherUserView(target);
    }

    // Student và Parent chỉ có thể xem chính mình

    throw new ForbiddenException('Bạn chỉ xem được hồ sơ của chính mình');
  }

  @Patch(':id')
  @Roles(UserRole.Admin)
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateUserDto,
    @CurrentUser() currentUser: UserDocument,
  ) {
    // SEC-07b: admin đặt mật khẩu mới cho người khác thì người đó phải đổi lại
    // ở lần đăng nhập kế tiếp (admin biết mật khẩu này). Ghi đè giá trị client gửi.
    // Admin sửa chính mình thì giữ nguyên như cũ.
    const adminId = currentUser._id.toString();
    // Form tài khoản luôn gửi kèm học bổng: gửi lại y nguyên thì không được đổi gì.
    const { changes, apply } = await this.accountScholarships.splitUpdate(
      await this.usersService.findById(id),
      dto,
      adminId,
    );
    const updated = await this.usersService.update(
      id,
      dto.password && adminId !== id
        ? { ...changes, mustChangePassword: true }
        : changes,
    );
    await apply();
    return this.forAdmin(updated);
  }

  private async forAdmin(user: User) {
    return (await this.adminViews([user]))[0];
  }

  private async adminViews(users: User[]) {
    return (await this.accountScholarships.forAdmin(users)).map(withLearning);
  }

  private async selfView(user: User) {
    return withLearning(await this.accountScholarships.forSelf(user));
  }
}
