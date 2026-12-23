import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { ChatService } from './chat.service';
import { MarkAsReadDto, SendMessageDto } from './dto/send-message.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from '../common/enums/role.enum';
import { CurrentActor, type Actor } from '../common/authz';

const ALL_ROLES = [
  UserRole.Admin,
  UserRole.Teacher,
  UserRole.Student,
  UserRole.Parent,
];

@Controller('chat')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...ALL_ROLES)
export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  /** Người nhận phải thuộc danh bạ (G5a-4). Không thì 404. */
  @Post('messages')
  send(@CurrentActor() actor: Actor, @Body() dto: SendMessageDto) {
    return this.chatService.send(actor, dto);
  }

  @Get('messages')
  list(@CurrentActor() actor: Actor, @Query('with') withUserId?: string) {
    return this.chatService.list(actor, withUserId);
  }

  @Get('conversations')
  getConversations(@CurrentActor() actor: Actor) {
    return this.chatService.getConversations(actor);
  }

  @Get('available-users')
  getAvailableUsers(@CurrentActor() actor: Actor) {
    return this.chatService.getAvailableUsers(actor);
  }

  @Post('mark-as-read')
  markAsRead(@CurrentActor() actor: Actor, @Body() dto: MarkAsReadDto) {
    return this.chatService.markAsRead(actor, dto.otherUserId);
  }
}
