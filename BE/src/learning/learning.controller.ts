import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { LeavePreviewQueryDto } from '../classes/dto/enroll-students.dto';
import { type Actor, CurrentActor } from '../common/authz';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from '../common/enums/role.enum';
import { RolesGuard } from '../common/guards/roles.guard';
import { ChangeLearningStatusDto } from './dto/learning.dto';
import { LearningHistoryService } from './learning-history.service';
import { LearningStatusService } from './learning-status.service';

/** ACC-06: trạng thái học tập và lịch sử lớp của một học sinh. */
@ApiTags('Users')
@ApiBearerAuth()
@Controller('users/:id')
@UseGuards(JwtAuthGuard, RolesGuard)
export class LearningController {
  constructor(
    private readonly status: LearningStatusService,
    private readonly history: LearningHistoryService,
  ) {}

  @Get('leave-preview')
  @Roles(UserRole.Admin)
  leavePreview(@Param('id') id: string, @Query() query: LeavePreviewQueryDto) {
    return this.status.previewLeave(id, query.leftAt);
  }

  @Patch('learning-status')
  @Roles(UserRole.Admin)
  changeStatus(
    @Param('id') id: string,
    @Body() dto: ChangeLearningStatusDto,
    @CurrentActor() actor: Actor,
  ) {
    return this.status.change(id, dto, actor.id);
  }

  @Get('learning-history')
  @Roles(UserRole.Admin, UserRole.Student, UserRole.Parent)
  learningHistory(@Param('id') id: string, @CurrentActor() actor: Actor) {
    return this.history.learningHistory(actor, id);
  }

  @Get('past-classes')
  @Roles(UserRole.Admin, UserRole.Student, UserRole.Parent)
  pastClasses(@Param('id') id: string, @CurrentActor() actor: Actor) {
    return this.history.pastClasses(actor, id);
  }

  @Get('past-classes/:enrollmentId')
  @Roles(UserRole.Admin, UserRole.Student, UserRole.Parent)
  pastClass(
    @Param('id') id: string,
    @Param('enrollmentId') enrollmentId: string,
    @CurrentActor() actor: Actor,
  ) {
    return this.history.pastClass(actor, id, enrollmentId);
  }
}
