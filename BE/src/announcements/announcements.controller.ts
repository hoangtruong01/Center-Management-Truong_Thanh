import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from '../common/enums/role.enum';
import { RolesGuard } from '../common/guards/roles.guard';
import type { RequestWithUser } from '../common/interfaces/request-with-user';
import { AnnouncementsService } from './announcements.service';
import {
  AnnouncementAudienceDto,
  CreateAnnouncementDto,
  ListAnnouncementsDto,
} from './dto/announcement.dto';

@ApiTags('Admin')
@ApiBearerAuth()
@Controller('admin/announcements')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.Admin)
export class AnnouncementsController {
  constructor(private readonly announcements: AnnouncementsService) {}

  /** Số người sẽ nhận nếu gửi với lựa chọn này. */
  @Get('audience')
  audience(@Query() query: AnnouncementAudienceDto) {
    return this.announcements.audience(query);
  }

  @Get()
  list(@Query() query: ListAnnouncementsDto) {
    return this.announcements.list(query);
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.announcements.get(id);
  }

  @Post()
  send(
    @Request() { user }: RequestWithUser,
    @Body() dto: CreateAnnouncementDto,
  ) {
    return this.announcements.send(dto, {
      id: String(user._id),
      name: user.name,
    });
  }

  /** Gỡ khỏi danh sách của mọi người nhận. Thông báo đẩy đã gửi thì không lấy lại được. */
  @Post(':id/recall')
  @HttpCode(200)
  recall(@Param('id') id: string) {
    return this.announcements.recall(id);
  }
}
