import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ClassesService } from './classes.service';
import { EnrollmentFeesService } from './enrollment-fees.service';
import { ClassesController } from './classes.controller';
import { ClassEntity, ClassSchema } from './schemas/class.schema';
import {
  EnrollmentHistory,
  EnrollmentHistorySchema,
} from './schemas/enrollment-history.schema';
import { PaymentRequestsModule } from '../payment-requests/payment-requests.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PaymentsModule } from '../payments/payments.module';
import { Session, SessionSchema } from '../sessions/schemas/session.schema';
import { User, UserSchema } from '../users/schemas/user.schema';
import { Branch, BranchSchema } from '../branches/schemas/branch.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: ClassEntity.name, schema: ClassSchema },
      { name: Session.name, schema: SessionSchema },
      // Kiểm người được ghi danh là học sinh (G2-14)
      { name: User.name, schema: UserSchema },
      // Tìm lớp theo tên cơ sở (CLS-08)
      { name: Branch.name, schema: BranchSchema },
      { name: EnrollmentHistory.name, schema: EnrollmentHistorySchema },
    ]),
    // FIN-05: khoản thu và giao dịch đang mở khi học sinh vào, rời lớp
    PaymentRequestsModule,
    PaymentsModule,
    // NTF-21: báo đổi lịch cố định
    NotificationsModule,
  ],
  controllers: [ClassesController],
  providers: [ClassesService, EnrollmentFeesService],
  exports: [ClassesService, EnrollmentFeesService],
})
export class ClassesModule {}
