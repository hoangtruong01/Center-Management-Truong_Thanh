import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Param,
  Query,
  UseGuards,
  Request,
  Headers,
  BadRequestException,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { PaymentRequestsService } from './payment-requests.service';
import { EnrollmentChargesService } from './enrollment-charges.service';
import { ClassPaymentRequestStatus } from './schemas/class-payment-request.schema';
import { TuitionNoticesService } from './tuition-notices.service';
import { CreateClassPaymentRequestDto } from './dto/create-class-payment-request.dto';
import { ListClassPaymentRequestsDto } from './dto/list-class-payment-requests.dto';
import { ClassPaymentSummaryDto } from './dto/class-payment-summary.dto';
import { PagedQuery } from '../common/pagination/page-query';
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
  constructor(
    private readonly service: PaymentRequestsService,
    private readonly notices: TuitionNoticesService,
    private readonly enrollmentCharges: EnrollmentChargesService,
  ) {}

  // ==================== ADMIN ENDPOINTS ====================

  /** Gia đình được báo ngay, trừ khoản vượt trần: khoản đó báo khi được duyệt. */
  @Post('class')
  @Roles(UserRole.Admin)
  async createClassPaymentRequest(
    @Request() req,
    @Body() dto: CreateClassPaymentRequestDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    const key = idempotencyKey?.trim();
    if (key !== undefined && (key.length === 0 || key.length > 100)) {
      throw new BadRequestException('Idempotency-Key cần từ 1 đến 100 ký tự');
    }
    const created = await this.service.createClassPaymentRequest(
      dto,
      req.user._id,
      key,
    );
    await this.notices.chargeOpened(created.classRequest);
    return created;
  }

  @Get('class')
  @Roles(UserRole.Admin)
  async getClassPaymentRequests(
    @PagedQuery(ListClassPaymentRequestsDto)
    paged: ListClassPaymentRequestsDto | undefined,
    @Query('classId') classId?: string,
    // FIN-01.WEB: "true" thì trả cả khoản đã huỷ (kèm người huỷ, lý do). Mặc định như cũ.
    @Query('includeCancelled') includeCancelled?: string,
  ) {
    if (paged) return this.service.getClassPaymentRequestPage(paged);
    return this.service.getClassPaymentRequests(
      classId,
      includeCancelled === 'true',
    );
  }

  @Get('class/summary')
  @Roles(UserRole.Admin)
  getClassPaymentSummary(@Query() query: ClassPaymentSummaryDto) {
    return this.service.getClassPaymentSummary(query);
  }

  @Get('class/:classRequestId/students')
  @Roles(UserRole.Admin)
  async getClassRequestStudents(
    @Param('classRequestId') classRequestId: string,
  ) {
    return this.service.getStudentsByClassRequest(classRequestId);
  }

  /** Duyệt xong thì học sinh, phụ huynh mới thấy khoản thu và được báo. */
  @Patch('class/:id/exception/approve')
  @Roles(UserRole.Admin)
  async approveClassRequestException(@Param('id') id: string, @Request() req) {
    await this.enrollmentCharges.addLateJoiners(
      id,
      ClassPaymentRequestStatus.PENDING_EXCEPTION,
    );
    const request = await this.service.approveException(id, req.user._id);
    await this.enrollmentCharges.addLateJoiners(
      id,
      ClassPaymentRequestStatus.ACTIVE,
    );
    await this.notices.chargeOpened(request);
    return request;
  }

  // DELETE class/:id và PATCH class/:id/exception/reject nằm ở
  // payments/class-payment-cancel.controller.ts (phải đóng giao dịch đang mở).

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
