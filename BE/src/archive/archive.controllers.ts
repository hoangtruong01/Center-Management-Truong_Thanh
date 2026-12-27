import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from '../common/enums/role.enum';
import { RolesGuard } from '../common/guards/roles.guard';
import type { UserDocument } from '../users/schemas/user.schema';
import { ArchiveDto } from './archive.dto';
import { ArchiveService } from './archive.service';

@ApiTags('Users')
@ApiBearerAuth()
@Controller('users')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.Admin)
export class UserArchiveController {
  constructor(private readonly archive: ArchiveService) {}

  @Get(':id/delete-check')
  check(@Param('id') id: string) {
    return this.archive.check('user', id);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @CurrentUser() admin: UserDocument) {
    return this.archive.remove('user', id, String(admin._id));
  }

  @Post(':id/archive')
  @HttpCode(200)
  archiveOne(
    @Param('id') id: string,
    @Body() dto: ArchiveDto,
    @CurrentUser() admin: UserDocument,
  ) {
    return this.archive.archive('user', id, String(admin._id), dto.reason);
  }

  @Post(':id/restore')
  @HttpCode(200)
  restore(@Param('id') id: string) {
    return this.archive.restore('user', id);
  }
}

@ApiTags('Classes')
@ApiBearerAuth()
@Controller('classes')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.Admin)
export class ClassArchiveController {
  constructor(private readonly archive: ArchiveService) {}

  @Get(':id/delete-check')
  check(@Param('id') id: string) {
    return this.archive.check('class', id);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @CurrentUser() admin: UserDocument) {
    return this.archive.remove('class', id, String(admin._id));
  }

  @Post(':id/archive')
  @HttpCode(200)
  archiveOne(
    @Param('id') id: string,
    @Body() dto: ArchiveDto,
    @CurrentUser() admin: UserDocument,
  ) {
    return this.archive.archive('class', id, String(admin._id), dto.reason);
  }

  @Post(':id/restore')
  @HttpCode(200)
  restore(@Param('id') id: string) {
    return this.archive.restore('class', id);
  }
}

@ApiTags('Sessions')
@ApiBearerAuth()
@Controller('sessions')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.Admin)
export class SessionArchiveController {
  constructor(private readonly archive: ArchiveService) {}

  @Get(':id/delete-check')
  check(@Param('id') id: string) {
    return this.archive.check('session', id);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @CurrentUser() admin: UserDocument) {
    return this.archive.remove('session', id, String(admin._id));
  }

  @Post(':id/archive')
  @HttpCode(200)
  archiveOne(
    @Param('id') id: string,
    @Body() dto: ArchiveDto,
    @CurrentUser() admin: UserDocument,
  ) {
    return this.archive.archive('session', id, String(admin._id), dto.reason);
  }

  @Post(':id/restore')
  @HttpCode(200)
  restore(@Param('id') id: string) {
    return this.archive.restore('session', id);
  }
}
