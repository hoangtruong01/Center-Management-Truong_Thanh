import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from '../common/enums/role.enum';
import { CurrentActor, type Actor } from '../common/authz';
import { AttendanceReportService } from './attendance-report.service';
import { AttendanceReportQueryDto } from './dto/attendance-report.dto';
import { TuitionDebtReportService } from './tuition-debt-report.service';
import { TuitionDebtReportQueryDto } from './dto/tuition-debt-report.dto';
import { GradesReportService } from './grades-report.service';
import { GradesReportQueryDto } from './dto/grades-report.dto';
import { XLSX_MIME } from './excel.util';

/**
 * Xuất báo cáo Excel. Chỉ đọc dữ liệu, không ghi.
 * Quyền theo lớp kiểm trong từng service (AccessPolicyService.assertCanTeachClass).
 */
@ApiTags('Reports')
@ApiBearerAuth()
@Controller('reports')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ReportsController {
  constructor(
    private readonly attendanceReport: AttendanceReportService,
    private readonly tuitionDebtReport: TuitionDebtReportService,
    private readonly gradesReport: GradesReportService,
  ) {}

  @Get('grades.xlsx')
  @Roles(UserRole.Admin, UserRole.Teacher)
  @ApiProduces(XLSX_MIME)
  @ApiOperation({
    summary:
      'Bảng điểm theo lớp: sheet Bảng điểm và sheet Nhận xét (admin: mọi lớp; giáo viên: lớp mình dạy)',
  })
  grades(@CurrentActor() actor: Actor, @Query() query: GradesReportQueryDto) {
    return this.gradesReport.export(actor, query);
  }

  @Get('tuition-debt.xlsx')
  @Roles(UserRole.Admin)
  @ApiProduces(XLSX_MIME)
  @ApiOperation({
    summary:
      'Công nợ học phí: sheet Tổng hợp theo lớp/cơ sở và sheet Chi tiết từng khoản (chỉ admin)',
  })
  tuitionDebt(
    @CurrentActor() actor: Actor,
    @Query() query: TuitionDebtReportQueryDto,
  ) {
    return this.tuitionDebtReport.export(actor, query);
  }

  @Get('attendance.xlsx')
  @Roles(UserRole.Admin, UserRole.Teacher)
  @ApiProduces(XLSX_MIME)
  @ApiOperation({
    summary: 'Điểm danh theo lớp và tháng (admin: mọi lớp; giáo viên: lớp mình dạy)',
  })
  attendance(
    @CurrentActor() actor: Actor,
    @Query() query: AttendanceReportQueryDto,
  ) {
    return this.attendanceReport.export(actor, query);
  }
}
