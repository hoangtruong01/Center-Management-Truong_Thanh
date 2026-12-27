import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { GradesService } from './grades.service';
import { GradeAssignmentDto } from './dto/grade-assignment.dto';
import { CreateManualGradeDto } from './dto/create-manual-grade.dto';
import { CreateGradingSheetDto } from './dto/create-grading-sheet.dto';
import { BulkGradeDto } from './dto/bulk-grade.dto';
import { LeaderboardQueryDto } from './dto/leaderboard.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from '../common/enums/role.enum';
import { CurrentActor, type Actor } from '../common/authz';

const ALL_ROLES = [
  UserRole.Admin,
  UserRole.Teacher,
  UserRole.Student,
  UserRole.Parent,
];

@ApiTags('Grades')
@ApiBearerAuth()
@Controller('grades')
@UseGuards(JwtAuthGuard, RolesGuard)
export class GradesController {
  constructor(private readonly gradesService: GradesService) {}

  // ==================== GRADING SHEET ENDPOINTS ====================

  @Post('sheets')
  @Roles(UserRole.Admin, UserRole.Teacher)
  @ApiOperation({ summary: 'Tạo bài chấm điểm mới' })
  createGradingSheet(
    @CurrentActor() actor: Actor,
    @Body() dto: CreateGradingSheetDto,
  ) {
    return this.gradesService.createGradingSheet(actor, dto);
  }

  @Get('sheets')
  @Roles(UserRole.Admin, UserRole.Teacher)
  @ApiOperation({ summary: 'Lấy danh sách bài chấm của teacher' })
  getTeacherGradingSheets(@CurrentActor() actor: Actor) {
    return this.gradesService.getTeacherGradingSheets(actor.id);
  }

  @Get('sheets/:id')
  @Roles(UserRole.Admin, UserRole.Teacher)
  @ApiOperation({ summary: 'Chi tiết bài chấm + danh sách học sinh' })
  getGradingSheetWithStudents(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
  ) {
    return this.gradesService.getGradingSheetWithStudents(actor, id);
  }

  @Post('sheets/:id/grade')
  @Roles(UserRole.Admin, UserRole.Teacher)
  @ApiOperation({ summary: 'Chấm điểm hàng loạt cho học sinh' })
  bulkGradeStudents(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() dto: BulkGradeDto,
  ) {
    return this.gradesService.bulkGradeStudents(actor, id, dto);
  }

  // ==================== OLD ENDPOINTS ====================

  @Post('manual')
  @Roles(UserRole.Admin, UserRole.Teacher)
  @ApiOperation({ summary: 'Nhập điểm tay (không cần assignment)' })
  createManualGrade(
    @CurrentActor() actor: Actor,
    @Body() dto: CreateManualGradeDto,
  ) {
    return this.gradesService.createManualGrade(actor, dto);
  }

  @Post('assignment')
  @Roles(UserRole.Admin, UserRole.Teacher)
  @ApiOperation({
    summary:
      'Chấm hoặc chấm lại bài tập/kiểm tra (admin, giáo viên dạy lớp của bài). Đã có điểm thì cập nhật.',
  })
  gradeAssignment(
    @CurrentActor() actor: Actor,
    @Body() dto: GradeAssignmentDto,
  ) {
    return this.gradesService.gradeAssignment(actor, dto);
  }

  @Get('assignment/:assignmentId')
  @Roles(UserRole.Admin, UserRole.Teacher)
  @ApiOperation({ summary: 'Xem điểm theo assignment' })
  findByAssignment(
    @CurrentActor() actor: Actor,
    @Param('assignmentId') assignmentId: string,
  ) {
    return this.gradesService.findByAssignment(actor, assignmentId);
  }

  @Get('student/:studentId')
  @Roles(...ALL_ROLES)
  @ApiOperation({ summary: 'Xem điểm của học sinh' })
  findByStudent(
    @CurrentActor() actor: Actor,
    @Param('studentId') studentId: string,
  ) {
    return this.gradesService.findByStudent(actor, studentId);
  }

  @Get('student/:studentId/class/:classId')
  @Roles(...ALL_ROLES)
  @ApiOperation({ summary: 'Xem điểm của học sinh trong một lớp' })
  findByStudentInClass(
    @CurrentActor() actor: Actor,
    @Param('studentId') studentId: string,
    @Param('classId') classId: string,
  ) {
    return this.gradesService.findByStudentInClass(actor, studentId, classId);
  }

  @Get('student/:studentId/stats')
  @Roles(...ALL_ROLES)
  @ApiOperation({ summary: 'Thống kê điểm của học sinh' })
  getStudentStats(
    @CurrentActor() actor: Actor,
    @Param('studentId') studentId: string,
  ) {
    return this.gradesService.getStudentStats(actor, studentId);
  }

  @Get('student/:studentId/summary')
  @Roles(...ALL_ROLES)
  @ApiOperation({
    summary: 'Điểm trung bình chung, điểm trung bình và hạng từng lớp của học sinh',
  })
  getStudentSummary(
    @CurrentActor() actor: Actor,
    @Param('studentId') studentId: string,
  ) {
    return this.gradesService.getStudentSummary(actor, studentId);
  }

  @Get('class/:classId/ranking')
  @Roles(...ALL_ROLES)
  @ApiOperation({ summary: 'Xếp hạng học sinh trong lớp theo điểm TB' })
  getClassRanking(
    @CurrentActor() actor: Actor,
    @Param('classId') classId: string,
  ) {
    return this.gradesService.getClassRanking(actor, classId);
  }

  @Get('student/:studentId/class/:classId/rank')
  @Roles(...ALL_ROLES)
  @ApiOperation({ summary: 'Lấy thứ hạng của học sinh trong lớp' })
  getStudentRankInClass(
    @CurrentActor() actor: Actor,
    @Param('studentId') studentId: string,
    @Param('classId') classId: string,
  ) {
    return this.gradesService.getStudentRankInClass(actor, studentId, classId);
  }

  // ==================== LEADERBOARD ENDPOINTS ====================

  @Get('leaderboard')
  @Roles(UserRole.Admin, UserRole.Teacher, UserRole.Student, UserRole.Parent)
  @ApiOperation({ summary: 'Lấy bảng xếp hạng tổng hợp (Top điểm + Chuyên cần)' })
  @ApiQuery({ name: 'branchId', required: false, description: 'Filter by branch ID' })
  @ApiQuery({ name: 'classId', required: false, description: 'Filter by class ID' })
  @ApiQuery({ name: 'limit', required: false, description: 'Limit number of results', example: 10 })
  getLeaderboard(
    @CurrentActor() actor: Actor,
    @Query() query: LeaderboardQueryDto,
  ) {
    return this.gradesService.getLeaderboard(actor, query);
  }

  @Get('leaderboard/teacher')
  @Roles(UserRole.Teacher)
  @ApiOperation({ summary: 'Bảng xếp hạng học sinh các lớp giáo viên đang dạy' })
  @ApiQuery({ name: 'classId', required: false, description: 'Filter by specific class ID' })
  @ApiQuery({ name: 'limit', required: false, description: 'Limit number of results', example: 10 })
  getTeacherLeaderboard(
    @CurrentActor() actor: Actor,
    @Query() query: LeaderboardQueryDto,
  ) {
    // Học sinh các lớp GV đang dạy; điểm chỉ tính ở các lớp đó (G1-16).
    return this.gradesService.getTeacherLeaderboard(actor, query);
  }

  @Get('leaderboard/my-rank')
  @Roles(UserRole.Student)
  @ApiOperation({ summary: 'Lấy thứ hạng của học sinh hiện tại trong cơ sở' })
  getMyOverallRank(@CurrentActor() actor: Actor) {
    return this.gradesService.getStudentOverallRank(actor);
  }
}
