import {
  Controller,
  Post,
  Patch,
  Get,
  Body,
  Param,
  ParseIntPipe,
  Request,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { CashRegisterService } from './cash-register.service';
import { OpenCashRegisterDto } from './dto/open-cash-register.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { Role } from '@prisma/client';

@ApiTags('Cash Register')
@ApiBearerAuth()
@Controller('cash-register')
@UseGuards(JwtAuthGuard, RolesGuard)
export class CashRegisterController {
  constructor(
    private readonly cashRegisterService: CashRegisterService,
  ) {}

  // Abrir caja (GERENTE en su sucursal; ADMIN_GENERAL puede elegir cualquier sucursal)
  @Post('open')
  @ApiOperation({ summary: 'Abrir caja registradora' })
  @Roles(Role.GERENTE, Role.ADMIN_GENERAL)
  open(
    @Body() openDto: OpenCashRegisterDto,
    @Request() req: any,
  ) {
    return this.cashRegisterService.open(openDto, req.user);
  }

  // Cerrar caja y calcular dinero generado por órdenes ENTREGADAS
  // (GERENTE en su sucursal; ADMIN_GENERAL en cualquier sucursal)
  @Patch(':id/close')
  @ApiOperation({ summary: 'Cerrar caja registradora' })
  @Roles(Role.GERENTE, Role.ADMIN_GENERAL)
  close(
    @Param('id', ParseIntPipe) id: number,
    @Request() req: any,
  ) {
    return this.cashRegisterService.close(id, req.user);
  }

  // Consultar caja abierta de una sucursal
  @Get('active/:branchId')
  @ApiOperation({
    summary: 'Obtener caja activa de una sucursal',
  })
  @Roles(Role.GERENTE, Role.CAJERO, Role.ADMIN_GENERAL)
  getActiveRegister(
    @Param('branchId', ParseIntPipe) branchId: number,
  ) {
    return this.cashRegisterService.getActiveRegister(branchId);
  }

  // Consultar todas las cajas (historial) de una sucursal
  @Get('branch/:branchId')
  @ApiOperation({
    summary: 'Obtener historial de cajas de una sucursal',
  })
  @Roles(Role.GERENTE, Role.CAJERO, Role.ADMIN_GENERAL)
  findAllByBranch(
    @Param('branchId', ParseIntPipe) branchId: number,
  ) {
    return this.cashRegisterService.findAllByBranch(branchId);
  }
}