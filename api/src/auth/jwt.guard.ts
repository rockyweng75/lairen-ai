import { CanActivate, createParamDecorator, ExecutionContext, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Problem } from '../common/problem';

export interface AuthUser {
  userId: string;
}

@Injectable()
export class JwtGuard implements CanActivate {
  constructor(private readonly jwt: JwtService) {}

  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest();
    const header: string | undefined = req.headers.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice(7) : undefined;
    if (!token) throw new Problem(401, '請先登入');
    try {
      const payload = this.jwt.verify<{ sub: string; typ: string }>(token);
      if (payload.typ !== 'access') throw new Error('wrong token type');
      req.user = { userId: payload.sub } satisfies AuthUser;
      return true;
    } catch {
      throw new Problem(401, '登入已過期，請重新登入');
    }
  }
}

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
  return ctx.switchToHttp().getRequest().user;
});
