
//src\users\users.service.ts
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Role } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateManagedUserDto,
  ToggleUserStatusDto,
  UpdateManagedUserDto,
} from './dto/users.dto';

const USER_SAFE_SELECT = {
  id: true,
  name: true,
  email: true,
  role: true,
  active: true,
  branchId: true,
  branch: {
    select: {
      id: true,
      name: true,
    },
  },
  createdAt: true,
};

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  private assertCanManage(currentUser: any) {
    if (
      currentUser?.role !== Role.ADMIN_GENERAL &&
      currentUser?.role !== Role.GERENTE
    ) {
      throw new ForbiddenException(
        'No tienes permisos para administrar usuarios.',
      );
    }
  }

  async findAll(currentUser: any, branchIdFilter?: number) {
    this.assertCanManage(currentUser);

    if (currentUser.role === Role.GERENTE) {
      if (!currentUser.branchId) {
        return [];
      }
      return this.prisma.user.findMany({
        where: {
          branchId: currentUser.branchId,
          role: { not: Role.ADMIN_GENERAL },
        },
        select: USER_SAFE_SELECT,
        orderBy: { id: 'desc' },
      });
    }

    return this.prisma.user.findMany({
      where: {
        ...(branchIdFilter ? { branchId: branchIdFilter } : {}),
      },
      select: USER_SAFE_SELECT,
      orderBy: { id: 'desc' },
    });
  }

  async create(currentUser: any, dto: CreateManagedUserDto) {
    this.assertCanManage(currentUser);

    if (dto.role === Role.ADMIN_GENERAL) {
      throw new BadRequestException(
        'Solo puede existir un Administrador General en el sistema.',
      );
    }

    const emailNormalized = dto.email.trim().toLowerCase();
    const existingEmail = await this.prisma.user.findUnique({
      where: { email: emailNormalized },
      select: { id: true },
    });
    if (existingEmail) {
      throw new ConflictException('El correo electrónico ya está registrado.');
    }

    let targetBranchId: number | null = dto.branchId ?? null;

    if (currentUser.role === Role.GERENTE) {
      if (!currentUser.branchId) {
        throw new BadRequestException('Tu gerente no tiene sucursal asignada.');
      }
      if (dto.role === Role.GERENTE) {
        throw new ForbiddenException(
          'Un gerente no puede crear otro gerente.',
        );
      }
      targetBranchId = currentUser.branchId;
    }

    if (!targetBranchId) {
      throw new BadRequestException('La sucursal es obligatoria para este rol.');
    }

    const branchExists = await this.prisma.branch.findUnique({
      where: { id: targetBranchId },
      select: { id: true },
    });
    if (!branchExists) {
      throw new BadRequestException('La sucursal especificada no existe.');
    }

    const hashedPassword = await bcrypt.hash(dto.password, 10);

    return this.prisma.user.create({
      data: {
        name: dto.name.trim(),
        email: emailNormalized,
        password: hashedPassword,
        role: dto.role,
        branchId: targetBranchId,
        active: dto.active ?? true,
      },
      select: USER_SAFE_SELECT,
    });
  }

  async update(id: number, currentUser: any, dto: UpdateManagedUserDto) {
    this.assertCanManage(currentUser);

    const targetUser = await this.prisma.user.findUnique({
      where: { id },
    });
    if (!targetUser) {
      throw new NotFoundException('Usuario no encontrado.');
    }

    if (targetUser.role === Role.ADMIN_GENERAL) {
      if (currentUser.role !== Role.ADMIN_GENERAL) {
        throw new ForbiddenException(
          'No puedes modificar al Administrador General.',
        );
      }
      if (dto.role && dto.role !== Role.ADMIN_GENERAL) {
        throw new BadRequestException(
          'No se puede cambiar el rol del único Administrador General.',
        );
      }
      if (dto.active === false) {
        throw new BadRequestException(
          'No se puede desactivar al Administrador General.',
        );
      }
    } else if (dto.role === Role.ADMIN_GENERAL) {
      throw new BadRequestException(
        'Solo puede existir un Administrador General en el sistema.',
      );
    }

    if (currentUser.role === Role.GERENTE) {
      if (!currentUser.branchId || targetUser.branchId !== currentUser.branchId) {
        throw new ForbiddenException(
          'Solo puedes modificar usuarios de tu sucursal.',
        );
      }
      if (
        dto.role &&
        (dto.role === Role.GERENTE || dto.role === Role.ADMIN_GENERAL)
      ) {
        throw new ForbiddenException(
          'Un gerente no puede asignar roles de gerente o administrador.',
        );
      }
    }

    const dataToUpdate: any = {};

    if (dto.name !== undefined) {
      dataToUpdate.name = dto.name.trim();
    }

    if (dto.email !== undefined) {
      const emailNormalized = dto.email.trim().toLowerCase();
      const emailTaken = await this.prisma.user.findFirst({
        where: {
          email: emailNormalized,
          id: { not: id },
        },
        select: { id: true },
      });
      if (emailTaken) {
        throw new ConflictException('Ese correo ya está registrado.');
      }
      dataToUpdate.email = emailNormalized;
    }

    if (dto.password !== undefined && dto.password.trim().length > 0) {
      dataToUpdate.password = await bcrypt.hash(dto.password.trim(), 10);
    }

    if (dto.role !== undefined && targetUser.role !== Role.ADMIN_GENERAL) {
      dataToUpdate.role = dto.role;
    }

    if (currentUser.role === Role.GERENTE) {
      dataToUpdate.branchId = currentUser.branchId;
    } else if (
      dto.branchId !== undefined &&
      targetUser.role !== Role.ADMIN_GENERAL
    ) {
      if (dto.branchId !== null) {
        const branchExists = await this.prisma.branch.findUnique({
          where: { id: dto.branchId },
          select: { id: true },
        });
        if (!branchExists) {
          throw new BadRequestException('La sucursal especificada no existe.');
        }
      }
      dataToUpdate.branchId = dto.branchId;
    }

    if (dto.active !== undefined && targetUser.role !== Role.ADMIN_GENERAL) {
      dataToUpdate.active = dto.active;
    }

    return this.prisma.user.update({
      where: { id },
      data: dataToUpdate,
      select: USER_SAFE_SELECT,
    });
  }

  async toggleStatus(
    id: number,
    currentUser: any,
    dto: ToggleUserStatusDto,
  ) {
    this.assertCanManage(currentUser);

    const targetUser = await this.prisma.user.findUnique({
      where: { id },
    });
    if (!targetUser) {
      throw new NotFoundException('Usuario no encontrado.');
    }

    if (targetUser.role === Role.ADMIN_GENERAL) {
      throw new BadRequestException(
        'No se puede cambiar el estado del Administrador General.',
      );
    }

    if (
      currentUser.role === Role.GERENTE &&
      (!currentUser.branchId || targetUser.branchId !== currentUser.branchId)
    ) {
      throw new ForbiddenException(
        'Solo puedes cambiar el estado de usuarios de tu sucursal.',
      );
    }

    return this.prisma.user.update({
      where: { id },
      data: { active: dto.active },
      select: USER_SAFE_SELECT,
    });
  }
  // Dentro de UsersService (src/users/users.service.ts)
async updatePushToken(userId: number, expoPushToken: string | null) {
  const user = await this.prisma.user.findUnique({
    where: { id: userId },
    select: { id: true },
  });

  if (!user) {
    throw new NotFoundException('Usuario no encontrado.');
  }

  return this.prisma.user.update({
    where: { id: userId },
    data: {
      expoPushToken: expoPushToken?.trim() || null,
    },
    select: {
      id: true,
      expoPushToken: true,
    },
  });
}
}