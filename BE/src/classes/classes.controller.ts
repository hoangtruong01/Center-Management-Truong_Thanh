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
import { AddStudentDto, AddStudentsDto } from './dto/enroll-students.dto';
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

  @Get(':id')
  @Roles(UserRole.Admin, UserRole.Teacher, UserRole.Student, UserRole.Parent)
  findOne(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.classesService.findOneForActor(actor, id);
  }

  @Patch(':id')
  @Roles(UserRole.Admin)
  update(@Param('id') id: string, @Body() dto: UpdateClassDto) {
    return this.classesService.update(id, dto);
  }

  // Thêm 1 học sinh vào lớp
  @Post(':id/students')
  @Roles(UserRole.Admin)
  addStudent(@Param('id') id: string, @Body() dto: AddStudentDto) {
    return this.classesService.addStudentToClass(id, dto.studentId);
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

  @Post(':toClassId/students/transfer')
  @Roles(UserRole.Admin)
  transferStudent() {
    throw new BadRequestException(
      'Chức năng chuyển lớp cần gửi yêu cầu duyệt qua API /admin/class-transfer-requests',
    );
  }

  // Xóa 1 học sinh khỏi lớp
  @Delete(':id/students/:studentId')
  @Roles(UserRole.Admin)
  removeStudent(
    @Param('id') id: string,
    @Param('studentId') studentId: string,
  ) {
    return this.classesService.removeStudentFromClass(id, studentId);
  }

  // Thêm nhiều học sinh vào lớp (hỗ trợ import nhanh)
  @Post(':id/students/bulk')
  @Roles(UserRole.Admin)
  addStudents(@Param('id') id: string, @Body() dto: AddStudentsDto) {
    return this.classesService.addStudentsToClass(id, dto.studentIds);
  }
}
