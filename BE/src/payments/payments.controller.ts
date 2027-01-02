import {
  BadRequestException,
  Controller,
  Get,
  Post,
  Body,
  Param,
  Query,
  UseGuards,
  Request,
  Res,
  StreamableFile,
  Ip,
  Header,
  HttpCode,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { PaymentsService } from './payments.service';
import {
  CreatePaymentDto,
  ConfirmCashPaymentDto,
  FakeCallbackDto,
  ResolveReconciliationDto,
  CancelCashPaymentDto,
  AdminPaymentsQueryDto,
} from './dto/payment.dto';
import { renderReceiptPdf } from './receipts/receipt-pdf';
import { type Receipt, ReceiptsService } from './receipts/receipts.service';
import { ListMyPaymentsDto } from './dto/list-my-payments.dto';
import { ListAllPaymentsDto } from './dto/list-all-payments.dto';
import { PagedQuery, UnpagedQuery } from '../common/pagination/page-query';
import type { PayosWebhook } from './gateways/payos.gateway';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { UserRole } from '../common/enums/role.enum';
import { AnyRole } from '../common/decorators/any-role.decorator';

interface PayosReturnQuery {
  orderCode?: string;
  [key: string]: string | undefined;
}

const DEFAULT_MOBILE_RETURN_URL = 'giaoduc-truongthanh://payment-result';

@ApiTags('Payments')
@ApiBearerAuth()
@Controller('payments')
export class PaymentsController {
  constructor(
    private readonly paymentsService: PaymentsService,
    private readonly receipts: ReceiptsService,
  ) {}

  // ==================== CREATE PAYMENT ====================

  @Post('create')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.Student, UserRole.Parent)
  async createPayment(
    @Request() req,
    @Body() dto: CreatePaymentDto,
    @Ip() ip: string,
  ) {
    const ipAddr = ip || '127.0.0.1';
    return this.paymentsService.createPayment(
      dto,
      req.user._id,
      req.user.role,
      ipAddr,
    );
  }

  // ==================== PAYOS ====================

  @Get('payos/return')
  // Route công khai (trình duyệt quay về từ PayOS): giới hạn chặt để không bị dùng dò trạng thái
  // giao dịch hoặc khuếch đại lời gọi ra PayOS (G4b-V2).
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async payosReturn(
    @Query() queryParams: PayosReturnQuery,
    @Res() res: Response,
  ) {
    const result = await this.paymentsService.handlePayosReturn(queryParams);

    const baseUrl =
      result.platform === 'mobile'
        ? process.env.MOBILE_PAYMENT_RETURN_URL || DEFAULT_MOBILE_RETURN_URL
        : `${process.env.FRONTEND_URL?.split(',')[0] || 'http://localhost:3001'}/payment-result`;
    const params = new URLSearchParams({
      success: String(result.success),
      paymentId: result.paymentId,
      message: result.message,
    });
    const redirectUrl = `${baseUrl}?${params.toString()}`;

    return res.redirect(redirectUrl);
  }

  @Post('payos/webhook')
  @HttpCode(200)
  async payosWebhook(@Body() webhookData: PayosWebhook) {
    // Không cần đăng nhập: PayOS gọi trực tiếp. Bảo vệ bằng chữ ký checksum.
    return this.paymentsService.handlePayosWebhook(webhookData);
  }

  // ==================== FAKE PAYOS ====================

  // Chỉ hoạt động khi ENABLE_FAKE_PAYMENT=true và không phải production
  @Post('fake/callback')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.Student, UserRole.Parent)
  async fakePayosCallback(@Request() req, @Body() body: FakeCallbackDto) {
    return this.paymentsService.handleFakePayosCallback(
      body.paymentId,
      body.status,
      req.user,
    );
  }

  // ==================== CASH ====================

  @Post('cash/confirm')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.Admin)
  async confirmCashPayment(@Request() req, @Body() dto: ConfirmCashPaymentDto) {
    return this.paymentsService.confirmCashPayment(dto, req.user._id);
  }

  /** Admin huỷ yêu cầu nộp tiền mặt đang chờ (học sinh/phụ huynh không tự huỷ được). */
  @Post('cash/:id/cancel')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.Admin)
  async cancelCashPayment(
    @Request() req,
    @Param('id') id: string,
    @Body() dto: CancelCashPaymentDto,
  ) {
    return this.paymentsService.cancelCashPayment(
      id,
      req.user._id.toString(),
      dto.reason,
    );
  }

  @Get('cash/pending')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.Admin)
  async getPendingCashPayments() {
    return this.paymentsService.findPendingCashPayments();
  }

  @Get('admin/all')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.Admin)
  async getAllPayments(
    @PagedQuery(ListAllPaymentsDto) paged: ListAllPaymentsDto | undefined,
    @UnpagedQuery(AdminPaymentsQueryDto) query: AdminPaymentsQueryDto,
  ) {
    if (paged) return this.paymentsService.getAllPaymentsPage(paged);
    return this.paymentsService.getAllPayments(query);
  }

  @Get('admin/finance-overview')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.Admin)
  async getFinanceOverview(
    @Query('from') fromDate?: string,
    @Query('to') toDate?: string,
  ) {
    const from = fromDate ? new Date(fromDate) : undefined;
    const to = toDate ? new Date(toDate) : undefined;
    if (
      (from && Number.isNaN(from.getTime())) ||
      (to && Number.isNaN(to.getTime())) ||
      (from && to && from > to)
    ) {
      throw new BadRequestException('Khoảng ngày không hợp lệ');
    }
    return this.paymentsService.getFinanceOverview(from, to);
  }

  // ==================== RECONCILIATION ====================

  /** Giao dịch cần đối soát: trả trùng, hoặc nhận tiền cho giao dịch đã huỷ. */
  @Get('admin/reconciliation')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.Admin)
  async getReconciliation() {
    return this.paymentsService.findPaymentsNeedingReconciliation();
  }

  @Post('admin/:id/reconciliation/resolve')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.Admin)
  async resolveReconciliation(
    @Request() req,
    @Param('id') id: string,
    @Body() dto: ResolveReconciliationDto,
  ) {
    return this.paymentsService.resolveReconciliation(
      id,
      req.user._id.toString(),
      dto,
    );
  }

  // ==================== COMMON ====================

  @Get('my')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.Student, UserRole.Parent)
  async getMyPayments(
    @Request() req,
    @PagedQuery(ListMyPaymentsDto) paged: ListMyPaymentsDto | undefined,
  ) {
    if (paged) {
      return this.paymentsService.findPageByUser(
        req.user._id,
        req.user.role,
        paged,
      );
    }
    return this.paymentsService.findByUser(req.user._id, req.user.role);
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard)
  @AnyRole() // quyền xem từng giao dịch kiểm trong service (trả 404 nếu không phải của mình)
  async findById(@Request() req, @Param('id') id: string) {
    return this.paymentsService.findById(id, req.user);
  }

  // ==================== BIÊN LAI (FIN-07) ====================

  @Get(':id/receipt')
  @UseGuards(JwtAuthGuard)
  @AnyRole() // quyền xem như GET /payments/:id
  async getReceipt(
    @Request() req,
    @Param('id') id: string,
  ): Promise<Receipt> {
    const payment = await this.paymentsService.findById(id, req.user);
    return this.receipts.get(payment._id);
  }

  @Get(':id/receipt.pdf')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(JwtAuthGuard)
  @AnyRole() // quyền xem như GET /payments/:id
  async getReceiptPdf(
    @Request() req,
    @Param('id') id: string,
  ): Promise<StreamableFile> {
    const receipt = await this.getReceipt(req, id);
    return new StreamableFile(await renderReceiptPdf(receipt), {
      type: 'application/pdf',
      disposition: `attachment; filename="${receipt.receiptNo}.pdf"`,
    });
  }
}
