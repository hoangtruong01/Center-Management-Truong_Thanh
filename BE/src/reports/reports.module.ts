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
import { ReportsController } from './reports.controller';
import { AttendanceReportService } from './attendance-report.service';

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
    ]),
  ],
  controllers: [ReportsController],
  providers: [AttendanceReportService],
})
export class ReportsModule {}
