import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AttendanceService } from './attendance.service';
import { AttendanceController } from './attendance.controller';
import { Attendance, AttendanceSchema } from './schemas/attendance.schema';
import { Session, SessionSchema } from '../sessions/schemas/session.schema';
import { ClassEntity, ClassSchema } from '../classes/schemas/class.schema';
import {
  ApprovalRequest,
  ApprovalRequestSchema,
} from '../approvals/schemas/approval-request.schema';
import { NotificationsModule } from '../notifications/notifications.module';
import { LeaveLookupModule } from '../leave-requests/leave-lookup.service';
import { UsersModule } from '../users/users.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Attendance.name, schema: AttendanceSchema },
      { name: Session.name, schema: SessionSchema },
      { name: ClassEntity.name, schema: ClassSchema },
      // Đọc ngày duyệt chuyển lớp để suy ngày vào lớp cho dữ liệu cũ.
      { name: ApprovalRequest.name, schema: ApprovalRequestSchema },
    ]),
    NotificationsModule,
    UsersModule,
    LeaveLookupModule,
  ],
  controllers: [AttendanceController],
  providers: [AttendanceService],
  exports: [AttendanceService],
})
export class AttendanceModule {}
