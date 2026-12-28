import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ApprovalsService } from './approvals.service';
import { ApprovalsController } from './approvals.controller';
import {
  ApprovalRequest,
  ApprovalRequestSchema,
} from './schemas/approval-request.schema';
import { UsersModule } from '../users/users.module';
import { ClassesModule } from '../classes/classes.module';
import { LeaveRequestsModule } from '../leave-requests/leave-requests.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { Branch, BranchSchema } from '../branches/schemas/branch.schema';

@Module({
  imports: [
    UsersModule,
    ClassesModule,
    NotificationsModule,
    LeaveRequestsModule,
    MongooseModule.forFeature([
      { name: ApprovalRequest.name, schema: ApprovalRequestSchema },
      { name: Branch.name, schema: BranchSchema },
    ]),
  ],
  controllers: [ApprovalsController],
  providers: [ApprovalsService],
  exports: [ApprovalsService],
})
export class ApprovalsModule {}
