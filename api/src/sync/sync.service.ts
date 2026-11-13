import { Inject, Injectable } from '@nestjs/common';
import { and, eq, gt } from 'drizzle-orm';
import type { SyncResponse } from '@home/shared';
import { DB, Db } from '../db/db.module';
import { householdModules, households, invitations, memberships, users } from '../db/schema';
import { badRequest } from '../common/problem';
import { HouseholdContextService } from '../households/household-context.service';

/** 游標往回重疊的時間，避免同時提交的交易被漏掉；用戶端以 id upsert，重複無害 */
export const CURSOR_OVERLAP_MS = 5000;

@Injectable()
export class SyncService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly ctx: HouseholdContextService,
  ) {}

  async changes(userId: string, since?: string): Promise<SyncResponse> {
    const c = await this.ctx.require(userId);
    const from = since ? new Date(since) : new Date(0);
    if (Number.isNaN(from.getTime())) throw badRequest('since 格式不正確');
    const startedAt = Date.now();
    const hid = c.householdId;

    const [hh, ms, mods, invs] = await Promise.all([
      this.db.select().from(households).where(and(eq(households.id, hid), gt(households.updatedAt, from))),
      this.db
        .select({ m: memberships, displayName: users.displayName })
        .from(memberships)
        .innerJoin(users, eq(users.id, memberships.userId))
        .where(and(eq(memberships.householdId, hid), gt(memberships.updatedAt, from))),
      this.db.select().from(householdModules).where(and(eq(householdModules.householdId, hid), gt(householdModules.updatedAt, from))),
      c.role === 'Admin'
        ? this.db.select().from(invitations).where(and(eq(invitations.householdId, hid), gt(invitations.updatedAt, from)))
        : Promise.resolve([]),
    ]);

    const iso = (d: Date) => d.toISOString();
    return {
      cursor: new Date(Math.max(from.getTime(), startedAt - CURSOR_OVERLAP_MS)).toISOString(),
      changes: {
        household: hh.map((h) => ({ id: h.id, name: h.name, updatedAt: iso(h.updatedAt), isDeleted: h.isDeleted })),
        membership: ms.map(({ m, displayName }) => ({
          id: m.id, userId: m.userId, displayName, role: m.role, updatedAt: iso(m.updatedAt), isDeleted: m.isDeleted,
        })),
        module: mods.map((r) => ({
          id: r.id, key: r.moduleKey, isEnabled: r.isEnabled, sortOrder: r.sortOrder, updatedAt: iso(r.updatedAt), isDeleted: r.isDeleted,
        })),
        invitation: invs.map((r) => ({
          id: r.id, code: r.code, role: r.role, expiresAt: iso(r.expiresAt), usedAt: r.usedAt && iso(r.usedAt),
          revokedAt: r.revokedAt && iso(r.revokedAt), updatedAt: iso(r.updatedAt), isDeleted: r.isDeleted,
        })),
      },
    };
  }
}
