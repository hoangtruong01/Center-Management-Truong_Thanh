import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { JwtSignOptions } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { createHash, randomUUID } from 'crypto';
import { UsersService } from '../users/users.service';
import { AccountScholarshipService } from '../scholarships/account-scholarship.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { RefreshDto } from './dto/refresh.dto';
import { LogoutDto } from './dto/logout.dto';
import { UserRole } from '../common/enums/role.enum';
import { UserStatus } from '../common/enums/user-status.enum';
import { User } from '../users/schemas/user.schema';
import { CreateUserDto } from '../users/dto/create-user.dto';
import { UpdateUserDto } from '../users/dto/update-user.dto';
import { InvitesService } from '../invites/invites.service';
import { RegisterByInviteDto } from './dto/register-by-invite.dto';
import { ApprovalsService } from '../approvals/approvals.service';
import { ChangePasswordDto } from './dto/change-password.dto';
import {
  isBlockedStatus,
  isTokenRevoked,
  sessionRevokedError,
} from './jwt.strategy';
import { sameId } from '../common/authz';
import { LoginAttemptsService } from './login-attempts/login-attempts.service';
import {
  type IssuedToken,
  RefreshSessionsService,
} from './refresh-sessions/refresh-sessions.service';
import { MaintenanceService } from '../maintenance/maintenance.service';
import { PushService } from '../push/push.service';
import {
  isPersonalPassword,
  MSG_PASSWORD_PERSONAL,
} from '../common/security/password-policy';

/** Câu trả lời duy nhất của POST /auth/forgot-password (email có hay không đều như nhau). */
export const FORGOT_PASSWORD_MESSAGE =
  'Nếu email có trong hệ thống, yêu cầu đặt lại mật khẩu đã được gửi tới admin. Admin sẽ liên hệ với bạn qua email hoặc số điện thoại đăng ký.';

/** Mã lỗi của POST /auth/login. Mọi mã trừ INVALID_CREDENTIALS chỉ trả khi mật khẩu đã đúng. */
export const AUTH_ERROR = {
  INVALID_CREDENTIALS: 'AUTH_INVALID_CREDENTIALS',
  ACCOUNT_LOCKED: 'AUTH_ACCOUNT_LOCKED',
  ACCOUNT_PENDING: 'AUTH_ACCOUNT_PENDING',
  ROLE_MISMATCH: 'AUTH_ROLE_MISMATCH',
  BRANCH_MISMATCH: 'AUTH_BRANCH_MISMATCH',
} as const;

interface JwtPayload {
  sub: string;
  email: string;
  role: UserRole;
  branchId?: string;
  /** SEC-03 (3.2): tokenVersion lúc ký. */
  tv?: number;
}

/** Refresh token cấp trước DAT-08 không có sid, jti; vẫn nhận tới khi hết hạn. */
interface RefreshPayload extends JwtPayload {
  sid?: string;
  jti?: string;
  exp: number;
}

type UserIdentity = Pick<
  User,
  | 'email'
  | 'role'
  | 'branchId'
  | 'status'
  | 'mustChangePassword'
  | 'passwordHash'
> & {
  tokenVersion?: number;
  id?: string;
  _id?: unknown;
  toObject?: () => Record<string, unknown>;
};

/** So với hash này khi email không có tài khoản, để thời gian trả lời không khác email có thật. */
const NO_ACCOUNT_HASH = bcrypt.hashSync(randomUUID(), 10);

/**
 * 401 của màn đăng nhập. Client mới đọc `code`; giữ nguyên câu tiếng Anh vì bản app và web đang
 * dùng còn dò theo chữ ("not active", "invalid credentials").
 */
const loginRefused = (code: string, message: string) =>
  new UnauthorizedException({
    statusCode: 401,
    code,
    message,
    error: 'Unauthorized',
  });

/** Mã thay cho sid của refresh token kiểu cũ, để nhớ token đã đăng xuất mà không lưu token. */
const legacySid = (token: string) =>
  createHash('sha256').update(token).digest('hex');

@Injectable()
export class AuthService {
  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly invitesService: InvitesService,
    private readonly approvalsService: ApprovalsService,
    private readonly loginAttempts: LoginAttemptsService,
    private readonly refreshSessions: RefreshSessionsService,
    private readonly push: PushService,
    private readonly accountScholarships: AccountScholarshipService,
    private readonly maintenance: MaintenanceService,
  ) {}

  private extractUserId(user: UserIdentity): string {
    if (typeof user.id === 'string' && user.id.length > 0) {
      return user.id;
    }

    if (typeof user._id === 'string' && user._id.length > 0) {
      return user._id;
    }

    if (
      user._id &&
      typeof user._id === 'object' &&
      'toString' in user._id &&
      typeof user._id.toString === 'function'
    ) {
      const value = user._id.toString();
      if (value.length > 0) {
        return value;
      }
    }

    throw new UnauthorizedException('Invalid user identifier');
  }

  private tokenPayload(user: UserIdentity): JwtPayload {
    return {
      sub: this.extractUserId(user),
      email: user.email,
      role: user.role,
      branchId: user.branchId,
      tv: typeof user.tokenVersion === 'number' ? user.tokenVersion : 0,
    };
  }

  private signAccessToken(user: UserIdentity): string {
    const { JWT_SECRET, JWT_EXPIRES_IN = '1h' } = process.env;
    if (!JWT_SECRET) throw new Error('Missing required env JWT_SECRET');
    return this.jwtService.sign(this.tokenPayload(user), {
      secret: JWT_SECRET,
      expiresIn: JWT_EXPIRES_IN as JwtSignOptions['expiresIn'],
    });
  }

  /** Cùng sid, jti và issuedAt thì ra cùng một token, nên ký lại được mà không cần lưu token. */
  private signRefreshToken(
    user: UserIdentity,
    sid: string,
    jti: string = randomUUID(),
    issuedAt = new Date(),
  ): IssuedToken & { token: string } {
    const { REFRESH_JWT_SECRET, REFRESH_JWT_EXPIRES_IN = '7d' } = process.env;
    if (!REFRESH_JWT_SECRET) {
      throw new Error('Missing required env REFRESH_JWT_SECRET');
    }
    const iat = Math.floor(issuedAt.getTime() / 1000);
    const token = this.jwtService.sign(
      { ...this.tokenPayload(user), sid, jti, iat },
      {
        secret: REFRESH_JWT_SECRET,
        expiresIn: REFRESH_JWT_EXPIRES_IN as JwtSignOptions['expiresIn'],
      },
    );
    const { exp } = this.jwtService.decode<RefreshPayload>(token);
    return { token, jti, issuedAt, expiresAt: new Date(exp * 1000) };
  }

  /** Mở phiên mới (DAT-08) và cấp cặp token đầu tiên. */
  private async startSession(user: UserIdentity) {
    const accessToken = this.signAccessToken(user);
    const sid = randomUUID();
    const refresh = this.signRefreshToken(user, sid);
    await this.refreshSessions.start(sid, this.extractUserId(user), refresh);
    return { accessToken, refreshToken: refresh.token };
  }

  private async sanitize(user: UserIdentity) {
    const rest: Record<string, unknown> =
      await this.accountScholarships.forSelf(user);
    delete rest.passwordHash;
    return rest;
  }

  /**
   * Đăng ký công khai: tạo học sinh ở trạng thái chờ duyệt, KHÔNG cấp token.
   * Admin duyệt qua luồng approvals (giống đăng ký bằng lời mời).
   * Trùng email/SĐT vẫn trả cùng một câu trả lời để không lộ ai đã có tài khoản.
   */
  async register(dto: RegisterDto) {
    const response = {
      message:
        'Đã gửi đăng ký. Tài khoản sẽ dùng được sau khi trung tâm duyệt.',
      status: UserStatus.Pending,
    };
    let created: User;
    try {
      created = await this.usersService.create({
        name: dto.name,
        email: dto.email.trim().toLowerCase(),
        phone: dto.phone,
        password: dto.password,
        branchId: dto.branchId,
        role: UserRole.Student,
        status: UserStatus.Pending,
      });
    } catch (error) {
      if (error instanceof ConflictException) return response;
      throw error;
    }
    await this.approvalsService.createRegisterRequest(
      this.extractUserId(created as UserIdentity),
    );
    return response;
  }

  async validateUser(
    email: string,
    password: string,
  ): Promise<UserIdentity | null> {
    const user = await this.usersService.findByEmail(email);
    const valid = await bcrypt.compare(
      password,
      user?.passwordHash || NO_ACCOUNT_HASH,
    );
    return valid && user?.passwordHash ? user : null;
  }

  async login(dto: LoginDto) {
    // SEC-03 (3.3): đang khoá thì 429 trước cả bước so mật khẩu (kể cả mật khẩu đúng).
    await this.loginAttempts.assertNotLocked(dto.email);
    const user = await this.validateUser(dto.email, dto.password);
    if (!user) {
      // Email không có cũng đếm như sai mật khẩu. Lần sai thứ 5 ném 429.
      await this.loginAttempts.recordFailure(dto.email);
      throw loginRefused(AUTH_ERROR.INVALID_CREDENTIALS, 'Invalid credentials');
    }
    // PLT-20: đúng mật khẩu nhưng không phải admin thì 503, chưa mở phiên nào.
    await this.maintenance.assertOpenFor(user.role === UserRole.Admin);
    // Chỉ báo bị khoá hay chờ duyệt khi mật khẩu đã đúng.
    if (user.status !== UserStatus.Active) {
      throw loginRefused(
        user.status === UserStatus.Pending
          ? AUTH_ERROR.ACCOUNT_PENDING
          : AUTH_ERROR.ACCOUNT_LOCKED,
        'User is not active',
      );
    }
    // SEC-03 (3.4): chỉ kiểm khi mật khẩu đã đúng => người không biết mật khẩu không dò được
    // vai trò/cơ sở. Câu báo không nêu vai trò hay cơ sở thật. App cũ không gửi 2 trường này.
    if (dto.role && user.role !== dto.role) {
      throw new ForbiddenException({
        statusCode: 403,
        code: AUTH_ERROR.ROLE_MISMATCH,
        message: 'Tài khoản không đăng nhập được ở mục này',
      });
    }
    if (
      dto.branchId &&
      user.role !== UserRole.Admin &&
      user.branchId &&
      !sameId(user.branchId, dto.branchId)
    ) {
      throw new ForbiddenException({
        statusCode: 403,
        code: AUTH_ERROR.BRANCH_MISMATCH,
        message: 'Tài khoản không đăng nhập được ở cơ sở này',
      });
    }
    // Đăng nhập thành công: xoá bộ đếm. Sai vai trò/cơ sở ở trên không đếm, không xoá.
    await this.loginAttempts.clear(dto.email);
    const tokens = await this.startSession(user);
    const sanitizedUser = await this.sanitize(user);
    return {
      user: sanitizedUser,
      ...tokens,
      mustChangePassword: user.mustChangePassword || false,
    };
  }

  /**
   * Đổi mật khẩu của chính người đang đăng nhập.
   * - Bình thường: phải nhập đúng mật khẩu hiện tại (chống chiếm tài khoản khi lộ token).
   * - Lần đổi bắt buộc (mustChangePassword): không cần mật khẩu hiện tại.
   * Lỗi trả 400 (không phải 401) để client không tự đăng xuất.
   */
  async changePassword(
    actor: { _id?: unknown; id?: string; email: string },
    dto: ChangePasswordDto,
  ) {
    const actorId = this.extractUserId(actor as UserIdentity);
    const user = await this.usersService.findByEmail(actor.email);
    if (
      !user ||
      !user.passwordHash ||
      this.extractUserId(user as UserIdentity) !== actorId
    ) {
      throw new UnauthorizedException('User not found');
    }

    if (!user.mustChangePassword) {
      const currentOk =
        typeof dto.currentPassword === 'string' &&
        dto.currentPassword.length > 0 &&
        (await bcrypt.compare(dto.currentPassword, user.passwordHash));
      if (!currentOk) {
        throw new BadRequestException('Mật khẩu hiện tại không đúng');
      }
    }
    // SEC-03 (3.5): không giống / chứa phần trước @ của email, không trùng SĐT.
    if (isPersonalPassword(dto.newPassword, user)) {
      throw new BadRequestException(MSG_PASSWORD_PERSONAL);
    }
    if (await bcrypt.compare(dto.newPassword, user.passwordHash)) {
      throw new BadRequestException('Mật khẩu mới phải khác mật khẩu hiện tại');
    }

    const payload: UpdateUserDto = {
      password: dto.newPassword,
      mustChangePassword: false,
    };
    // SEC-03 (3.2): tự đổi → thu hồi mọi phiên (kể cả phiên này) rồi cấp token mới.
    // Lần đổi bắt buộc không thu hồi (phiên khác đã bị thu hồi lúc admin reset).
    const updated = await this.usersService.update(actorId, payload, {
      keepSessions: user.mustChangePassword === true,
    });
    const tokens = await this.startSession(updated as UserIdentity);
    return { message: 'Đổi mật khẩu thành công', ...tokens };
  }

  /** SEC-03 (3.2): đăng xuất mọi thiết bị: mọi token hiện có hết hiệu lực. */
  async logoutAll(actor: { _id?: unknown; id?: string }) {
    const actorId = this.extractUserId(actor as UserIdentity);
    await this.usersService.bumpTokenVersion(actorId);
    return { message: 'Đã đăng xuất khỏi mọi thiết bị' };
  }

  /**
   * DAT-01: giữ chỗ token trước (nguyên tử) → chỉ một request tạo được tài khoản.
   * Tạo xong thì đánh dấu đã dùng; lỗi thì nhả token. Trùng email/SĐT trả cùng câu
   * với `register` để không lộ ai đã có tài khoản (token được nhả, dùng lại được).
   */
  async registerByInvite(dto: RegisterByInviteDto) {
    const response = {
      message:
        'Đã gửi đăng ký. Tài khoản sẽ dùng được sau khi trung tâm duyệt.',
      status: UserStatus.Pending,
    };
    const invite = await this.invitesService.reserveToken(dto.token);
    const inviteId = invite._id.toString();
    const reservedAt = invite.reservedAt as Date;
    const createPayload: CreateUserDto = {
      name: dto.name,
      email: dto.email.trim().toLowerCase(),
      phone: dto.phone,
      password: dto.password,
      role: invite.role as UserRole,
      status: UserStatus.Pending,
      branchId: invite.branchId,
    };
    let created: User;
    try {
      created = await this.usersService.create(createPayload);
    } catch (error) {
      await this.invitesService.release(inviteId, reservedAt);
      if (error instanceof ConflictException) return response;
      throw error;
    }
    await this.invitesService.markUsed(inviteId, reservedAt);
    await this.approvalsService.createRegisterRequest(
      this.extractUserId(created as UserIdentity),
    );
    return response;
  }

  async refresh(dto: RefreshDto) {
    const jwtSecret = process.env.JWT_SECRET;
    const refreshJwtSecret = process.env.REFRESH_JWT_SECRET;

    if (!jwtSecret || !refreshJwtSecret) {
      throw new UnauthorizedException('Server auth configuration missing');
    }

    let payload: RefreshPayload;
    try {
      payload = this.jwtService.verify<RefreshPayload>(dto.refreshToken, {
        secret: refreshJwtSecret,
      });
    } catch {
      throw new UnauthorizedException('Invalid refresh token');
    }
    // Chỉ báo 401 khi token thật sự không dùng được. Lỗi database để nguyên 500: app giữ phiên
    // khi gặp 5xx, còn 401 thì đăng xuất người dùng.
    const user = (await this.usersService
      .findById(payload.sub)
      .catch((error: unknown) => {
        if (error instanceof NotFoundException) return null;
        throw error;
      })) as UserIdentity | null;
    // Tài khoản đã bị khoá hoặc chưa duyệt không được làm mới token.
    if (!user || isBlockedStatus(user.status)) {
      throw new UnauthorizedException('Invalid refresh token');
    }
    // SEC-03 (3.2): refresh token của phiên đã thu hồi.
    if (isTokenRevoked(payload, user)) throw sessionRevokedError();
    // PLT-20: trước khi đổi token, nên hết bảo trì thì token đang giữ vẫn dùng được.
    await this.maintenance.assertOpenFor(user.role === UserRole.Admin);
    const tokens = await this.rotateRefreshToken(
      user,
      payload,
      dto.refreshToken,
    );
    return { user: await this.sanitize(user), ...tokens };
  }

  /** DAT-08: đổi refresh token; phiên đã thu hồi hoặc token cũ bị dùng lại thì 401. */
  private async rotateRefreshToken(
    user: UserIdentity,
    { sid, jti }: RefreshPayload,
    token: string,
  ) {
    if (!sid) {
      // Token kiểu cũ: mỗi lần làm mới là một phiên mới, để không ai văng khi deploy.
      if (await this.refreshSessions.isRevoked(legacySid(token))) {
        throw sessionRevokedError();
      }
      return this.startSession(user);
    }
    const next = this.signRefreshToken(user, sid);
    const valid = await this.refreshSessions.rotate(sid, jti, next);
    if (!valid) throw sessionRevokedError();
    return {
      accessToken: this.signAccessToken(user),
      refreshToken:
        valid.jti === next.jti
          ? next.token
          : this.signRefreshToken(user, sid, valid.jti, valid.issuedAt).token,
    };
  }

  /**
   * Đăng xuất máy này: thu hồi refresh token của phiên và gỡ push token nếu client gửi kèm.
   * Không cần access token. Token hỏng, hết hạn hay đã đăng xuất rồi vẫn trả thành công.
   * Access token đang có còn dùng được tới khi hết hạn.
   */
  async logout(dto: LogoutDto) {
    const done = { message: 'Đã đăng xuất' };
    let payload: RefreshPayload;
    try {
      payload = this.jwtService.verify<RefreshPayload>(dto.refreshToken, {
        secret: process.env.REFRESH_JWT_SECRET,
        ignoreExpiration: true,
      });
    } catch {
      return done;
    }
    await this.refreshSessions.revoke(
      payload.sid ?? legacySid(dto.refreshToken),
      payload.sub,
      new Date(payload.exp * 1000),
    );
    if (dto.pushToken) {
      await this.push.unregister(payload.sub, dto.pushToken);
    }
    return done;
  }

  /**
   * Quên mật khẩu: tạo yêu cầu chờ admin xử lý (mỗi người tối đa 1 yêu cầu đang chờ).
   * Email có hay không đều trả CÙNG một câu, để không dò được email nào có tài khoản.
   */
  async forgotPassword(email: string) {
    const user = await this.usersService.findByEmail(email);
    if (user && !user.archivedAt) {
      await this.approvalsService.createPasswordResetRequest(
        user._id.toString(),
        email,
      );
    }
    return { success: true, message: FORGOT_PASSWORD_MESSAGE };
  }

  async contactAdmin(dto: {
    name: string;
    email?: string;
    phone?: string;
    message: string;
    type: string;
  }) {
    if (!dto.email && !dto.phone) {
      throw new BadRequestException('Vui lòng nhập số điện thoại hoặc email');
    }
    // Lưu yêu cầu liên hệ vào hệ thống để admin xem
    await this.approvalsService.createContactRequest(dto);

    return {
      success: true,
      message:
        'Yêu cầu của bạn đã được gửi. Admin sẽ liên hệ lại sớm nhất có thể.',
    };
  }

  /**
   * DEPRECATED (SEC-03 3.4): bản cũ trả lời không cần mật khẩu => dò được email có tồn tại
   * và vai trò thật. Giữ route 1 bản phát hành cho app cũ, luôn trả {valid:true}.
   * Kiểm vai trò/cơ sở đã chuyển vào POST /auth/login (sau khi mật khẩu đúng).
   */
  validateLogin(): { valid: true } {
    return { valid: true };
  }
}
