import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { randomUUID } from 'crypto';
import { checkLocationPlacement, type LocationDto } from '@home/shared';
import { DB, Db } from '../db/db.module';
import { assets, batches, items, locations } from '../db/schema';
import { badRequest, conflict, notFound, Problem } from '../common/problem';
import { HouseholdContextService } from '../households/household-context.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { assertSameHousehold, withinRestoreWindow } from './common';
import { batchesWithRemaining } from './stock.queries';

@Injectable()
export class LocationsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly ctx: HouseholdContextService,
    private readonly realtime: RealtimeGateway,
  ) {}

  private live(householdId: string) {
    return this.db.select().from(locations).where(and(eq(locations.householdId, householdId), eq(locations.isDeleted, false)));
  }

  /** 位置上的物品：有剩餘量的批次、使用中的設備 */
  private async contents(householdId: string, locationId: string) {
    const bs = (await batchesWithRemaining(this.db, householdId, { locationId })).filter((b) => b.remaining > 0);
    const as = await this.db
      .select({ id: assets.id })
      .from(assets)
      .where(and(eq(assets.householdId, householdId), eq(assets.locationId, locationId), eq(assets.isDeleted, false)));
    return { batchIds: bs.map((b) => b.id), assetIds: as.map((a) => a.id) };
  }

  async list(userId: string): Promise<LocationDto[]> {
    const c = await this.ctx.require(userId);
    const rows = await this.live(c.householdId);
    const bs = (await batchesWithRemaining(this.db, c.householdId, {})).filter((b) => b.remaining > 0);
    const as = await this.db.select({ locationId: assets.locationId }).from(assets).where(and(eq(assets.householdId, c.householdId), eq(assets.isDeleted, false)));
    const count = new Map<string, Set<string>>();
    for (const b of bs) if (b.locationId) (count.get(b.locationId) ?? count.set(b.locationId, new Set()).get(b.locationId)!).add(b.itemId);
    const assetCount = new Map<string, number>();
    for (const a of as) if (a.locationId) assetCount.set(a.locationId, (assetCount.get(a.locationId) ?? 0) + 1);
    return rows
      .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.getTime() - b.createdAt.getTime())
      .map((r) => ({ id: r.id, name: r.name, parentId: r.parentId, sortOrder: r.sortOrder, itemCount: (count.get(r.id)?.size ?? 0) + (assetCount.get(r.id) ?? 0) }));
  }

  async create(userId: string, input: { id?: string; name: string; parentId: string | null }) {
    const c = await this.ctx.require(userId);
    const id = input.id ?? randomUUID();
    const [existing] = await this.db.select().from(locations).where(eq(locations.id, id));
    if (assertSameHousehold(existing, c.householdId)) return existing;
    const nodes = await this.live(c.householdId);
    const err = checkLocationPlacement(nodes, { name: input.name, parentId: input.parentId });
    if (err) throw badRequest(err, { name: [err] });
    const siblings = nodes.filter((n) => (n.parentId ?? null) === (input.parentId ?? null));
    const [row] = await this.db
      .insert(locations)
      .values({ id, householdId: c.householdId, name: input.name.trim(), parentId: input.parentId, sortOrder: siblings.length, createdBy: userId })
      .returning();
    this.realtime.emitChanged(c.householdId, 'location', id);
    return row;
  }

  async update(userId: string, id: string, input: { name?: string; parentId?: string | null; sortOrder?: number }) {
    const c = await this.ctx.require(userId);
    const nodes = await this.live(c.householdId);
    const cur = nodes.find((n) => n.id === id);
    if (!cur) throw notFound('找不到這個位置');
    const next = { id, name: input.name ?? cur.name, parentId: input.parentId === undefined ? cur.parentId : input.parentId };
    const err = checkLocationPlacement(nodes, next);
    if (err) throw badRequest(err, { [input.parentId !== undefined ? 'parentId' : 'name']: [err] });
    const [row] = await this.db
      .update(locations)
      .set({ name: next.name.trim(), parentId: next.parentId, ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}), updatedAt: new Date() })
      .where(eq(locations.id, id))
      .returning();
    this.realtime.emitChanged(c.householdId, 'location', id);
    return row;
  }

  /** 有子位置不能刪；有物品需指定搬移目標（單一交易，operationId 供復原） */
  async remove(userId: string, id: string, moveItemsTo?: string) {
    const c = await this.ctx.require(userId);
    const nodes = await this.live(c.householdId);
    if (!nodes.some((n) => n.id === id)) throw notFound('找不到這個位置');
    if (nodes.some((n) => n.parentId === id)) throw conflict('這個位置底下還有其他位置，請先搬移或刪除');
    const { batchIds, assetIds } = await this.contents(c.householdId, id);
    const hasItems = batchIds.length + assetIds.length > 0;
    if (hasItems && !moveItemsTo) {
      throw new Problem(409, `這個位置還有 ${batchIds.length + assetIds.length} 項物品，請選擇要搬到哪裡`, { moveItemsTo: ['請選擇搬移目標'] }, 'location-has-items');
    }
    if (moveItemsTo && (moveItemsTo === id || !nodes.some((n) => n.id === moveItemsTo))) throw badRequest('搬移目標不正確');
    const now = new Date();
    await this.db.transaction(async (tx) => {
      if (moveItemsTo) {
        if (batchIds.length) await tx.update(batches).set({ locationId: moveItemsTo, updatedAt: now }).where(inArray(batches.id, batchIds));
        if (assetIds.length) await tx.update(assets).set({ locationId: moveItemsTo, updatedAt: now }).where(inArray(assets.id, assetIds));
        await tx
          .update(items)
          .set({ defaultLocationId: moveItemsTo, updatedAt: now })
          .where(and(eq(items.householdId, c.householdId), eq(items.defaultLocationId, id)));
      }
      await tx.update(locations).set({ isDeleted: true, updatedAt: now }).where(eq(locations.id, id));
    });
    this.realtime.emitChanged(c.householdId, 'location', id);
    return { moved: batchIds.length + assetIds.length };
  }

  /** 復原刪除（10 分鐘內；搬走的物品留在新位置） */
  async restore(userId: string, id: string) {
    const c = await this.ctx.require(userId);
    const [row] = await this.db.select().from(locations).where(and(eq(locations.id, id), eq(locations.householdId, c.householdId), eq(locations.isDeleted, true)));
    if (!row || !withinRestoreWindow(row.updatedAt)) throw notFound('已超過復原時間');
    const nodes = await this.live(c.householdId);
    if (row.parentId && !nodes.some((n) => n.id === row.parentId)) throw conflict('上層位置已不存在，無法復原');
    if (nodes.some((n) => (n.parentId ?? null) === (row.parentId ?? null) && n.name.trim().toLowerCase() === row.name.trim().toLowerCase())) {
      throw conflict('同一層已經有相同名稱的位置');
    }
    await this.db.update(locations).set({ isDeleted: false, updatedAt: new Date() }).where(eq(locations.id, id));
    this.realtime.emitChanged(c.householdId, 'location', id);
  }
}
