import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, gt, isNull } from 'drizzle-orm';
import {
  generateInviteCode, INVITATION_STATE_MESSAGE, invitationState, inviteExpiresAt, isValidInviteCode, normalizeInviteCode,
  type InvitationDto, type InvitationPreview, type Role,
} from '@home/shared';
import { DB, Db } from '../db/db.module';
import { households, invitations, memberships, users } from '../db/schema';
import { conflict, notFound, Problem } from '../common/problem';
import { HouseholdContextService } from '../households/household-context.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';

@Injectable()
export class InvitationsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly ctx: HouseholdContextService,
    private readonly realtime: RealtimeGateway,
  ) {}

  /** 產生新邀請碼；同家庭尚未使用的舊碼立即失效 */
  async create(userId: string, role: Role): Promise<InvitationDto> {
    const c = await this.ctx.requireAdmin(userId);
    const now = new Date();
    const inv = await this.db.transaction(async (tx) => {
      await tx
        .update(invitations)
        .set({ revokedAt: now, updatedAt: now })
        .where(and(eq(invitations.householdId, c.householdId), isNull(invitations.usedAt), isNull(invitations.revokedAt)));
      let code = generateInviteCode();
      // 避免與其他家庭仍有效的碼重複
      for (let i = 0; i < 5; i++) {
        const [dup] = await tx
          .select({ id: invitations.id })
          .from(invitations)
          .where(and(eq(invitations.code, code), isNull(invitations.usedAt), isNull(invitations.revokedAt), gt(invitations.expiresAt, now)));
        if (!dup) break;
        code = generateInviteCode();
      }
      const [row] = await tx
        .insert(invitations)
        .values({ householdId: c.householdId, code, role, expiresAt: inviteExpiresAt(now), createdBy: userId })
        .returning();
      return row;
    });
    this.realtime.emitChanged(c.householdId, 'invitation', inv.id);
    return { id: inv.id, code: inv.code, role: inv.role, expiresAt: inv.expiresAt.toISOString() };
  }

  async revoke(userId: string, id: string): Promise<void> {
    const c = await this.ctx.requireAdmin(userId);
    const now = new Date();
    const [row] = await this.db
      .update(invitations)
      .set({ revokedAt: now, updatedAt: now })
      .where(and(eq(invitations.id, id), eq(invitations.householdId, c.householdId), isNull(invitations.usedAt)))
      .returning({ id: invitations.id });
    if (!row) throw notFound('找不到可撤銷的邀請');
    this.realtime.emitChanged(c.householdId, 'invitation', id);
  }

  private async findByCode(raw: string) {
    const code = normalizeInviteCode(raw);
    if (!isValidInviteCode(code)) throw new Problem(400, '邀請碼格式不正確', { code: ['邀請碼是 6 碼英數字'] });
    const [row] = await this.db
      .select({ inv: invitations, householdName: households.name })
      .from(invitations)
      .innerJoin(households, eq(households.id, invitations.householdId))
      .where(eq(invitations.code, code))
      .orderBy(desc(invitations.createdAt))
      .limit(1);
    if (!row) throw new Problem(404, '找不到這組邀請碼', { code: ['找不到這組邀請碼，請確認後再輸入'] });
    const state = invitationState(row.inv);
    if (state !== 'active') {
      throw new Problem(410, INVITATION_STATE_MESSAGE[state], { code: [INVITATION_STATE_MESSAGE[state]] });
    }
    return row;
  }

  async preview(code: string): Promise<InvitationPreview> {
    const { inv, householdName } = await this.findByCode(code);
    return { householdName, role: inv.role, expiresAt: inv.expiresAt.toISOString() };
  }

  /** 接受邀請：建立 Membership、標記已使用（單次） */
  async accept(userId: string, code: string, displayName?: string) {
    if (await this.ctx.find(userId)) throw conflict('你已經加入一個家庭了');
    const { inv, householdName } = await this.findByCode(code);
    const now = new Date();
    await this.db.transaction(async (tx) => {
      const [claimed] = await tx
        .update(invitations)
        .set({ usedAt: now, usedBy: userId, updatedAt: now })
        .where(and(eq(invitations.id, inv.id), isNull(invitations.usedAt), isNull(invitations.revokedAt)))
        .returning({ id: invitations.id });
      if (!claimed) throw new Problem(410, INVITATION_STATE_MESSAGE.used);
      await tx.insert(memberships).values({ householdId: inv.householdId, userId, role: inv.role, createdBy: userId });
      if (displayName) await tx.update(users).set({ displayName, updatedAt: now }).where(eq(users.id, userId));
    });
    await this.realtime.refreshUser(userId);
    this.realtime.emitChanged(inv.householdId, 'membership', userId);
    return { household: { id: inv.householdId, name: householdName, role: inv.role } };
  }
}
