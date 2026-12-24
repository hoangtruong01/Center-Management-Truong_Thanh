import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ClassEntity, ClassSchema } from '../classes/schemas/class.schema';
import { Branch, BranchSchema } from '../branches/schemas/branch.schema';
import { User, UserSchema } from '../users/schemas/user.schema';
import { Session, SessionSchema } from '../sessions/schemas/session.schema';
import {
  Attendance,
  AttendanceSchema,
} from '../attendance/schemas/attendance.schema';
import {
  StudentPaymentRequest,
  StudentPaymentRequestSchema,
} from '../payment-requests/schemas/student-payment-request.schema';
import {
  ClassPaymentRequest,
  ClassPaymentRequestSchema,
} from '../payment-requests/schemas/class-payment-request.schema';
import { Grade, GradeSchema } from '../grades/schemas/grade.schema';
import {
  GradingSheet,
  GradingSheetSchema,
} from '../grades/schemas/grading-sheet.schema';
import {
  Assignment,
  AssignmentSchema,
} from '../assignments/schemas/assignment.schema';
import { ReportsController } from './reports.controller';
import { GradesReportService } from './grades-report.service';
import { AttendanceReportService } from './attendance-report.service';
import { TuitionDebtReportService } from './tuition-debt-report.service';

/**
 * Báo cáo Excel. Chỉ đăng ký schema để đọc, không import module nghiệp vụ khác
 * (tránh phụ thuộc vòng và tránh đụng logic của module khác).
 * AccessPolicyService đến từ AuthzModule (@Global).
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: ClassEntity.name, schema: ClassSchema },
      { name: Branch.name, schema: BranchSchema },
      { name: User.name, schema: UserSchema },
      { name: Session.name, schema: SessionSchema },
      { name: Attendance.name, schema: AttendanceSchema },
      { name: StudentPaymentRequest.name, schema: StudentPaymentRequestSchema },
      { name: ClassPaymentRequest.name, schema: ClassPaymentRequestSchema },
      { name: Grade.name, schema: GradeSchema },
      { name: GradingSheet.name, schema: GradingSheetSchema },
      { name: Assignment.name, schema: AssignmentSchema },
    ]),
  ],
  controllers: [ReportsController],
  providers: [AttendanceReportService, TuitionDebtReportService, GradesReportService],
})
export class ReportsModule {}
