import { IsNumber, IsPositive, IsInt, Min, IsOptional } from 'class-validator';

export class OpenCashRegisterDto {
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0, { message: 'El monto inicial no puede ser negativo' })
  initialAmount: number;

  @IsInt()
  @IsPositive()
  @IsOptional()
  branchId: number;
}