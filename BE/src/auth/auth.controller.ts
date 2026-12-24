import { Body, Controller, Post, UseGuards, Request } from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { RefreshDto } from './dto/refresh.dto';
import { RegisterByInviteDto } from './dto/register-by-invite.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { AllowWhenMustChangePassword } from '../common/decorators/allow-must-change-password.decorator';
import { AnyRole } from '../common/decorators/any-role.decorator';
import {
  ForgotPasswordDto,
  ContactAdminDto,
  ValidateLoginDto,
} from './dto/forgot-password.dto';
import { JwtAuthGuard } from './jwt-auth.guard';
import type { RequestWithUser } from '../common/interfaces/request-with-user';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Gửi đăng ký tài khoản học sinh. Tài khoản ở trạng thái chờ duyệt, không cấp token',
  })
  @ApiBody({ type: RegisterDto })
  register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Post('register/by-invite')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'Đăng ký qua invite token (status=PENDING)' })
  @ApiBody({ type: RegisterByInviteDto })
  registerByInvite(@Body() dto: RegisterByInviteDto) {
    return this.authService.registerByInvite(dto);
  }

  @Post('login')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiOperation({ summary: 'Đăng nhập, trả về accessToken + refreshToken' })
  @ApiBody({ type: LoginDto })
  login(@Body() dto: LoginDto) {
    return this.authService.login(dto);
  }

  @Post('refresh')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @ApiOperation({ summary: 'Lấy accessToken mới từ refreshToken' })
  @ApiBearerAuth()
  @ApiBody({ type: RefreshDto })
  refresh(@Body() dto: RefreshDto) {
    return this.authService.refresh(dto);
  }

  @Post('change-password')
  @UseGuards(JwtAuthGuard)
  @AnyRole()
  @AllowWhenMustChangePassword()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Đổi mật khẩu. Cần currentPassword, trừ lần đổi bắt buộc khi đăng nhập bằng mật khẩu mặc định. Trả accessToken/refreshToken mới (tự đổi thu hồi mọi phiên cũ)',
  })
  @ApiBody({ type: ChangePasswordDto })
  changePassword(
    @Request() req: RequestWithUser,
    @Body() dto: ChangePasswordDto,
  ) {
    return this.authService.changePassword(req.user, dto);
  }

  @Post('logout-all')
  @UseGuards(JwtAuthGuard)
  @AnyRole()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Đăng xuất mọi thiết bị: mọi accessToken/refreshToken hiện có hết hiệu lực (401 AUTH_SESSION_REVOKED)',
  })
  logoutAll(@Request() req: RequestWithUser) {
    return this.authService.logoutAll(req.user);
  }

  @Post('forgot-password')
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @ApiOperation({ summary: 'Yêu cầu đặt lại mật khẩu' })
  @ApiBody({ type: ForgotPasswordDto })
  forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.authService.forgotPassword(dto.email);
  }

  @Post('contact-admin')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'Gửi yêu cầu liên hệ admin' })
  @ApiBody({ type: ContactAdminDto })
  contactAdmin(@Body() dto: ContactAdminDto) {
    return this.authService.contactAdmin(dto);
  }

  @Post('validate-login')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'DEPRECATED: luôn trả {valid:true}. Vai trò/cơ sở kiểm trong POST /auth/login (role, branchId)',
    deprecated: true,
  })
  @ApiBody({ type: ValidateLoginDto })
  // Giữ DTO để body của app cũ vẫn hợp lệ (forbidNonWhitelisted); không dùng giá trị.
  validateLogin(@Body() _dto: ValidateLoginDto) {
    return this.authService.validateLogin();
  }
}
