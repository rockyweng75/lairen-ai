/** 家計簿與採購（data-model §4、§5） */
/** Transfer：儲蓄等轉帳，不計入支出與收入 */
export type EntryType = 'Income' | 'Expense' | 'Transfer';

export interface LedgerCategoryDef {
  key: string;
  name: string;
  type: EntryType;
  /** 對應設計 tokens 的顏色名稱（前景／淡底） */
  color: string;
  tint: string;
}

export const LEDGER_CATEGORIES: readonly LedgerCategoryDef[] = [
  { key: 'dining', name: '餐飲', type: 'Expense', color: 'warning', tint: 'warningTint' },
  { key: 'daily', name: '日用品', type: 'Expense', color: 'inventory', tint: 'inventoryTint' },
  { key: 'home', name: '居家維護', type: 'Expense', color: 'info', tint: 'infoTint' },
  { key: 'transport', name: '交通', type: 'Expense', color: 'vehicle', tint: 'vehicleTint' },
  { key: 'utility', name: '水電瓦斯', type: 'Expense', color: 'plans', tint: 'plansTint' },
  // #81 固定支出常用的分類
  { key: 'housing', name: '居住', type: 'Expense', color: 'info', tint: 'infoTint' },
  { key: 'telecom', name: '電信網路', type: 'Expense', color: 'plans', tint: 'plansTint' },
  { key: 'insurance', name: '保險', type: 'Expense', color: 'inventory', tint: 'inventoryTint' },
  { key: 'tax', name: '稅費', type: 'Expense', color: 'warning', tint: 'warningTint' },
  { key: 'education', name: '教育', type: 'Expense', color: 'ledger', tint: 'ledgerTint' },
  { key: 'fun', name: '娛樂', type: 'Expense', color: 'ledger', tint: 'ledgerTint' },
  { key: 'other', name: '其他', type: 'Expense', color: 'ink2', tint: 'surfaceSubtle' },
  { key: 'salary', name: '薪資', type: 'Income', color: 'inventory', tint: 'inventoryTint' },
  { key: 'sell', name: '轉賣', type: 'Income', color: 'info', tint: 'infoTint' },
  { key: 'otherInc', name: '其他收入', type: 'Income', color: 'ink2', tint: 'surfaceSubtle' },
  { key: 'savings', name: '儲蓄', type: 'Transfer', color: 'plans', tint: 'plansTint' },
];

export function ledgerCategory(key: string, type: EntryType = 'Expense'): LedgerCategoryDef {
  return LEDGER_CATEGORIES.find((c) => c.key === key) ?? LEDGER_CATEGORIES.find((c) => c.type === type && (c.key === 'other' || c.key === 'otherInc'))!;
}

export const PAYMENT_METHODS = [
  { key: 'Cash', name: '現金' },
  { key: 'CreditCard', name: '信用卡' },
  { key: 'MobilePay', name: '行動支付' },
  { key: 'Bank', name: '轉帳' },
  { key: 'Other', name: '其他' },
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number]['key'];
export const paymentName = (k: string) => PAYMENT_METHODS.find((p) => p.key === k)?.name ?? '其他';

export const UNPLANNED_REASONS = [
  { key: 'Impulse', name: '衝動購買' },
  { key: 'Promotion', name: '促銷囤貨' },
  { key: 'Urgent', name: '臨時需要' },
  { key: 'Other', name: '其他' },
] as const;
export type UnplannedReason = (typeof UNPLANNED_REASONS)[number]['key'];

/** 預算狀態：≥ 80% 警示、> 100% 超支 */
export function budgetState(spent: number, budget: number | null | undefined): 'none' | 'ok' | 'warn' | 'over' {
  if (!budget || budget <= 0) return 'none';
  const r = spent / budget;
  return r > 1 ? 'over' : r >= 0.8 ? 'warn' : 'ok';
}

/** 新台幣顯示：整數、千分位 */
export const formatNtd = (n: number) => `${n < 0 ? '-' : ''}NT$ ${Math.abs(Math.round(n)).toLocaleString('en-US')}`;

/** 低於安全存量時的建議採購量（補到安全存量的兩倍，至少 1） */
export function suggestedQuantity(stock: number, safetyStock: number): number {
  return Math.max(1, Math.ceil(safetyStock * 2 - stock));
}

/** 預算建議＝近 3 個月平均，取整到 500（沒有支出時為 0） */
export function suggestBudget(lastMonths: number[]): number {
  const list = lastMonths.slice(-3);
  if (!list.length) return 0;
  const avg = list.reduce((a, b) => a + b, 0) / list.length;
  if (avg <= 0) return 0;
  return Math.max(500, Math.round(avg / 500) * 500);
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 7);
}

/** 報表提示（規則產生）：分類大增、超支、非計畫購買 */
export function ledgerHints(input: {
  month: string;
  byCategory: Record<string, number>;
  /** 前 3 個月各分類平均 */
  prevAvg: Record<string, number>;
  budgets: Record<string, number>;
  unplanned: { amount: number; count: number };
}): string[] {
  const hints: string[] = [];
  for (const [key, amount] of Object.entries(input.byCategory)) {
    const prev = input.prevAvg[key] ?? 0;
    if (prev > 0 && amount - prev >= 1000 && amount / prev >= 1.3) {
      hints.push(`${ledgerCategory(key).name}比近 3 個月平均多 ${Math.round((amount / prev - 1) * 100)}%（${formatNtd(amount - prev)}）`);
    }
  }
  for (const [key, budget] of Object.entries(input.budgets)) {
    const spent = input.byCategory[key] ?? 0;
    if (budget > 0 && spent > budget) hints.push(`${ledgerCategory(key).name}超出預算 ${formatNtd(spent - budget)}`);
  }
  if (input.unplanned.count > 0) hints.push(`非計畫購買 ${input.unplanned.count} 筆，共 ${formatNtd(input.unplanned.amount)}`);
  return hints;
}
