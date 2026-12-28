import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ClassEntity, ClassSchema } from '../classes/schemas/class.schema';
import {
  ClassPaymentRequest,
  ClassPaymentRequestSchema,
} from '../payment-requests/schemas/class-payment-request.schema';
import {
  StudentPaymentRequest,
  StudentPaymentRequestSchema,
} from '../payment-requests/schemas/student-payment-request.schema';
import { User, UserSchema } from '../users/schemas/user.schema';
import { AccountScholarshipService } from './account-scholarship.service';
import {
  ScholarshipSettings,
  ScholarshipSettingsSchema,
} from './schemas/scholarship-settings.schema';
import {
  StudentScholarships,
  StudentScholarshipsSchema,
} from './schemas/student-scholarships.schema';
import { ScholarshipSettingsService } from './scholarship-settings.service';
import { ScholarshipDiscountService } from './scholarship-discount.service';
import { ScholarshipsService } from './scholarships.service';

/** API nằm ở ScholarshipsApiModule: cần PaymentsModule, mà PaymentsModule lại cần module này. */
@Module({
  imports: [
    // Dùng model trực tiếp: UsersModule và PaymentRequestsModule import module này.
    MongooseModule.forFeature([
      { name: ScholarshipSettings.name, schema: ScholarshipSettingsSchema },
      { name: StudentScholarships.name, schema: StudentScholarshipsSchema },
      { name: User.name, schema: UserSchema },
      { name: ClassEntity.name, schema: ClassSchema },
      { name: ClassPaymentRequest.name, schema: ClassPaymentRequestSchema },
      { name: StudentPaymentRequest.name, schema: StudentPaymentRequestSchema },
    ]),
  ],
  providers: [
    ScholarshipsService,
    ScholarshipDiscountService,
    ScholarshipSettingsService,
    AccountScholarshipService,
  ],
  exports: [
    ScholarshipsService,
    ScholarshipDiscountService,
    ScholarshipSettingsService,
    AccountScholarshipService,
  ],
})
export class ScholarshipsModule {}
