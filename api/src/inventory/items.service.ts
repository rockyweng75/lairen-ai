import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { randomUUID } from 'crypto';
import {
  allocateUse, missingDocuments, toBase, validateConversions,
  type AssetDto, type CreateItemInput, type CreateTransactionInput, type ItemDetailDto, type ItemDto, type TransactionDto,
} from '@home/shared';
import { DB, Db } from '../db/db.module';
import { assetDocuments, assets, batches, items, locations, maintenanceSchedules, stockTransactions, users } from '../db/schema';
import { badRequest, conflict, conflictWithServer, notFound, Problem } from '../common/problem';
import { HouseholdContextService } from '../households/household-context.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { assertSameHousehold, withinRestoreWindow } from './common';
import { batchesWithRemaining, DbOrTx, stockByItem } from './stock.queries';

type ItemRow = typeof items.$inferSelect;
type AssetRow = typeof assets.$inferSelect;

export function toAssetDto(a: AssetRow): AssetDto {
  return {
    id: a.id, itemId: a.itemId, locationId: a.locationId, serialNumber: a.serialNumber, purchaseDate: a.purchaseDate,
    warrantyUntil: a.warrantyUntil, status: a.status,
  };
}

@Injectable()
export class ItemsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly ctx: HouseholdContextService,
    private readonly realtime: RealtimeGateway,
  ) {}

  private async assertLocation(db: DbOrTx, householdId: string, id: string | null | undefined) {
    if (!id) return;
    const [l] = await db.select({ id: locations.id }).from(locations).where(and(eq(locations.id, id), eq(locations.householdId, householdId), eq(locations.isDeleted, false)));
    if (!l) throw badRequest('找不到這個位置', { locationId: ['找不到這個位置'] });
  }

  private async toDtos(householdId: string, rows: ItemRow[]): Promise<ItemDto[]> {
    const ids = rows.map((r) => r.id);
    const stock = await stockByItem(this.db, householdId, ids);
    const assetRows = ids.length ? await this.db.select().from(assets).where(and(inArray(assets.itemId, ids), eq(assets.isDeleted, false))) : [];
    const assetIds = assetRows.map((a) => a.id);
    const docs = assetIds.length
      ? await this.db.select({ assetId: assetDocuments.assetId, type: assetDocuments.type }).from(assetDocuments).where(and(inArray(assetDocuments.assetId, assetIds), eq(assetDocuments.isDeleted, false)))
      : [];
    const sched = assetIds.length
      ? await this.db.select({ assetId: maintenanceSchedules.assetId, nextDueAt: maintenanceSchedules.nextDueAt }).from(maintenanceSchedules).where(and(inArray(maintenanceSchedules.assetId, assetIds), eq(maintenanceSchedules.isDeleted, false)))
      : [];
    return rows.map((r) => {
      const asset = assetRows.find((a) => a.itemId === r.id) ?? null;
      const dto: ItemDto = {
        id: r.id, name: r.name, trackingType: r.trackingType, baseUnit: r.baseUnit, conversions: r.conversions,
        safetyStock: r.safetyStock, trackExpiry: r.trackExpiry, defaultLocationId: r.defaultLocationId, tags: r.tags, note: r.note,
        stock: stock.get(r.id) ?? 0, updatedAt: r.updatedAt.toISOString(),
      };
      if (r.trackingType === 'Asset') {
        dto.asset = asset ? toAssetDto(asset) : null;
        dto.missingDocuments = asset ? missingDocuments(docs.filter((d) => d.assetId === asset.id).map((d) => d.type)) : [];
        const due = sched.filter((s) => s.assetId === asset?.id).map((s) => s.nextDueAt).sort();
        dto.nextDueAt = due[0] ?? null;
      }
      return dto;
    });
  }

  async list(userId: string, q: { type?: 'Consumable' | 'Asset'; q?: string; locationId?: string }): Promise<ItemDto[]> {
    const c = await this.ctx.require(userId);
    const term = q.q?.trim();
    let rows = await this.db
      .select()
      .from(items)
      .where(
        and(
          eq(items.householdId, c.householdId),
          eq(items.isDeleted, false),
          q.type ? eq(items.trackingType, q.type) : undefined,
          term ? or(ilike(items.name, `%${term}%`), sql`exists (select 1 from unnest(${items.tags}) t where t ilike ${'%' + term + '%'})`) : undefined,
        ),
      )
      .orderBy(items.name);
    if (q.locationId) {
      const bs = (await batchesWithRemaining(this.db, c.householdId, { locationId: q.locationId })).filter((b) => b.remaining > 0);
      const as = await this.db.select({ itemId: assets.itemId }).from(assets).where(and(eq(assets.locationId, q.locationId), eq(assets.isDeleted, false)));
      const ids = new Set([...bs.map((b) => b.itemId), ...as.map((a) => a.itemId)]);
      rows = rows.filter((r) => ids.has(r.id) || r.defaultLocationId === q.locationId);
    }
    return this.toDtos(c.householdId, rows);
  }

  private async getRow(householdId: string, id: string) {
    const [row] = await this.db.select().from(items).where(and(eq(items.id, id), eq(items.householdId, householdId), eq(items.isDeleted, false)));
    if (!row) throw notFound('找不到這個物品');
    return row;
  }

  async detail(userId: string, id: string): Promise<ItemDetailDto> {
    const c = await this.ctx.require(userId);
    const row = await this.getRow(c.householdId, id);
    const [dto] = await this.toDtos(c.householdId, [row]);
    const bs = await batchesWithRemaining(this.db, c.householdId, { itemId: id });
    return {
      ...dto,
      batches: bs
        .filter((b) => b.remaining > 0)
        .map((b) => ({ id: b.id, itemId: b.itemId, locationId: b.locationId, expiryDate: b.expiryDate, expirySource: b.expirySource, remaining: b.remaining, createdAt: b.createdAt.toISOString() })),
      transactions: await this.transactions(c.householdId, id),
    };
  }

  async transactions(householdId: string, itemId: string, limit = 50): Promise<TransactionDto[]> {
    const rows = await this.db
      .select({ t: stockTransactions, name: users.displayName })
      .from(stockTransactions)
      .leftJoin(users, eq(users.id, stockTransactions.createdBy))
      .where(and(eq(stockTransactions.householdId, householdId), eq(stockTransactions.itemId, itemId), eq(stockTransactions.isDeleted, false)))
      .orderBy(desc(stockTransactions.createdAt))
      .limit(limit);
    return rows.map(({ t, name }) => ({
      id: t.id, itemId: t.itemId, batchId: t.batchId, type: t.type, quantityBase: t.quantityBase, inputQuantity: t.inputQuantity,
      inputUnit: t.inputUnit, reason: t.reason, sourceMessageId: t.sourceMessageId, assetEventId: t.assetEventId,
      createdAt: t.createdAt.toISOString(), createdBy: t.createdBy, createdByName: name,
    }));
  }

  async create(userId: string, input: CreateItemInput): Promise<ItemDto> {
    const c = await this.ctx.require(userId);
    const id = input.id ?? randomUUID();
    const [existing] = await this.db.select().from(items).where(eq(items.id, id));
    if (assertSameHousehold(existing, c.householdId)) return (await this.toDtos(c.householdId, [existing!]))[0];
    await this.assertLocation(this.db, c.householdId, input.defaultLocationId);

    await this.db.transaction(async (tx) => {
      if (input.trackingType === 'Consumable') {
        const err = validateConversions(input.baseUnit, input.conversions);
        if (err) throw badRequest(err, { conversions: [err] });
        await tx.insert(items).values({
          id, householdId: c.householdId, name: input.name, trackingType: 'Consumable', baseUnit: input.baseUnit, conversions: input.conversions,
          safetyStock: input.safetyStock ?? null, trackExpiry: input.trackExpiry, defaultLocationId: input.defaultLocationId ?? null,
          tags: input.tags, note: input.note ?? null, createdBy: userId,
        });
        if (input.initial) {
          await this.receive(tx, c.householdId, userId, { id: randomUUID(), ...input.initial, type: 'In' }, {
            id, baseUnit: input.baseUnit, conversions: input.conversions, defaultLocationId: input.defaultLocationId ?? null, trackExpiry: input.trackExpiry,
          });
        }
      } else {
        await this.assertLocation(tx, c.householdId, input.asset.locationId);
        await tx.insert(items).values({
          id, householdId: c.householdId, name: input.name, trackingType: 'Asset', baseUnit: '台', conversions: [],
          defaultLocationId: input.defaultLocationId ?? input.asset.locationId ?? null, tags: input.tags, note: input.note ?? null, createdBy: userId,
        });
        await tx.insert(assets).values({
          id: input.asset.id ?? randomUUID(), householdId: c.householdId, itemId: id, locationId: input.asset.locationId ?? input.defaultLocationId ?? null,
          serialNumber: input.asset.serialNumber ?? null, purchaseDate: input.asset.purchaseDate ?? null, warrantyUntil: input.asset.warrantyUntil ?? null,
          createdBy: userId,
        });
      }
    });
    this.realtime.emitChanged(c.householdId, 'item', id);
    return (await this.toDtos(c.householdId, [await this.getRow(c.householdId, id)]))[0];
  }

  async update(userId: string, id: string, input: Partial<Omit<ItemRow, 'id'>> & { baseUpdatedAt?: string }) {
    const c = await this.ctx.require(userId);
    const row = await this.getRow(c.householdId, id);
    // 樂觀鎖：保留伺服器版並回傳兩版給用戶端提示
    if (input.baseUpdatedAt && new Date(input.baseUpdatedAt).getTime() !== row.updatedAt.getTime()) {
      const [server] = await this.toDtos(c.householdId, [row]);
      throw conflictWithServer('這個物品剛被其他家人修改過', server);
    }
    if (input.conversions || input.baseUnit) {
      const err = validateConversions(input.baseUnit ?? row.baseUnit, input.conversions ?? row.conversions);
      if (err) throw badRequest(err, { conversions: [err] });
    }
    if (row.trackingType === 'Asset' && (input.baseUnit || input.conversions || input.safetyStock !== undefined || input.trackExpiry !== undefined)) {
      throw badRequest('設備沒有單位與庫存設定');
    }
    await this.assertLocation(this.db, c.householdId, input.defaultLocationId);
    const { baseUpdatedAt: _b, ...patch } = input;
    await this.db.update(items).set({ ...patch, updatedAt: new Date() }).where(eq(items.id, id));
    this.realtime.emitChanged(c.householdId, 'item', id);
    return (await this.toDtos(c.householdId, [await this.getRow(c.householdId, id)]))[0];
  }

  /** 軟刪除物品（批次、設備一併隱藏），10 分鐘內可復原 */
  async remove(userId: string, id: string) {
    const c = await this.ctx.require(userId);
    await this.getRow(c.householdId, id);
    const now = new Date();
    await this.db.update(items).set({ isDeleted: true, updatedAt: now }).where(eq(items.id, id));
    this.realtime.emitChanged(c.householdId, 'item', id);
  }

  async restore(userId: string, id: string) {
    const c = await this.ctx.require(userId);
    const [row] = await this.db.select().from(items).where(and(eq(items.id, id), eq(items.householdId, c.householdId), eq(items.isDeleted, true)));
    if (!row || !withinRestoreWindow(row.updatedAt)) throw notFound('已超過復原時間');
    await this.db.update(items).set({ isDeleted: false, updatedAt: new Date() }).where(eq(items.id, id));
    this.realtime.emitChanged(c.householdId, 'item', id);
  }

  // ── 庫存異動 ─────────────────────────────────────────

  /** 入庫：建立新批次與 In 異動 */
  private async receive(
    tx: DbOrTx,
    householdId: string,
    userId: string,
    input: { id: string; batchId?: string; quantity: number; unit: string; locationId?: string | null; expiryDate?: string | null; reason?: string | null; sourceMessageId?: string | null; type: 'In' },
    item: Pick<ItemRow, 'id' | 'baseUnit' | 'conversions' | 'defaultLocationId' | 'trackExpiry'>,
  ) {
    const qty = toBase(input.quantity, item.baseUnit, item.conversions, input.unit);
    if (qty === null) throw badRequest(`沒有「${input.unit}」這個單位`, { unit: [`沒有「${input.unit}」這個單位`] });
    if (qty <= 0) throw badRequest('入庫數量需大於 0', { quantity: ['入庫數量需大於 0'] });
    await this.assertLocation(tx, householdId, input.locationId);
    const batchId = input.batchId ?? randomUUID();
    await tx.insert(batches).values({
      id: batchId, householdId, itemId: item.id, locationId: input.locationId ?? item.defaultLocationId,
      expiryDate: item.trackExpiry ? input.expiryDate ?? null : null, expirySource: item.trackExpiry && input.expiryDate ? 'Manual' : null, createdBy: userId,
    });
    await tx.insert(stockTransactions).values({
      id: input.id, householdId, itemId: item.id, batchId, type: 'In', quantityBase: qty, inputQuantity: input.quantity, inputUnit: input.unit,
      reason: input.reason ?? null, sourceMessageId: input.sourceMessageId ?? null, operationId: input.id, createdBy: userId,
    });
    return { batchId, quantityBase: qty };
  }

  /** In / Use / Discard / Adjust；Use、Discard 依 FEFO 扣批次（可能拆成多筆，共用 operationId = 用戶端 id） */
  async addTransaction(userId: string, itemId: string, input: CreateTransactionInput, opts: { assetEventId?: string; tx?: DbOrTx } = {}) {
    const c = await this.ctx.require(userId);
    const id = input.id ?? randomUUID();
    const db = opts.tx ?? this.db;
    const [dup] = await db.select().from(stockTransactions).where(eq(stockTransactions.id, id));
    if (assertSameHousehold(dup, c.householdId)) return { operationId: dup!.operationId ?? id, duplicated: true };
    const [item] = await db.select().from(items).where(and(eq(items.id, itemId), eq(items.householdId, c.householdId), eq(items.isDeleted, false)));
    if (!item) throw notFound('找不到這個物品');
    if (item.trackingType !== 'Consumable') throw badRequest('設備沒有庫存異動，請改用設備事件');

    const run = async (tx: DbOrTx) => {
      if (input.type === 'In') {
        if (input.quantity < 0) throw badRequest('入庫數量需大於 0', { quantity: ['入庫數量需大於 0'] });
        await this.receive(tx, c.householdId, userId, { ...input, id, type: 'In' }, item);
        return;
      }
      const qty = toBase(Math.abs(input.quantity), item.baseUnit, item.conversions, input.unit);
      if (qty === null) throw badRequest(`沒有「${input.unit}」這個單位`, { unit: [`沒有「${input.unit}」這個單位`] });
      const bs = await batchesWithRemaining(tx, c.householdId, { itemId });
      const base = { householdId: c.householdId, itemId, inputUnit: input.unit, reason: input.reason ?? null, sourceMessageId: input.sourceMessageId ?? null, assetEventId: opts.assetEventId ?? null, operationId: id, createdBy: userId };

      if (input.type === 'Adjust') {
        // 盤點調整：正數加到指定或最新批次，負數依 FEFO 扣
        if (input.quantity > 0) {
          const target = input.batchId ? bs.find((b) => b.id === input.batchId) : [...bs].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
          if (!target) {
            await this.receive(tx, c.householdId, userId, { ...input, id, type: 'In' }, item);
            await tx.update(stockTransactions).set({ type: 'Adjust' }).where(eq(stockTransactions.id, id));
            return;
          }
          await tx.insert(stockTransactions).values({ ...base, id, batchId: target.id, type: 'Adjust', quantityBase: qty, inputQuantity: input.quantity });
          return;
        }
      }
      const plan = allocateUse(
        bs.map((b) => ({ id: b.id, expiryDate: b.expiryDate, createdAt: b.createdAt.toISOString(), remaining: b.remaining })),
        qty,
        input.batchId,
      );
      if (!plan) {
        const have = bs.filter((b) => !input.batchId || b.id === input.batchId).reduce((s, b) => s + Math.max(0, b.remaining), 0);
        throw new Problem(409, `庫存不足，目前只有 ${have} ${item.baseUnit}`, { quantity: [`庫存不足，目前只有 ${have} ${item.baseUnit}`] }, 'insufficient-stock');
      }
      const type: 'Use' | 'Discard' | 'Adjust' = input.type;
      await tx.insert(stockTransactions).values(
        plan.map((p, i) => ({
          ...base, id: i === 0 ? id : randomUUID(), batchId: p.batchId, type, quantityBase: -p.quantity,
          inputQuantity: i === 0 ? -Math.abs(input.quantity) : 0,
        })),
      );
    };

    if (opts.tx) await run(opts.tx);
    else await this.db.transaction(run);
    this.realtime.emitChanged(c.householdId, 'stock', itemId);
    return { operationId: id, duplicated: false };
  }

  /** 復原一次異動（同 operationId 全部撤銷，10 分鐘內） */
  async undoTransaction(userId: string, id: string) {
    const c = await this.ctx.require(userId);
    const [t] = await this.db.select().from(stockTransactions).where(and(eq(stockTransactions.id, id), eq(stockTransactions.householdId, c.householdId)));
    if (!t || t.isDeleted) throw notFound('找不到這筆異動');
    if (!withinRestoreWindow(t.createdAt)) throw conflict('已超過復原時間');
    const op = t.operationId ?? t.id;
    const now = new Date();
    await this.db.transaction(async (tx) => {
      await tx.update(stockTransactions).set({ isDeleted: true, updatedAt: now }).where(and(eq(stockTransactions.householdId, c.householdId), or(eq(stockTransactions.operationId, op), eq(stockTransactions.id, op))));
      // 入庫產生的批次一併隱藏
      if (t.type === 'In') await tx.update(batches).set({ isDeleted: true, updatedAt: now }).where(eq(batches.id, t.batchId));
    });
    this.realtime.emitChanged(c.householdId, 'stock', t.itemId);
  }

  async updateBatch(userId: string, id: string, input: { expiryDate?: string | null; expirySource?: 'Manual' | 'AiOcr' | null; locationId?: string }) {
    const c = await this.ctx.require(userId);
    const [b] = await this.db.select().from(batches).where(and(eq(batches.id, id), eq(batches.householdId, c.householdId), eq(batches.isDeleted, false)));
    if (!b) throw notFound('找不到這個批次');
    await this.assertLocation(this.db, c.householdId, input.locationId);
    const patch: Partial<typeof batches.$inferInsert> = { updatedAt: new Date() };
    if (input.expiryDate !== undefined) {
      patch.expiryDate = input.expiryDate;
      patch.expirySource = input.expiryDate ? input.expirySource ?? 'Manual' : null;
    }
    if (input.locationId) patch.locationId = input.locationId;
    const [row] = await this.db.update(batches).set(patch).where(eq(batches.id, id)).returning();
    this.realtime.emitChanged(c.householdId, 'batch', id);
    return row;
  }
}
