import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { UsersModule } from '../users/users.module';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { JwtStrategy } from './jwt.strategy';
import { InvitesModule } from '../invites/invites.module';
import { ApprovalsModule } from '../approvals/approvals.module';
import { getJwtConfig } from '../config/jwt.config';
import { LoginAttemptsModule } from './login-attempts/login-attempts.module';
import { MongooseModule } from '@nestjs/mongoose';
import { PushModule } from '../push/push.module';
import {
  RefreshSession,
  RefreshSessionSchema,
} from './refresh-sessions/refresh-session.schema';
import { RefreshSessionsService } from './refresh-sessions/refresh-sessions.service';
import { ScholarshipsModule } from '../scholarships/scholarships.module';

@Module({
  imports: [
    UsersModule,
    ScholarshipsModule,
    InvitesModule,
    ApprovalsModule,
    LoginAttemptsModule,
    PushModule,
    MongooseModule.forFeature([
      { name: RefreshSession.name, schema: RefreshSessionSchema },
    ]),
    PassportModule,
    JwtModule.registerAsync({
      useFactory: () => getJwtConfig(),
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, JwtStrategy, RefreshSessionsService],
  exports: [AuthService],
})
export class AuthModule {}
