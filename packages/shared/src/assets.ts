/** 設備：憑證完整度、保養推算、保固提醒（data-model §2、§3） */
export const DOCUMENT_TYPES = ['WarrantyCard', 'Receipt', 'SerialLabel', 'RepairOrder', 'Manual', 'Other'] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];
export const REQUIRED_DOCUMENTS: readonly DocumentType[] = ['WarrantyCard', 'Receipt', 'SerialLabel'];
export const DOCUMENT_LABEL: Record<DocumentType, string> = {
  WarrantyCard: '保固卡', Receipt: '購買憑證', SerialLabel: '機身序號', RepairOrder: '維修單', Manual: '說明書', Other: '其他',
};

export function missingDocuments(types: string[]): DocumentType[] {
  return REQUIRED_DOCUMENTS.filter((t) => !types.includes(t));
}

export const ASSET_STATUSES = ['InUse', 'Repairing', 'Disposed', 'Sold'] as const;
export type AssetStatus = (typeof ASSET_STATUSES)[number];
export const ASSET_STATUS_LABEL: Record<AssetStatus, string> = { InUse: '使用中', Repairing: '維修中', Disposed: '已丟棄', Sold: '已轉賣' };

export const ASSET_EVENT_TYPES = ['Repair', 'Maintenance', 'ConsumableReplace', 'Dispose', 'Sell'] as const;
export type AssetEventType = (typeof ASSET_EVENT_TYPES)[number];
export const ASSET_EVENT_LABEL: Record<AssetEventType, string> = {
  Repair: '維修', Maintenance: '保養', ConsumableReplace: '更換耗材', Dispose: '丟棄', Sell: '轉賣',
};

/** 事件造成的狀態變化 */
export function statusAfterEvent(current: AssetStatus, type: AssetEventType): AssetStatus {
  if (type === 'Dispose') return 'Disposed';
  if (type === 'Sell') return 'Sold';
  if (type === 'Repair' && current === 'Repairing') return 'InUse';
  return current;
}

/** 完成保養後下次日期 = 完成日 + 週期 */
export function nextDueAt(doneAt: string, intervalDays: number): string {
  const d = new Date(`${doneAt}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + intervalDays);
  return d.toISOString().slice(0, 10);
}

export const WARRANTY_REMIND_DAYS = 30;

export function warrantyState(warrantyUntil: string | null, today: string): 'none' | 'active' | 'expiring' | 'expired' {
  if (!warrantyUntil) return 'none';
  if (warrantyUntil < today) return 'expired';
  const d = (Date.parse(warrantyUntil) - Date.parse(today)) / 86400000;
  return d <= WARRANTY_REMIND_DAYS ? 'expiring' : 'active';
}
