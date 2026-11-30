import {
  Controller,
  Post,
  Body,
  Patch,
  Param,
  ParseIntPipe,
  UseGuards,
  Req,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { IsEmail, IsString, Length } from 'class-validator';
import { Request } from 'express';
import { Role } from '@prisma/client';
import { AuthService } from './auth.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { UpdateUserRoleDto } from './dto/update-user-role.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { Roles } from '../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Public } from '../common/decorators/public.decorator';
import { JwtUser } from '../common/decorators/current-user.decorator';

interface AuthenticatedRequest extends Request {
  user: JwtUser;
}

class VerifyEmailCodeDto {
  @IsEmail()
  email: string;

  @IsString()
  @Length(6, 6)
  code: string;
}

class ResendVerificationCodeDto {
  @IsEmail()
  email: string;
}

@ApiTags('Auth')
@ApiBearerAuth()
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @ApiOperation({ summary: 'Iniciar sesión' })
  @Post('login')
  @Public()
  async login(@Body() loginDto: LoginDto) {
    return this.authService.login(loginDto);
  }

  @ApiOperation({ summary: 'Verificar correo con código de 6 dígitos' })
  @Post('verify-email')
  @Public()
  async verifyEmail(@Body() dto: VerifyEmailCodeDto) {
    return this.authService.verifyEmail(dto.email, dto.code);
  }

  @ApiOperation({ summary: 'Reenviar código de verificación de 6 dígitos' })
  @Post('resend-verification')
  @Public()
  async resendVerification(@Body() dto: ResendVerificationCodeDto) {
    return this.authService.resendVerification(dto.email);
  }

  @ApiOperation({ summary: 'Registrar un Gerente (Solo Admin General)' })
  @Post('register/manager')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN_GENERAL)
  async registerManager(
    @Body() registerDto: RegisterDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.authService.registerManager(registerDto, req.user);
  }

  @ApiOperation({ summary: 'Registrar personal para una sucursal (Cajero, Cocina, Repartidor)' })
  @Post('register/staff')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN_GENERAL, Role.GERENTE)
  async registerStaff(
    @Body() registerDto: RegisterDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.authService.registerStaff(registerDto, req.user);
  }

  @ApiOperation({ summary: 'Actualizar el rol y/o sucursal de un usuario' })
  @Patch('users/:id/role')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN_GENERAL, Role.GERENTE)
  async updateUserRole(
    @Param('id', ParseIntPipe) id: number,
    @Body() updateUserRoleDto: UpdateUserRoleDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.authService.updateUserRole(id, updateUserRoleDto, req.user);
  }

  @ApiOperation({ summary: 'Desactivar un usuario de la sucursal o sistema' })
  @Patch('users/:id/deactivate')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN_GENERAL, Role.GERENTE)
  async deactivateUser(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.authService.deactivateUser(id, req.user);
  }

  @ApiOperation({ summary: 'Cambiar la contraseña del usuario autenticado' })
  @Patch('change-password')
  async changePassword(
    @Body() changePasswordDto: ChangePasswordDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.authService.changePassword(req.user.userId, changePasswordDto);
  }

  @ApiOperation({ summary: 'Extender / renovar la sesión del usuario autenticado' })
  @Post('extend')
  async extendSession(@Req() req: AuthenticatedRequest) {
    return this.authService.extendSession(req.user.userId);
  }
}