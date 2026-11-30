
//src\users\users.controller.ts

import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Roles } from '../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import {
  CreateManagedUserDto,
  ToggleUserStatusDto,
  UpdateManagedUserDto,
} from './dto/users.dto';
import { UsersService } from './users.service';

@ApiTags('Users')
@ApiBearerAuth()
@Controller('users')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN_GENERAL, Role.GERENTE)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  findAll(@Req() req: any, @Query('branchId') branchId?: string) {
    const parsed = branchId ? Number(branchId) : undefined;
    return this.usersService.findAll(
      req.user,
      parsed && !Number.isNaN(parsed) ? parsed : undefined,
    );
  }

  @Post()
  create(@Req() req: any, @Body() dto: CreateManagedUserDto) {
    return this.usersService.create(req.user, dto);
  }

  @Patch(':id')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: any,
    @Body() dto: UpdateManagedUserDto,
  ) {
    return this.usersService.update(id, req.user, dto);
  }

  @Patch(':id/status')
  toggleStatus(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: any,
    @Body() dto: ToggleUserStatusDto,
  ) {
    return this.usersService.toggleStatus(id, req.user, dto);
  }

 // Dentro de UsersController (src/users/users.controller.ts)
@Patch('me/push-token')
@Roles(
  Role.ADMIN_GENERAL,
  Role.GERENTE,
  Role.CAJERO,
  Role.COCINA,
  Role.REPARTIDOR,
)
updatePushToken(
  @Req() req: any,
  @Body('expoPushToken') expoPushToken: string | null,
) {
  const userId = req.user?.sub ?? req.user?.userId ?? req.user?.id;
  return this.usersService.updatePushToken(userId, expoPushToken);
}
}