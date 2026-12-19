import { MEAL_STATUS_LABEL, MEAL_TONIGHT, type Meal, type NotifyView, type Suggestion, type SuggestAction } from '@home/shared';
import { runNotifyAction } from '../features/notifyActions';
import { getRow, type SyncState } from './sync';
import { mutations, type Mutation } from './mutations';
import type { ItemRow } from '../modules/inventory/data';
import { vehicles } from '../modules/vehicle/data';
import { billVehicle, billViews, estimateAmount, lastPaymentMethod, paymentViews, type PrivateOpener } from '../modules/ledger/bills';
import { formatNtd } from '@home/shared';

/** 一鍵動作的結果：寫入（附完成文字與復原）、導頁、開生活資訊確認面板，或錯誤文字 */
export type SuggestRun =
  | { kind: 'write'; message: string; undo: Mutation }
  | { kind: 'open'; href: string }
  | { kind: 'tip' }
  | string;

/**
 * 執行建議卡的一鍵動作（＃109）：寫入一律走 mutations（呼叫端 mutate 後顯示「已…・復原」）。
 * 庫存、到期、保養、待辦沿用通知中心的動作（runNotifyAction），丟棄與車輛待辦另外處理。
 */
export function runSuggestAction(s: SyncState, sg: Suggestion, a: SuggestAction, memberId: string | null, today: string, mutate: (m: Mutation) => void, priv: { open?: PrivateOpener | null; seal?: (v: unknown) => string } = {}): SuggestRun {
  switch (a.type) {
    case 'open':
      return { kind: 'open', href: a.href ?? '/notifications' };
    case 'lifeTip':
      return { kind: 'tip' };
    case 'mealEat':
    case 'mealSkip': {
      if (!memberId) return '找不到你的成員資料';
      const status = a.type === 'mealEat' ? 'Eat' : 'Skip';
      const m = mutations.replyMeal(s, { date: sg.ref.date, meal: sg.ref.meal as Meal, memberId, status }, Date.now(), today, memberId);
      if (typeof m === 'string') return m;
      mutate(m);
      return { kind: 'write', message: `已回覆${MEAL_TONIGHT[sg.ref.meal as Meal] ?? ''}${MEAL_STATUS_LABEL[status]}`, undo: m.undo };
    }
    case 'discard': {
      const item = getRow<ItemRow>(s, 'item', sg.ref.itemId);
      if (!item) return '找不到這個物品';
      const m = mutations.batchOut(s, item, sg.ref.batchId, 'Discard', '過期丟棄');
      if (typeof m === 'string') return m;
      mutate(m);
      return { kind: 'write', message: `已丟棄「${item.name}」`, undo: mutations.undoCreates(m) };
    }
    case 'payBill': {
      // #81 標記已繳：帶入金額（固定或上期）記一筆支出＋繳費紀錄；沒有金額時開固定支出頁輸入
      const b = billViews(s, memberId, priv.open ?? null).find((x) => x.id === sg.ref.billId);
      if (!b) return '找不到這筆固定支出';
      const payments = paymentViews(s, memberId, priv.open ?? null);
      const amount = estimateAmount(b, payments, sg.ref.period);
      if (amount == null) return { kind: 'open', href: `/ledger/bills?pay=${b.id}:${sg.ref.period}` };
      const m = mutations.payBill(b, sg.ref.period, { amount, date: today, paymentMethod: lastPaymentMethod(b, payments) }, memberId, priv.seal, billVehicle(s, b));
      if (typeof m === 'string') return m;
      mutate(m);
      return { kind: 'write', message: `已繳「${b.name}」${formatNtd(amount)}，已記入家計簿`, undo: mutations.undoCreates(m) };
    }
    case 'vehicleTodo': {
      const v = vehicles(s).find((x) => x.id === sg.ref.vehicleId);
      if (!v || !sg.ref.vehicleItem) return '找不到這輛車';
      const m = mutations.vehicleTodo(s, v, { key: sg.ref.vehicleItem, label: sg.ref.vehicleItemLabel ?? '', date: sg.ref.vehicleItemDate ?? null }, today);
      if (typeof m === 'string') return m;
      mutate(m);
      return { kind: 'write', message: `已在家庭計劃加入「${v.name}${sg.ref.vehicleItemLabel ?? ''}」`, undo: mutations.undoCreates(m) };
    }
    default: {
      const view = { key: sg.key, category: 'Stock', title: sg.title, body: sg.body, action: a.type, actionLabel: a.label, date: today, owners: sg.owners, ref: sg.ref, read: false, module: sg.module } as NotifyView;
      let wrote: Mutation | null = null;
      const r = runNotifyAction(s, view, memberId, (m) => { wrote = m; mutate(m); }, { push: () => {} });
      if (typeof r === 'string') return r;
      if (!wrote || !r.undo) return '這個建議已經處理過了';
      return { kind: 'write', message: r.message, undo: r.undo };
    }
  }
}
