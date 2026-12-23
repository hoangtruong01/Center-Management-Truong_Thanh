import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AssignmentsController } from './assignments.controller';
import { AssignmentsService } from './assignments.service';
import { StudentAssignmentsService } from './student-assignments.service';
import { AssignmentNotificationsService } from './assignment-notifications.service';
import { Assignment, AssignmentSchema } from './schemas/assignment.schema';
import { ClassEntity, ClassSchema } from '../classes/schemas/class.schema';
import { Submission, SubmissionSchema } from '../submissions/schemas/submission.schema';
import { Grade, GradeSchema } from '../grades/schemas/grade.schema';
import {
  SubmissionFile,
  SubmissionFileSchema,
} from '../submissions/schemas/submission-file.schema';
import { User, UserSchema } from '../users/schemas/user.schema';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Assignment.name, schema: AssignmentSchema },
      { name: ClassEntity.name, schema: ClassSchema },
      { name: Submission.name, schema: SubmissionSchema },
      { name: Grade.name, schema: GradeSchema },
      { name: SubmissionFile.name, schema: SubmissionFileSchema },
      { name: User.name, schema: UserSchema },
    ]),
    NotificationsModule,
  ],
  controllers: [AssignmentsController],
  providers: [AssignmentsService, StudentAssignmentsService, AssignmentNotificationsService],
  exports: [AssignmentsService, AssignmentNotificationsService],
})
export class AssignmentsModule {}
