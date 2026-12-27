import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { UsersModule } from '../users/users.module';
import { ChildLinksController } from './child-links.controller';
import { ChildLinksService } from './child-links.service';

/** Tách khỏi UsersModule vì cần NotificationsModule (module này đã import UsersModule). */
@Module({
  imports: [UsersModule, NotificationsModule],
  controllers: [ChildLinksController],
  providers: [ChildLinksService],
})
export class ChildLinksModule {}
