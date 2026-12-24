import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { UsersService } from './users.service';
import { UsersController } from './users.controller';
import { User, UserSchema } from './schemas/user.schema';
import { AvatarUrlConfigCheck } from '../common/security/avatar-url';
import { LoginAttemptsModule } from '../auth/login-attempts/login-attempts.module';

@Module({
  imports: [
    MongooseModule.forFeature([{ name: User.name, schema: UserSchema }]),
    LoginAttemptsModule,
  ],
  controllers: [UsersController],
  providers: [UsersService, AvatarUrlConfigCheck],
  exports: [UsersService, MongooseModule],
})
export class UsersModule {}
