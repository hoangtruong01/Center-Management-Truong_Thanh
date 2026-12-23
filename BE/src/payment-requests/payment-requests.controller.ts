import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  Request,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { PaymentRequestsService } from './payment-requests.service';
import { CreateClassPaymentRequestDto } from './dto/create-class-payment-request.dto';
import { RejectExceptionDto } from './dto/reject-exception.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { UserRole } from '../common/enums/role.enum';
import { CurrentActor, type Actor } from '../common/authz';

@ApiTags('Payment Requests')
@ApiBearerAuth()
@Controller('payment-requests')
@UseGuards(JwtAuthGuard, RolesGuard)
export class PaymentRequestsController {
  constructor(private readonly service: PaymentRequestsService) {}

  // ==================== ADMIN ENDPOINTS ====================

  @Post('class')
  @Roles(UserRole.Admin)
  async createClassPaymentRequest(
    @Request() req,
    @Body() dto: CreateClassPaymentRequestDto,
  ) {
    return this.service.createClassPaymentRequest(dto, req.user._id);
  }

  @Get('class')
  @Roles(UserRole.Admin)
  async getClassPaymentRequests(@Query('classId') classId?: string) {
    return this.service.getClassPaymentRequests(classId);
  }

  @Get('class/:classRequestId/students')
  @Roles(UserRole.Admin)
  async getClassRequestStudents(
    @Param('classRequestId') classRequestId: string,
  ) {
    return this.service.getStudentsByClassRequest(classRequestId);
  }

  @Delete('class/:id')
  @Roles(UserRole.Admin)
  async cancelClassRequest(@Param('id') id: string) {
    return this.service.cancelClassPaymentRequest(id);
  }

  @Patch('class/:id/exception/approve')
  @Roles(UserRole.Admin)
  async approveClassRequestException(@Param('id') id: string, @Request() req) {
    return this.service.approveException(id, req.user._id);
  }

  @Patch('class/:id/exception/reject')
  @Roles(UserRole.Admin)
  async rejectClassRequestException(
    @Param('id') id: string,
    @Request() req,
    @Body() dto: RejectExceptionDto,
  ) {
    return this.service.rejectException(id, req.user._id, dto.reason);
  }

  @Get('my')
  @Roles(UserRole.Student)
  async getMyPaymentRequests(@Request() req) {
    return this.service.getStudentPaymentRequests(req.user._id);
  }

  @Get('my/all')
  @Roles(UserRole.Student)
  async getAllMyPaymentRequests(@Request() req) {
    return this.service.getAllStudentPaymentRequests(req.user._id);
  }

  @Get('my-children')
  @Roles(UserRole.Parent)
  async getChildrenPaymentRequests(@CurrentActor() actor: Actor) {
    return this.service.getChildrenPaymentRequests(actor);
  }

  // ==================== COMMON ====================

  /** Admin, HS chủ yêu cầu, PH của HS đó. Người khác (kể cả GV): 404. */
  @Get(':id')
  async getStudentPaymentRequestById(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
  ) {
    return this.service.getStudentPaymentRequestById(actor, id);
  }
}
