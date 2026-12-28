import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  UseGuards,
  Req,
  Param,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApprovalsService } from './approvals.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentActor, type Actor } from '../common/authz';
import { UserRole } from '../common/enums/role.enum';
import { ApproveUserDto } from './dto/approve-user.dto';
import { ListClassTransferRequestsDto } from './dto/list-class-transfer-requests.dto';
import { ListApprovalsDto } from './dto/list-approvals.dto';
import { RejectUserDto } from './dto/reject-user.dto';
import { ResolveApprovalDto } from './dto/resolve-approval.dto';
import type { RequestWithUser } from '../common/interfaces/request-with-user';
import { CreateClassTransferRequestDto } from './dto/create-class-transfer-request.dto';
import { RejectClassTransferRequestDto } from './dto/reject-class-transfer-request.dto';
import { BulkApproveClassTransferRequestsDto } from './dto/bulk-approve-class-transfer-requests.dto';
import { BulkRejectClassTransferRequestsDto } from './dto/bulk-reject-class-transfer-requests.dto';

@ApiTags('admin-approvals')
@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth()
export class ApprovalsController {
  constructor(private readonly approvalsService: ApprovalsService) {}

  @Get('approvals')
  @Roles(UserRole.Admin)
  @ApiOperation({ summary: 'Hàng duyệt: liên hệ, quên mật khẩu, đăng ký, đơn xin nghỉ' })
  list(@CurrentActor() actor: Actor, @Query() query: ListApprovalsDto) {
    return this.approvalsService.listQueue(actor, query);
  }

  @Get('approvals/pending-count')
  @Roles(UserRole.Admin)
  @ApiOperation({ summary: 'Số yêu cầu đang chờ theo loại' })
  pendingCount() {
    return this.approvalsService.pendingCounts();
  }

  @Patch('approvals/:id/resolve')
  @Roles(UserRole.Admin)
  @ApiOperation({ summary: 'Đóng yêu cầu liên hệ hoặc quên mật khẩu' })
  resolve(
    @Param('id') id: string,
    @Body() dto: ResolveApprovalDto,
    @Req() req: RequestWithUser,
  ) {
    return this.approvalsService.resolveRequest(
      id,
      (req.user as any)?._id?.toString(),
      dto.note,
    );
  }

  @Post('approve-user')
  @Roles(UserRole.Admin)
  @ApiOperation({ summary: 'Duyệt user đăng ký -> status ACTIVE' })
  approve(@Body() dto: ApproveUserDto, @Req() req: RequestWithUser) {
    return this.approvalsService.approveRegister(
      dto.userId,
      (req.user as any)?._id?.toString(),
    );
  }

  @Post('reject-user')
  @Roles(UserRole.Admin)
  @ApiOperation({ summary: 'Từ chối user đăng ký -> tài khoản bị khoá' })
  reject(@Body() dto: RejectUserDto, @Req() req: RequestWithUser) {
    return this.approvalsService.rejectRegister(
      dto.userId,
      (req.user as any)?._id?.toString(),
      dto.reason,
    );
  }

  @Get('class-transfer-requests')
  @Roles(UserRole.Admin)
  @ApiOperation({ summary: 'Danh sách yêu cầu chuyển lớp' })
  listClassTransferRequests(
    @Query() query: ListClassTransferRequestsDto,
  ) {
    return this.approvalsService.listClassTransferRequests(
      query.status,
      query.q,
    );
  }

  @Post('class-transfer-requests')
  @Roles(UserRole.Admin)
  @ApiOperation({ summary: 'Tạo yêu cầu chuyển lớp (chờ duyệt)' })
  createClassTransferRequest(
    @Body() dto: CreateClassTransferRequestDto,
    @Req() req: RequestWithUser,
  ) {
    return this.approvalsService.createClassTransferRequest(
      dto,
      (req.user as any)?._id?.toString(),
    );
  }

  @Post('class-transfer-requests/:id/approve')
  @Roles(UserRole.Admin)
  @ApiOperation({ summary: 'Duyệt yêu cầu chuyển lớp' })
  approveClassTransferRequest(
    @Param('id') id: string,
    @Req() req: RequestWithUser,
  ) {
    return this.approvalsService.approveClassTransferRequest(
      id,
      (req.user as any)?._id?.toString(),
    );
  }

  @Post('class-transfer-requests/:id/reject')
  @Roles(UserRole.Admin)
  @ApiOperation({ summary: 'Từ chối yêu cầu chuyển lớp' })
  rejectClassTransferRequest(
    @Param('id') id: string,
    @Body() dto: RejectClassTransferRequestDto,
    @Req() req: RequestWithUser,
  ) {
    return this.approvalsService.rejectClassTransferRequest(
      id,
      (req.user as any)?._id?.toString(),
      dto.reason,
    );
  }

  @Post('class-transfer-requests/bulk-approve')
  @Roles(UserRole.Admin)
  @ApiOperation({ summary: 'Duyệt hàng loạt yêu cầu chuyển lớp' })
  bulkApproveClassTransferRequests(
    @Body() dto: BulkApproveClassTransferRequestsDto,
    @Req() req: RequestWithUser,
  ) {
    return this.approvalsService.bulkApproveClassTransferRequests(
      dto.requestIds,
      (req.user as any)?._id?.toString(),
    );
  }

  @Post('class-transfer-requests/bulk-reject')
  @Roles(UserRole.Admin)
  @ApiOperation({ summary: 'Từ chối hàng loạt yêu cầu chuyển lớp' })
  bulkRejectClassTransferRequests(
    @Body() dto: BulkRejectClassTransferRequestsDto,
    @Req() req: RequestWithUser,
  ) {
    return this.approvalsService.bulkRejectClassTransferRequests(
      dto.requestIds,
      (req.user as any)?._id?.toString(),
      dto.reason,
    );
  }
}
