import { Module } from '@nestjs/common';
import { PaymentsModule } from '../payments/payments.module';
import { ScholarshipsController } from './scholarships.controller';
import { ScholarshipsModule } from './scholarships.module';

@Module({
  imports: [ScholarshipsModule, PaymentsModule],
  controllers: [ScholarshipsController],
})
export class ScholarshipsApiModule {}
