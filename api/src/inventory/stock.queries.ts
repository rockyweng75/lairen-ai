import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '../db/db.module';
import { batches, stockTransactions } from '../db/schema';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
export type DbOrTx = Db | Tx;

/** 庫存量 = Σ StockTransaction.QuantityBase（唯一數量來源） */
export async function stockByItem(db: DbOrTx, householdId: string, itemIds?: string[]): Promise<Map<string, number>> {
  if (itemIds && itemIds.length === 0) return new Map();
  const rows = await db
    .select({ itemId: stockTransactions.itemId, qty: sql<number>`coalesce(sum(${stockTransactions.quantityBase}), 0)::float8` })
    .from(stockTransactions)
    .where(
      and(
        eq(stockTransactions.householdId, householdId),
        eq(stockTransactions.isDeleted, false),
        itemIds ? inArray(stockTransactions.itemId, itemIds) : undefined,
      ),
    )
    .groupBy(stockTransactions.itemId);
  return new Map(rows.map((r) => [r.itemId, Number(r.qty)]));
}

export interface BatchWithRemaining {
  id: string;
  itemId: string;
  locationId: string | null;
  expiryDate: string | null;
  expirySource: 'Manual' | 'AiOcr' | null;
  createdAt: Date;
  remaining: number;
}

export async function batchesWithRemaining(db: DbOrTx, householdId: string, filter: { itemId?: string; locationId?: string }) {
  const remaining = sql<number>`coalesce((select sum(t.quantity_base) from stock_transactions t where t.batch_id = "batches"."id" and t.is_deleted = false), 0)::float8`;
  const rows = await db
    .select({
      id: batches.id, itemId: batches.itemId, locationId: batches.locationId, expiryDate: batches.expiryDate,
      expirySource: batches.expirySource, createdAt: batches.createdAt, remaining,
    })
    .from(batches)
    .where(
      and(
        eq(batches.householdId, householdId),
        eq(batches.isDeleted, false),
        filter.itemId ? eq(batches.itemId, filter.itemId) : undefined,
        filter.locationId ? eq(batches.locationId, filter.locationId) : undefined,
      ),
    );
  return rows.map((r) => ({ ...r, remaining: Number(r.remaining) })) as BatchWithRemaining[];
}
