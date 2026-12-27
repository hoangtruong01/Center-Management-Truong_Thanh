import {
  Controller,
  Get,
  Header,
  OnApplicationBootstrap,
  UseGuards,
} from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Connection } from 'mongoose';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { UserRole } from '../common/enums/role.enum';
import { JobRun, listJobRuns, watchJobs } from './job-runs';

@ApiTags('Admin')
@ApiBearerAuth()
@Controller('admin/job-runs')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.Admin)
export class JobRunsController implements OnApplicationBootstrap {
  constructor(@InjectConnection() private readonly connection: Connection) {}

  async onApplicationBootstrap(): Promise<void> {
    // Script boot AppModule không được ghi gì lúc khởi động.
    if (process.env.DISABLE_CRON === 'true') return;
    await watchJobs(this.connection);
  }

  /** Lần chạy gần nhất của các cron. Client chỉ cảnh báo khi `isLate` là true. */
  @Get()
  @Header('Cache-Control', 'no-store')
  async list(): Promise<{ checkedAt: Date; items: JobRun[] }> {
    const checkedAt = new Date();
    return { checkedAt, items: await listJobRuns(this.connection, checkedAt) };
  }
}
