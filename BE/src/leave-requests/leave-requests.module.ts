import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Branch, BranchSchema } from '../branches/schemas/branch.schema';
import { ClassEntity, ClassSchema } from '../classes/schemas/class.schema';
import { Session, SessionSchema } from '../sessions/schemas/session.schema';
import { NotificationsModule } from '../notifications/notifications.module';
import { UsersModule } from '../users/users.module';
import { AttendanceModule } from '../attendance/attendance.module';
import { LeaveLookupModule } from './leave-lookup.service';
import { LeaveImagesService } from './leave-images.service';
import { LeaveNotificationsService } from './leave-notifications.service';
import { LeaveRequestsController } from './leave-requests.controller';
import { LeaveRequestsService } from './leave-requests.service';
import { LeaveImage, LeaveImageSchema } from './schemas/leave-image.schema';
import {
  LeaveRequest,
  LeaveRequestSchema,
} from './schemas/leave-request.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: LeaveRequest.name, schema: LeaveRequestSchema },
      { name: LeaveImage.name, schema: LeaveImageSchema },
      { name: ClassEntity.name, schema: ClassSchema },
      { name: Session.name, schema: SessionSchema },
      { name: Branch.name, schema: BranchSchema },
    ]),
    UsersModule,
    LeaveLookupModule,
    AttendanceModule,
    NotificationsModule,
  ],
  controllers: [LeaveRequestsController],
  providers: [
    LeaveRequestsService,
    LeaveImagesService,
    LeaveNotificationsService,
  ],
  exports: [LeaveRequestsService],
})
export class LeaveRequestsModule {}
