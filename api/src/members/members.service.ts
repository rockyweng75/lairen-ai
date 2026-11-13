import { Inject, Injectable } from '@nestjs/common';
import { and, eq, gt } from 'drizzle-orm';
import { checkAdminRetention, type MemberDto, type MembershipChange, type Role } from '@home/shared';
import { DB, Db } from '../db/db.module';
import { households, memberships, users } from '../db/schema';
import { conflict, notFound } from '../common/problem';
import { HouseholdContextService } from '../households/household-context.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';

export const RESTORE_WINDOW_MS = 10 * 60 * 1000;

@Injectable()
export class MembersService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly ctx: HouseholdContextService,
    private readonly realtime: RealtimeGateway,
  ) {}

  private active(householdId: string) {
    return this.db
      .select({ m: memberships, displayName: users.displayName, email: users.email })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(and(eq(memberships.householdId, householdId), eq(memberships.isDeleted, false)))
      .orderBy(memberships.createdAt);
  }

  async list(userId: string): Promise<MemberDto[]> {
    const c = await this.ctx.require(userId);
    const rows = await this.active(c.householdId);
    return rows.map((r) => ({
      id: r.m.id, userId: r.m.userId, displayName: r.displayName, email: r.email, role: r.m.role, isMe: r.m.userId === userId,
    }));
  }

  /** 檢查管理者保留規則；回傳目標 membership */
  private async guard(householdId: string, membershipId: string, change: (targetUserId: string) => MembershipChange) {
    const rows = await this.active(householdId);
    const target = rows.find((r) => r.m.id === membershipId);
    if (!target) throw notFound('找不到這位成員');
    const reason = checkAdminRetention(rows.map((r) => ({ userId: r.m.userId, role: r.m.role })), change(target.m.userId));
    if (reason) throw conflict(reason);
    return { target: target.m, count: rows.length };
  }

  async changeRole(userId: string, membershipId: string, role: Role) {
    const c = await this.ctx.requireAdmin(userId);
    await this.guard(c.householdId, membershipId, (uid) => ({ kind: 'changeRole', userId: uid, role }));
    await this.db.update(memberships).set({ role, updatedAt: new Date() }).where(eq(memberships.id, membershipId));
    this.realtime.emitChanged(c.householdId, 'membership', membershipId);
    return { id: membershipId, role };
  }

  /** 移除成員：軟刪除，10 分鐘內可復原 */
  async remove(userId: string, membershipId: string) {
    const c = await this.ctx.requireAdmin(userId);
    if (membershipId === c.membershipId) throw conflict('要離開家庭請使用「離開家庭」');
    const { target } = await this.guard(c.householdId, membershipId, (uid) => ({ kind: 'remove', userId: uid }));
    await this.db.update(memberships).set({ isDeleted: true, updatedAt: new Date() }).where(eq(memberships.id, membershipId));
    // 先通知（含被移除的人，讓他的 App 回到開始設定），再重新分房
    this.realtime.emitChanged(c.householdId, 'membership', membershipId);
    await this.realtime.refreshUser(target.userId);
  }

  async restore(userId: string, membershipId: string) {
    const c = await this.ctx.requireAdmin(userId);
    const [m] = await this.db
      .select()
      .from(memberships)
      .where(
        and(
          eq(memberships.id, membershipId),
          eq(memberships.householdId, c.householdId),
          eq(memberships.isDeleted, true),
          gt(memberships.updatedAt, new Date(Date.now() - RESTORE_WINDOW_MS)),
        ),
      );
    if (!m) throw notFound('已超過復原時間');
    if (await this.ctx.find(m.userId)) throw conflict('這位成員已加入其他家庭，無法復原');
    await this.db.update(memberships).set({ isDeleted: false, updatedAt: new Date() }).where(eq(memberships.id, membershipId));
    await this.realtime.refreshUser(m.userId);
    this.realtime.emitChanged(c.householdId, 'membership', membershipId);
  }

  async leave(userId: string) {
    const c = await this.ctx.require(userId);
    const { count } = await this.guard(c.householdId, c.membershipId, (uid) => ({ kind: 'leave', userId: uid }));
    const now = new Date();
    await this.db.transaction(async (tx) => {
      await tx.update(memberships).set({ isDeleted: true, updatedAt: now }).where(eq(memberships.id, c.membershipId));
      // 最後一位成員離開：家庭封存（軟刪除）
      if (count === 1) await tx.update(households).set({ isDeleted: true, updatedAt: now }).where(eq(households.id, c.householdId));
    });
    await this.realtime.refreshUser(userId);
    this.realtime.emitChanged(c.householdId, 'membership', c.membershipId);
  }

}
