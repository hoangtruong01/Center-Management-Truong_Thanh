import { Body, Controller, Delete, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { AnyRole } from '../common/decorators/any-role.decorator';
import { CurrentActor, type Actor } from '../common/authz';
import { PushService } from './push.service';
import { DeletePushTokenDto, RegisterPushTokenDto } from './dto/push-token.dto';

@ApiTags('Push')
@ApiBearerAuth()
@Controller('push')
@UseGuards(JwtAuthGuard, RolesGuard)
export class PushController {
  constructor(private readonly push: PushService) {}

  /** App gọi sau khi đăng nhập và mỗi lần mở app. */
  @Post('tokens')
  @AnyRole()
  @HttpCode(201)
  register(@CurrentActor() actor: Actor, @Body() dto: RegisterPushTokenDto) {
    return this.push.register(actor.id, dto);
  }

  /** App gọi khi đăng xuất. */
  @Delete('tokens')
  @AnyRole()
  @HttpCode(200)
  remove(@CurrentActor() actor: Actor, @Body() dto: DeletePushTokenDto) {
    return this.push.unregister(actor.id, dto.token);
  }
}
