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
  // Cliente oficial de Expo para enviar notificaciones push a dispositivos móviles
  private readonly expo = new Expo();

  constructor(private readonly prisma: PrismaService) {}

  // Obtiene el ID del usuario autenticado sin importar cómo venga nombrado en el payload del JWT
  private getUserId(currentUser: any): number {
    return currentUser.sub ?? currentUser.userId ?? currentUser.id;
  }

  // Determina y valida la sucursal a la que pertenecerá la orden según el rol del usuario
  private async resolveOrderBranchId(
    createOrderDto: CreateOrderDto,
    currentUser: any,
  ): Promise<number> {
    // ADMIN_GENERAL puede operar en cualquier sucursal si especifica branchId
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

    // Los demás roles deben tener una sucursal asignada en su perfil/token
    if (!currentUser.branchId) {
      throw new ForbiddenException(
        'Tu usuario no tiene una sucursal asignada.',
      );
    }

    // Evita que un usuario cree órdenes en otra sucursal distinta a la suya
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

  // Envía notificación push de nueva orden al personal operativo activo de la sucursal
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
        // Verifica que el token tenga formato válido de Expo Push Token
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

      // Agrupa y envía las notificaciones en lotes recomendados por Expo
      const chunks = this.expo.chunkPushNotifications(messages);
      for (const chunk of chunks) {
        await this.expo.sendPushNotificationsAsync(chunk);
      }
    } catch (error) {
      // No interrumpe la creación de la orden si falla el envío de la notificación push
      console.error('Error al enviar notificación push de nueva orden:', error);
    }
  }

  // Crea una nueva orden validando sucursal, campos de domicilio, caja abierta y productos
  async create(createOrderDto: CreateOrderDto, currentUser: any) {
    const { items } = createOrderDto;
    const orderType = createOrderDto.type ?? OrderType.LOCAL;
    const isDelivery = orderType === OrderType.DOMICILIO;
    const userId = this.getUserId(currentUser);

    // 1. Resolver y validar sucursal según el rol del usuario
    const targetBranchId = await this.resolveOrderBranchId(
      createOrderDto,
      currentUser,
    );

    // 2. Exigir nombre y dirección cuando el pedido es a domicilio
    if (
      isDelivery &&
      (!createOrderDto.customerName?.trim() || !createOrderDto.address?.trim())
    ) {
      throw new BadRequestException(
        'Para pedidos a domicilio se requieren customerName y address.',
      );
    }

    // 3. Verificar que exista una caja abierta en la sucursal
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

    // 4. Validar cada producto y calcular el total de la orden en el servidor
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

    // 5. Crear la orden en estado PENDIENTE vinculada a la caja abierta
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

    // 6. Notificar al personal operativo de la sucursal
    await this.notifyNewOrder(createdOrder);

    return createdOrder;
  }

  // Lista todas las órdenes (todas si es ADMIN_GENERAL o solo las de su sucursal)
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

  // Consulta una orden por ID validando que pertenezca a la sucursal del usuario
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

  // Actualiza el estatus de una orden aplicando reglas por rol, sucursal y caja
  async updateStatus(
    id: number,
    updateOrderStatusDto: UpdateOrderStatusDto,
    currentUser: any,
  ) {
    // 1. Buscar la orden y su caja asociada
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: {
        cashRegister: true,
      },
    });

    if (!order) {
      throw new NotFoundException(`Pedido con ID ${id} no encontrado`);
    }

    // 2. Validar que el usuario pertenezca a la misma sucursal (salvo ADMIN_GENERAL)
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

    // 3. Bloquear cambios si la orden ya fue entregada o cancelada
    if (
      order.status === OrderStatus.ENTREGADO ||
      order.status === OrderStatus.CANCELADO
    ) {
      throw new BadRequestException(
        `No se puede cambiar el estado de una orden que ya está ${order.status}.`,
      );
    }

    // 4. Validar permisos específicos del rol para el nuevo estatus solicitado
    if (userRole === Role.GERENTE || userRole === Role.ADMIN_GENERAL) {
      // Gerente y Admin General pueden cambiar a cualquier estado
    } else if (userRole === Role.CAJERO) {
      // Cajero puede cambiar a cualquier estatus operativo, incluido CANCELADO
    } else if (userRole === Role.REPARTIDOR) {
      // Repartidor solo puede marcar la orden como ENTREGADO
      if (newStatus !== OrderStatus.ENTREGADO) {
        throw new ForbiddenException(
          'El repartidor solo puede cambiar el estado a ENTREGADO',
        );
      }
    } else if (userRole === Role.COCINA) {
      // Cocina solo puede cambiar el estado a PREPARACION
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

    // 5. Sumar el monto a la caja abierta cuando la orden pasa a ENTREGADO por primera vez
    // 5. Sumar el monto a la caja abierta cuando la orden pasa a ENTREGADO por primera vez
    if (newStatus === OrderStatus.ENTREGADO && order.cashRegisterId) {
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

    // 6. Guardar y devolver la orden actualizada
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