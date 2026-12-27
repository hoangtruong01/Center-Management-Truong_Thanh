import {
  Body,
  Controller,
  Delete,
  HttpCode,
  Param,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from '../common/enums/role.enum';
import { RolesGuard } from '../common/guards/roles.guard';
import { SetChildrenDto } from './child-links.dto';
import { ChildLinksService } from './child-links.service';

/** Admin gán con cho phụ huynh. Xem danh sách con: GET /users/parent/:parentId/children. */
@ApiTags('Users')
@ApiBearerAuth()
@Controller('users/:parentId/children')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.Admin)
export class ChildLinksController {
  constructor(private readonly links: ChildLinksService) {}

  @Put()
  replace(@Param('parentId') parentId: string, @Body() dto: SetChildrenDto) {
    return this.links.replace(parentId, dto.childIds);
  }

  @Post(':childId')
  @HttpCode(200)
  add(@Param('parentId') parentId: string, @Param('childId') childId: string) {
    return this.links.add(parentId, childId);
  }

  @Delete(':childId')
  remove(
    @Param('parentId') parentId: string,
    @Param('childId') childId: string,
  ) {
    return this.links.remove(parentId, childId);
  }
}
