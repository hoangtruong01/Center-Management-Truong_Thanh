import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  Post,
  UploadedFile,
  UseFilters,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { SubmissionsService } from './submissions.service';
import { SubmissionFilesService } from './submission-files.service';
import { CreateSubmissionDto } from './dto/create-submission.dto';
import { UploadSubmissionFileDto } from './dto/upload-submission-file.dto';
import {
  SUBMISSION_FILE_EXTENSIONS,
  SUBMISSION_FILE_MAX_BYTES,
  SUBMISSION_FILE_MAX_MB,
} from './submission-file-types';
import { SubmissionUploadErrorsFilter } from './upload-errors.filter';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from '../common/enums/role.enum';
import { CurrentActor, type Actor } from '../common/authz';

// Kiểm theo bản ghi nằm trong SubmissionsService (SEC-04):
// HS chỉ bài của mình, PH chỉ bài của con, GV chỉ bài của lớp mình dạy, admin tất cả.
@ApiTags('Submissions')
@ApiBearerAuth()
@Controller('submissions')
@UseGuards(JwtAuthGuard, RolesGuard)
export class SubmissionsController {
  constructor(
    private readonly submissionsService: SubmissionsService,
    private readonly filesService: SubmissionFilesService,
  ) {}

  @Post()
  @Roles(UserRole.Student)
  @ApiOperation({ summary: 'Học sinh nộp bài (chỉ bài tập của lớp mình học)' })
  create(@CurrentActor() actor: Actor, @Body() dto: CreateSubmissionDto) {
    return this.submissionsService.create(actor, dto);
  }

  @Post('upload')
  @Roles(UserRole.Student)
  @UseFilters(SubmissionUploadErrorsFilter)
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: SUBMISSION_FILE_MAX_BYTES, files: 1, fields: 5 },
    }),
  )
  @ApiOperation({
    summary: `Học sinh tải 1 file bài làm (tối đa ${SUBMISSION_FILE_MAX_MB} MB; ${SUBMISSION_FILE_EXTENSIONS.join(', ')}). Trả fileUrl để gửi kèm POST /submissions`,
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        file: { type: 'string', format: 'binary' },
        assignmentId: { type: 'string' },
      },
      required: ['file', 'assignmentId'],
    },
  })
  upload(
    @CurrentActor() actor: Actor,
    @Body() dto: UploadSubmissionFileDto,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    return this.filesService.upload(actor, dto.assignmentId, file);
  }

  @Get('files/:fileId')
  @Roles(UserRole.Admin, UserRole.Teacher, UserRole.Student, UserRole.Parent)
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({
    summary: 'Tải file bài nộp (HS của mình, PH của con, GV của lớp, admin)',
  })
  downloadFile(@CurrentActor() actor: Actor, @Param('fileId') fileId: string) {
    return this.filesService.download(actor, fileId);
  }

  @Delete('files/:fileId')
  @Roles(UserRole.Student)
  @ApiOperation({ summary: 'Học sinh xoá file đã tải lên nhưng chưa nộp' })
  removeFile(@CurrentActor() actor: Actor, @Param('fileId') fileId: string) {
    return this.filesService.remove(actor, fileId);
  }

  @Get('assignment/:assignmentId')
  @Roles(UserRole.Admin, UserRole.Teacher)
  @ApiOperation({ summary: 'Danh sách nộp bài theo bài tập (admin, giáo viên của lớp)' })
  findByAssignment(
    @CurrentActor() actor: Actor,
    @Param('assignmentId') assignmentId: string,
  ) {
    return this.submissionsService.findByAssignment(actor, assignmentId);
  }

  @Get('student/:studentId')
  @Roles(UserRole.Admin, UserRole.Teacher, UserRole.Student, UserRole.Parent)
  @ApiOperation({ summary: 'Lịch sử nộp bài của học sinh' })
  findByStudent(
    @CurrentActor() actor: Actor,
    @Param('studentId') studentId: string,
  ) {
    return this.submissionsService.findByStudent(actor, studentId);
  }

  @Get('student/:studentId/stats')
  @Roles(UserRole.Admin, UserRole.Teacher, UserRole.Student, UserRole.Parent)
  @ApiOperation({ summary: 'Thống kê nộp bài của học sinh (cho leaderboard)' })
  getStudentStats(
    @CurrentActor() actor: Actor,
    @Param('studentId') studentId: string,
  ) {
    return this.submissionsService.getStudentStats(actor, studentId);
  }

  @Get(':id')
  @Roles(UserRole.Admin, UserRole.Teacher, UserRole.Student, UserRole.Parent)
  @ApiOperation({ summary: 'Chi tiết submission' })
  findOne(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.submissionsService.findOne(actor, id);
  }
}
