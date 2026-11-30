import { IsBoolean } from 'class-validator';

export class UpdateProductStatusDto {
  @IsBoolean({ message: 'El campo active debe ser booleano' })
  active: boolean;
}