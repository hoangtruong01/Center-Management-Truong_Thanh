import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { SubmissionsController } from './submissions.controller';
import { SubmissionsService } from './submissions.service';
import { SubmissionFilesService } from './submission-files.service';
import { Submission, SubmissionSchema } from './schemas/submission.schema';
import {
  SubmissionFile,
  SubmissionFileSchema,
} from './schemas/submission-file.schema';
import { Assignment, AssignmentSchema } from '../assignments/schemas/assignment.schema';
import { Grade, GradeSchema } from '../grades/schemas/grade.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Submission.name, schema: SubmissionSchema },
      { name: SubmissionFile.name, schema: SubmissionFileSchema },
      { name: Assignment.name, schema: AssignmentSchema }, // Cần để check deadline
      { name: Grade.name, schema: GradeSchema }, // Điểm + nhận xét trả kèm bài nộp
    ]),
  ],
  controllers: [SubmissionsController],
  providers: [SubmissionsService, SubmissionFilesService],
  exports: [SubmissionsService], // Export để dùng ở leaderboard
})
export class SubmissionsModule {}
