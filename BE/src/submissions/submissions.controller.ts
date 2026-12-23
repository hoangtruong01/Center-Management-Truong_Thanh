import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SubmissionsService } from './submissions.service';
import { CreateSubmissionDto } from './dto/create-submission.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from '../common/enums/role.enum';
import { CurrentActor, type Actor } from '../common/authz';

// Kiểm theo bản ghi nằm trong SubmissionsService (SEC-04):
// HS chỉ bài của mình, PH chỉ bài của con, GV chỉ bài của lớp mình dạy, admin tất cả.
@ApiTags('Submissions')
@ApiBearerAuth()
@Controller('submissions')
@UseGuards(JwtAuthGuard, RolesGuard)
export class SubmissionsController {
  constructor(private readonly submissionsService: SubmissionsService) {}

  @Post()
  @Roles(UserRole.Student)
  @ApiOperation({ summary: 'Học sinh nộp bài (chỉ bài tập của lớp mình học)' })
  create(@CurrentActor() actor: Actor, @Body() dto: CreateSubmissionDto) {
    return this.submissionsService.create(actor, dto);
  }

  @Get('assignment/:assignmentId')
  @Roles(UserRole.Admin, UserRole.Teacher)
  @ApiOperation({ summary: 'Danh sách nộp bài theo bài tập (admin, giáo viên của lớp)' })
  findByAssignment(
    @CurrentActor() actor: Actor,
    @Param('assignmentId') assignmentId: string,
  ) {
    return this.submissionsService.findByAssignment(actor, assignmentId);
  }

  @Get('student/:studentId')
  @Roles(UserRole.Admin, UserRole.Teacher, UserRole.Student, UserRole.Parent)
  @ApiOperation({ summary: 'Lịch sử nộp bài của học sinh' })
  findByStudent(
    @CurrentActor() actor: Actor,
    @Param('studentId') studentId: string,
  ) {
    return this.submissionsService.findByStudent(actor, studentId);
  }

  @Get('student/:studentId/stats')
  @Roles(UserRole.Admin, UserRole.Teacher, UserRole.Student, UserRole.Parent)
  @ApiOperation({ summary: 'Thống kê nộp bài của học sinh (cho leaderboard)' })
  getStudentStats(
    @CurrentActor() actor: Actor,
    @Param('studentId') studentId: string,
  ) {
    return this.submissionsService.getStudentStats(actor, studentId);
  }

  @Get(':id')
  @Roles(UserRole.Admin, UserRole.Teacher, UserRole.Student, UserRole.Parent)
  @ApiOperation({ summary: 'Chi tiết submission' })
  findOne(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.submissionsService.findOne(actor, id);
  }
}
