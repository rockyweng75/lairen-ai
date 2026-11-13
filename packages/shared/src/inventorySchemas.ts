import { z } from 'zod';
import { ASSET_EVENT_TYPES, DOCUMENT_TYPES } from './assets';

const uuid = z.string().uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '日期格式應為 YYYY-MM-DD');
const name = (label: string, max = 40) => z.string().trim().min(1, `請輸入${label}`).max(max, `${label}最多 ${max} 字`);
const qty = z.number({ invalid_type_error: '請輸入數量' }).positive('數量需大於 0').max(1_000_000);

export const onboardingTemplatesSchema = z.object({
  spaces: z.array(name('空間名稱', 20)).min(1, '至少選一個空間').max(30),
  items: z.array(z.string()).max(50).default([]),
});

export const onboardingTasksPatchSchema = z.object({
  done: z.array(z.enum(['household', 'spaces', 'itemQty', 'carrier', 'invite'])).optional(),
  hidden: z.boolean().optional(),
});

export const createLocationSchema = z.object({ id: uuid.optional(), name: name('位置名稱', 20), parentId: uuid.nullable().default(null) });
export const updateLocationSchema = z.object({
  name: name('位置名稱', 20).optional(),
  parentId: uuid.nullable().optional(),
  sortOrder: z.number().int().optional(),
});

export const conversionSchema = z.object({ unitName: name('單位', 6), factorToBase: z.number().int('換算需為整數').min(2, '換算需大於 1') });

const itemBase = {
  name: name('物品名稱'),
  defaultLocationId: uuid.nullable().optional(),
  tags: z.array(name('標籤', 10)).max(10).default([]),
  note: z.string().max(500).nullable().optional(),
};

export const createItemSchema = z.discriminatedUnion('trackingType', [
  z.object({
    id: uuid.optional(),
    trackingType: z.literal('Consumable'),
    ...itemBase,
    baseUnit: name('單位', 6),
    conversions: z.array(conversionSchema).max(5).default([]),
    safetyStock: z.number().min(0).nullable().optional(),
    trackExpiry: z.boolean().default(false),
    initial: z
      .object({ batchId: uuid.optional(), quantity: qty, unit: z.string().min(1), locationId: uuid.nullable().optional(), expiryDate: date.nullable().optional() })
      .optional(),
  }),
  z.object({
    id: uuid.optional(),
    trackingType: z.literal('Asset'),
    ...itemBase,
    asset: z.object({
      id: uuid.optional(),
      locationId: uuid.nullable().optional(),
      serialNumber: z.string().max(60).nullable().optional(),
      purchaseDate: date.nullable().optional(),
      warrantyUntil: date.nullable().optional(),
    }),
  }),
]);
export type CreateItemInput = z.infer<typeof createItemSchema>;

/** 類型建立後不可更改，所以更新不含 trackingType */
export const updateItemSchema = z.object({
  name: name('物品名稱').optional(),
  defaultLocationId: uuid.nullable().optional(),
  tags: z.array(name('標籤', 10)).max(10).optional(),
  note: z.string().max(500).nullable().optional(),
  baseUnit: name('單位', 6).optional(),
  conversions: z.array(conversionSchema).max(5).optional(),
  safetyStock: z.number().min(0).nullable().optional(),
  trackExpiry: z.boolean().optional(),
  /** 樂觀鎖：用戶端最後看到的 updatedAt；不同時回 409 並附伺服器版 */
  baseUpdatedAt: z.string().optional(),
});

export const createTransactionSchema = z.object({
  id: uuid.optional(),
  type: z.enum(['In', 'Use', 'Discard', 'Adjust']),
  quantity: z.number({ invalid_type_error: '請輸入數量' }).refine((n) => n !== 0, '數量不可為 0'),
  unit: z.string().min(1),
  batchId: uuid.optional(),
  locationId: uuid.nullable().optional(),
  expiryDate: date.nullable().optional(),
  reason: z.string().max(200).nullable().optional(),
  sourceMessageId: uuid.nullable().optional(),
});
export type CreateTransactionInput = z.infer<typeof createTransactionSchema>;

export const updateBatchSchema = z.object({
  expiryDate: date.nullable().optional(),
  expirySource: z.enum(['Manual', 'AiOcr']).nullable().optional(),
  locationId: uuid.optional(),
});

export const updateAssetSchema = z.object({
  locationId: uuid.nullable().optional(),
  serialNumber: z.string().max(60).nullable().optional(),
  purchaseDate: date.nullable().optional(),
  warrantyUntil: date.nullable().optional(),
});

export const createAssetEventSchema = z.object({
  id: uuid.optional(),
  type: z.enum(ASSET_EVENT_TYPES),
  eventDate: date,
  description: z.string().max(200).default(''),
  cost: z.number().int().min(0).nullable().optional(),
  income: z.number().int().min(0).nullable().optional(),
  /** 完成哪一個保養排程（推算下次日期） */
  scheduleId: uuid.optional(),
  /** 更換耗材時扣庫存 */
  consumableItemId: uuid.optional(),
  consumableQuantity: z.number().positive().optional(),
  sourceMessageId: uuid.nullable().optional(),
});

export const putSchedulesSchema = z.object({
  schedules: z
    .array(
      z.object({
        id: uuid.optional(),
        type: z.enum(['Maintenance', 'ConsumableReplace']),
        title: name('排程名稱', 20),
        consumableItemId: uuid.nullable().optional(),
        intervalDays: z.number().int().min(1, '週期至少 1 天').max(3650),
        lastDoneAt: date.nullable().optional(),
      }),
    )
    .max(10),
});

export const documentMetaSchema = z.object({
  id: uuid.optional(),
  type: z.enum(DOCUMENT_TYPES),
  note: z.string().max(200).nullable().optional(),
  takenAt: z.string().optional(),
});

export const listItemsQuery = z.object({
  type: z.enum(['Consumable', 'Asset']).optional(),
  q: z.string().max(40).optional(),
  locationId: uuid.optional(),
});
