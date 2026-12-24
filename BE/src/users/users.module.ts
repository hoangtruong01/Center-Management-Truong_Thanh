import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { UsersService } from './users.service';
import { UsersController } from './users.controller';
import { User, UserSchema } from './schemas/user.schema';
import { PushToken, PushTokenSchema } from '../push/schemas/push-token.schema';
import { AvatarUrlConfigCheck } from '../common/security/avatar-url';
import { LoginAttemptsModule } from '../auth/login-attempts/login-attempts.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: User.name, schema: UserSchema },
      // Thu hồi phiên thì xoá push token (SEC-03): dùng model trực tiếp, tránh vòng import với PushModule.
      { name: PushToken.name, schema: PushTokenSchema },
    ]),
    LoginAttemptsModule,
  ],
  controllers: [UsersController],
  providers: [UsersService, AvatarUrlConfigCheck],
  exports: [UsersService, MongooseModule],
})
export class UsersModule {}
