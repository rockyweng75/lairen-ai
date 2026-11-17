/** 採購清單輸入比對：直接輸入與現有物品同名的文字時，自動連到該物品 */

/** 名稱比對用的正規化：全形英數標點與全形空白轉半形、去前後空白、連續空白併成一個、英文不分大小寫 */
export function normalizeItemName(s: string): string {
  return s
    .replace(/[！-～]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/　/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export interface MatchableItem { id: string; name: string; baseUnit: string }

/** 找出與輸入「同名」的物品；沒有或同名的不只一個時回傳 null（交給建議清單讓使用者選） */
export function exactItemMatch<T extends MatchableItem>(items: readonly T[], text: string): T | null {
  const key = normalizeItemName(text);
  if (!key) return null;
  const hits = items.filter((i) => normalizeItemName(i.name) === key);
  return hits.length === 1 ? hits[0] : null;
}

export interface ShoppingRowLike { itemId: string | null; name: string }

export type ShoppingAdd =
  | { kind: 'duplicate'; name: string }
  | { kind: 'add'; itemId: string | null; name: string; unit: string };

/**
 * 決定手動輸入要加入什麼：
 * - 同名物品（唯一）→ 連到物品，名稱用物品名、單位用基本單位
 * - 否則 → 自由文字（去前後空白），單位「個」
 * - 清單上已有同一物品，或同名（正規化後）的項目 → duplicate
 */
export function resolveShoppingInput(items: readonly MatchableItem[], rows: readonly ShoppingRowLike[], text: string): ShoppingAdd | null {
  const name = text.trim();
  if (!name) return null;
  const item = exactItemMatch(items, name);
  const add: ShoppingAdd = item ? { kind: 'add', itemId: item.id, name: item.name, unit: item.baseUnit } : { kind: 'add', itemId: null, name, unit: '個' };
  const key = normalizeItemName(add.name);
  const dup = rows.find((r) => (add.itemId && r.itemId === add.itemId) || normalizeItemName(r.name) === key);
  return dup ? { kind: 'duplicate', name: dup.name } : add;
}
