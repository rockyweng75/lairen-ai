import { addDays, BUILTIN_DISHES, type Dish, type StockItem } from '@home/shared';
import { itemViews, remainingByBatch, type BatchRow } from '../inventory/data';
import { liveRows, type SyncState } from '../../data/sync';

/**
 * 晚餐轉盤（#65 §1～§3）：內建家常菜庫＋我的菜色（`dish`，家庭共用，走 mutations）；
 * 庫存對照用耗材的目前庫存與最近到期日。
 */
export type DishRow = Omit<Dish, 'id'> & { id: string };

export const myDishes = (s: SyncState): Dish[] =>
  liveRows<DishRow>(s, 'dish').map((d) => ({ ...d, tags: Array.isArray(d.tags) ? d.tags : [], ingredients: Array.isArray(d.ingredients) ? d.ingredients : [] }));

/** 內建＋我的菜色；從內建複製改過的，內建那道就不重複列 */
export function allDishes(s: SyncState): { builtin: Dish[]; mine: Dish[] } {
  const mine = myDishes(s);
  const copied = new Set(mine.map((d) => d.from).filter(Boolean));
  return { builtin: BUILTIN_DISHES.filter((d) => !copied.has(d.id)), mine };
}

/** 耗材庫存（基本單位）與有庫存批次的最近到期日 */
export function stockItems(s: SyncState): StockItem[] {
  const rem = remainingByBatch(s);
  const expiry = new Map<string, string>();
  for (const b of liveRows<BatchRow>(s, 'batch')) {
    if (!b.expiryDate || (rem.get(b.id) ?? 0) <= 0) continue;
    const cur = expiry.get(b.itemId);
    if (!cur || b.expiryDate < cur) expiry.set(b.itemId, b.expiryDate);
  }
  return itemViews(s).filter((i) => i.trackingType === 'Consumable').map((i) => ({ id: i.id, name: i.name, baseUnit: i.baseUnit, conversions: i.conversions, stock: i.stock, nearestExpiry: expiry.get(i.id) ?? null }));
}

/** 7 天內（含已過期）到期、還有庫存的物品名稱，最早到期的在前 */
export function expiringNames(items: readonly StockItem[], today: string, days = 7): string[] {
  const until = addDays(today, days);
  return items.filter((i) => i.stock > 0 && i.nearestExpiry && i.nearestExpiry <= until).sort((a, b) => (a.nearestExpiry! < b.nearestExpiry! ? -1 : 1)).map((i) => i.name);
}
