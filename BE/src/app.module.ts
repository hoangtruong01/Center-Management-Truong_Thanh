import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { MulterErrorsFilter } from './common/files/multer-errors.filter';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AppConfigController } from './app-config/app-config.controller';
import { HealthController } from './health/health.controller';
import { JobRunsController } from './job-runs/job-runs.controller';
import { AuthModule } from './auth/auth.module';
import { AnnouncementsModule } from './announcements/announcements.module';
import { MaintenanceModule } from './maintenance/maintenance.module';
import { AuthzModule } from './common/authz/authz.module';
import { UsersModule } from './users/users.module';
import { ClassesModule } from './classes/classes.module';
import { LearningModule } from './learning/learning.module';
import { SessionsModule } from './sessions/sessions.module';
import { AttendanceModule } from './attendance/attendance.module';
import { LeaveRequestsModule } from './leave-requests/leave-requests.module';
import { AssessmentsModule } from './assessments/assessments.module';
// DAT-02: GoalsModule và TuitionModule tạm gỡ (lộ dữ liệu, không client nào gọi).
// Code giữ trong src/goals, src/tuition; dữ liệu goals/invoices giữ nguyên.
import { NotificationsModule } from './notifications/notifications.module';
import { ChatModule } from './chat/chat.module';
import { FeedbackModule } from './feedback/feedback.module';
import { InvitesModule } from './invites/invites.module';
import { ArchiveModule } from './archive/archive.module';
import { ChildLinksModule } from './child-links/child-links.module';
import { ApprovalsModule } from './approvals/approvals.module';
import { BranchesModule } from './branches/branches.module';
import { ImportsModule } from './imports/imports.module';
import { IncidentsModule } from './incidents/incidents.module';
import { PaymentRequestsModule } from './payment-requests/payment-requests.module';
import { PaymentsModule } from './payments/payments.module';
import { ExpensesModule } from './expenses/expenses.module';
import { FinanceModule } from './finance/finance.module';
import { AssignmentsModule } from './assignments/assignments.module';
import { SubmissionsModule } from './submissions/submissions.module';
import { GradesModule } from './grades/grades.module';
import { DocumentsModule } from './documents/documents.module';
import { AdminStatsModule } from './admin-stats/admin-stats.module';
import { ScholarshipsApiModule } from './scholarships/scholarships-api.module';
import { ReportsModule } from './reports/reports.module';
import { ScheduleModule } from '@nestjs/schedule';

const isTestEnv = process.env.NODE_ENV === 'test';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      expandVariables: true,
    }),
    ThrottlerModule.forRoot([
      {
        name: 'default',
        ttl: isTestEnv ? 1_000 : Number(process.env.THROTTLE_TTL_MS) || 60_000,
        limit: isTestEnv ? 10_000 : Number(process.env.THROTTLE_LIMIT) || 120,
      },
    ]),
    ScheduleModule.forRoot(),
    MongooseModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        // Production tắt tự tạo index lúc khởi động: unique index mới sẽ tạo lỗi âm thầm
        // nếu dữ liệu còn trùng. Tạo index bằng `npm run db:indexes` sau khi dọn dữ liệu.
        const autoIndexFlag = configService.get<string>('MONGO_AUTO_INDEX');
        // Script (scripts/script-app-context.ts) đặt MONGO_AUTO_CREATE=false để lúc khởi động
        // không tạo collection trống trên database đích, và kết nối lỗi thì báo ngay (không thử lại 9 lần).
        // Không đặt biến này trên server.
        const autoCreateOff =
          configService.get<string>('MONGO_AUTO_CREATE') === 'false';
        return {
          uri: configService.get<string>('MONGODB_URI'),
          autoIndex:
            autoIndexFlag !== undefined && autoIndexFlag !== ''
              ? autoIndexFlag === 'true'
              : configService.get<string>('NODE_ENV') !== 'production',
          ...(autoCreateOff ? { autoCreate: false, retryAttempts: 0 } : {}),
        };
      },
    }),
    // Đứng đầu để middleware bảo trì chạy trước
    MaintenanceModule,
    AnnouncementsModule,
    AuthzModule,
    ArchiveModule,
    ChildLinksModule,
    AuthModule,
    UsersModule,
    ClassesModule,
    LearningModule,
    SessionsModule,
    AttendanceModule,
    LeaveRequestsModule,
    AssessmentsModule,
    AssignmentsModule,
    SubmissionsModule,
    GradesModule,
    NotificationsModule,
    ChatModule,
    FeedbackModule,
    InvitesModule,
    ApprovalsModule,
    BranchesModule,
    ImportsModule,
    IncidentsModule,
    PaymentRequestsModule,
    PaymentsModule,
    ExpensesModule,
    FinanceModule,
    DocumentsModule,
    AdminStatsModule,
    ReportsModule,
    ScholarshipsApiModule,
  ],

  controllers: [
    AppController,
    AppConfigController,
    HealthController,
    JobRunsController,
  ],
  providers: [
    AppService,
    {
      provide: APP_FILTER,
      useClass: MulterErrorsFilter,
    },
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}
