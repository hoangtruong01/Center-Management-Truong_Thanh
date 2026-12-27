import {
  Body,
  Controller,
  Post,
  UseGuards,
  Request,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import { TooManyLoginAttemptsException } from './login-attempts/login-attempts.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { RefreshDto } from './dto/refresh.dto';
import { LogoutDto } from './dto/logout.dto';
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

/**
 * SEC-03 (3.3): /auth/login tối đa 30 lần/phút mỗi IP. Khi chạy test (NODE_ENV=test) nới
 * như cấu hình ThrottlerModule, vì decorator ghi đè giới hạn chung của module.
 */
export const LOGIN_IP_LIMIT = 30;
const loginIpLimit = () =>
  process.env.NODE_ENV === 'test' ? 10_000 : LOGIN_IP_LIMIT;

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
  // SEC-03 (3.3): theo IP 30/phút; theo email 5 lần sai / 15 phút (LoginAttemptsService).
  @Throttle({ default: { limit: loginIpLimit, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Đăng nhập, trả về accessToken + refreshToken. Sai 5 lần trong 15 phút → 429 AUTH_TOO_MANY_ATTEMPTS (retryAfter, Retry-After) trong 15 phút',
  })
  @ApiBody({ type: LoginDto })
  async login(
    @Body() dto: LoginDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    try {
      return await this.authService.login(dto);
    } catch (error) {
      if (error instanceof TooManyLoginAttemptsException) {
        res.setHeader('Retry-After', String(error.retryAfter));
      }
      throw error;
    }
  }

  @Post('refresh')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Lấy accessToken và refreshToken mới. Refresh token cũ hết dùng; dùng lại token đã qua hai lần đổi thì cả phiên bị thu hồi (401 AUTH_SESSION_REVOKED)',
  })
  @ApiBearerAuth()
  @ApiBody({ type: RefreshDto })
  refresh(@Body() dto: RefreshDto) {
    return this.authService.refresh(dto);
  }

  @Post('logout')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Đăng xuất máy này: thu hồi refresh token, gỡ push token nếu gửi kèm. Không cần accessToken, gọi lại nhiều lần vẫn thành công',
  })
  @ApiBody({ type: LogoutDto })
  logout(@Body() dto: LogoutDto) {
    return this.authService.logout(dto);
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
