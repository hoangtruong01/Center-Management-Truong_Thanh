import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { PaymentRequestsController } from './payment-requests.controller';
import { PaymentRequestsService } from './payment-requests.service';
import { TuitionNoticesService } from './tuition-notices.service';
import { NotificationsModule } from '../notifications/notifications.module';
import {
  ClassPaymentRequest,
  ClassPaymentRequestSchema,
} from './schemas/class-payment-request.schema';
import {
  StudentPaymentRequest,
  StudentPaymentRequestSchema,
} from './schemas/student-payment-request.schema';
import { User, UserSchema } from '../users/schemas/user.schema';
import { ScholarshipsModule } from '../scholarships/scholarships.module';
import { ClassEntity, ClassSchema } from '../classes/schemas/class.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: ClassPaymentRequest.name, schema: ClassPaymentRequestSchema },
      { name: StudentPaymentRequest.name, schema: StudentPaymentRequestSchema },
      { name: User.name, schema: UserSchema },
      { name: ClassEntity.name, schema: ClassSchema },
    ]),
    // FIN-13: học bổng của kỳ và trần giảm giá chung
    ScholarshipsModule,
    NotificationsModule,
  ],
  controllers: [PaymentRequestsController],
  providers: [PaymentRequestsService, TuitionNoticesService],
  exports: [PaymentRequestsService, TuitionNoticesService],
})
export class PaymentRequestsModule {}
