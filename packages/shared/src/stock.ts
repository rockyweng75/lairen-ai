/** 單位換算、FEFO、庫存彙總（data-model §2、§3、衍生規則） */
export interface UnitConversionLike {
  unitName: string;
  factorToBase: number;
}

export function unitFactor(baseUnit: string, conversions: UnitConversionLike[], unit: string): number | null {
  if (unit === baseUnit) return 1;
  const c = conversions.find((x) => x.unitName === unit);
  return c ? c.factorToBase : null;
}

/** 轉成最小單位；單位不存在回傳 null */
export function toBase(qty: number, baseUnit: string, conversions: UnitConversionLike[], unit: string): number | null {
  const f = unitFactor(baseUnit, conversions, unit);
  return f === null ? null : qty * f;
}

/** 「2 箱 3 串 4 包」式的顯示（由大到小，僅用整數） */
export function formatQuantity(base: number, baseUnit: string, conversions: UnitConversionLike[], unit?: string): string {
  const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, ''));
  if (unit && unit !== baseUnit) {
    const f = unitFactor(baseUnit, conversions, unit);
    if (f) return `${fmt(base / f)} ${unit}`;
  }
  return `${fmt(base)} ${baseUnit}`;
}

/** 單位換算預覽：「1 箱 = 6 串 = 72 包」 */
export function conversionPreview(baseUnit: string, conversions: UnitConversionLike[]): string[] {
  const sorted = [...conversions].filter((c) => c.factorToBase > 0).sort((a, b) => b.factorToBase - a.factorToBase);
  return sorted.map((c, i) => {
    const parts = [`1 ${c.unitName}`];
    for (const smaller of sorted.slice(i + 1)) {
      const r = c.factorToBase / smaller.factorToBase;
      if (Number.isInteger(r)) parts.push(`${r} ${smaller.unitName}`);
    }
    parts.push(`${c.factorToBase} ${baseUnit}`);
    return parts.join(' = ');
  });
}

export function validateConversions(baseUnit: string, conversions: UnitConversionLike[]): string | null {
  const names = new Set<string>([baseUnit.trim()]);
  for (const c of conversions) {
    const n = c.unitName.trim();
    if (!n) return '請輸入單位名稱';
    if (names.has(n)) return `單位「${n}」重複`;
    if (!(c.factorToBase > 1) || !Number.isInteger(c.factorToBase)) return `「${n}」的換算需為大於 1 的整數`;
    names.add(n);
  }
  return null;
}

export interface BatchStock {
  id: string;
  expiryDate: string | null; // YYYY-MM-DD
  createdAt: string;
  remaining: number;
}

/** FEFO：最早到期優先；未填效期排在有效期之後，同條件依入庫先後 */
export function fefoOrder<T extends Pick<BatchStock, 'expiryDate' | 'createdAt'>>(batches: T[]): T[] {
  return [...batches].sort((a, b) => {
    if (a.expiryDate && b.expiryDate && a.expiryDate !== b.expiryDate) return a.expiryDate < b.expiryDate ? -1 : 1;
    if (a.expiryDate && !b.expiryDate) return -1;
    if (!a.expiryDate && b.expiryDate) return 1;
    return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0;
  });
}

/** 扣庫存分配；指定 batchId 時只扣該批次。庫存不足回傳 null */
export function allocateUse(batches: BatchStock[], quantityBase: number, batchId?: string): Array<{ batchId: string; quantity: number }> | null {
  if (quantityBase <= 0) return [];
  const pool = batchId ? batches.filter((b) => b.id === batchId) : fefoOrder(batches.filter((b) => b.remaining > 0));
  const total = pool.reduce((s, b) => s + Math.max(0, b.remaining), 0);
  if (total < quantityBase) return null;
  const out: Array<{ batchId: string; quantity: number }> = [];
  let left = quantityBase;
  for (const b of pool) {
    if (left <= 0) break;
    const take = Math.min(b.remaining, left);
    if (take > 0) {
      out.push({ batchId: b.id, quantity: take });
      left -= take;
    }
  }
  return out;
}

export function isLowStock(stock: number, safetyStock: number | null | undefined): boolean {
  return safetyStock != null && safetyStock > 0 && stock < safetyStock;
}

/** 日期字串（YYYY-MM-DD）相差天數 */
export function daysBetween(fromIso: string, toIso: string): number {
  const a = Date.UTC(+fromIso.slice(0, 4), +fromIso.slice(5, 7) - 1, +fromIso.slice(8, 10));
  const b = Date.UTC(+toIso.slice(0, 4), +toIso.slice(5, 7) - 1, +toIso.slice(8, 10));
  return Math.round((b - a) / 86400000);
}

/** 台北時區的今天（YYYY-MM-DD） */
export function todayTaipei(now: Date = new Date()): string {
  return new Date(now.getTime() + 8 * 3600000).toISOString().slice(0, 10);
}

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
