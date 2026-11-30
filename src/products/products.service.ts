import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { AuthUser } from './products.controller';

@Injectable()
export class ProductsService {
  constructor(private readonly prisma: PrismaService) {}

  private assertBranchAccess(productBranchId: number, user: AuthUser) {
    if (user.role === Role.ADMIN_GENERAL) {
      return;
    }

    if (!user.branchId || productBranchId !== user.branchId) {
      throw new ForbiddenException(
        'No tienes permiso para gestionar productos de otra sucursal.',
      );
    }
  }

  private async resolveTargetBranchId(
    requestedBranchId: number | undefined,
    user: AuthUser,
  ): Promise<number> {
    if (user.role === Role.ADMIN_GENERAL) {
      if (!requestedBranchId) {
        throw new BadRequestException(
          'El administrador general debe indicar branchId.',
        );
      }

      const branch = await this.prisma.branch.findUnique({
        where: { id: requestedBranchId },
      });
      if (!branch) {
        throw new NotFoundException(
          `Sucursal con ID ${requestedBranchId} no encontrada.`,
        );
      }

      return requestedBranchId;
    }

    if (!user.branchId) {
      throw new ForbiddenException(
        'Tu usuario no tiene una sucursal asignada.',
      );
    }

    return user.branchId;
  }

  async create(createProductDto: CreateProductDto, user: AuthUser) {
    const branchId = await this.resolveTargetBranchId(
      createProductDto.branchId,
      user,
    );

    return this.prisma.product.create({
      data: {
        name: createProductDto.name,
        price: createProductDto.price,
        branchId,
        active: true,
      },
      include: {
        branch: {
          select: {
            id: true,
            name: true,
          },
        },
      },
    });
  }

  async findAll(
    user: AuthUser,
    queryBranchId?: number,
    includeInactive = false,
  ) {
    const where: Prisma.ProductWhereInput = {};

    if (!includeInactive) {
      where.active = true;
    }

    if (user.role === Role.ADMIN_GENERAL) {
      if (queryBranchId && !Number.isNaN(queryBranchId)) {
        where.branchId = queryBranchId;
      }
    } else {
      if (!user.branchId) {
        return [];
      }
      where.branchId = user.branchId;
    }

    return this.prisma.product.findMany({
      where,
      include: {
        branch: {
          select: {
            id: true,
            name: true,
          },
        },
      },
      orderBy: { id: 'asc' },
    });
  }

  async findOne(id: number, user: AuthUser) {
    const product = await this.prisma.product.findUnique({
      where: { id },
      include: {
        branch: {
          select: {
            id: true,
            name: true,
          },
        },
      },
    });

    if (!product) {
      throw new NotFoundException(`Producto con ID ${id} no encontrado`);
    }

    this.assertBranchAccess(product.branchId, user);
    return product;
  }

  async update(
    id: number,
    updateProductDto: UpdateProductDto,
    user: AuthUser,
  ) {
    const existing = await this.prisma.product.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException(`Producto con ID ${id} no encontrado`);
    }

    this.assertBranchAccess(existing.branchId, user);

    let nextBranchId = existing.branchId;
    if (
      user.role === Role.ADMIN_GENERAL &&
      updateProductDto.branchId !== undefined
    ) {
      const branch = await this.prisma.branch.findUnique({
        where: { id: updateProductDto.branchId },
      });
      if (!branch) {
        throw new NotFoundException(
          `Sucursal con ID ${updateProductDto.branchId} no encontrada.`,
        );
      }
      nextBranchId = updateProductDto.branchId;
    }

    const data: Prisma.ProductUpdateInput = {};
    if (updateProductDto.name !== undefined) {
      data.name = updateProductDto.name;
    }
    if (updateProductDto.price !== undefined) {
      data.price = updateProductDto.price;
    }
    if (updateProductDto.active !== undefined) {
      data.active = updateProductDto.active;
    }
    if (nextBranchId !== existing.branchId) {
      data.branch = { connect: { id: nextBranchId } };
    }

    return this.prisma.product.update({
      where: { id },
      data,
      include: {
        branch: {
          select: {
            id: true,
            name: true,
          },
        },
      },
    });
  }

  async setActiveStatus(id: number, active: boolean, user: AuthUser) {
    const existing = await this.prisma.product.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException(`Producto con ID ${id} no encontrado`);
    }

    this.assertBranchAccess(existing.branchId, user);

    return this.prisma.product.update({
      where: { id },
      data: { active },
      include: {
        branch: {
          select: {
            id: true,
            name: true,
          },
        },
      },
    });
  }

  async remove(id: number, user: AuthUser) {
    const existing = await this.prisma.product.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException(`Producto con ID ${id} no encontrado`);
    }

    this.assertBranchAccess(existing.branchId, user);

    return this.prisma.product.update({
      where: { id },
      data: { active: false },
      include: {
        branch: {
          select: {
            id: true,
            name: true,
          },
        },
      },
    });
  }
}