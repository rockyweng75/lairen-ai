import { boolean, index, integer, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';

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
