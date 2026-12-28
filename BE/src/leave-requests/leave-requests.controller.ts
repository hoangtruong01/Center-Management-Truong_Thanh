import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Query,
  UploadedFile,
  UseFilters,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { memoryStorage } from 'multer';
import { AttendanceService } from '../attendance/attendance.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentActor, type Actor } from '../common/authz';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from '../common/enums/role.enum';
import { RolesGuard } from '../common/guards/roles.guard';
import {
  CreateLeaveRequestDto,
  LeaveLessonsQueryDto,
  ListLeaveRequestsDto,
  RejectLeaveRequestDto,
} from './dto/leave-request.dto';
import {
  LEAVE_IMAGE_MAX_BYTES,
  LeaveImagesService,
} from './leave-images.service';
import { LeaveRequestsService } from './leave-requests.service';
import { LeaveUploadErrorsFilter } from './leave-upload-errors.filter';

const { Admin, Teacher, Parent, Student } = UserRole;

/** Đơn xin nghỉ học. Quyền theo từng đơn kiểm trong service, ngoài quyền trả 404. */
@ApiTags('Leave requests')
@ApiBearerAuth()
@Controller('leave-requests')
@UseGuards(JwtAuthGuard, RolesGuard)
export class LeaveRequestsController {
  constructor(
    private readonly service: LeaveRequestsService,
    private readonly images: LeaveImagesService,
    private readonly attendance: AttendanceService,
  ) {}

  @Get('lessons')
  @Roles(Parent, Student)
  @ApiOperation({ summary: 'Các buổi của học sinh, buổi nào xin nghỉ được' })
  lessons(@CurrentActor() actor: Actor, @Query() query: LeaveLessonsQueryDto) {
    return this.service.lessons(actor, query);
  }

  @Get('for-attendance')
  @Roles(Admin, Teacher)
  @ApiOperation({ summary: 'Đơn chờ, đã duyệt của một lớp trong ngày' })
  forAttendance(
    @CurrentActor() actor: Actor,
    @Query('classId') classId: string,
    @Query('date') date: string,
  ) {
    return this.attendance.leavesForMarking(actor, classId, date);
  }

  @Get('pending-count')
  @Roles(Admin, Teacher)
  @ApiOperation({ summary: 'Số đơn đang chờ người gọi duyệt' })
  pendingCount(@CurrentActor() actor: Actor) {
    return this.service.pendingCount(actor);
  }

  @Post('images')
  @Roles(Parent)
  @UseFilters(LeaveUploadErrorsFilter)
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: LEAVE_IMAGE_MAX_BYTES, files: 1, fields: 5 },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Tải lên một ảnh trước khi gửi đơn' })
  uploadImage(
    @CurrentActor() actor: Actor,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return this.images.upload(actor, file);
  }

  @Get('images/:id')
  @Roles(Admin, Teacher, Parent, Student)
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'Xem ảnh kèm đơn' })
  image(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.images.download(actor, id);
  }

  @Delete('images/:id')
  @Roles(Parent)
  @ApiOperation({ summary: 'Xoá ảnh chưa gửi kèm đơn' })
  removeImage(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.images.remove(actor, id);
  }

  @Post()
  @Roles(Parent)
  @ApiOperation({ summary: 'Gửi đơn, mỗi lớp thành một đơn' })
  create(@CurrentActor() actor: Actor, @Body() dto: CreateLeaveRequestDto) {
    return this.service.create(actor, dto);
  }

  @Get()
  @Roles(Admin, Teacher, Parent, Student)
  list(@CurrentActor() actor: Actor, @Query() query: ListLeaveRequestsDto) {
    return this.service.list(actor, query);
  }

  @Get(':id')
  @Roles(Admin, Teacher, Parent, Student)
  findOne(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.service.findOne(actor, id);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @Roles(Parent)
  cancel(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.service.cancel(actor, id);
  }

  @Post(':id/approve')
  @HttpCode(200)
  @Roles(Admin, Teacher)
  approve(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.service.approve(actor, id);
  }

  @Post(':id/reject')
  @HttpCode(200)
  @Roles(Admin, Teacher)
  reject(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() dto: RejectLeaveRequestDto,
  ) {
    return this.service.reject(actor, id, dto);
  }
}
