import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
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
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { UserRole } from '../common/enums/role.enum';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { User } from './schemas/user.schema';
import type { UserDocument } from './schemas/user.schema';
import { generateTempPassword } from '../common/security/temp-password';
import { NOT_FOUND_MESSAGE, isObjectIdString, sameId } from '../common/authz';
import { toTeacherUserView } from './teacher-user-view';
import { toParentChildView } from './parent-child-view';

@ApiTags('Users')
@ApiBearerAuth()
@Controller('users')
@UseGuards(JwtAuthGuard, RolesGuard)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Post()
  @Roles(UserRole.Admin)
  @Header('Cache-Control', 'no-store')
  async create(@Body() dto: CreateUserDto) {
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
   */
  @Post(':id/reset-password')
  @Roles(UserRole.Admin)
  @Header('Cache-Control', 'no-store')
  async resetPassword(@Param('id') id: string) {
    if (!isObjectIdString(id)) throw new NotFoundException(NOT_FOUND_MESSAGE);
    const tempPassword = generateTempPassword();
    const updated = await this.usersService.update(id, {
      password: tempPassword,
      mustChangePassword: true,
    });
    if (!updated) throw new NotFoundException(NOT_FOUND_MESSAGE);
    return { userId: id, tempPassword, mustChangePassword: true };
  }

  @Get()
  @Roles(UserRole.Admin, UserRole.Teacher)
  async findAll(
    @CurrentUser() currentUser: User,
    @Query('role') role?: UserRole,
    @Query('status') status?: string,
    @Query('branchId') branchId?: string,
    @Query('subject') subject?: string,
  ) {
    if (currentUser.role === UserRole.Admin) {
      return this.usersService.findAll({ role, status, branchId, subject });
    }
    // SEC-04 (d): giáo viên chỉ thấy người cùng chi nhánh, và chỉ trường tối thiểu.
    // Không có chi nhánh thì không thấy ai (trước đây bỏ lọc => thấy cả hệ thống).
    const ownBranchId = currentUser.branchId;
    if (!ownBranchId) return [];
    const users = await this.usersService.findAll({
      role,
      status,
      branchId: String(ownBranchId),
      subject,
    });
    return users.map(toTeacherUserView);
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
    return this.usersService.getParentChildren(parentId);
  }

  // Cập nhật profile cá nhân (tất cả role đều được phép)
  @Patch('me/profile')
  @Roles(UserRole.Admin, UserRole.Teacher, UserRole.Student, UserRole.Parent)
  updateMyProfile(
    @CurrentUser() currentUser: UserDocument,
    @Body() body: { name?: string; phone?: string; avatarUrl?: string },
  ) {
    const updateData: any = {};
    if (body.name !== undefined) updateData.name = body.name;
    if (body.phone !== undefined) updateData.phone = body.phone;
    if (body.avatarUrl !== undefined) updateData.avatarUrl = body.avatarUrl;
    return this.usersService.update(currentUser._id.toString(), updateData);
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
    return child;
  }

  @Get(':id')
  @Roles(UserRole.Admin, UserRole.Teacher, UserRole.Student, UserRole.Parent)
  async findOne(
    @Param('id') id: string,
    @CurrentUser() currentUser: UserDocument,
  ) {
    if (currentUser.role === UserRole.Admin) {
      return this.usersService.findById(id);
    }

    // Ai cũng xem được đầy đủ hồ sơ của chính mình.
    if (currentUser._id.toString() === id) {
      return this.usersService.findById(id);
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

    throw new ForbiddenException('You can only view your own profile');
  }

  @Patch(':id')
  @Roles(UserRole.Admin)
  update(
    @Param('id') id: string,
    @Body() dto: UpdateUserDto,
    @CurrentUser() currentUser: UserDocument,
  ) {
    // SEC-07b: admin đặt mật khẩu mới cho người khác thì người đó phải đổi lại
    // ở lần đăng nhập kế tiếp (admin biết mật khẩu này). Ghi đè giá trị client gửi.
    // Admin sửa chính mình thì giữ nguyên như cũ.
    if (dto.password && currentUser._id.toString() !== id) {
      return this.usersService.update(id, { ...dto, mustChangePassword: true });
    }
    return this.usersService.update(id, dto);
  }

  @Delete(':id')
  @Roles(UserRole.Admin)
  remove(@Param('id') id: string) {
    return this.usersService.remove(id);
  }
}
