import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { OpenCashRegisterDto } from './dto/open-cash-register.dto';
import { CashRegisterStatus, OrderStatus, Role } from '@prisma/client';

@Injectable()
export class CashRegisterService {
  constructor(private readonly prisma: PrismaService) {}

  private async resolveBranchForOpen(
    openDto: OpenCashRegisterDto,
    currentUser: any,
  ): Promise<number> {
    if (currentUser.role === Role.ADMIN_GENERAL) {
      if (!openDto.branchId) {
        throw new BadRequestException(
          'Debes seleccionar la sucursal (branchId) donde deseas aperturar la caja.',
        );
      }

      const branchExists = await this.prisma.branch.findUnique({
        where: { id: openDto.branchId },
      });

      if (!branchExists) {
        throw new NotFoundException(
          `La sucursal con ID ${openDto.branchId} no existe.`,
        );
      }

      return openDto.branchId;
    }

    // Solo ADMIN_GENERAL puede elegir sucursal; GERENTE opera únicamente la suya
    if (!currentUser.branchId) {
      throw new ForbiddenException(
        'Tu usuario no tiene una sucursal asignada.',
      );
    }

    if (openDto.branchId && openDto.branchId !== currentUser.branchId) {
      throw new ForbiddenException(
        'Solo el Administrador General puede elegir operar una sucursal distinta a la suya.',
      );
    }

    return currentUser.branchId;
  }

  async open(openDto: OpenCashRegisterDto, currentUser: any) {
    const targetBranchId = await this.resolveBranchForOpen(
      openDto,
      currentUser,
    );

    // 1. Verificar si ya existe una caja abierta en la sucursal
    const activeRegister = await this.prisma.cashRegister.findFirst({
      where: {
        branchId: targetBranchId,
        status: CashRegisterStatus.OPEN,
      },
    });

    if (activeRegister) {
      throw new BadRequestException(
        'Ya existe una caja abierta en esta sucursal.',
      );
    }

    // 2. Abrir la nueva caja
    return this.prisma.cashRegister.create({
      data: {
        initialAmount: openDto.initialAmount,
        branchId: targetBranchId,
        openedById: currentUser.userId,
        status: CashRegisterStatus.OPEN,
        generatedAmount: 0,
        totalAmount: openDto.initialAmount,
      },
      include: {
        openedBy: { select: { id: true, name: true, email: true } },
        branch: true,
      },
    });
  }

  async close(id: number, currentUser: any) {
    const register = await this.prisma.cashRegister.findUnique({
      where: { id },
      include: {
        orders: {
          where: {
            status: OrderStatus.ENTREGADO,
          },
          select: {
            total: true,
          },
        },
        openedBy: { select: { id: true, name: true, email: true } },
        branch: true,
      },
    });

    if (!register) {
      throw new NotFoundException(`Caja con ID ${id} no encontrada.`);
    }

    // Solo ADMIN_GENERAL puede cerrar cajas de cualquier sucursal
    if (
      currentUser.role !== Role.ADMIN_GENERAL &&
      register.branchId !== currentUser.branchId
    ) {
      throw new ForbiddenException(
        'Solo el Administrador General puede cerrar cajas de otra sucursal.',
      );
    }

    if (register.status === CashRegisterStatus.CLOSED) {
      throw new BadRequestException(
        'Esta caja ya ha sido cerrada previamente.',
      );
    }

    const closeTime = new Date();

    // Calcular el total de órdenes ENTREGADAS asociadas a esta caja
    let generatedAmount = 0;
    if (register.orders && register.orders.length > 0) {
      generatedAmount = register.orders.reduce((sum, order) => {
        return sum + Number(order.total);
      }, 0);
    }

    const initialAmount = Number(register.initialAmount);
    const totalAmount = initialAmount + generatedAmount;

    // Actualizar y cerrar la caja
    return this.prisma.cashRegister.update({
      where: { id },
      data: {
        generatedAmount,
        totalAmount,
        status: CashRegisterStatus.CLOSED,
        closedAt: closeTime,
      },
      include: {
        openedBy: { select: { id: true, name: true, email: true } },
        branch: true,
      },
    });
  }

  async getActiveRegister(branchId: number) {
    const register = await this.prisma.cashRegister.findFirst({
      where: {
        branchId,
        status: CashRegisterStatus.OPEN,
      },
      include: {
        openedBy: { select: { id: true, name: true, email: true } },
        branch: true,
        orders: {
          where: {
            status: OrderStatus.ENTREGADO,
          },
          select: {
            id: true,
            total: true,
            createdAt: true,
          },
        },
      },
    });

    if (!register) {
      throw new NotFoundException(
        'No hay ninguna caja abierta en esta sucursal.',
      );
    }

    return register;
  }

  // Obtener todo el historial de cajas de una sucursal
  async findAllByBranch(branchId: number) {
    return this.prisma.cashRegister.findMany({
      where: { branchId },
      orderBy: { openedAt: 'desc' },
      include: {
        openedBy: { select: { id: true, name: true, email: true } },
        branch: true,
      },
    });
  }
}