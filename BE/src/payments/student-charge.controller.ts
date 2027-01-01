import { Body, Controller, Param, Patch, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentActor, type Actor } from '../common/authz';
import { UserRole } from '../common/enums/role.enum';
import { ChangeChargeDto } from '../payment-requests/dto/change-charge.dto';
import { PaymentsService } from './payments.service';

/** FIN-04: nằm trong PaymentsModule vì đổi số tiền phải đóng giao dịch đang mở. */
@ApiTags('Payment Requests')
@ApiBearerAuth()
@Controller('payment-requests')
@UseGuards(JwtAuthGuard, RolesGuard)
export class StudentChargeController {
  constructor(private readonly payments: PaymentsService) {}

  /** Điều chỉnh số tiền, miễn, bỏ miễn hoặc gia hạn khoản của một học sinh. */
  @Patch('student/:id')
  @Roles(UserRole.Admin)
  change(
    @Param('id') id: string,
    @Body() dto: ChangeChargeDto,
    @CurrentActor() admin: Actor,
  ) {
    return this.payments.changeCharge(id, dto, admin.id);
  }
}
