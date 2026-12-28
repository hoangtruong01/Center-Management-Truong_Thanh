import {
  Body,
  Controller,
  Delete,
  Param,
  Patch,
  Request,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { UserRole } from '../common/enums/role.enum';
import { PaymentsService } from './payments.service';
import {
  CancelClassPaymentRequestDto,
  DEFAULT_CANCEL_REASON,
} from '../payment-requests/dto/cancel-class-payment-request.dto';
import { RejectExceptionDto } from '../payment-requests/dto/reject-exception.dto';

/**
 * FIN-01: huỷ khoản thu của lớp, hoặc từ chối ngoại lệ học bổng (cũng là huỷ), phải đóng cả
 * giao dịch/link PayOS đang mở, nên route nằm trong PaymentsModule (PaymentsModule đã import
 * PaymentRequestsModule; đặt ngược lại sẽ tạo vòng phụ thuộc). Đường dẫn giữ nguyên để client
 * không đổi.
 */
@ApiTags('Payment Requests')
@ApiBearerAuth()
@Controller('payment-requests')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ClassPaymentCancelController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Delete('class/:id')
  @Roles(UserRole.Admin)
  async cancelClassRequest(
    @Request() req,
    @Param('id') id: string,
    @Body() dto: CancelClassPaymentRequestDto = {},
  ) {
    return this.paymentsService.cancelClassPaymentRequest(
      id,
      req.user._id,
      dto?.reason || DEFAULT_CANCEL_REASON,
    );
  }

  /** Duyệt xong thì học sinh, phụ huynh mới thấy khoản thu và được báo. */
  @Patch('class/:id/exception/approve')
  @Roles(UserRole.Admin)
  async approveClassRequestException(@Param('id') id: string, @Request() req) {
    return this.paymentsService.approveException(id, req.user._id);
  }

  @Patch('class/:id/exception/reject')
  @Roles(UserRole.Admin)
  async rejectClassRequestException(
    @Param('id') id: string,
    @Request() req,
    @Body() dto: RejectExceptionDto,
  ) {
    return this.paymentsService.rejectException(id, req.user._id, dto.reason);
  }
}
