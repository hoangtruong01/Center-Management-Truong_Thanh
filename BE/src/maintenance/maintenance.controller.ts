import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Post,
  Put,
  Request,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from '../common/enums/role.enum';
import { RolesGuard } from '../common/guards/roles.guard';
import type { RequestWithUser } from '../common/interfaces/request-with-user';
import { MaintenanceContentDto } from './dto/maintenance.dto';
import { MaintenanceService, MaintenanceView } from './maintenance.service';

const personOf = ({ user }: RequestWithUser) => ({
  id: String(user._id),
  name: user.name,
});

@ApiTags('Admin')
@ApiBearerAuth()
@Controller('admin/maintenance')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.Admin)
export class MaintenanceController {
  constructor(private readonly maintenance: MaintenanceService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  get(): Promise<MaintenanceView> {
    return this.maintenance.view();
  }

  /** Lưu lời nhắn và giờ dự kiến, không bật tắt. */
  @Put()
  save(@Body() dto: MaintenanceContentDto): Promise<MaintenanceView> {
    return this.maintenance.save(dto);
  }

  @Post('start')
  @HttpCode(200)
  start(
    @Request() req: RequestWithUser,
    @Body() dto: MaintenanceContentDto,
  ): Promise<MaintenanceView> {
    return this.maintenance.start(dto, personOf(req));
  }

  @Post('stop')
  @HttpCode(200)
  stop(@Request() req: RequestWithUser): Promise<MaintenanceView> {
    return this.maintenance.stop(personOf(req));
  }
}
