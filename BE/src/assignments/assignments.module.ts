import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AssignmentsController } from './assignments.controller';
import { AssignmentsService } from './assignments.service';
import { StudentAssignmentsService } from './student-assignments.service';
import { Assignment, AssignmentSchema } from './schemas/assignment.schema';
import { ClassEntity, ClassSchema } from '../classes/schemas/class.schema';
import { Submission, SubmissionSchema } from '../submissions/schemas/submission.schema';
import { Grade, GradeSchema } from '../grades/schemas/grade.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Assignment.name, schema: AssignmentSchema },
      { name: ClassEntity.name, schema: ClassSchema },
      { name: Submission.name, schema: SubmissionSchema },
      { name: Grade.name, schema: GradeSchema },
    ]),
  ],
  controllers: [AssignmentsController],
  providers: [AssignmentsService, StudentAssignmentsService],
  exports: [AssignmentsService],
})
export class AssignmentsModule {}
