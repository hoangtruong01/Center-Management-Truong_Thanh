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
import { AttendanceService } from './attendance.service';
import { CreateAttendanceDto } from './dto/create-attendance.dto';
import { UpdateAttendanceDto } from './dto/update-attendance.dto';
import { TimetableAttendanceDto } from './dto/timetable-attendance.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from '../common/enums/role.enum';
import { CurrentActor, type Actor } from '../common/authz';
import { attendanceRules } from './attendance-rules';

const ALL_ROLES = [
  UserRole.Admin,
  UserRole.Teacher,
  UserRole.Student,
  UserRole.Parent,
];

@ApiTags('Attendance')
@ApiBearerAuth()
@Controller('attendance')
@UseGuards(JwtAuthGuard, RolesGuard)
export class AttendanceController {
  constructor(private readonly attendanceService: AttendanceService) {}

  /**
   * ?notify=1: gửi cảnh báo vắng/muộn cho HS và PH ngay khi lưu (client mới, không tự gửi).
   * Không có thì chỉ gửi khi bật ATTENDANCE_NOTIFY_ON_MARK (app cũ vẫn tự gửi từ máy).
   * Dùng query, không dùng header: header lạ làm CORS preflight chặn cả request.
   */
  @Post()
  @Roles(UserRole.Admin, UserRole.Teacher)
  mark(
    @CurrentActor() actor: Actor,
    @Body() dto: CreateAttendanceDto,
    @Query('notify') notify?: string,
  ) {
    return this.attendanceService.mark(actor, dto, { notify: notify === '1' });
  }

  // Điểm danh theo thời khoá biểu (web + hàng đợi offline của mobile). ?notify=1 như trên.
  @Post('timetable')
  @Roles(UserRole.Admin, UserRole.Teacher)
  markFromTimetable(
    @CurrentActor() actor: Actor,
    @Body() dto: TimetableAttendanceDto,
    @Query('notify') notify?: string,
  ) {
    return this.attendanceService.markFromTimetable(actor, dto, {
      notify: notify === '1',
    });
  }

  @Get()
  @Roles(...ALL_ROLES)
  list(
    @CurrentActor() actor: Actor,
    @Query('sessionId') sessionId?: string,
    @Query('studentId') studentId?: string,
    @Query('classId') classId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    if (sessionId) {
      return this.attendanceService.listBySessionForActor(actor, sessionId);
    }
    if (studentId || actor.role === UserRole.Student) {
      return this.attendanceService.listByStudentForActor(actor, studentId, {
        classId,
        from,
        to,
      });
    }
    return [];
  }

  @Get('session/:sessionId')
  @Roles(...ALL_ROLES)
  getBySession(
    @CurrentActor() actor: Actor,
    @Param('sessionId') sessionId: string,
  ) {
    return this.attendanceService.listBySessionForActor(actor, sessionId);
  }

  /** Danh sách HS để điểm danh một buổi, dùng được cho GV dạy thay (không xem được lớp). */
  @Get('session/:sessionId/students')
  @Roles(UserRole.Admin, UserRole.Teacher)
  getSessionStudents(
    @CurrentActor() actor: Actor,
    @Param('sessionId') sessionId: string,
  ) {
    return this.attendanceService.listStudentsForActor(actor, sessionId);
  }

  @Get('by-class-date')
  @Roles(UserRole.Admin, UserRole.Teacher)
  getByClassAndDate(
    @CurrentActor() actor: Actor,
    @Query('classId') classId: string,
    @Query('date') date: string,
  ) {
    return this.attendanceService.getByClassAndDate(actor, classId, date);
  }

  @Get('statistics')
  @Roles(...ALL_ROLES)
  getStatistics(
    @CurrentActor() actor: Actor,
    @Query('studentId') studentId?: string,
    @Query('classId') classId?: string,
  ) {
    return this.attendanceService.getStatisticsForActor(
      actor,
      studentId,
      classId,
    );
  }

  @Get('streak')
  @Roles(...ALL_ROLES)
  getStreak(
    @CurrentActor() actor: Actor,
    @Query('studentId') studentId?: string,
  ) {
    return this.attendanceService.getStreakForActor(actor, studentId);
  }

  /** Các mốc điểm danh đang áp dụng. Server vẫn là nơi quyết định khi lưu. */
  @Get('rules')
  @Roles(UserRole.Admin, UserRole.Teacher)
  getRules() {
    return attendanceRules();
  }

  /** Giờ điểm danh của ô lịch tuần chưa có bản ghi buổi. Buổi đã có thì xem ở session/:id/students. */
  @Get('marking')
  @Roles(UserRole.Admin, UserRole.Teacher)
  getMarking(
    @CurrentActor() actor: Actor,
    @Query('classId') classId: string,
    @Query('date') date: string,
    @Query('startTime') startTime: string,
  ) {
    return this.attendanceService.markingForSlot(
      actor,
      classId,
      date,
      startTime,
    );
  }

  /** Lịch sử sửa của một em ở một buổi, cũ trước. Em chưa có bản ghi thì là mảng rỗng. */
  @Get('history')
  @Roles(UserRole.Admin)
  getHistory(
    @Query('sessionId') sessionId: string,
    @Query('studentId') studentId: string,
  ) {
    return this.attendanceService.getHistory(sessionId, studentId);
  }

  /** HS vắng kéo dài (>= 3 buổi liên tiếp hoặc >= 20% trong 30 ngày), theo lớp. */
  @Get('alerts')
  @Roles(UserRole.Admin, UserRole.Teacher)
  getAlerts(
    @CurrentActor() actor: Actor,
    @Query('branchId') branchId?: string,
    @Query('classId') classId?: string,
    @Query('limit') limit?: string,
  ) {
    return this.attendanceService.getAlertsForActor(actor, {
      branchId,
      classId,
      limit,
    });
  }

  /**
   * Tỉ lệ chuyên cần tổng hợp theo lớp (mặc định 30 ngày gần nhất).
   * perStudent=1 (cần classId): thêm studentStats theo từng HS của lớp.
   */
  @Get('class-summary')
  @Roles(UserRole.Admin, UserRole.Teacher)
  getClassSummary(
    @CurrentActor() actor: Actor,
    @Query('branchId') branchId?: string,
    @Query('classId') classId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('perStudent') perStudent?: string,
  ) {
    return this.attendanceService.getClassSummaryForActor(actor, {
      branchId,
      classId,
      from,
      to,
      perStudent,
    });
  }

  @Patch(':id')
  @Roles(UserRole.Admin, UserRole.Teacher)
  update(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() dto: UpdateAttendanceDto,
  ) {
    return this.attendanceService.update(actor, id, dto);
  }
}
