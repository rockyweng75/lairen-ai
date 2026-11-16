import { estimateUsage, type UsageEstimate, type UsageEvent } from '@home/shared';
import { itemViews, type ItemView, type TxRow } from './inventory';
import { liveRows, type SyncState } from './sync';

/**
 * 物品的用完推估：同一次異動（FEFO 拆成多批）算一次紀錄；
 * 日期用 occurredOn（補登時選的日期），沒有就用建立日。
 */
export function usageEvents(s: SyncState, itemId: string): UsageEvent[] {
  const byOp = new Map<string, UsageEvent>();
  for (const t of liveRows<TxRow>(s, 'transaction')) {
    if (t.itemId !== itemId) continue;
    const key = t.operationId ?? t.id;
    const date = (t.occurredOn ?? t.createdAt).slice(0, 10);
    const cur = byOp.get(key);
    if (cur) cur.quantity += Math.abs(t.quantityBase);
    else byOp.set(key, { type: t.type, quantity: Math.abs(t.quantityBase), date });
  }
  return [...byOp.values()];
}

export function usageOf(s: SyncState, item: ItemView, today: string): UsageEstimate {
  return estimateUsage(usageEvents(s, item.id), item.stock, today);
}

/** 所有耗材的推估（首頁「該補貨了」與通知用） */
export function usageViews(s: SyncState, today: string): Array<{ item: ItemView; usage: UsageEstimate }> {
  return itemViews(s).filter((i) => i.trackingType === 'Consumable').map((item) => ({ item, usage: usageOf(s, item, today) }));
}
