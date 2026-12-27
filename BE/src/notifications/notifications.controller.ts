import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { NotificationsService } from './notifications.service';
import { CreateNotificationDto } from './dto/create-notification.dto';
import {
  ListNotificationsDto,
  NotificationScopeDto,
} from './dto/list-notifications.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { AnyRole } from '../common/decorators/any-role.decorator';
import { UserRole } from '../common/enums/role.enum';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { UserDocument } from '../users/schemas/user.schema';

@ApiTags('Notifications')
@ApiBearerAuth()
@Controller('notifications')
@UseGuards(JwtAuthGuard, RolesGuard)
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) { }

  @Post()
  @Roles(UserRole.Admin, UserRole.Teacher, UserRole.Parent, UserRole.Student)
  create(
    @Body() dto: CreateNotificationDto,
    @CurrentUser() user: UserDocument,
  ) {
    return this.notificationsService.createFromRequest(dto, user);
  }

  @Post('notify-admin')
  @Roles(UserRole.Admin, UserRole.Teacher, UserRole.Parent, UserRole.Student)
  notifyAdmin(
    @Body() dto: CreateNotificationDto,
    @CurrentUser() user: UserDocument,
  ) {
    return this.notificationsService.notifyAdminsFromUser(dto, user);
  }

  @Post('notify-makeup')
  @Roles(UserRole.Admin)
  notifyMakeUpClass(@Body() dto: any) {
    return this.notificationsService.notifyMakeUpClass(dto);
  }

  // Các route dưới đây mở cho mọi vai trò; quyền theo bản ghi (chỉ chủ thông báo,
  // thông báo chung chỉ admin xoá) kiểm trong NotificationsService.
  @Get()
  @AnyRole()
  list(
    @CurrentUser() user: UserDocument,
    @Query() query: ListNotificationsDto,
  ) {
    return this.notificationsService.listForUser(user, query);
  }

  @Get('unread-count')
  @AnyRole()
  unreadCount(@CurrentUser() user: UserDocument) {
    return this.notificationsService.unreadCount(user);
  }

  @Patch(':id/read')
  @AnyRole()
  markRead(@Param('id') id: string, @CurrentUser() user: UserDocument) {
    return this.notificationsService.markRead(id, user);
  }

  @Patch('read-all')
  @AnyRole()
  markAllRead(
    @CurrentUser() user: UserDocument,
    @Query() { studentId }: NotificationScopeDto,
  ) {
    return this.notificationsService.markAllRead(user, studentId);
  }

  @Delete(':id')
  @AnyRole()
  remove(@Param('id') id: string, @CurrentUser() user: UserDocument) {
    return this.notificationsService.remove(id, user);
  }

  @Delete()
  @AnyRole()
  removeAll(
    @CurrentUser() user: UserDocument,
    @Query() { studentId }: NotificationScopeDto,
  ) {
    return this.notificationsService.removeAll(user, studentId);
  }
}
