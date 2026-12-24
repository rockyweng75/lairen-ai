/**
 * 紀錄與總覽：把散在各物品頁、做完就看不到的資料整理成清單。
 * 全部由同步快照計算（離線可用），不新增資料表。
 */
import { addDays, ASSET_EVENT_LABEL, formatQuantity, toBase, upcomingFor, warrantyState, type AssetEventType, type Upcoming } from '@home/shared';
import { activeVehicles, kmPerDay, policiesOf, serviceItemsOf } from '../modules/vehicle/data';
import { billTaxVehicles, billViews } from '../modules/ledger/bills';
import { itemViews, remainingByBatch, type AssetEventRow, type AssetRow, type BatchRow, type ItemRow, type ScheduleRow, type TxRow } from '../modules/inventory/data';
import type { DepositRow } from '../modules/plans/data';
import type { AliasRow, BarcodeRow } from '../modules/inventory/scan';
import { liveRows, type SyncState } from './sync';

type Named = (id: string | null) => string | null;
const DAY = 86400000;
const dayDiff = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);
/** ISO 時間 → 台北日期 */
export const taipeiDate = (iso: string) => new Date(Date.parse(iso) + 8 * 3600000).toISOString().slice(0, 10);
const operationOf = (t: TxRow) => t.operationId ?? t.id;

// ── 全家異動紀錄 ─────────────────────────────

export type ActivityType = TxRow['type'];
export interface ActivityView {
  txId: string; itemId: string; name: string; type: ActivityType;
  /** 例：+12 包、−1 包、用完 */
  qtyText: string; date: string; at: string; by: string | null; byName: string | null; note: string;
  /** 自己 24 小時內的異動可撤銷；採購產生的要整筆撤銷，這裡不給 */
  undoable: boolean;
}

export function activityViews(s: SyncState, opts: { me: string | null; nowIso: string; name: Named }): ActivityView[] {
  const items = new Map(liveRows<ItemRow>(s, 'item').map((i) => [i.id, i]));
  const purchaseOps = new Set(liveRows<{ operationId?: string }>(s, 'purchase').map((p) => p.operationId).filter(Boolean) as string[]);
  const rows = liveRows<TxRow>(s, 'transaction');
  const byOp = new Map<string, number>();
  for (const r of rows) byOp.set(operationOf(r), (byOp.get(operationOf(r)) ?? 0) + r.quantityBase);
  const now = Date.parse(opts.nowIso);
  return rows
    .filter((t) => (t.inputQuantity !== 0 || t.type === 'In') && items.has(t.itemId))
    .map((t) => {
      const item = items.get(t.itemId)!;
      const fromPurchase = !!t.operationId && purchaseOps.has(t.operationId);
      const usedUp = t.type === 'Use' && t.reason === '用完補登' && Math.abs(t.inputQuantity) !== 1;
      const sign = t.type === 'In' || (t.type === 'Adjust' && t.inputQuantity > 0) ? '+' : '−';
      const qtyText = usedUp ? '用完' : `${sign}${Math.abs(t.inputQuantity)} ${t.inputUnit}`;
      const note = [
        t.type === 'Adjust' ? '盤點調整' : null,
        t.reason && t.reason !== '用完補登' ? t.reason : t.reason === '用完補登' ? '用完補登' : null,
        t.sourceMessageId ? '助手' : null,
      ].filter(Boolean).join('・');
      return {
        txId: t.id, itemId: t.itemId, name: item.name, type: t.type, qtyText,
        date: t.occurredOn ?? taipeiDate(t.createdAt), at: t.createdAt, by: t.createdBy, byName: opts.name(t.createdBy), note,
        undoable: !fromPurchase && !!opts.me && t.createdBy === opts.me && now - Date.parse(t.createdAt) < DAY && Math.abs(byOp.get(operationOf(t)) ?? 0) > 1e-9,
      };
    })
    .sort((a, b) => (a.date === b.date ? (a.at < b.at ? 1 : -1) : a.date < b.date ? 1 : -1));
}

/** 依日期分組（今天、昨天、M/D） */
export function groupByDate<T extends { date: string }>(list: T[], today: string): Array<{ label: string; date: string; rows: T[] }> {
  const out: Array<{ label: string; date: string; rows: T[] }> = [];
  for (const r of list) {
    let g = out[out.length - 1];
    if (!g || g.date !== r.date) {
      const d = dayDiff(r.date, today);
      g = { date: r.date, label: d === 0 ? '今天' : d === 1 ? '昨天' : `${Number(r.date.slice(5, 7))}/${Number(r.date.slice(8))}`, rows: [] };
      out.push(g);
    }
    g.rows.push(r);
  }
  return out;
}

// ── 丟棄與替換 ─────────────────────────────

export interface DisposalView {
  key: string; kind: 'asset' | 'consumable'; itemId: string; assetId: string | null; name: string; date: string;
  /** 已丟棄、已轉賣、已替換、過期丟棄… */
  label: string; tone: 'danger' | 'neutral';
  detail: string; value: number | null; byName: string | null;
  replacedBy: { itemId: string; name: string } | null;
  txId: string | null;
}

/** 每基本單位的最近買價（從採購明細推算，沒有金額時為 null） */
export function unitPrices(s: SyncState): Map<string, number> {
  const items = new Map(liveRows<ItemRow>(s, 'item').map((i) => [i.id, i]));
  const out = new Map<string, { at: string; price: number }>();
  for (const l of liveRows<{ itemId: string | null; quantity: number; unit: string; amount: number | null; createdAt: string }>(s, 'purchaseLine')) {
    const item = l.itemId ? items.get(l.itemId) : undefined;
    if (!item || l.amount == null || !(l.amount > 0)) continue;
    const q = toBase(l.quantity, item.baseUnit, item.conversions, l.unit);
    if (!q) continue;
    const prev = out.get(item.id);
    if (!prev || prev.at < l.createdAt) out.set(item.id, { at: l.createdAt, price: l.amount / q });
  }
  return new Map([...out].map(([k, v]) => [k, v.price]));
}

const monthsText = (from: string, to: string) => {
  const m = (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7)) - (Number(to.slice(8)) < Number(from.slice(8)) ? 1 : 0);
  if (m < 1) return '不到 1 個月';
  return m >= 12 ? `${Math.floor(m / 12)} 年${m % 12 ? ` ${m % 12} 個月` : ''}` : `${m} 個月`;
};

export function disposalViews(s: SyncState, name: Named): DisposalView[] {
  const items = new Map(liveRows<ItemRow>(s, 'item').map((i) => [i.id, i]));
  const assets = liveRows<AssetRow>(s, 'asset');
  const events = liveRows<AssetEventRow & { replacedByItemId?: string | null; createdBy?: string | null }>(s, 'assetEvent');
  const prices = unitPrices(s);
  const out: DisposalView[] = [];
  for (const a of assets) {
    if (a.status !== 'Disposed' && a.status !== 'Sold') continue;
    const item = items.get(a.itemId);
    if (!item) continue;
    const mine = events.filter((e) => e.assetId === a.id);
    const end = mine.filter((e) => e.type === 'Dispose' || e.type === 'Sell').sort((x, y) => (x.eventDate < y.eventDate ? 1 : -1))[0];
    const date = end?.eventDate ?? taipeiDate(a.updatedAt);
    const repairs = mine.filter((e) => e.type === 'Repair');
    const services = mine.filter((e) => e.type === 'Maintenance' || e.type === 'ConsumableReplace').length;
    const repl = end?.replacedByItemId ? items.get(end.replacedByItemId) : undefined;
    const detail = [
      a.purchaseDate ? `用了 ${monthsText(a.purchaseDate, date)}` : null,
      repairs.length ? `修理 ${repairs.length} 次${repairs.some((r) => r.cost) ? `共 NT$ ${repairs.reduce((n, r) => n + (r.cost ?? 0), 0).toLocaleString('en-US')}` : ''}` : null,
      services ? `保養 ${services} 次` : null,
      end?.description || null,
    ].filter(Boolean).join('・');
    out.push({
      key: `asset:${a.id}`, kind: 'asset', itemId: item.id, assetId: a.id, name: item.name, date,
      label: repl ? '已替換' : ASSET_EVENT_LABEL[(a.status === 'Sold' ? 'Sell' : 'Dispose') as AssetEventType], tone: 'neutral',
      detail, value: null, byName: name(end?.createdBy ?? null), replacedBy: repl ? { itemId: repl.id, name: repl.name } : null, txId: null,
    });
  }
  const rows = liveRows<TxRow>(s, 'transaction').filter((t) => t.type === 'Discard');
  const qtyByOp = new Map<string, number>();
  for (const r of rows) qtyByOp.set(operationOf(r), (qtyByOp.get(operationOf(r)) ?? 0) - r.quantityBase);
  for (const t of rows) {
    if (t.inputQuantity === 0) continue;
    const item = items.get(t.itemId);
    if (!item) continue;
    const base = qtyByOp.get(operationOf(t)) ?? 0;
    const price = prices.get(item.id);
    const expired = !t.reason || /過期/.test(t.reason);
    out.push({
      key: `tx:${t.id}`, kind: 'consumable', itemId: item.id, assetId: null, name: item.name, date: t.occurredOn ?? taipeiDate(t.createdAt),
      label: expired ? '過期' : '丟棄', tone: 'danger',
      detail: [`丟 ${formatQuantity(base, item.baseUnit, item.conversions)}`, t.reason && !/過期/.test(t.reason) ? t.reason : null].filter(Boolean).join('・'),
      value: price != null ? Math.round(price * base) : null, byName: name(t.createdBy), replacedBy: null, txId: t.id,
    });
  }
  return out.sort((a, b) => (a.date < b.date ? 1 : -1));
}

/** 今年丟掉的耗材：次數、估計金額、最常丟的物品 */
export function disposalStats(list: DisposalView[], today: string) {
  const year = list.filter((d) => d.kind === 'consumable' && d.date.slice(0, 4) === today.slice(0, 4));
  const counts = new Map<string, number>();
  for (const d of year) counts.set(d.name, (counts.get(d.name) ?? 0) + 1);
  const top = [...counts].sort((a, b) => b[1] - a[1])[0];
  return { count: year.length, value: year.reduce((n, d) => n + (d.value ?? 0), 0), priced: year.some((d) => d.value != null), top: top && top[1] > 1 ? { name: top[0], times: top[1] } : null };
}

// ── 到期總覽 ─────────────────────────────

export type DueKind = 'expiry' | 'maintenance' | 'warranty' | 'vehicle';
export type DueBucket = 'overdue' | 'week' | 'month';
export interface DueView {
  key: string; kind: DueKind; bucket: DueBucket; date: string; days: number;
  title: string; sub: string; itemId: string; assetId: string | null; batchId: string | null; scheduleId: string | null;
  /** 車輛到期項目（#38）：保單、保養項目、驗車、稅費、保固 */
  vehicle?: { id: string; upcoming: Upcoming } | null;
}
export const DUE_BUCKET_LABEL: Record<DueBucket, string> = { overdue: '已過期', week: '7 天內', month: '30 天內' };

export function dueViews(s: SyncState, today: string): DueView[] {
  const items = new Map(itemViews(s).map((i) => [i.id, i]));
  const rem = remainingByBatch(s);
  const limit = addDays(today, 30);
  const bucket = (d: number): DueBucket => (d < 0 ? 'overdue' : d <= 7 ? 'week' : 'month');
  const out: DueView[] = [];
  for (const b of liveRows<BatchRow>(s, 'batch')) {
    const r = rem.get(b.id) ?? 0;
    const item = items.get(b.itemId);
    if (!item || r <= 0 || !b.expiryDate || b.expiryDate > limit) continue;
    const d = dayDiff(today, b.expiryDate);
    out.push({
      key: `exp:${b.id}`, kind: 'expiry', bucket: bucket(d), date: b.expiryDate, days: d, title: item.name,
      sub: `${d < 0 ? `過期 ${-d} 天` : d === 0 ? '今天到期' : `${Number(b.expiryDate.slice(5, 7))}/${Number(b.expiryDate.slice(8))} 到期`}・剩 ${formatQuantity(r, item.baseUnit, item.conversions)}`,
      itemId: item.id, assetId: null, batchId: b.id, scheduleId: null,
    });
  }
  const assets = new Map(liveRows<AssetRow>(s, 'asset').map((a) => [a.id, a]));
  for (const sch of liveRows<ScheduleRow>(s, 'schedule')) {
    const a = assets.get(sch.assetId);
    const item = a && items.get(a.itemId);
    if (!a || !item || a.status === 'Disposed' || a.status === 'Sold' || sch.nextDueAt > limit) continue;
    const d = dayDiff(today, sch.nextDueAt);
    out.push({
      key: `mnt:${sch.id}`, kind: 'maintenance', bucket: bucket(d), date: sch.nextDueAt, days: d, title: `${item.name}・${sch.title}`,
      sub: `${d < 0 ? `晚了 ${-d} 天` : d === 0 ? '今天' : `${Number(sch.nextDueAt.slice(5, 7))}/${Number(sch.nextDueAt.slice(8))}`}・每 ${sch.intervalDays} 天`,
      itemId: item.id, assetId: a.id, batchId: null, scheduleId: sch.id,
    });
  }
  for (const a of assets.values()) {
    const item = items.get(a.itemId);
    if (!item || !a.warrantyUntil || a.warrantyReminderOff || a.status === 'Disposed' || a.status === 'Sold') continue;
    const st = warrantyState(a.warrantyUntil, today);
    const d = dayDiff(today, a.warrantyUntil);
    // 保固只列快到期與剛過期 30 天內的
    if (st !== 'expiring' && !(st === 'expired' && d >= -30)) continue;
    if (a.warrantyUntil > limit) continue;
    out.push({
      key: `wty:${a.id}`, kind: 'warranty', bucket: bucket(d), date: a.warrantyUntil, days: d, title: `${item.name}・保固${d < 0 ? '已到期' : '到期'}`,
      sub: d < 0 ? `${-d} 天前到期` : `${Number(a.warrantyUntil.slice(5, 7))}/${Number(a.warrantyUntil.slice(8))}・要延長保固可以趁現在`,
      itemId: item.id, assetId: a.id, batchId: null, scheduleId: null,
    });
  }
  // 車輛（模組啟用時）：30 天內到期或已「快到了／已過期」的項目
  const vehicleOn = liveRows<{ key: string; isEnabled: boolean }>(s, 'module').some((m) => m.key === 'vehicle' && m.isEnabled);
  // 設了共用固定支出（牌照稅、燃料費）的車改由繳費提醒，這裡不重複列（同通知中心，#81）
  const byBill = vehicleOn ? billTaxVehicles(billViews(s, null, null)) : new Set<string>();
  for (const v of vehicleOn ? activeVehicles(s) : []) {
    for (const u of upcomingFor(v, policiesOf(s, v.id), serviceItemsOf(s, v.id), today, kmPerDay(s, v, today))) {
      if ((u.kind === 'licenseTax' || u.kind === 'fuelFee') && byBill.has(`${v.id}:${u.kind}`)) continue;
      const date = u.date ?? today;
      if (date > limit && u.status === 'ok') continue;
      const d = dayDiff(today, date);
      out.push({
        key: `veh:${v.id}:${u.key}`, kind: 'vehicle', bucket: u.status === 'over' ? 'overdue' : bucket(d), date, days: d, title: `${v.name}・${u.label}`,
        sub: [u.date ? `${d < 0 ? `晚了 ${-d} 天` : d === 0 ? '今天' : `${Number(date.slice(5, 7))}/${Number(date.slice(8))}`}` : null, u.kmLeft != null ? (u.kmLeft >= 0 ? `還有 ${u.kmLeft.toLocaleString('en-US')} km` : `超過 ${(-u.kmLeft).toLocaleString('en-US')} km`) : null, u.window ? `繳納期間 ${u.window}` : null].filter(Boolean).join('・'),
        itemId: '', assetId: null, batchId: null, scheduleId: null, vehicle: { id: v.id, upcoming: u },
      });
    }
  }
  return out.sort((a, b) => (a.date === b.date ? a.title.localeCompare(b.title, 'zh-Hant') : a.date < b.date ? -1 : 1));
}

// ── 歷史補齊 ─────────────────────────────

export interface BoughtView { id: string; itemId: string | null; name: string; quantity: number; unit: string; date: string; byName: string | null; store: string | null; planned: boolean; reason: string | null }

/** 已買：清單劃掉的項目＋採購明細中清單外的品項 */
export function boughtViews(s: SyncState, name: Named, limitDays = 90, today?: string): BoughtView[] {
  const purchases = new Map(liveRows<{ id: string; date: string; store: string; operationId?: string; createdBy: string | null }>(s, 'purchase').map((p) => [p.id, p]));
  const byOp = new Map([...purchases.values()].filter((p) => p.operationId).map((p) => [p.operationId!, p]));
  const items = new Map(liveRows<ItemRow>(s, 'item').map((i) => [i.id, i]));
  const out: BoughtView[] = [];
  const coveredLines = new Set<string>();
  const lines = liveRows<{ id: string; purchaseId: string; itemId: string | null; freeText: string | null; quantity: number; unit: string; shoppingListItemId: string | null; unplannedReason: string | null }>(s, 'purchaseLine');
  for (const r of liveRows<{ id: string; itemId: string | null; name: string; quantity: number; unit: string; status: string; boughtBy?: string | null; updatedAt: string; createdBy: string | null }>(s, 'shopping')) {
    if (r.status !== 'Bought') continue;
    const p = r.boughtBy ? byOp.get(r.boughtBy) : undefined;
    const line = p ? lines.find((l) => l.purchaseId === p.id && (l.shoppingListItemId === r.id || (r.itemId && l.itemId === r.itemId))) : undefined;
    if (line) coveredLines.add(line.id);
    out.push({
      id: r.id, itemId: r.itemId, name: (r.itemId && items.get(r.itemId)?.name) || r.name, quantity: line?.quantity ?? r.quantity, unit: line?.unit ?? r.unit,
      date: p?.date ?? taipeiDate(r.updatedAt), byName: name(p?.createdBy ?? null), store: p?.store || null, planned: true, reason: null,
    });
  }
  for (const l of lines) {
    if (coveredLines.has(l.id) || l.shoppingListItemId) continue;
    const p = purchases.get(l.purchaseId);
    if (!p) continue;
    out.push({
      id: `line:${l.id}`, itemId: l.itemId, name: (l.itemId && items.get(l.itemId)?.name) || l.freeText || '品項', quantity: l.quantity, unit: l.unit,
      date: p.date, byName: name(p.createdBy), store: p.store || null, planned: false, reason: l.unplannedReason,
    });
  }
  const since = today ? addDays(today, -limitDays) : null;
  return out.filter((b) => !since || b.date >= since).sort((a, b) => (a.date < b.date ? 1 : -1));
}
export const UNPLANNED_LABEL: Record<string, string> = { Impulse: '衝動', Promotion: '促銷囤貨', Urgent: '臨時需要', Other: '清單外' };

export interface HandledNotice { key: string; title: string; body: string; state: 'Done' | 'Dismissed'; at: string; category: string | null }

/** 已處理的通知（完成、略過；處理時記下標題，條件消失後仍看得到） */
export function handledNotices(s: SyncState, memberId: string, nowIso: string, days = 30): HandledNotice[] {
  const since = new Date(Date.parse(nowIso) - days * DAY).toISOString();
  return liveRows<{ memberId: string; key: string; state?: string; title?: string; body?: string; category?: string; updatedAt: string; handledAt?: string }>(s, 'notificationState')
    .filter((r) => r.memberId === memberId && (r.state === 'Done' || r.state === 'Dismissed') && r.title && (r.handledAt ?? r.updatedAt) >= since)
    .map((r) => ({ key: r.key, title: r.title!, body: r.body ?? '', state: r.state as 'Done' | 'Dismissed', at: r.handledAt ?? r.updatedAt, category: r.category ?? null }))
    .sort((a, b) => (a.at < b.at ? 1 : -1));
}

export function depositsOf(s: SyncState, goalId: string, name: Named) {
  return liveRows<DepositRow>(s, 'savingsDeposit')
    .filter((d) => d.goalId === goalId)
    .map((d) => ({ ...d, byName: name(d.userId) }))
    .sort((a, b) => (a.date < b.date ? 1 : -1));
}

export function barcodesOf(s: SyncState, itemId: string) {
  return {
    barcodes: liveRows<BarcodeRow>(s, 'itemBarcode').filter((b) => b.itemId === itemId).sort((a, b) => a.barcode.localeCompare(b.barcode)),
    aliases: liveRows<AliasRow>(s, 'productAlias').filter((a) => a.itemId === itemId).sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant')),
  };
}
