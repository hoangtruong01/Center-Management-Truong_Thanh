import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { LoginAttempt, LoginAttemptSchema } from './login-attempt.schema';
import { LoginAttemptsService } from './login-attempts.service';

/** SEC-03 (3.3). Tách riêng để UsersModule dùng được mà không vòng import với AuthModule. */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: LoginAttempt.name, schema: LoginAttemptSchema },
    ]),
  ],
  providers: [LoginAttemptsService],
  exports: [LoginAttemptsService],
})
export class LoginAttemptsModule {}
