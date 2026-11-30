import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  Req,
  ParseIntPipe,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { ProductsService } from './products.service';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { UpdateProductStatusDto } from './dto/update-product-status.dto';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';

export interface AuthUser {
  id: number;
  role: Role;
  branchId?: number | null;
}

@ApiTags('Products')
@ApiBearerAuth()
@Controller('products')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @ApiOperation({ summary: 'Crear un producto' })
  @Post()
  @Roles(Role.GERENTE, Role.ADMIN_GENERAL)
  create(
    @Body() createProductDto: CreateProductDto,
    @Req() req: { user: AuthUser },
  ) {
    return this.productsService.create(createProductDto, req.user);
  }

  @ApiOperation({ summary: 'Obtener productos del catálogo' })
  @ApiQuery({ name: 'branchId', required: false, type: Number })
  @ApiQuery({ name: 'includeInactive', required: false, type: Boolean })
  @Get()
  findAll(
    @Req() req: { user: AuthUser },
    @Query('branchId') branchId?: string,
    @Query('includeInactive') includeInactive?: string,
  ) {
    const parsedBranchId = branchId ? parseInt(branchId, 10) : undefined;
    const parsedIncludeInactive = includeInactive === 'true';
    return this.productsService.findAll(
      req.user,
      parsedBranchId,
      parsedIncludeInactive,
    );
  }

  @ApiOperation({ summary: 'Obtener un producto por ID' })
  @Get(':id')
  findOne(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: { user: AuthUser },
  ) {
    return this.productsService.findOne(id, req.user);
  }

  @ApiOperation({ summary: 'Actualizar un producto' })
  @Put(':id')
  @Roles(Role.GERENTE, Role.ADMIN_GENERAL)
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() updateProductDto: UpdateProductDto,
    @Req() req: { user: AuthUser },
  ) {
    return this.productsService.update(id, updateProductDto, req.user);
  }

  @ApiOperation({ summary: 'Activar o desactivar un producto' })
  @Patch(':id/status')
  @Roles(Role.GERENTE, Role.ADMIN_GENERAL)
  setActiveStatus(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateProductStatusDto,
    @Req() req: { user: AuthUser },
  ) {
    return this.productsService.setActiveStatus(id, dto.active, req.user);
  }

  @ApiOperation({ summary: 'Desactivar (eliminar lógicamente) un producto' })
  @Delete(':id')
  @Roles(Role.GERENTE, Role.ADMIN_GENERAL)
  remove(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: { user: AuthUser },
  ) {
    return this.productsService.remove(id, req.user);
  }
}