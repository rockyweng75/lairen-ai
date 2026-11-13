import { Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { hash, verify } from '@node-rs/argon2';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { createHash, randomBytes } from 'crypto';
import type { AuthResponse, LoginInput, RegisterInput, UserDto } from '@home/shared';
import { DB, Db } from '../db/db.module';
import { refreshTokens, users } from '../db/schema';
import { conflict, Problem } from '../common/problem';

const ACCESS_TTL = '15m';
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

@Injectable()
export class AuthService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly jwt: JwtService,
  ) {}

  async register(input: RegisterInput): Promise<AuthResponse> {
    const [exists] = await this.db.select({ id: users.id }).from(users).where(eq(users.email, input.email));
    if (exists) throw new Problem(409, '這個 Email 已經註冊過了', { email: ['這個 Email 已經註冊過了'] });
    const [user] = await this.db
      .insert(users)
      .values({ email: input.email, displayName: input.displayName, passwordHash: await hash(input.password) })
      .returning();
    return this.issue(user);
  }

  async login(input: LoginInput): Promise<AuthResponse> {
    const [user] = await this.db.select().from(users).where(eq(users.email, input.email));
    if (!user || !(await verify(user.passwordHash, input.password))) {
      throw new Problem(401, 'Email 或密碼不正確');
    }
    return this.issue(user);
  }

  /** refresh token 輪替：舊的立即失效 */
  async refresh(refreshToken: string): Promise<AuthResponse> {
    const now = new Date();
    const [row] = await this.db
      .update(refreshTokens)
      .set({ revokedAt: now })
      .where(
        and(eq(refreshTokens.tokenHash, sha256(refreshToken)), isNull(refreshTokens.revokedAt), gt(refreshTokens.expiresAt, now)),
      )
      .returning();
    if (!row) throw new Problem(401, '登入已過期，請重新登入');
    const [user] = await this.db.select().from(users).where(eq(users.id, row.userId));
    return this.issue(user);
  }

  async me(userId: string): Promise<UserDto> {
    const [user] = await this.db.select().from(users).where(eq(users.id, userId));
    if (!user) throw conflict('帳號不存在');
    return toUserDto(user);
  }

  private async issue(user: typeof users.$inferSelect): Promise<AuthResponse> {
    const accessToken = this.jwt.sign({ sub: user.id, typ: 'access' }, { expiresIn: ACCESS_TTL });
    const refreshToken = randomBytes(32).toString('base64url');
    await this.db.insert(refreshTokens).values({
      userId: user.id,
      tokenHash: sha256(refreshToken),
      expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
    });
    return { accessToken, refreshToken, user: toUserDto(user) };
  }
}

export function toUserDto(u: typeof users.$inferSelect): UserDto {
  return { id: u.id, email: u.email, displayName: u.displayName };
}
