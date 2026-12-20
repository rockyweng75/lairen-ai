import { todayTaipei, type NotifyView } from '@home/shared';
import { getRow, liveRows, type SyncState } from '../data/sync';
import { remainingByBatch, type AssetRow, type ItemRow, type ScheduleRow, type TxRow } from '../modules/inventory/data';
import { mutations, type Mutation } from '../data/mutations';

export interface ActionResult { message: string; undo?: Mutation; done: boolean }

/**
 * 執行通知的主要動作：會寫資料的回傳完成文字與復原用的 Mutation；導頁類只標已讀。
 */
export function runNotifyAction(s: SyncState, n: NotifyView, memberId: string | null, mutate: (m: Mutation) => void, router: { push: (href: never) => void }): ActionResult | string {
  const today = todayTaipei();
  switch (n.action) {
    case 'useUp': {
      const item = getRow<ItemRow>(s, 'item', n.ref.itemId);
      const remaining = remainingByBatch(s).get(n.ref.batchId) ?? 0;
      if (!item || remaining <= 0) return '這批已經用完了';
      const m = mutations.transaction(s, item, { type: 'Use', quantity: remaining, unit: item.baseUnit, reason: '到期前用完' });
      if (typeof m === 'string') return m;
      mutate(m);
      return { message: `已標記「${item.name}」用完`, undo: undoCreated(m), done: true };
    }
    case 'logMaintenance': {
      const asset = getRow<AssetRow>(s, 'asset', n.ref.assetId);
      const sch = getRow<ScheduleRow>(s, 'schedule', n.ref.scheduleId);
      if (!asset || !sch) return '找不到這個設備';
      const m = mutations.assetEvent(s, asset, { type: 'Maintenance', eventDate: today, description: sch.title, scheduleId: sch.id });
      if (typeof m === 'string') return m;
      const before = { lastDoneAt: sch.lastDoneAt, nextDueAt: sch.nextDueAt }; // 資料列會被就地更新，先記下
      mutate(m);
      return {
        message: `已記錄「${sch.title}」，下次 ${m.ops.find((o) => o.entity === 'schedule')?.fields?.nextDueAt ?? ''}`.replace(/-/g, '/'),
        undo: { label: '復原保養', ops: [{ entity: 'assetEvent', entityId: m.ids!.id, kind: 'delete' }, { entity: 'schedule', entityId: sch.id, kind: 'patch', fields: before }] },
        done: true,
      };
    }
    case 'completeTodo': {
      mutate(mutations.completeTodo(n.ref.eventId, n.ref.date, memberId));
      return { message: `已完成「${n.title}」`, undo: mutations.uncompleteTodo(n.ref.eventId, n.ref.date), done: true };
    }
    case 'addShopping': {
      const item = getRow<ItemRow>(s, 'item', n.ref.itemId);
      if (!item) return '找不到這個物品';
      const lastIn = liveRows<TxRow>(s, 'transaction').filter((x) => x.itemId === item.id && x.type === 'In' && x.inputQuantity > 0).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0];
      const m = mutations.addShopping({ itemId: item.id, name: item.name, quantity: lastIn?.inputQuantity ?? 1, unit: lastIn?.inputUnit ?? item.baseUnit });
      mutate(m);
      return { message: `已把「${item.name}」加入採購清單`, undo: { label: '復原', ops: [{ entity: 'shopping', entityId: m.ids!.id, kind: 'delete' }] }, done: true };
    }
    case 'openShopping':
      router.push('/shopping' as never);
      return { message: '', done: false };
    case 'openBudget':
      router.push('/ledger/budget' as never);
      return { message: '', done: false };
    case 'openVehicle':
      router.push((n.url ?? '/vehicle') as never);
      return { message: '', done: false };
    case 'openCircle':
      router.push((n.url ?? '/circles') as never);
      return { message: '', done: false };
    case 'openPlan':
    case 'openMeal':
    case 'openPoll':
    case 'openAnniversary':
      router.push((n.url ?? '/plans') as never);
      return { message: '', done: false };
    default:
      return { message: '', done: false };
  }
}

/** 撤銷一個 Mutation 新建的資料（刪除它建立的每一筆） */
function undoCreated(m: Mutation): Mutation {
  return { label: '復原', ops: m.ops.filter((o) => o.kind === 'create').map((o) => ({ entity: o.entity, entityId: o.entityId, kind: 'delete' as const })) };
}
