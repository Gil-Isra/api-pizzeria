import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateOrderDto } from './dto/create-order.dto';
import {
  OrderStatus,
  OrderType,
  Role,
  CashRegisterStatus,
} from '@prisma/client';
import { UpdateOrderStatusDto } from './dto/update-order-status.dto';
import { Expo, ExpoPushMessage } from 'expo-server-sdk';

@Injectable()
export class OrdersService {
  private readonly expo = new Expo();

  constructor(private readonly prisma: PrismaService) {}

  private getUserId(currentUser: any): number {
    return currentUser.sub ?? currentUser.userId ?? currentUser.id;
  }

  private async resolveOrderBranchId(
    createOrderDto: CreateOrderDto,
    currentUser: any,
  ): Promise<number> {
    if (currentUser.role === Role.ADMIN_GENERAL) {
      if (!createOrderDto.branchId) {
        throw new BadRequestException(
          'Debes indicar la sucursal (branchId) para crear la orden.',
        );
      }

      const branch = await this.prisma.branch.findUnique({
        where: { id: createOrderDto.branchId },
      });
      if (!branch) {
        throw new NotFoundException(
          `Sucursal con ID ${createOrderDto.branchId} no encontrada`,
        );
      }

      return createOrderDto.branchId;
    }

    if (!currentUser.branchId) {
      throw new ForbiddenException(
        'Tu usuario no tiene una sucursal asignada.',
      );
    }

    if (
      createOrderDto.branchId &&
      createOrderDto.branchId !== currentUser.branchId
    ) {
      throw new ForbiddenException(
        'No puedes crear órdenes en una sucursal distinta a la tuya.',
      );
    }

    const branch = await this.prisma.branch.findUnique({
      where: { id: currentUser.branchId },
    });
    if (!branch) {
      throw new NotFoundException(
        `Sucursal con ID ${currentUser.branchId} no encontrada`,
      );
    }

    return currentUser.branchId;
  }

  private async notifyNewOrder(order: {
    id: number;
    branchId: number;
    type: OrderType;
    customerName: string | null;
    total: any;
  }) {
    try {
      const recipients = await this.prisma.user.findMany({
        where: {
          active: true,
          branchId: order.branchId,
          role: {
            in: [Role.CAJERO, Role.COCINA, Role.REPARTIDOR],
          },
          expoPushToken: {
            not: null,
          },
        },
        select: {
          expoPushToken: true,
        },
      });

      const messages: ExpoPushMessage[] = [];

      for (const recipient of recipients) {
        const token = recipient.expoPushToken;
        if (token && Expo.isExpoPushToken(token)) {
          messages.push({
            to: token,
            sound: 'default',
            channelId: 'orders',
            title: `Nueva orden #${order.id}`,
            body: `${order.type} — ${order.customerName ?? 'Cliente'} ($${Number(order.total).toFixed(2)})`,
            data: {
              type: 'NEW_ORDER',
              orderId: order.id,
              branchId: order.branchId,
            },
          });
        }
      }

      const chunks = this.expo.chunkPushNotifications(messages);
      for (const chunk of chunks) {
        await this.expo.sendPushNotificationsAsync(chunk);
      }
    } catch (error) {
      console.error('Error al enviar notificación push de nueva orden:', error);
    }
  }

  async create(createOrderDto: CreateOrderDto, currentUser: any) {
    const { items } = createOrderDto;
    const orderType = createOrderDto.type ?? OrderType.LOCAL;
    const isDelivery = orderType === OrderType.DOMICILIO;
    const userId = this.getUserId(currentUser);

    // 1. Resolver y validar sucursal según rol
    const targetBranchId = await this.resolveOrderBranchId(
      createOrderDto,
      currentUser,
    );

    // 2. Validar campos obligatorios según el tipo de orden
    if (
      isDelivery &&
      (!createOrderDto.customerName?.trim() || !createOrderDto.address?.trim())
    ) {
      throw new BadRequestException(
        'Para pedidos a domicilio se requieren customerName y address.',
      );
    }

    // 3. Verificar que haya una caja abierta en la sucursal
    const activeRegister = await this.prisma.cashRegister.findFirst({
      where: {
        branchId: targetBranchId,
        status: CashRegisterStatus.OPEN,
      },
    });

    if (!activeRegister) {
      throw new BadRequestException(
        'No hay una caja abierta en esta sucursal. No se pueden crear órdenes.',
      );
    }

    // 4. Calcular total y validar productos
    let total = 0;
    const orderItemsData: { productId: number; quantity: number }[] = [];

    for (const item of items) {
      const product = await this.prisma.product.findUnique({
        where: { id: item.productId },
      });

      if (!product) {
        throw new NotFoundException(
          `Producto con ID ${item.productId} no encontrado`,
        );
      }

      const itemPrice = Number(product.price);
      total += itemPrice * item.quantity;

      orderItemsData.push({
        productId: item.productId,
        quantity: item.quantity,
      });
    }

    // 5. Crear la orden asociada a la caja abierta
    const createdOrder = await this.prisma.order.create({
      data: {
        type: orderType,
        customerName: isDelivery
          ? createOrderDto.customerName!.trim()
          : createOrderDto.customerName?.trim() || 'Mostrador',
        address: isDelivery ? createOrderDto.address!.trim() : null,
        userId,
        branchId: targetBranchId,
        cashRegisterId: activeRegister.id,
        total,
        status: OrderStatus.PENDIENTE,
        items: {
          create: orderItemsData,
        },
      },
      include: {
        user: { select: { id: true, name: true, email: true } },
        branch: true,
        cashRegister: true,
        items: {
          include: {
            product: true,
          },
        },
      },
    });

    // 6. Notificar a CAJERO, COCINA y REPARTIDOR activos de la sucursal
    await this.notifyNewOrder(createdOrder);

    return createdOrder;
  }

  async findAll(currentUser: any) {
    const where =
      currentUser.role === Role.ADMIN_GENERAL
        ? {}
        : { branchId: currentUser.branchId ?? -1 };

    return this.prisma.order.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        user: { select: { id: true, name: true, email: true } },
        branch: true,
        cashRegister: true,
        items: { include: { product: true } },
      },
    });
  }

  async findOne(id: number, currentUser: any) {
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: {
        user: { select: { id: true, name: true, email: true } },
        branch: true,
        cashRegister: true,
        items: { include: { product: true } },
      },
    });

    if (!order) {
      throw new NotFoundException(`Pedido con ID ${id} no encontrado`);
    }

    if (
      currentUser.role !== Role.ADMIN_GENERAL &&
      order.branchId !== currentUser.branchId
    ) {
      throw new ForbiddenException(
        'No tienes permiso para consultar órdenes de otra sucursal.',
      );
    }

    return order;
  }

  async updateStatus(
    id: number,
    updateOrderStatusDto: UpdateOrderStatusDto,
    currentUser: any,
  ) {
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: {
        cashRegister: true,
      },
    });

    if (!order) {
      throw new NotFoundException(`Pedido con ID ${id} no encontrado`);
    }

    if (
      currentUser.role !== Role.ADMIN_GENERAL &&
      order.branchId !== currentUser.branchId
    ) {
      throw new ForbiddenException(
        'No puedes modificar órdenes de otra sucursal.',
      );
    }

    const newStatus: OrderStatus = updateOrderStatusDto.status;
    const userRole: Role = currentUser.role;

    const allowedForCajeroAndRepartidor: OrderStatus[] = [
      OrderStatus.ENVIADO,
      OrderStatus.ENTREGADO,
    ];

    if (userRole === Role.GERENTE || userRole === Role.ADMIN_GENERAL) {
      // Gerente y Admin General pueden cambiar a cualquier estado
    } else if (userRole === Role.CAJERO || userRole === Role.REPARTIDOR) {
      if (!allowedForCajeroAndRepartidor.includes(newStatus)) {
        throw new ForbiddenException(
          `El rol ${userRole} solo puede cambiar el estado a ENVIADO o ENTREGADO`,
        );
      }
    } else if (userRole === Role.COCINA) {
      if (newStatus !== OrderStatus.PREPARACION) {
        throw new ForbiddenException(
          'El personal de Cocina solo puede cambiar el estado a PREPARACION',
        );
      }
    } else {
      throw new ForbiddenException(
        'No tienes permisos para modificar el estado del pedido',
      );
    }

    // Solo sumar a caja si pasa a ENTREGADO por primera vez y tiene caja asociada
    if (
      newStatus === OrderStatus.ENTREGADO &&
      order.status !== OrderStatus.ENTREGADO &&
      order.cashRegisterId
    ) {
      const cashRegister = await this.prisma.cashRegister.findUnique({
        where: { id: order.cashRegisterId },
      });

      if (!cashRegister) {
        throw new NotFoundException(`Caja no encontrada`);
      }

      if (cashRegister.status === CashRegisterStatus.CLOSED) {
        throw new BadRequestException(
          'La caja asociada a esta orden ya está cerrada. No se puede marcar como entregada.',
        );
      }

      const currentGenerated = Number(cashRegister.generatedAmount) || 0;
      const orderTotal = Number(order.total);
      const nextGenerated = currentGenerated + orderTotal;

      await this.prisma.cashRegister.update({
        where: { id: order.cashRegisterId },
        data: {
          generatedAmount: nextGenerated,
          totalAmount: Number(cashRegister.initialAmount) + nextGenerated,
        },
      });
    }

    return this.prisma.order.update({
      where: { id },
      data: { status: newStatus },
      include: {
        user: { select: { id: true, name: true, email: true } },
        branch: true,
        cashRegister: true,
        items: { include: { product: true } },
      },
    });
  }
}