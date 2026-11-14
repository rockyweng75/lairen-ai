import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { randomUUID } from 'crypto';
import { nextDueAt as calcNextDue, statusAfterEvent, todayTaipei, type AssetDetailDto, type DocumentDto } from '@home/shared';
import { DB, Db } from '../db/db.module';
import { assetDocuments, assetEvents, assets, items, maintenanceSchedules } from '../db/schema';
import { badRequest, notFound } from '../common/problem';
import { HouseholdContextService } from '../households/household-context.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { assertSameHousehold, withinRestoreWindow } from './common';
import { FilesService } from './files.service';
import { ItemsService, toAssetDto } from './items.service';

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'];
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

@Injectable()
export class AssetsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly ctx: HouseholdContextService,
    private readonly realtime: RealtimeGateway,
    private readonly items: ItemsService,
    private readonly files: FilesService,
  ) {}

  private async getAsset(householdId: string, id: string) {
    const [a] = await this.db.select().from(assets).where(and(eq(assets.id, id), eq(assets.householdId, householdId), eq(assets.isDeleted, false)));
    if (!a) throw notFound('找不到這個設備');
    return a;
  }

  private toDocDto(d: typeof assetDocuments.$inferSelect, baseUrl: string): DocumentDto {
    const url = this.files.signedUrl(d.storageKey, baseUrl);
    return { id: d.id, assetId: d.assetId, type: d.type, note: d.note, takenAt: d.takenAt.toISOString(), url, thumbnailUrl: url };
  }

  async detail(userId: string, itemId: string, baseUrl: string): Promise<AssetDetailDto> {
    const c = await this.ctx.require(userId);
    const base = await this.items.detail(userId, itemId);
    if (base.trackingType !== 'Asset' || !base.asset) throw badRequest('這不是設備');
    const assetId = base.asset.id;
    const [events, schedules, docs] = await Promise.all([
      this.db.select().from(assetEvents).where(and(eq(assetEvents.assetId, assetId), eq(assetEvents.isDeleted, false))).orderBy(desc(assetEvents.eventDate), desc(assetEvents.createdAt)),
      this.db.select().from(maintenanceSchedules).where(and(eq(maintenanceSchedules.assetId, assetId), eq(maintenanceSchedules.isDeleted, false))),
      this.db.select().from(assetDocuments).where(and(eq(assetDocuments.assetId, assetId), eq(assetDocuments.householdId, c.householdId), eq(assetDocuments.isDeleted, false))).orderBy(desc(assetDocuments.takenAt)),
    ]);
    const { batches: _b, transactions: _t, ...dto } = base;
    return {
      ...dto,
      events: events.map((e) => ({ id: e.id, assetId: e.assetId, type: e.type, eventDate: e.eventDate, description: e.description, cost: e.cost, income: e.income, sourceMessageId: e.sourceMessageId, createdAt: e.createdAt.toISOString() })),
      schedules: schedules.map((s) => ({ id: s.id, assetId: s.assetId, type: s.type, title: s.title, consumableItemId: s.consumableItemId, intervalDays: s.intervalDays, lastDoneAt: s.lastDoneAt, nextDueAt: s.nextDueAt })),
      documents: docs.map((d) => this.toDocDto(d, baseUrl)),
    };
  }

  async update(userId: string, assetId: string, input: { locationId?: string | null; serialNumber?: string | null; purchaseDate?: string | null; warrantyUntil?: string | null }) {
    const c = await this.ctx.require(userId);
    await this.getAsset(c.householdId, assetId);
    const [row] = await this.db.update(assets).set({ ...input, updatedAt: new Date() }).where(eq(assets.id, assetId)).returning();
    this.realtime.emitChanged(c.householdId, 'asset', assetId);
    return toAssetDto(row);
  }

  /**
   * 新增事件：保養完成推算下次日期；更換耗材扣庫存（Use，記錄 AssetEventId）；丟棄／轉賣改狀態並保留紀錄。
   */
  async addEvent(
    userId: string,
    assetId: string,
    input: {
      id?: string; type: 'Repair' | 'Maintenance' | 'ConsumableReplace' | 'Dispose' | 'Sell'; eventDate: string; description: string;
      cost?: number | null; income?: number | null; scheduleId?: string; consumableItemId?: string; consumableQuantity?: number; sourceMessageId?: string | null;
    },
  ) {
    const c = await this.ctx.require(userId);
    const asset = await this.getAsset(c.householdId, assetId);
    const id = input.id ?? randomUUID();
    const [dup] = await this.db.select().from(assetEvents).where(eq(assetEvents.id, id));
    if (assertSameHousehold(dup, c.householdId)) return { id };
    await this.db.transaction(async (tx) => {
      await tx.insert(assetEvents).values({
        id, householdId: c.householdId, assetId, type: input.type, eventDate: input.eventDate, description: input.description,
        cost: input.cost ?? null, income: input.income ?? null, sourceMessageId: input.sourceMessageId ?? null, createdBy: userId,
      });
      const status = statusAfterEvent(asset.status, input.type);
      if (status !== asset.status) await tx.update(assets).set({ status, updatedAt: new Date() }).where(eq(assets.id, assetId));
      if (input.scheduleId) {
        const [s] = await tx.select().from(maintenanceSchedules).where(and(eq(maintenanceSchedules.id, input.scheduleId), eq(maintenanceSchedules.assetId, assetId)));
        if (!s) throw badRequest('找不到這個保養排程');
        await tx
          .update(maintenanceSchedules)
          .set({ lastDoneAt: input.eventDate, nextDueAt: calcNextDue(input.eventDate, s.intervalDays), updatedAt: new Date() })
          .where(eq(maintenanceSchedules.id, s.id));
      }
      if (input.type === 'ConsumableReplace' && input.consumableItemId) {
        const [ci] = await tx.select().from(items).where(and(eq(items.id, input.consumableItemId), eq(items.householdId, c.householdId)));
        if (!ci) throw badRequest('找不到這個耗材');
        await this.items.addTransaction(
          userId,
          ci.id,
          { id: randomUUID(), type: 'Use', quantity: input.consumableQuantity ?? 1, unit: ci.baseUnit, reason: '設備更換耗材' },
          { assetEventId: id, tx },
        );
      }
    });
    this.realtime.emitChanged(c.householdId, 'assetEvent', id);
    return { id };
  }

  /** 以清單整批取代排程；未列出的軟刪除 */
  async putSchedules(
    userId: string,
    assetId: string,
    list: Array<{ id?: string; type: 'Maintenance' | 'ConsumableReplace'; title: string; consumableItemId?: string | null; intervalDays: number; lastDoneAt?: string | null }>,
  ) {
    const c = await this.ctx.require(userId);
    await this.getAsset(c.householdId, assetId);
    const today = todayTaipei();
    const now = new Date();
    await this.db.transaction(async (tx) => {
      const current = await tx.select().from(maintenanceSchedules).where(and(eq(maintenanceSchedules.assetId, assetId), eq(maintenanceSchedules.isDeleted, false)));
      const keep = new Set(list.map((s) => s.id).filter(Boolean));
      const removed = current.filter((s) => !keep.has(s.id)).map((s) => s.id);
      if (removed.length) await tx.update(maintenanceSchedules).set({ isDeleted: true, updatedAt: now }).where(inArray(maintenanceSchedules.id, removed));
      for (const s of list) {
        const values = {
          type: s.type, title: s.title, consumableItemId: s.consumableItemId ?? null, intervalDays: s.intervalDays, lastDoneAt: s.lastDoneAt ?? null,
          nextDueAt: calcNextDue(s.lastDoneAt ?? today, s.intervalDays), updatedAt: now,
        };
        if (s.id && current.some((x) => x.id === s.id)) await tx.update(maintenanceSchedules).set(values).where(eq(maintenanceSchedules.id, s.id));
        else await tx.insert(maintenanceSchedules).values({ ...values, id: s.id ?? randomUUID(), householdId: c.householdId, assetId, createdBy: userId });
      }
    });
    this.realtime.emitChanged(c.householdId, 'schedule', assetId);
    return this.db.select().from(maintenanceSchedules).where(and(eq(maintenanceSchedules.assetId, assetId), eq(maintenanceSchedules.isDeleted, false)));
  }

  async addDocument(
    userId: string,
    assetId: string,
    meta: { id?: string; type: string; note?: string | null; takenAt?: string },
    file: { buffer: Buffer; mimetype: string; size: number } | undefined,
    baseUrl: string,
  ): Promise<DocumentDto> {
    const c = await this.ctx.require(userId);
    await this.getAsset(c.householdId, assetId);
    if (!file) throw badRequest('請選擇照片', { file: ['請選擇照片'] });
    if (!ALLOWED_TYPES.includes(file.mimetype)) throw badRequest('只支援 JPG、PNG、WebP、HEIC 或 PDF', { file: ['只支援 JPG、PNG、WebP、HEIC 或 PDF'] });
    if (file.size > MAX_UPLOAD_BYTES) throw badRequest('檔案不能超過 10 MB', { file: ['檔案不能超過 10 MB'] });
    const id = meta.id ?? randomUUID();
    const [dup] = await this.db.select().from(assetDocuments).where(eq(assetDocuments.id, id));
    if (assertSameHousehold(dup, c.householdId)) return this.toDocDto(dup!, baseUrl);
    const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'application/pdf': 'pdf' }[file.mimetype];
    const storageKey = await this.files.save(c.householdId, `documents/${id}.${ext}`, file.buffer);
    const [row] = await this.db
      .insert(assetDocuments)
      .values({
        id, householdId: c.householdId, assetId, type: meta.type, storageKey, contentType: file.mimetype,
        takenAt: meta.takenAt ? new Date(meta.takenAt) : new Date(), note: meta.note ?? null, createdBy: userId,
      })
      .returning();
    this.realtime.emitChanged(c.householdId, 'document', id);
    return this.toDocDto(row, baseUrl);
  }

  async removeDocument(userId: string, id: string) {
    const c = await this.ctx.require(userId);
    const [d] = await this.db.select().from(assetDocuments).where(and(eq(assetDocuments.id, id), eq(assetDocuments.householdId, c.householdId), eq(assetDocuments.isDeleted, false)));
    if (!d) throw notFound('找不到這張憑證');
    await this.db.update(assetDocuments).set({ isDeleted: true, updatedAt: new Date() }).where(eq(assetDocuments.id, id));
    this.realtime.emitChanged(c.householdId, 'document', id);
  }

  async restoreDocument(userId: string, id: string) {
    const c = await this.ctx.require(userId);
    const [d] = await this.db.select().from(assetDocuments).where(and(eq(assetDocuments.id, id), eq(assetDocuments.householdId, c.householdId), eq(assetDocuments.isDeleted, true)));
    if (!d || !withinRestoreWindow(d.updatedAt)) throw notFound('已超過復原時間');
    await this.db.update(assetDocuments).set({ isDeleted: false, updatedAt: new Date() }).where(eq(assetDocuments.id, id));
    this.realtime.emitChanged(c.householdId, 'document', id);
  }
}
