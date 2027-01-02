import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  Attendance,
  AttendanceSchema,
} from '../attendance/schemas/attendance.schema';
import { ClassesModule } from '../classes/classes.module';
import { ClassEntity, ClassSchema } from '../classes/schemas/class.schema';
import {
  EnrollmentHistory,
  EnrollmentHistorySchema,
} from '../classes/schemas/enrollment-history.schema';
import { Grade, GradeSchema } from '../grades/schemas/grade.schema';
import { Session, SessionSchema } from '../sessions/schemas/session.schema';
import { User, UserSchema } from '../users/schemas/user.schema';
import { LearningHistoryService } from './learning-history.service';
import { LearningStatusService } from './learning-status.service';
import { LearningController } from './learning.controller';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: User.name, schema: UserSchema },
      { name: ClassEntity.name, schema: ClassSchema },
      { name: EnrollmentHistory.name, schema: EnrollmentHistorySchema },
      { name: Session.name, schema: SessionSchema },
      { name: Attendance.name, schema: AttendanceSchema },
      { name: Grade.name, schema: GradeSchema },
    ]),
    ClassesModule,
  ],
  controllers: [LearningController],
  providers: [LearningStatusService, LearningHistoryService],
})
export class LearningModule {}
