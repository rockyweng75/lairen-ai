import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import type { Role } from '@home/shared';
import { DB, Db } from '../db/db.module';
import { memberships } from '../db/schema';
import { forbidden, Problem } from '../common/problem';

export interface HouseholdContext {
  householdId: string;
  membershipId: string;
  role: Role;
}

/** 多租戶：依 Membership 取得 HouseholdId，所有查詢以此過濾 */
@Injectable()
export class HouseholdContextService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async find(userId: string): Promise<HouseholdContext | null> {
    const [m] = await this.db
      .select()
      .from(memberships)
      .where(and(eq(memberships.userId, userId), eq(memberships.isDeleted, false)))
      .limit(1);
    return m ? { householdId: m.householdId, membershipId: m.id, role: m.role } : null;
  }

  async require(userId: string): Promise<HouseholdContext> {
    const ctx = await this.find(userId);
    if (!ctx) throw new Problem(409, '你還沒有加入家庭', undefined, 'no-household');
    return ctx;
  }

  async requireAdmin(userId: string): Promise<HouseholdContext> {
    const ctx = await this.require(userId);
    if (ctx.role !== 'Admin') throw forbidden('只有管理者可以執行這個動作');
    return ctx;
  }
}
