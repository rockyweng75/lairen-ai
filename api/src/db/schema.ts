import { boolean, date, doublePrecision, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';

const ts = (name: string) => timestamp(name, { withTimezone: true, precision: 3 });

/** 通用欄位（data-model「通用欄位」）：Id、HouseholdId、CreatedAt、CreatedBy、UpdatedAt、IsDeleted */
const audit = {
  createdAt: ts('created_at').notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: ts('updated_at').notNull().defaultNow(),
  isDeleted: boolean('is_deleted').notNull().default(false),
};

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: varchar('email', { length: 254 }).notNull(),
    passwordHash: text('password_hash').notNull(),
    displayName: varchar('display_name', { length: 20 }).notNull(),
    eInvoiceCarrier: varchar('e_invoice_carrier', { length: 8 }),
    shareCarrier: boolean('share_carrier').notNull().default(false),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('users_email_uq').on(t.email)],
);

export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id),
    tokenHash: varchar('token_hash', { length: 64 }).notNull(),
    expiresAt: ts('expires_at').notNull(),
    revokedAt: ts('revoked_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('refresh_tokens_hash_uq').on(t.tokenHash)],
);

export const households = pgTable('households', {
  id: uuid('id').primaryKey(),
  name: varchar('name', { length: 30 }).notNull(),
  ...audit,
});

export const memberships = pgTable(
  'memberships',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    householdId: uuid('household_id').notNull().references(() => households.id),
    userId: uuid('user_id').notNull().references(() => users.id),
    role: varchar('role', { length: 10 }).$type<'Admin' | 'Member'>().notNull(),
    ...audit,
  },
  (t) => [index('memberships_household_idx').on(t.householdId, t.updatedAt), index('memberships_user_idx').on(t.userId)],
);

export const invitations = pgTable(
  'invitations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    householdId: uuid('household_id').notNull().references(() => households.id),
    code: varchar('code', { length: 6 }).notNull(),
    role: varchar('role', { length: 10 }).$type<'Admin' | 'Member'>().notNull(),
    expiresAt: ts('expires_at').notNull(),
    usedAt: ts('used_at'),
    usedBy: uuid('used_by'),
    revokedAt: ts('revoked_at'),
    ...audit,
  },
  (t) => [index('invitations_code_idx').on(t.code), index('invitations_household_idx').on(t.householdId, t.updatedAt)],
);

export const householdModules = pgTable(
  'household_modules',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    householdId: uuid('household_id').notNull().references(() => households.id),
    moduleKey: varchar('module_key', { length: 20 }).notNull(),
    isEnabled: boolean('is_enabled').notNull(),
    sortOrder: integer('sort_order').notNull(),
    ...audit,
  },
  (t) => [uniqueIndex('household_modules_uq').on(t.householdId, t.moduleKey)],
);

// ── M1 倉管核心 ─────────────────────────────────────────────

export const locations = pgTable(
  'locations',
  {
    id: uuid('id').primaryKey(),
    householdId: uuid('household_id').notNull().references(() => households.id),
    name: varchar('name', { length: 20 }).notNull(),
    parentId: uuid('parent_id'),
    sortOrder: integer('sort_order').notNull().default(0),
    ...audit,
  },
  (t) => [index('locations_household_idx').on(t.householdId, t.updatedAt)],
);

export interface UnitConversionJson {
  unitName: string;
  factorToBase: number;
}

export const items = pgTable(
  'items',
  {
    id: uuid('id').primaryKey(),
    householdId: uuid('household_id').notNull().references(() => households.id),
    name: varchar('name', { length: 40 }).notNull(),
    trackingType: varchar('tracking_type', { length: 12 }).$type<'Consumable' | 'Asset'>().notNull(),
    baseUnit: varchar('base_unit', { length: 6 }).notNull(),
    /** UnitConversion 以 JSON 存在品項上（同步與離線較單純） */
    conversions: jsonb('conversions').$type<UnitConversionJson[]>().notNull().default([]),
    safetyStock: doublePrecision('safety_stock'),
    trackExpiry: boolean('track_expiry').notNull().default(false),
    defaultLocationId: uuid('default_location_id'),
    tags: text('tags').array().notNull().default([]),
    note: text('note'),
    photoUrl: text('photo_url'),
    templateKey: varchar('template_key', { length: 30 }),
    ...audit,
  },
  (t) => [index('items_household_idx').on(t.householdId, t.updatedAt)],
);

export const batches = pgTable(
  'batches',
  {
    id: uuid('id').primaryKey(),
    householdId: uuid('household_id').notNull().references(() => households.id),
    itemId: uuid('item_id').notNull().references(() => items.id),
    locationId: uuid('location_id'),
    expiryDate: date('expiry_date', { mode: 'string' }),
    expirySource: varchar('expiry_source', { length: 8 }).$type<'Manual' | 'AiOcr'>(),
    expiryPhotoUrl: text('expiry_photo_url'),
    purchaseLineId: uuid('purchase_line_id'),
    ...audit,
  },
  (t) => [index('batches_item_idx').on(t.itemId), index('batches_household_idx').on(t.householdId, t.updatedAt)],
);

export const stockTransactions = pgTable(
  'stock_transactions',
  {
    id: uuid('id').primaryKey(),
    householdId: uuid('household_id').notNull().references(() => households.id),
    itemId: uuid('item_id').notNull().references(() => items.id),
    batchId: uuid('batch_id').notNull().references(() => batches.id),
    type: varchar('type', { length: 8 }).$type<'In' | 'Use' | 'Discard' | 'Adjust'>().notNull(),
    quantityBase: doublePrecision('quantity_base').notNull(),
    inputQuantity: doublePrecision('input_quantity').notNull(),
    inputUnit: varchar('input_unit', { length: 6 }).notNull(),
    reason: text('reason'),
    sourceMessageId: uuid('source_message_id'),
    assetEventId: uuid('asset_event_id'),
    operationId: uuid('operation_id'),
    ...audit,
  },
  (t) => [index('tx_batch_idx').on(t.batchId), index('tx_item_idx').on(t.itemId), index('tx_household_idx').on(t.householdId, t.updatedAt)],
);

export const assets = pgTable(
  'assets',
  {
    id: uuid('id').primaryKey(),
    householdId: uuid('household_id').notNull().references(() => households.id),
    itemId: uuid('item_id').notNull().references(() => items.id),
    locationId: uuid('location_id'),
    serialNumber: varchar('serial_number', { length: 60 }),
    purchaseDate: date('purchase_date', { mode: 'string' }),
    warrantyUntil: date('warranty_until', { mode: 'string' }),
    status: varchar('status', { length: 10 }).$type<'InUse' | 'Repairing' | 'Disposed' | 'Sold'>().notNull().default('InUse'),
    purchaseLineId: uuid('purchase_line_id'),
    ...audit,
  },
  (t) => [index('assets_item_idx').on(t.itemId), index('assets_household_idx').on(t.householdId, t.updatedAt)],
);

export const assetEvents = pgTable(
  'asset_events',
  {
    id: uuid('id').primaryKey(),
    householdId: uuid('household_id').notNull().references(() => households.id),
    assetId: uuid('asset_id').notNull().references(() => assets.id),
    type: varchar('type', { length: 20 }).$type<'Repair' | 'Maintenance' | 'ConsumableReplace' | 'Dispose' | 'Sell'>().notNull(),
    eventDate: date('event_date', { mode: 'string' }).notNull(),
    description: text('description').notNull().default(''),
    cost: integer('cost'),
    income: integer('income'),
    ledgerEntryId: uuid('ledger_entry_id'),
    sourceMessageId: uuid('source_message_id'),
    ...audit,
  },
  (t) => [index('asset_events_asset_idx').on(t.assetId), index('asset_events_household_idx').on(t.householdId, t.updatedAt)],
);

export const maintenanceSchedules = pgTable(
  'maintenance_schedules',
  {
    id: uuid('id').primaryKey(),
    householdId: uuid('household_id').notNull().references(() => households.id),
    assetId: uuid('asset_id').notNull().references(() => assets.id),
    type: varchar('type', { length: 20 }).$type<'Maintenance' | 'ConsumableReplace'>().notNull(),
    title: varchar('title', { length: 20 }).notNull(),
    consumableItemId: uuid('consumable_item_id'),
    intervalDays: integer('interval_days').notNull(),
    lastDoneAt: date('last_done_at', { mode: 'string' }),
    nextDueAt: date('next_due_at', { mode: 'string' }).notNull(),
    ...audit,
  },
  (t) => [index('schedules_asset_idx').on(t.assetId), index('schedules_household_idx').on(t.householdId, t.updatedAt)],
);

export const assetDocuments = pgTable(
  'asset_documents',
  {
    id: uuid('id').primaryKey(),
    householdId: uuid('household_id').notNull().references(() => households.id),
    assetId: uuid('asset_id').notNull().references(() => assets.id),
    type: varchar('type', { length: 20 }).notNull(),
    storageKey: text('storage_key').notNull(),
    contentType: varchar('content_type', { length: 40 }).notNull(),
    takenAt: ts('taken_at').notNull().defaultNow(),
    note: text('note'),
    assetEventId: uuid('asset_event_id'),
    ...audit,
  },
  (t) => [index('documents_asset_idx').on(t.assetId), index('documents_household_idx').on(t.householdId, t.updatedAt)],
);

export const onboardingTasks = pgTable(
  'onboarding_tasks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    householdId: uuid('household_id').notNull().references(() => households.id),
    userId: uuid('user_id').notNull().references(() => users.id),
    done: text('done').array().notNull().default([]),
    hidden: boolean('hidden').notNull().default(false),
    ...audit,
  },
  (t) => [uniqueIndex('onboarding_tasks_uq').on(t.householdId, t.userId)],
);
