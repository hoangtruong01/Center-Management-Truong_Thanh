import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { SessionsService } from './sessions.service';
import { CreateSessionDto } from './dto/create-session.dto';
import { UpdateSessionDto } from './dto/update-session.dto';
import {
  ScheduleQueryDto,
  GenerateSessionsDto,
  CheckConflictDto,
  BulkCreateSessionsDto,
  MyRequestsQueryDto,
} from './dto/schedule-query.dto';
import { CancelAndMakeupSessionDto } from './dto/cancel-and-makeup-session.dto';
import { SkipOccurrenceDto } from './dto/skip-occurrence.dto';
import { ListSessionsDto } from './dto/list-sessions.dto';
import { PagedQuery } from '../common/pagination/page-query';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from '../common/enums/role.enum';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { UserDocument } from '../users/schemas/user.schema';
import { CurrentActor, type Actor } from '../common/authz';

const ALL_ROLES = [
  UserRole.Admin,
  UserRole.Teacher,
  UserRole.Student,
  UserRole.Parent,
] as const;

// Kiểm theo bản ghi nằm trong SessionsService (SEC-04 / BE-02).
// Buổi do giáo viên tạo hoặc dời giờ luôn chờ admin duyệt.
@ApiTags('Sessions')
@ApiBearerAuth()
@Controller('sessions')
@UseGuards(JwtAuthGuard, RolesGuard)
export class SessionsController {
  constructor(private readonly sessionsService: SessionsService) {}

  @Post()
  @Roles(UserRole.Admin, UserRole.Teacher)
  create(@CurrentActor() actor: Actor, @Body() dto: CreateSessionDto) {
    return this.sessionsService.create(actor, dto);
  }

  // Lấy lịch với filter
  @Get('schedule')
  @Roles(...ALL_ROLES)
  getSchedule(@CurrentActor() actor: Actor, @Query() query: ScheduleQueryDto) {
    return this.sessionsService.getSchedule(actor, query);
  }

  // Lấy lịch của người dùng hiện tại (student, teacher hoặc parent)
  @Get('my-sessions')
  @Roles(...ALL_ROLES)
  getMySessions(@CurrentActor() actor: Actor) {
    return this.sessionsService.getMySessions(actor);
  }

  // Yêu cầu buổi bù / kiểm tra do chính GV gửi, mới nhất trước (tối đa 100)
  @Get('my-requests')
  @Roles(UserRole.Teacher)
  getMyRequests(
    @CurrentActor() actor: Actor,
    @Query() query: MyRequestsQueryDto,
  ) {
    return this.sessionsService.getMyRequests(actor, query);
  }

  // Kiểm tra xung đột lịch
  @Post('check-conflict')
  @Roles(UserRole.Admin, UserRole.Teacher)
  checkConflict(@CurrentActor() actor: Actor, @Body() dto: CheckConflictDto) {
    return this.sessionsService.checkConflict(actor, dto);
  }

  // Tự động tạo sessions từ schedule của class
  @Post('generate')
  @Roles(UserRole.Admin)
  generateSessions(
    @CurrentUser() user: UserDocument,
    @Body() dto: GenerateSessionsDto,
    @Query('skipConflicts') skipConflicts?: string,
  ) {
    return this.sessionsService.generateSessions(
      user,
      dto,
      skipConflicts === 'true',
    );
  }

  // Cho lớp nghỉ 1 buổi trong lịch cố định (huỷ buổi đã có hoặc tạo buổi huỷ), báo HS/PH/GV
  @Post('skip-occurrence')
  @Roles(UserRole.Admin)
  skipOccurrence(@CurrentActor() actor: Actor, @Body() dto: SkipOccurrenceDto) {
    return this.sessionsService.skipOccurrence(actor, dto);
  }

  // Tạo nhiều sessions cùng lúc
  @Post('bulk')
  @Roles(UserRole.Admin, UserRole.Teacher)
  bulkCreate(
    @CurrentActor() actor: Actor,
    @Body() dto: BulkCreateSessionsDto,
    @Query('skipConflicts') skipConflicts?: string,
  ) {
    return this.sessionsService.bulkCreate(
      actor,
      dto,
      skipConflicts === 'true',
    );
  }

  // Lấy lịch của giáo viên (admin, hoặc chính giáo viên đó)
  @Get('teacher/:teacherId')
  @Roles(UserRole.Admin, UserRole.Teacher)
  getTeacherSchedule(
    @CurrentActor() actor: Actor,
    @Param('teacherId') teacherId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
  ) {
    return this.sessionsService.getTeacherScheduleForActor(
      actor,
      teacherId,
      startDate,
      endDate,
    );
  }

  // Lấy lịch của học sinh (người xem phải xem được học sinh đó)
  @Get('student/:studentId')
  @Roles(...ALL_ROLES)
  getStudentSchedule(
    @CurrentActor() actor: Actor,
    @Param('studentId') studentId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
  ) {
    return this.sessionsService.getStudentScheduleForActor(
      actor,
      studentId,
      startDate,
      endDate,
    );
  }

  // Thống kê sessions
  @Get('statistics')
  @Roles(UserRole.Admin)
  getStatistics(
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
    @Query('branchId') branchId?: string,
  ) {
    return this.sessionsService.getStatistics(startDate, endDate, branchId);
  }

  /** NTF-21: số người sẽ nhận thông báo nếu dời buổi này. */
  @Get(':id/notify-preview')
  @Roles(UserRole.Admin)
  notifyPreview(@Param('id') id: string) {
    return this.sessionsService.notifyPreview(id);
  }

  @Get(':id')
  @Roles(...ALL_ROLES)
  findOne(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.sessionsService.findByIdForActor(actor, id);
  }

  @Get()
  @Roles(...ALL_ROLES)
  find(
    @CurrentActor() actor: Actor,
    @PagedQuery(ListSessionsDto) paged: ListSessionsDto | undefined,
    @Query('classId') classId?: string,
    @Query('studentId') studentId?: string,
    @Query('includeArchived') includeArchived?: string,
    @Query('archivedOnly') archivedOnly?: string,
  ) {
    if (paged) return this.sessionsService.findPageForActor(actor, paged);
    return this.sessionsService.findForActor(actor, {
      classId,
      studentId,
      includeArchived,
      archivedOnly,
    });
  }

  @Patch(':id')
  @Roles(UserRole.Admin, UserRole.Teacher)
  update(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() dto: UpdateSessionDto,
  ) {
    return this.sessionsService.update(actor, id, dto);
  }

  @Post(':id/cancel-and-makeup')
  @Roles(UserRole.Admin)
  cancelAndMakeup(
    @Param('id') id: string,
    @CurrentUser() user: UserDocument,
    @Body() dto: CancelAndMakeupSessionDto,
  ) {
    return this.sessionsService.cancelAndCreateMakeupSession(user, id, dto);
  }
}
