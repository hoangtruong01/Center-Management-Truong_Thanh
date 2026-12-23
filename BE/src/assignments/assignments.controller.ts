import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AssignmentsService } from './assignments.service';
import { StudentAssignmentsService } from './student-assignments.service';
import { MyAssignmentsQueryDto } from './dto/my-assignments-query.dto';
import { CreateAssignmentDto } from './dto/create-assignment.dto';
import { UpdateAssignmentDto } from './dto/update-assignment.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from '../common/enums/role.enum';
import { CurrentActor, type Actor } from '../common/authz';

// Kiểm theo bản ghi nằm trong AssignmentsService (SEC-04): xem chỉ người thuộc lớp,
// tạo/sửa/xoá chỉ admin hoặc giáo viên đang dạy lớp. Mã lỗi: assignment-errors.ts.
@ApiTags('Assignments')
@ApiBearerAuth()
@Controller('assignments')
@UseGuards(JwtAuthGuard, RolesGuard)
export class AssignmentsController {
  constructor(
    private readonly assignmentsService: AssignmentsService,
    private readonly studentAssignments: StudentAssignmentsService,
  ) {}

  @Get()
  @Roles(UserRole.Admin, UserRole.Teacher)
  @ApiOperation({
    summary:
      'Danh sách bài tập để quản lý (giáo viên: bài của mọi lớp đang dạy; admin: bài admin tạo)',
  })
  findMyAssignments(@CurrentActor() actor: Actor) {
    return this.assignmentsService.findForManager(actor);
  }

  @Post()
  @Roles(UserRole.Admin, UserRole.Teacher)
  @ApiOperation({ summary: 'Giao bài tập/bài kiểm tra cho lớp (giáo viên của lớp)' })
  create(@CurrentActor() actor: Actor, @Body() dto: CreateAssignmentDto) {
    return this.assignmentsService.create(actor, dto);
  }

  @Get('class/:classId')
  @Roles(UserRole.Admin, UserRole.Teacher, UserRole.Student, UserRole.Parent)
  @ApiOperation({ summary: 'Lấy danh sách bài tập theo lớp (chỉ người thuộc lớp)' })
  findByClass(@CurrentActor() actor: Actor, @Param('classId') classId: string) {
    return this.assignmentsService.findByClass(actor, classId);
  }

  @Get('my')
  @Roles(UserRole.Student, UserRole.Parent, UserRole.Admin)
  @ApiOperation({
    summary:
      'Bài tập của học sinh kèm trạng thái nộp, điểm, nhận xét (HS của mình, PH của con, admin)',
  })
  findMine(@CurrentActor() actor: Actor, @Query() query: MyAssignmentsQueryDto) {
    return this.studentAssignments.listForStudent(actor, query.studentId);
  }

  @Get(':id')
  @Roles(UserRole.Admin, UserRole.Teacher, UserRole.Student, UserRole.Parent)
  @ApiOperation({ summary: 'Lấy chi tiết bài tập (chỉ người thuộc lớp)' })
  findOne(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.assignmentsService.findOne(actor, id);
  }

  @Patch(':id')
  @Roles(UserRole.Admin, UserRole.Teacher)
  @ApiOperation({ summary: 'Cập nhật bài tập (giáo viên của lớp)' })
  update(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() dto: UpdateAssignmentDto,
  ) {
    return this.assignmentsService.update(actor, id, dto);
  }

  @Delete(':id')
  @Roles(UserRole.Admin, UserRole.Teacher)
  @ApiOperation({ summary: 'Xóa bài tập (giáo viên của lớp)' })
  remove(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.assignmentsService.remove(actor, id);
  }
}
