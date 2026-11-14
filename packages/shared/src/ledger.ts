/** 家計簿與採購（data-model §4、§5） */
export type EntryType = 'Income' | 'Expense';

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
  { key: 'fun', name: '娛樂', type: 'Expense', color: 'ledger', tint: 'ledgerTint' },
  { key: 'other', name: '其他', type: 'Expense', color: 'ink2', tint: 'surfaceSubtle' },
  { key: 'salary', name: '薪資', type: 'Income', color: 'inventory', tint: 'inventoryTint' },
  { key: 'sell', name: '轉賣', type: 'Income', color: 'info', tint: 'infoTint' },
  { key: 'otherInc', name: '其他收入', type: 'Income', color: 'ink2', tint: 'surfaceSubtle' },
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

/** 載具條碼：/ 開頭 + 7 碼（0-9 A-Z . - +） */
export const isValidCarrier = (s: string) => /^\/[0-9A-Z.+-]{7}$/.test(s);
