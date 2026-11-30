import {
  IsString,
  IsNumber,
  IsNotEmpty,
  IsOptional,
  IsInt,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

export class CreateProductDto {
  @IsString()
  @IsNotEmpty({ message: 'El nombre del producto es obligatorio' })
  name: string;

  @IsNumber()
  @IsNotEmpty({ message: 'El precio es obligatorio' })
  @Min(0, { message: 'El precio debe ser mayor o igual a 0' })
  @Type(() => Number)
  price: number;

  @IsOptional()
  @IsInt({ message: 'El branchId debe ser un número entero' })
  @Type(() => Number)
  branchId?: number;
}