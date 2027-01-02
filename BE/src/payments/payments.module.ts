import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { ClassPaymentCancelController } from './class-payment-cancel.controller';
import { StudentChargeController } from './student-charge.controller';

import { Payment, PaymentSchema } from './schemas/payment.schema';
import {
  PaymentTransaction,
  PaymentTransactionSchema,
} from './schemas/payment-transaction.schema';
import { PaymentRequestsModule } from '../payment-requests/payment-requests.module';
import { User, UserSchema } from '../users/schemas/user.schema';
import { Branch, BranchSchema } from '../branches/schemas/branch.schema';
import {
  StudentPaymentRequest,
  StudentPaymentRequestSchema,
} from '../payment-requests/schemas/student-payment-request.schema';
import { Counter, CounterSchema } from '../common/counters/counter.schema';
import { ReceiptNumbersService } from './receipts/receipt-numbers.service';
import { ReceiptsService } from './receipts/receipts.service';
import { ChatModule } from '../chat/chat.module';
import { NotificationsModule } from '../notifications/notifications.module';

import { PayosGateway } from './gateways/payos.gateway';
import { RevenueModule } from '../finance/revenue.module';
import { PaymentGatewayFactory } from './gateways/gateway.factory';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Payment.name, schema: PaymentSchema },
      { name: PaymentTransaction.name, schema: PaymentTransactionSchema },
      { name: User.name, schema: UserSchema },
      { name: Branch.name, schema: BranchSchema },
      // FIN-07: biên lai
      { name: Counter.name, schema: CounterSchema },
      { name: StudentPaymentRequest.name, schema: StudentPaymentRequestSchema },
    ]),
    PaymentRequestsModule,
    ChatModule,
    // BE-17: tự gửi thông báo khi thanh toán thành công hoặc khi admin huỷ yêu cầu tiền mặt
    NotificationsModule,
    // FIN-02: cùng cách tính doanh thu với finance dashboard và admin stats
    RevenueModule,
  ],
  controllers: [
    PaymentsController,
    ClassPaymentCancelController,
    StudentChargeController,
  ],
  providers: [
    PaymentsService,
    PayosGateway,
    PaymentGatewayFactory,
    ReceiptNumbersService,
    ReceiptsService,
  ],
  exports: [PaymentsService],
})
export class PaymentsModule {}
