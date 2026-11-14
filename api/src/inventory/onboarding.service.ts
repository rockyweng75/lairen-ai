import { Inject, Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { randomUUID } from 'crypto';
import { ITEM_TEMPLATES, type OnboardingTasksDto } from '@home/shared';
import { DB, Db } from '../db/db.module';
import { invitations, items, locations, memberships, onboardingTasks } from '../db/schema';
import { badRequest } from '../common/problem';
import { HouseholdContextService } from '../households/household-context.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { ItemsService } from './items.service';

@Injectable()
export class OnboardingService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly ctx: HouseholdContextService,
    private readonly realtime: RealtimeGateway,
    private readonly items: ItemsService,
  ) {}

  private async row(householdId: string, userId: string): Promise<typeof onboardingTasks.$inferSelect> {
    const [r] = await this.db.select().from(onboardingTasks).where(and(eq(onboardingTasks.householdId, householdId), eq(onboardingTasks.userId, userId)));
    if (r) return r;
    const [created] = await this.db.insert(onboardingTasks).values({ householdId, userId, createdBy: userId }).onConflictDoNothing().returning();
    return created ?? (await this.row(householdId, userId));
  }

  async markDone(householdId: string, userId: string, keys: string[]) {
    const r = await this.row(householdId, userId);
    const done: string[] = Array.from(new Set([...r.done, ...keys]));
    await this.db.update(onboardingTasks).set({ done, updatedAt: new Date() }).where(eq(onboardingTasks.id, r.id));
  }

  /** 建立家庭與邀請家人由資料推得；其餘存在 OnboardingTask */
  async tasks(userId: string): Promise<OnboardingTasksDto> {
    const c = await this.ctx.require(userId);
    const r = await this.row(c.householdId, userId);
    const [{ n: memberCount }] = await this.db.select({ n: sql<number>`count(*)::int` }).from(memberships).where(and(eq(memberships.householdId, c.householdId), eq(memberships.isDeleted, false)));
    const [{ n: inviteCount }] = await this.db.select({ n: sql<number>`count(*)::int` }).from(invitations).where(eq(invitations.householdId, c.householdId));
    const [{ n: locCount }] = await this.db.select({ n: sql<number>`count(*)::int` }).from(locations).where(and(eq(locations.householdId, c.householdId), eq(locations.isDeleted, false)));
    const done = new Set(r.done);
    done.add('household');
    if (memberCount > 1 || inviteCount > 0) done.add('invite');
    if (locCount > 0) done.add('spaces');
    return { done: [...done], hidden: r.hidden };
  }

  async patch(userId: string, input: { done?: string[]; hidden?: boolean }) {
    const c = await this.ctx.require(userId);
    const r = await this.row(c.householdId, userId);
    await this.db
      .update(onboardingTasks)
      .set({ ...(input.done ? { done: Array.from(new Set([...r.done, ...input.done])) } : {}), ...(input.hidden !== undefined ? { hidden: input.hidden } : {}), updatedAt: new Date() })
      .where(eq(onboardingTasks.id, r.id));
    return this.tasks(userId);
  }

  /** 空間範本 → 第一層 Location；物品範本 → Item（數量 0、不建立批次；食品預設追蹤效期） */
  async applyTemplates(userId: string, input: { spaces: string[]; items: string[] }) {
    const c = await this.ctx.require(userId);
    const unknown = input.items.filter((k) => !ITEM_TEMPLATES.some((t) => t.key === k));
    if (unknown.length) throw badRequest('有不認得的物品範本');
    const result = await this.db.transaction(async (tx) => {
      const existing = await tx.select().from(locations).where(and(eq(locations.householdId, c.householdId), eq(locations.isDeleted, false)));
      const byName = new Map(existing.filter((l) => !l.parentId).map((l) => [l.name, l.id]));
      let order = existing.filter((l) => !l.parentId).length;
      for (const raw of input.spaces) {
        const name = raw.trim();
        if (byName.has(name)) continue;
        const id = randomUUID();
        await tx.insert(locations).values({ id, householdId: c.householdId, name, parentId: null, sortOrder: order++, createdBy: userId });
        byName.set(name, id);
      }
      const existingItems = await tx.select({ templateKey: items.templateKey, name: items.name }).from(items).where(and(eq(items.householdId, c.householdId), eq(items.isDeleted, false)));
      const created: string[] = [];
      for (const key of input.items) {
        const t = ITEM_TEMPLATES.find((x) => x.key === key)!;
        if (existingItems.some((e) => e.templateKey === key || e.name === t.name)) continue;
        const id = randomUUID();
        await tx.insert(items).values({
          id, householdId: c.householdId, name: t.name, trackingType: 'Consumable', baseUnit: t.baseUnit, conversions: t.conversions ?? [],
          trackExpiry: t.trackExpiry, defaultLocationId: byName.get(t.defaultSpace) ?? null, templateKey: key, tags: [t.group], createdBy: userId,
        });
        created.push(id);
      }
      return { locations: byName.size, items: created };
    });
    await this.markDone(c.householdId, userId, ['spaces']);
    this.realtime.emitChanged(c.householdId, 'location', 'bulk');
    this.realtime.emitChanged(c.householdId, 'item', 'bulk');
    return result;
  }

  /** 快速填數量：建立入庫批次；安全存量預設為目前數量的一半 */
  async quantities(userId: string, list: Array<{ itemId: string; quantity: number }>) {
    const c = await this.ctx.require(userId);
    for (const q of list) {
      if (q.quantity <= 0) continue;
      const [it] = await this.db.select().from(items).where(and(eq(items.id, q.itemId), eq(items.householdId, c.householdId)));
      if (!it || it.trackingType !== 'Consumable') continue;
      await this.items.addTransaction(userId, it.id, { id: randomUUID(), type: 'In', quantity: q.quantity, unit: it.baseUnit, reason: '開始使用時填寫' });
      if (it.safetyStock == null) await this.db.update(items).set({ safetyStock: Math.max(1, Math.floor(q.quantity / 2)), updatedAt: new Date() }).where(eq(items.id, it.id));
    }
    await this.markDone(c.householdId, userId, ['itemQty']);
    this.realtime.emitChanged(c.householdId, 'item', 'bulk');
    return this.tasks(userId);
  }
}
