import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { Role } from '@prisma/client';

export interface JwtUser {
  userId: number;
  name: string;
  email: string;
  role: Role;
  branchId: number | null;
}

export const CurrentUser = createParamDecorator(
  (data: keyof JwtUser | undefined, ctx: ExecutionContext) => {
    const request = ctx.switchToHttp().getRequest();
    const user: JwtUser | undefined = request.user;

    if (!user) {
      return undefined;
    }

    return data ? user[data] : user;
  },
);