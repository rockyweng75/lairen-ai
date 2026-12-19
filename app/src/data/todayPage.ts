import { addDays, billDueText, DOCUMENT_LABEL, formatNtd, formatQuantity, ledgerCard, usageText, type BillDue, type DocumentType, type LedgerCard, type ModuleKey, type NotifyCandidate, type TodayPending, upcomingFor } from '@home/shared';
import { activeVehicles, kmPerDay, policiesOf, serviceItemsOf } from '../modules/vehicle/data';
import { homeSummary, itemViews, type AssetRow, type ScheduleRow } from '../modules/inventory/data';
import { budgetsFor, entryViews, pendingAmounts, shoppingViews, type Opener } from '../modules/ledger/data';
import { todoViews, tripShoppingList, tripViews } from '../modules/plans/data';
import { liveRows, type SyncState } from './sync';
import { restockViews } from '../modules/inventory/usage';

/**
 * 今天頁（#63）App 端：把各模組資料整理成待處理（TodayPending），排序與合併交給 @home/shared `buildTodayPending`。
 * 只收已開啟的模組；上鎖遮蔽在畫面用 `maskTodayPending`。
 */

const md = (d: string) => d.slice(5).replace('-', '/');

export interface PendingContext {
  today: string;
  me: string | null;
  open: Opener;
  on: (m: ModuleKey) => boolean;
  /** #81 繳費：逾期、今天、快到期 */
  bills?: readonly BillDue[];
  /** #95 親友借用（通知中心推導） */
  loans?: readonly NotifyCandidate[];
  /** 停班停課（生活資訊快取，主動提醒同一個來源） */
  suspension?: { source: string; title: string; body: string } | null;
}

export function collectTodayPending(s: SyncState, c: PendingContext): TodayPending[] {
  const out: TodayPending[] = [];
  const { today } = c;
  if (c.on('inventory')) {
    const sum = homeSummary(s, today);
    const shopping = new Set(shoppingViews(s, () => '').map((r) => r.itemId).filter(Boolean));
    for (const x of sum.stockIssues) out.push({ key: `issue:${x.batchId}`, source: `issue:${x.batchId}`, kind: 'stockIssue', module: 'inventory', title: `${x.item.name}庫存差異`, detail: `多扣了 ${x.shortage} ${x.item.baseUnit}・待盤點`, due: null, action: '補回', ref: { batchId: x.batchId, itemId: x.item.id, shortage: String(x.shortage) } });
    for (const { item, usage } of restockViews(s, today, new Set(sum.low.map((i) => i.id)))) {
      out.push({ key: `restock:${item.id}`, source: `item:${item.id}`, kind: 'restock', module: 'inventory', title: usage.state === 'out' ? `${item.name}用完了` : `${item.name}快用完`, detail: usageText(usage, item.baseUnit), due: usage.state === 'out' ? today : addDays(today, Math.max(0, usage.days ?? 0)), action: shopping.has(item.id) ? undefined : '加採購', href: `/item/${item.id}`, ref: { itemId: item.id, mode: 'restock' } });
    }
    for (const i of sum.low) out.push({ key: `low:${i.id}`, source: `item:${i.id}`, kind: 'low', module: 'inventory', title: `${i.name}庫存不足`, detail: `剩 ${formatQuantity(i.stock, i.baseUnit, i.conversions)}・安全存量 ${i.safetyStock}`, due: null, action: shopping.has(i.id) ? undefined : '加採購', href: `/item/${i.id}`, ref: { itemId: i.id, mode: 'low' } });
    for (const { batch, item } of sum.expiryMissing) out.push({ key: `miss:${batch.id}`, source: `miss:${batch.id}`, kind: 'expiryMissing', module: 'inventory', title: item.name, detail: `${formatQuantity(batch.remaining, item.baseUnit, item.conversions)}・入庫 ${md(batch.createdAt.slice(0, 10))}`, due: null, action: '補效期', ref: { batchId: batch.id, name: item.name } });
    for (const { batch, item, days } of sum.expiringSoon) out.push({ key: `exp:${batch.id}`, source: `batch:${batch.id}`, kind: 'expiring', module: 'inventory', title: days < 0 ? `${item.name}過期 ${-days} 天` : days === 0 ? `${item.name}今天到期` : `${item.name} ${days} 天後到期`, detail: `${formatQuantity(batch.remaining, item.baseUnit, item.conversions)}・${md(batch.expiryDate!)}`, due: batch.expiryDate, action: '查看', href: `/item/${item.id}` });
    const items = new Map(itemViews(s).map((i) => [i.id, i]));
    const assets = new Map(liveRows<AssetRow>(s, 'asset').map((a) => [a.id, a]));
    for (const sc of liveRows<ScheduleRow>(s, 'schedule')) {
      const a = assets.get(sc.assetId);
      const item = a ? items.get(a.itemId) : undefined;
      if (!a || !item || a.status === 'Disposed' || a.status === 'Sold' || sc.nextDueAt > addDays(today, 7)) continue;
      out.push({ key: `mnt:${sc.id}`, source: `schedule:${sc.id}`, kind: 'maintenance', module: 'inventory', title: `${item.name}：${sc.title}`, detail: `下次保養 ${md(sc.nextDueAt)}`, due: sc.nextDueAt, action: '查看', href: `/asset/${item.id}` });
    }
    for (const i of sum.missingDocs) out.push({ key: `doc:${i.id}`, source: `doc:${i.id}`, kind: 'missingDoc', module: 'inventory', title: `${i.name}保固憑證待補`, detail: `缺 ${i.missingDocs.map((d) => DOCUMENT_LABEL[d as DocumentType]).join('、')}`, due: null, action: '補上', href: `/asset/${i.id}` });
    for (const n of c.loans ?? []) out.push({ key: n.key, source: n.ref.loanId ? `loan:${n.ref.loanId}` : n.key, kind: 'loan', module: 'inventory', title: n.title, detail: n.body, due: n.due ?? null, action: n.actionLabel ?? '查看', href: n.url ?? '/circles' });
  }
  if (c.on('ledger')) {
    for (const d of c.bills ?? []) out.push({ key: `bill:${d.bill.id}:${d.period}`, source: `bill:${d.bill.id}:${d.period}`, kind: 'bill', module: 'ledger', title: d.bill.name, detail: `${billDueText(d)}・${d.amount != null ? formatNtd(d.amount) : '金額待輸入'}${d.bill.ownerUserId ? '・個人' : ''}`, due: d.due, action: '已繳', href: `/ledger/bills?pay=${d.bill.id}:${d.period}`, ref: { billId: d.bill.id, period: d.period } });
    for (const e of pendingAmounts(entryViews(s, c.me, c.open))) out.push({ key: `amt:${e.id}`, source: `entry:${e.id}`, kind: 'pendingAmount', module: 'ledger', title: `${e.note || '採購'}金額待補`, detail: `${md(e.date)}・${e.ownerUserId ? '個人' : '共用'}・不計入合計`, due: null, action: '補金額', ref: { entryId: e.id } });
  }
  if (c.on('plans')) {
    for (const v of todoViews(s, c.me, today)) {
      if (!v.due || v.due > today) continue;
      out.push({ key: `todo:${v.event.id}:${v.due}`, source: `todo:${v.event.id}:${v.due}`, kind: 'todo', module: 'plans', title: v.event.title, detail: v.due < today ? `待辦・逾期（${md(v.due)}）` : '待辦・今天', due: v.due, action: '完成', href: `/plans/todos?open=${v.event.id}`, ref: { eventId: v.event.id, date: v.due } });
    }
    for (const t of tripViews(s)) {
      if (t.due > addDays(today, 3)) continue;
      const n = tripShoppingList(s, t.event, today).length;
      out.push({ key: `trip:${t.event.id}:${t.due}`, source: `trip:${t.event.id}:${t.due}`, kind: 'trip', module: 'plans', title: `${t.event.title}（預約採購）`, detail: `${t.due === today ? '今天' : md(t.due)}・清單 ${n} 項`, due: t.due, action: '查看', href: `/shopping?action=checkout&trip=${t.event.id}` });
    }
  }
  if (c.on('life') && c.suspension) out.push({ key: c.suspension.source, source: c.suspension.source, kind: 'suspension', module: 'life', title: c.suspension.title, detail: c.suspension.body, due: null, action: '查看', href: '/life/suspension' });
  return out;
}

/** 家計簿摘要卡：共用帳＋自己的個人帳（entryViews 只解得開自己的個人帳，ledgerCard 再排除別人的） */
export function ledgerCardOf(s: SyncState, me: string | null, open: Opener, today: string): LedgerCard {
  const month = today.slice(0, 7);
  return ledgerCard(entryViews(s, me, open), me, month, budgetsFor(s, month));
}

/** 家庭計劃摘要卡：今天（含逾期）未完成的待辦數與前兩項 */
export function plansCardOf(s: SyncState, me: string | null, today: string): { count: number; titles: string[] } {
  const list = todoViews(s, me, today).filter((v) => v.due && v.due <= today);
  return { count: list.length, titles: list.slice(0, 2).map((v) => v.event.title) };
}

/** 車輛摘要卡：所有車最近一項到期（日期優先，其次里程） */
export function vehicleCardOf(s: SyncState, today: string): { count: number; next: { label: string; vehicle: string; daysLeft: number | null; kmLeft: number | null } | null } {
  const list = activeVehicles(s);
  let best: { label: string; vehicle: string; daysLeft: number | null; kmLeft: number | null } | null = null;
  const rank = (x: { daysLeft: number | null; kmLeft: number | null }) => x.daysLeft ?? (x.kmLeft != null ? 100000 + x.kmLeft : Infinity);
  for (const v of list) {
    for (const u of upcomingFor(v, policiesOf(s, v.id), serviceItemsOf(s, v.id), today, kmPerDay(s, v, today))) {
      if (u.daysLeft == null && u.kmLeft == null) continue;
      const c = { label: u.label, vehicle: v.name, daysLeft: u.daysLeft, kmLeft: u.kmLeft };
      if (!best || rank(c) < rank(best)) best = c;
    }
  }
  return { count: list.length, next: best };
}
