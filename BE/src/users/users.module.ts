import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { UsersService } from './users.service';
import { UserCodesService } from './user-codes.service';
import { Counter, CounterSchema } from '../common/counters/counter.schema';
import { UsersController } from './users.controller';
import { User, UserSchema } from './schemas/user.schema';
import {
  ApprovalRequest,
  ApprovalRequestSchema,
} from '../approvals/schemas/approval-request.schema';
import { PushToken, PushTokenSchema } from '../push/schemas/push-token.schema';
import { AvatarUrlConfigCheck } from '../common/security/avatar-url';
import { LoginAttemptsModule } from '../auth/login-attempts/login-attempts.module';
import { ScholarshipsModule } from '../scholarships/scholarships.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: User.name, schema: UserSchema },
      // Đặt lại mật khẩu thì đóng yêu cầu quên mật khẩu: dùng model trực tiếp, tránh vòng import với ApprovalsModule.
      { name: ApprovalRequest.name, schema: ApprovalRequestSchema },
      { name: Counter.name, schema: CounterSchema },
      // Thu hồi phiên thì xoá push token (SEC-03): dùng model trực tiếp, tránh vòng import với PushModule.
      { name: PushToken.name, schema: PushTokenSchema },
    ]),
    LoginAttemptsModule,
    ScholarshipsModule,
  ],
  controllers: [UsersController],
  providers: [UsersService, UserCodesService, AvatarUrlConfigCheck],
  exports: [UsersService, MongooseModule],
})
export class UsersModule {}
