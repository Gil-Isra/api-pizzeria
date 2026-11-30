import {
  Injectable,
  UnauthorizedException,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { Role } from '@prisma/client';
import { MailService } from '../mail/mail.service';
import {
  createSixDigitCode,
  hashVerificationCode,
} from '../users/token.util';
import { RegisterDto } from './dto/register.dto';
import { UpdateUserRoleDto } from './dto/update-user-role.dto';

const VERIFICATION_TTL_MS = 15 * 60 * 1000; // 15 minutos

@Injectable()
export class AuthService {
  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
    private mailService: MailService,
  ) {}

  private mapRole(role?: string): Role {
    if (role === 'ADMIN_GENERAL') return Role.ADMIN_GENERAL;
    if (role === 'GERENTE') return Role.GERENTE;
    if (role === 'COCINA') return Role.COCINA;
    if (role === 'REPARTIDOR') return Role.REPARTIDOR;
    return Role.CAJERO;
  }

  private normalizeEmail(email: string): string {
    return email.trim().toLowerCase();
  }

  // ============================================================
  // 1. REGISTRAR GERENTE (Exclusivo ADMIN_GENERAL)
  // ============================================================
  async registerManager(data: RegisterDto, currentUser: any) {
    if (currentUser.role !== Role.ADMIN_GENERAL) {
      throw new ForbiddenException(
        'Solo el Administrador General puede registrar gerentes.',
      );
    }

    if (!data.branchId) {
      throw new BadRequestException(
        'El gerente debe estar asignado obligatoriamente a una sucursal.',
      );
    }

    const branchExists = await this.prisma.branch.findUnique({
      where: { id: data.branchId },
    });
    if (!branchExists) {
      throw new BadRequestException('La sucursal especificada no existe.');
    }

    const emailNormalized = this.normalizeEmail(data.email);
    const userExists = await this.prisma.user.findUnique({
      where: { email: emailNormalized },
    });
    if (userExists) {
      throw new BadRequestException('El correo electrónico ya está registrado.');
    }

    const hashedPassword = await bcrypt.hash(data.password, 10);
    const { plainCode, codeHash } = createSixDigitCode();
    const expiresAt = new Date(Date.now() + VERIFICATION_TTL_MS);

    const user = await this.prisma.user.create({
      data: {
        name: data.name.trim(),
        email: emailNormalized,
        password: hashedPassword,
        role: Role.GERENTE,
        branchId: data.branchId,
        emailVerified: false,
        verificationTokenHash: codeHash,
        verificationExpiresAt: expiresAt,
      },
      include: { branch: true },
    });

    await this.mailService.sendVerificationCode(user.email, plainCode);

    const {
      password: _,
      verificationTokenHash: __,
      verificationExpiresAt: ___,
      ...result
    } = user;
    return result;
  }

  // ============================================================
  // 2. REGISTRAR PERSONAL DE SUCURSAL (Cajero, Cocina, Repartidor)
  // ============================================================
  async registerStaff(data: RegisterDto, currentUser: any) {
    const targetRole = this.mapRole(data.role);

    if (targetRole === Role.ADMIN_GENERAL || targetRole === Role.GERENTE) {
      throw new ForbiddenException(
        'No tienes permisos para registrar este tipo de rol.',
      );
    }

    let finalBranchId = data.branchId;

    if (currentUser.role === Role.GERENTE) {
      finalBranchId = currentUser.branchId;
    } else if (currentUser.role !== Role.ADMIN_GENERAL) {
      throw new ForbiddenException(
        'No tienes permisos para registrar usuarios.',
      );
    }

    if (!finalBranchId) {
      throw new BadRequestException('La sucursal es obligatoria.');
    }

    const branchExists = await this.prisma.branch.findUnique({
      where: { id: finalBranchId },
    });
    if (!branchExists) {
      throw new BadRequestException('La sucursal especificada no existe.');
    }

    const emailNormalized = this.normalizeEmail(data.email);
    const userExists = await this.prisma.user.findUnique({
      where: { email: emailNormalized },
    });
    if (userExists) {
      throw new BadRequestException('El correo electrónico ya está registrado.');
    }

    const hashedPassword = await bcrypt.hash(data.password, 10);
    const { plainCode, codeHash } = createSixDigitCode();
    const expiresAt = new Date(Date.now() + VERIFICATION_TTL_MS);

    const user = await this.prisma.user.create({
      data: {
        name: data.name.trim(),
        email: emailNormalized,
        password: hashedPassword,
        role: targetRole,
        branchId: finalBranchId,
        emailVerified: false,
        verificationTokenHash: codeHash,
        verificationExpiresAt: expiresAt,
      },
      include: { branch: true },
    });

    await this.mailService.sendVerificationCode(user.email, plainCode);

    const {
      password: _,
      verificationTokenHash: __,
      verificationExpiresAt: ___,
      ...result
    } = user;
    return result;
  }

  // ============================================================
  // 3. ACTUALIZAR ROL Y/O SUCURSAL DE USUARIO
  // ============================================================
  async updateUserRole(
    userId: number,
    updateUserRoleDto: UpdateUserRoleDto,
    currentUser: any,
  ) {
    if (
      currentUser.role !== Role.ADMIN_GENERAL &&
      currentUser.role !== Role.GERENTE
    ) {
      throw new ForbiddenException(
        'No tienes permisos para modificar usuarios.',
      );
    }

    const targetUser = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { branch: true },
    });
    if (!targetUser) {
      throw new NotFoundException('Usuario no encontrado.');
    }

    if (currentUser.role === Role.GERENTE) {
      if (targetUser.branchId !== currentUser.branchId) {
        throw new ForbiddenException(
          'No puedes modificar usuarios de otra sucursal.',
        );
      }
      if (
        updateUserRoleDto.role &&
        (updateUserRoleDto.role === Role.ADMIN_GENERAL ||
          updateUserRoleDto.role === Role.GERENTE)
      ) {
        throw new ForbiddenException(
          'Un gerente no puede asignar roles de gerente o administrador.',
        );
      }
      if (
        updateUserRoleDto.branchId &&
        updateUserRoleDto.branchId !== currentUser.branchId
      ) {
        throw new ForbiddenException(
          'No puedes mover usuarios a otra sucursal.',
        );
      }
    }

    const newRole = updateUserRoleDto.role
      ? this.mapRole(updateUserRoleDto.role)
      : targetUser.role;

    if (
      newRole === Role.ADMIN_GENERAL &&
      targetUser.role !== Role.ADMIN_GENERAL
    ) {
      const existingAdmin = await this.prisma.user.findFirst({
        where: { role: Role.ADMIN_GENERAL },
      });
      if (existingAdmin) {
        throw new BadRequestException(
          'Ya existe un Administrador General registrado en el sistema.',
        );
      }
    }

    let finalBranchId = targetUser.branchId;
    if (newRole === Role.ADMIN_GENERAL) {
      finalBranchId = null;
    } else if (currentUser.role === Role.GERENTE) {
      finalBranchId = currentUser.branchId;
    } else if (currentUser.role === Role.ADMIN_GENERAL) {
      if (updateUserRoleDto.branchId !== undefined) {
        finalBranchId = updateUserRoleDto.branchId;
      }
    }

    if (newRole !== Role.ADMIN_GENERAL && !finalBranchId) {
      throw new BadRequestException(
        'La sucursal es obligatoria para este rol.',
      );
    }

    if (
      currentUser.role === Role.ADMIN_GENERAL &&
      finalBranchId &&
      finalBranchId !== targetUser.branchId
    ) {
      const branchExists = await this.prisma.branch.findUnique({
        where: { id: finalBranchId },
      });
      if (!branchExists) {
        throw new BadRequestException(
          'La sucursal especificada no existe en la base de datos.',
        );
      }
    }

    const updatedUser = await this.prisma.user.update({
      where: { id: userId },
      data: {
        role: newRole,
        branchId: finalBranchId,
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        emailVerified: true,
        branchId: true,
        branch: true,
      },
    });

    return updatedUser;
  }

  // ============================================================
  // 4. LOGIN
  // ============================================================
  async login(data: { email: string; password: string }) {
    const emailNormalized = this.normalizeEmail(data.email);

    const user = await this.prisma.user.findUnique({
      where: { email: emailNormalized },
      include: { branch: true },
    });

    if (!user || !user.active) {
      throw new UnauthorizedException(
        'Credenciales inválidas o usuario inactivo.',
      );
    }

    const isPasswordValid = await bcrypt.compare(data.password, user.password);
    if (!isPasswordValid) {
      throw new UnauthorizedException('Credenciales inválidas.');
    }

    // Si deseas bloquear el acceso hasta que verifique su correo, descomenta esto:
    if (!user.emailVerified) {
    throw new ForbiddenException('Debes verificar tu correo electrónico antes de iniciar sesión.');
     }

    const token = this.jwtService.sign({
      sub: user.id,
      email: user.email,
      role: user.role,
      branchId: user.branchId,
    });

    return {
      access_token: token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        emailVerified: user.emailVerified,
        branchId: user.branchId,
        branch: user.branch,
      },
    };
  }

  // ============================================================
  // 4B. VERIFICAR CORREO CON CÓDIGO DE 6 DÍGITOS
  // ============================================================
  async verifyEmail(email: string, code: string) {
    const emailNormalized = this.normalizeEmail(email);
    const cleanCode = code.trim();

    if (!/^\d{6}$/.test(cleanCode)) {
      throw new BadRequestException(
        'El código debe tener exactamente 6 dígitos numéricos.',
      );
    }

    const codeHash = hashVerificationCode(cleanCode);

    const user = await this.prisma.user.findFirst({
      where: {
        email: emailNormalized,
        verificationTokenHash: codeHash,
        verificationExpiresAt: {
          gt: new Date(),
        },
      },
      select: { id: true },
    });

    if (!user) {
      throw new BadRequestException('El código es inválido o ha expirado.');
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        emailVerified: true,
        verificationTokenHash: null,
        verificationExpiresAt: null,
      },
    });

    return {
      message: 'Correo electrónico verificado correctamente.',
    };
  }

  // ============================================================
  // 4C. REENVIAR CÓDIGO DE 6 DÍGITOS
  // ============================================================
  async resendVerification(email: string) {
    const emailNormalized = this.normalizeEmail(email);

    const user = await this.prisma.user.findUnique({
      where: { email: emailNormalized },
      select: {
        id: true,
        email: true,
        emailVerified: true,
        active: true,
      },
    });

    if (!user || !user.active || user.emailVerified) {
      return {
        message:
          'Si el correo existe y está pendiente de verificación, se enviará un nuevo código.',
      };
    }

    const { plainCode, codeHash } = createSixDigitCode();
    const expiresAt = new Date(Date.now() + VERIFICATION_TTL_MS);

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        verificationTokenHash: codeHash,
        verificationExpiresAt: expiresAt,
      },
    });

    await this.mailService.sendVerificationCode(user.email, plainCode);

    return {
      message:
        'Si el correo existe y está pendiente de verificación, se enviará un nuevo código.',
    };
  }

  // ============================================================
  // 5. DESACTIVAR / DAR DE BAJA A UN USUARIO (soft delete)
  // ============================================================
  async deactivateUser(userId: number, currentUser: any) {
    if (
      currentUser.role !== Role.ADMIN_GENERAL &&
      currentUser.role !== Role.GERENTE
    ) {
      throw new ForbiddenException(
        'No tienes permisos para desactivar usuarios.',
      );
    }

    const targetUser = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { branch: true },
    });

    if (!targetUser) {
      throw new NotFoundException('Usuario no encontrado.');
    }

    if (targetUser.role === Role.ADMIN_GENERAL) {
      throw new ForbiddenException(
        'No se puede desactivar al Administrador General.',
      );
    }

    if (currentUser.role === Role.GERENTE) {
      if (targetUser.branchId !== currentUser.branchId) {
        throw new ForbiddenException(
          'No puedes desactivar usuarios de otra sucursal.',
        );
      }
      if (targetUser.role === Role.GERENTE) {
        throw new ForbiddenException(
          'Un gerente no puede desactivar a otro gerente. Contacta al Administrador General.',
        );
      }
    }

    const updatedUser = await this.prisma.user.update({
      where: { id: userId },
      data: { active: false },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        active: true,
        branchId: true,
      },
    });

    console.log(
      `⚠️ Usuario desactivado: ${updatedUser.email} por ${currentUser.email}`,
    );
    return {
      message: 'Usuario desactivado exitosamente',
      user: updatedUser,
    };
  }

  // ============================================================
  // 6. CAMBIAR CONTRASEÑA DEL USUARIO AUTENTICADO
  // ============================================================
  async changePassword(
    userId: number,
    data: { currentPassword: string; newPassword: string },
  ) {
    if (!data.currentPassword || !data.newPassword) {
      throw new BadRequestException(
        'Debes enviar la contraseña actual y la nueva contraseña.',
      );
    }

    if (data.newPassword.length < 6) {
      throw new BadRequestException(
        'La nueva contraseña debe tener al menos 6 caracteres.',
      );
    }

    if (data.currentPassword === data.newPassword) {
      throw new BadRequestException(
        'La nueva contraseña debe ser diferente a la actual.',
      );
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user || !user.active) {
      throw new NotFoundException('Usuario no encontrado o inactivo.');
    }

    const isCurrentPasswordValid = await bcrypt.compare(
      data.currentPassword,
      user.password,
    );
    if (!isCurrentPasswordValid) {
      throw new UnauthorizedException('La contraseña actual es incorrecta.');
    }

    const hashedNewPassword = await bcrypt.hash(data.newPassword, 10);

    await this.prisma.user.update({
      where: { id: user.id },
      data: { password: hashedNewPassword },
    });

    return {
      message: 'Contraseña actualizada correctamente.',
    };
  }

  // ============================================================
  // 7. EXTENDER SESIÓN (REFRESH TOKEN SIMPLIFICADO)
  // ============================================================
  async extendSession(userId: number) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { branch: true },
    });

    if (!user || !user.active) {
      throw new UnauthorizedException('Usuario inactivo o no encontrado.');
    }

    const token = this.jwtService.sign({
      sub: user.id,
      email: user.email,
      role: user.role,
      branchId: user.branchId,
    });

    return {
      access_token: token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        emailVerified: user.emailVerified,
        branchId: user.branchId,
        branch: user.branch,
      },
    };
  }
}