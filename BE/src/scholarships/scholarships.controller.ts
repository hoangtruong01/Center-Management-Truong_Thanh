import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentActor, type Actor } from '../common/authz';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from '../common/enums/role.enum';
import { RolesGuard } from '../common/guards/roles.guard';
import {
  CreateScholarshipTypeDto,
  UpdateScholarshipSettingsDto,
  UpdateScholarshipTypeDto,
} from './dto/scholarship-settings.dto';
import {
  GrantScholarshipDto,
  ListScholarshipsDto,
  StopScholarshipDto,
  UpdateScholarshipDto,
} from './dto/scholarship.dto';
import type { ScholarshipTypeEntry } from './schemas/scholarship-settings.schema';
import { ScholarshipSettingsService } from './scholarship-settings.service';
import { ScholarshipsService } from './scholarships.service';

@ApiTags('Scholarships')
@ApiBearerAuth()
@Controller('scholarships')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.Admin)
export class ScholarshipsController {
  constructor(
    private readonly scholarships: ScholarshipsService,
    private readonly settings: ScholarshipSettingsService,
  ) {}

  @Get('settings')
  async getSettings() {
    const [settings, counts] = await Promise.all([
      this.settings.get(),
      this.scholarships.activeCountByType(),
    ]);
    return {
      scholarshipCapPercent: settings.scholarshipCapPercent,
      capExceedPolicy: settings.capExceedPolicy,
      types: settings.types.map((t) => this.typeView(t, counts)),
    };
  }

  @Patch('settings')
  async updateSettings(@Body() dto: UpdateScholarshipSettingsDto) {
    await this.settings.update(dto);
    return this.getSettings();
  }

  @Post('types')
  async createType(@Body() dto: CreateScholarshipTypeDto) {
    return this.typeView(await this.settings.createType(dto), new Map());
  }

  @Patch('types/:id')
  async updateType(
    @Param('id') id: string,
    @Body() dto: UpdateScholarshipTypeDto,
  ) {
    const type = await this.settings.updateType(id, dto);
    return this.typeView(type, await this.scholarships.activeCountByType());
  }

  @Get()
  list(@Query() query: ListScholarshipsDto) {
    return this.scholarships.list(query);
  }

  @Get('summary')
  summary() {
    return this.scholarships.summary();
  }

  @Get('student/:studentId')
  ofStudent(@Param('studentId') studentId: string) {
    return this.scholarships.ofStudent(studentId);
  }

  @Get(':id')
  detail(@Param('id') id: string) {
    return this.scholarships.detail(id);
  }

  @Post()
  grant(@Body() dto: GrantScholarshipDto, @CurrentActor() admin: Actor) {
    return this.scholarships.grant(dto, admin.id);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() dto: UpdateScholarshipDto,
    @CurrentActor() admin: Actor,
  ) {
    return this.scholarships.update(id, dto, admin.id);
  }

  @Post(':id/stop')
  @HttpCode(200)
  stop(
    @Param('id') id: string,
    @Body() dto: StopScholarshipDto,
    @CurrentActor() admin: Actor,
  ) {
    return this.scholarships.stop(id, dto, admin.id);
  }

  private typeView(type: ScholarshipTypeEntry, counts: Map<string, number>) {
    return {
      _id: String(type._id),
      name: type.name,
      defaultMode: type.defaultMode,
      defaultValue: type.defaultValue,
      active: type.active,
      studentCount: counts.get(String(type._id)) ?? 0,
    };
  }
}
