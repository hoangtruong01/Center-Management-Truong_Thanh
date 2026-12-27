import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Payment, PaymentSchema } from '../payments/schemas/payment.schema';
import { RevenueService } from './revenue.service';

/**
 * FIN-02: module riêng chỉ phụ thuộc model Payment, để Finance, Payments và AdminStats cùng
 * dùng một cách tính doanh thu mà không tạo vòng phụ thuộc giữa các module.
 */
@Module({
  imports: [
    MongooseModule.forFeature([{ name: Payment.name, schema: PaymentSchema }]),
  ],
  providers: [RevenueService],
  exports: [RevenueService],
})
export class RevenueModule {}
