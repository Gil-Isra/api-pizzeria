import {
  IsString,
  IsNumber,
  IsOptional,
  IsInt,
  IsBoolean,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

export class UpdateProductDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsNumber()
  @Min(0, { message: 'El precio debe ser mayor o igual a 0' })
  @Type(() => Number)
  price?: number;

  @IsOptional()
  @IsInt({ message: 'El branchId debe ser un número entero' })
  @Type(() => Number)
  branchId?: number;

  @IsOptional()
  @IsBoolean({ message: 'El campo active debe ser booleano' })
  active?: boolean;
}