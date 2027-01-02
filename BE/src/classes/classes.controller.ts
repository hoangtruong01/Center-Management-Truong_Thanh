import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ClassesService } from './classes.service';
import { CreateClassDto } from './dto/create-class.dto';
import { UpdateClassDto } from './dto/update-class.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from '../common/enums/role.enum';
import { CurrentActor, type Actor } from '../common/authz';
import {
  AddStudentDto,
  AddStudentsDto,
  FeePreviewQueryDto,
  LeaveClassDto,
  LeavePreviewQueryDto,
} from './dto/enroll-students.dto';
import { ListClassesDto } from './dto/list-classes.dto';
import { PagedQuery } from '../common/pagination/page-query';

// Đọc: kiểm theo bản ghi trong ClassesService (SEC-04). Ghi: chỉ admin.
@ApiTags('Classes')
@ApiBearerAuth()
@Controller('classes')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ClassesController {
  constructor(private readonly classesService: ClassesService) {}

  @Post()
  @Roles(UserRole.Admin)
  create(@Body() dto: CreateClassDto) {
    return this.classesService.create(dto);
  }

  @Get()
  @Roles(UserRole.Admin, UserRole.Teacher, UserRole.Student, UserRole.Parent)
  findAll(
    @CurrentActor() actor: Actor,
    @PagedQuery(ListClassesDto) paged: ListClassesDto | undefined,
    @Query('studentId') studentId?: string,
    @Query('includeArchived') includeArchived?: string,
    @Query('archivedOnly') archivedOnly?: string,
  ) {
    if (paged) return this.classesService.findPageForActor(actor, paged);
    return this.classesService.findForActor(actor, {
      studentId,
      includeArchived,
      archivedOnly,
    });
  }

  /** NTF-21: số người sẽ nhận thông báo nếu đổi lịch cố định của lớp. */
  @Get(':id/notify-preview')
  @Roles(UserRole.Admin)
  notifyPreview(@Param('id') id: string) {
    return this.classesService.notifyPreview(id);
  }

  @Get(':id')
  @Roles(UserRole.Admin, UserRole.Teacher, UserRole.Student, UserRole.Parent)
  findOne(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.classesService.findOneForActor(actor, id);
  }

  @Patch(':id')
  @Roles(UserRole.Admin)
  update(
    @Param('id') id: string,
    @Body() dto: UpdateClassDto,
    @CurrentActor() admin: Actor,
  ) {
    return this.classesService.update(id, dto, admin.id);
  }

  // Thêm 1 học sinh vào lớp
  @Post(':id/students')
  @Roles(UserRole.Admin)
  addStudent(@Param('id') id: string, @Body() dto: AddStudentDto) {
    return this.classesService.addStudentToClass(
      id,
      dto.studentId,
      dto.feePolicy,
    );
  }

  @Get(':id/students/:studentId/conflicts')
  @Roles(UserRole.Admin)
  checkStudentConflicts(
    @Param('id') id: string,
    @Param('studentId') studentId: string,
    @Query('excludeClassId') excludeClassId?: string,
  ) {
    return this.classesService.getStudentScheduleConflicts(
      id,
      studentId,
      excludeClassId,
    );
  }

  /** FIN-05: các khoản thu sẽ tạo nếu thêm em vào lớp lúc này. */
  @Get(':id/students/:studentId/fee-preview')
  @Roles(UserRole.Admin)
  previewFees(
    @Param('id') id: string,
    @Param('studentId') studentId: string,
    @Query() query: FeePreviewQueryDto,
  ) {
    return this.classesService.previewJoinFees(id, studentId, query.policy);
  }

  /** FIN-05: khoản chưa đóng và các cách xử lý nếu cho em rời lớp. */
  @Get(':id/students/:studentId/leave-preview')
  @Roles(UserRole.Admin)
  previewLeave(
    @Param('id') id: string,
    @Param('studentId') studentId: string,
    @Query() query: LeavePreviewQueryDto,
  ) {
    return this.classesService.previewLeave(id, studentId, query.leftAt);
  }

  @Post(':id/students/:studentId/leave')
  @Roles(UserRole.Admin)
  leave(
    @Param('id') id: string,
    @Param('studentId') studentId: string,
    @Body() dto: LeaveClassDto,
    @CurrentActor() admin: Actor,
  ) {
    return this.classesService.leaveClass(id, studentId, dto, admin.id);
  }

  @Post(':toClassId/students/transfer')
  @Roles(UserRole.Admin)
  transferStudent() {
    throw new BadRequestException(
      'Chức năng chuyển lớp cần gửi yêu cầu duyệt qua API /admin/class-transfer-requests',
    );
  }

  // Xóa 1 học sinh khỏi lớp (APK cũ): khoản chưa đóng xử lý theo mặc định.
  @Delete(':id/students/:studentId')
  @Roles(UserRole.Admin)
  removeStudent(
    @Param('id') id: string,
    @Param('studentId') studentId: string,
    @CurrentActor() admin: Actor,
  ) {
    return this.classesService.removeStudentFromClass(id, studentId, admin.id);
  }

  // Thêm nhiều học sinh vào lớp (hỗ trợ import nhanh)
  @Post(':id/students/bulk')
  @Roles(UserRole.Admin)
  addStudents(@Param('id') id: string, @Body() dto: AddStudentsDto) {
    return this.classesService.addStudentsToClass(id, dto.studentIds);
  }
}
