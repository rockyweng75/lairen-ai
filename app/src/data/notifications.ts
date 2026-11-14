import {
  addDays, budgetState, DEFAULT_DELIVERY, DEFAULT_RULES, DEFAULT_SETTINGS, fixedReminders, formatNtd, formatQuantity, ledgerCategory, nextService, NOTIFY_CATEGORIES,
  visibleNotifications, type Delivery, type NotifyCandidate, type NotifyCategory, type NotifyRule, type NotifySettings, type NotifyStateRow, type Role,
} from '@home/shared';
import { budgetsFor, entryViews, expenseByCategory, hasPendingShopping } from './ledger';
import { itemViews, remainingByBatch, type BatchRow, type ScheduleRow, type TxRow } from './inventory';
import { todoViews } from './plans';
import { getRow, liveRows, type SyncState } from './sync';
import { vehicles } from './vehicle';
import { usageViews } from './usage';

/** 家庭規則（管理者設定，未設定用預設） */
export function rulesOf(s: SyncState): Record<NotifyCategory, NotifyRule> {
  const out = { ...DEFAULT_RULES };
  for (const c of NOTIFY_CATEGORIES) {
    const r = getRow<Partial<NotifyRule>>(s, 'notificationRule', `rule:${c}`);
    if (r) out[c] = { category: c, audience: r.audience ?? out[c].audience, leadDays: r.leadDays !== undefined ? r.leadDays : out[c].leadDays };
  }
  return out;
}
/** 個人偏好 */
export function prefsOf(s: SyncState, memberId: string): { delivery: Record<NotifyCategory, Delivery>; settings: NotifySettings } {
  const delivery = { ...DEFAULT_DELIVERY };
  for (const c of NOTIFY_CATEGORIES) {
    const p = getRow<{ delivery: Delivery }>(s, 'notificationPref', `${memberId}:${c}`);
    if (p?.delivery) delivery[c] = p.delivery;
  }
  const st = getRow<Partial<NotifySettings>>(s, 'notificationSettings', memberId);
  return { delivery, settings: { ...DEFAULT_SETTINGS, ...(st ? { quietFrom: st.quietFrom ?? DEFAULT_SETTINGS.quietFrom, quietTo: st.quietTo ?? DEFAULT_SETTINGS.quietTo, digestTime: st.digestTime ?? DEFAULT_SETTINGS.digestTime } : {}) } };
}
export function statesOf(s: SyncState, memberId: string): Map<string, NotifyStateRow> {
  const m = new Map<string, NotifyStateRow>();
  for (const r of liveRows<NotifyStateRow & { memberId: string }>(s, 'notificationState')) if (r.memberId === memberId) m.set(r.key, { key: r.key, state: r.state ?? 'Open', readAt: r.readAt ?? null, snoozeUntil: r.snoozeUntil ?? null });
  return m;
}

const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const when = (d: number) => (d < 0 ? `已過期 ${-d} 天` : d === 0 ? '今天到期' : `${d} 天後到期`);

/** 由目前資料推導所有通知（還沒套用對象與個人狀態） */
export function candidates(s: SyncState, rules: Record<NotifyCategory, NotifyRule>, today: string): NotifyCandidate[] {
  const out: NotifyCandidate[] = [];
  const items = itemViews(s);
  const byId = new Map(items.map((i) => [i.id, i]));

  // 庫存不足：以最後一次入庫區分，補貨後再次不足會是新的一則
  const lastIn = new Map<string, TxRow>();
  for (const t of liveRows<TxRow & { createdAt: string }>(s, 'transaction')) if (t.type === 'In') {
    const p = lastIn.get(t.itemId) as (TxRow & { createdAt: string }) | undefined;
    if (!p || p.createdAt < (t as TxRow & { createdAt: string }).createdAt) lastIn.set(t.itemId, t);
  }
  for (const i of items.filter((x) => x.low)) {
    out.push({ key: `stock:${i.id}:${lastIn.get(i.id)?.id ?? '0'}`, category: 'Stock', title: `${i.name}不足`, body: `剩 ${formatQuantity(i.stock, i.baseUnit, i.conversions)}，已加入採購清單`, action: 'openShopping', actionLabel: '查看清單', date: today, owners: [], ref: { itemId: i.id } });
  }

  // 用完再補登的推估（低於安全存量的已在上面通知）：一律標示「推估」與依據
  for (const { item: i, usage: u } of usageViews(s, today)) {
    if (i.low) continue;
    const pending = hasPendingShopping(s, i.id);
    const stock = `${Math.round(u.stock * 100) / 100} ${i.baseUnit}`;
    if (u.state === 'soon') {
      out.push({ key: `est:${i.id}:${u.lastUsedOn}:${stock}`, category: 'Stock', title: `推估：${i.name}約 ${u.days} 天後用完`, body: `依近 ${u.reports} 次用完紀錄推算，實際可能不同・剩 ${stock}`, action: pending ? 'openShopping' : 'addShopping', actionLabel: pending ? '查看清單' : '加入採購清單', date: today, owners: [], ref: { itemId: i.id } });
    } else if (u.state === 'out' && u.lastUsedOn) {
      out.push({ key: `out:${i.id}:${u.lastUsedOn}`, category: 'Stock', title: `${i.name}用完了`, body: `${Number(u.lastUsedOn.slice(5, 7))}/${Number(u.lastUsedOn.slice(8))} 補登・${pending ? '已在採購清單' : '還沒加入採購清單'}`, action: pending ? 'openShopping' : 'addShopping', actionLabel: pending ? '查看清單' : '加入採購清單', date: today, owners: [], ref: { itemId: i.id } });
    }
  }

  // 即將到期
  const lead = rules.Expiry.leadDays ?? 3;
  const rem = remainingByBatch(s);
  for (const b of liveRows<BatchRow>(s, 'batch')) {
    const r = rem.get(b.id) ?? 0;
    const item = byId.get(b.itemId);
    if (!item || r <= 0 || !b.expiryDate || b.expiryDate > addDays(today, lead)) continue;
    const d = days(today, b.expiryDate);
    out.push({ key: `exp:${b.id}`, category: 'Expiry', title: `${item.name}${when(d)}`, body: `剩 ${formatQuantity(r, item.baseUnit, item.conversions)}・${b.expiryDate.replace(/-/g, '/')}`, action: 'useUp', actionLabel: '標記已用完', date: addDays(b.expiryDate, -lead), owners: [], ref: { itemId: item.id, batchId: b.id } });
  }

  // 設備保養
  const mLead = rules.Maintenance.leadDays ?? 7;
  for (const sch of liveRows<ScheduleRow>(s, 'schedule')) {
    if (sch.nextDueAt > addDays(today, mLead)) continue;
    const asset = getRow<{ id: string; itemId: string; status: string }>(s, 'asset', sch.assetId);
    const item = asset && byId.get(asset.itemId);
    if (!asset || !item || asset.status === 'Disposed' || asset.status === 'Sold') continue;
    const d = days(today, sch.nextDueAt);
    out.push({ key: `mnt:${sch.id}:${sch.nextDueAt}`, category: 'Maintenance', title: `${item.name}：${sch.title}`, body: d < 0 ? `已超過 ${-d} 天` : d === 0 ? '今天該保養' : `${d} 天後該保養`, action: 'logMaintenance', actionLabel: '完成保養', date: addDays(sch.nextDueAt, -mLead), owners: [], ref: { itemId: item.id, assetId: asset.id, scheduleId: sch.id } });
  }

  // 待辦（到期前 leadDays 天起；指派對象＝負責人）
  const tLead = rules.Todo.leadDays ?? 0;
  for (const v of todoViews(s, null, today)) {
    if (!v.due || v.due > addDays(today, tLead)) continue;
    const d = days(today, v.due);
    out.push({ key: `todo:${v.event.id}:${v.due}`, category: 'Todo', title: v.event.title, body: d < 0 ? `逾期 ${-d} 天` : d === 0 ? '今天' : `${d} 天後`, action: 'completeTodo', actionLabel: '完成', date: addDays(v.due, -tLead), owners: v.event.assignees, ref: { eventId: v.event.id, date: v.due } });
  }

  // 預算（只看共用帳）
  const month = today.slice(0, 7);
  const budgets = budgetsFor(s, month);
  const spent = expenseByCategory(entryViews(s, null, () => null).filter((e) => !e.ownerUserId), month);
  for (const [cat, amount] of Object.entries(budgets)) {
    const st = budgetState(spent[cat] ?? 0, amount);
    if (st !== 'warn' && st !== 'over') continue;
    const name = ledgerCategory(cat).name;
    out.push({ key: `budget:${month}:${cat}:${st}`, category: 'Budget', title: st === 'over' ? `${name}超出預算` : `${name}已用 ${Math.round(((spent[cat] ?? 0) / amount) * 100)}%`, body: `${formatNtd(spent[cat] ?? 0)} / ${formatNtd(amount)}${st === 'over' ? `・超出 ${formatNtd((spent[cat] ?? 0) - amount)}` : ''}`, action: 'openBudget', actionLabel: '查看預算', date: today, owners: [], ref: { category: cat } });
  }

  // 車輛：保養（快到或到期）、稅費、保險、驗車
  const vLead = rules.Vehicle.leadDays ?? 30;
  for (const v of vehicles(s)) {
    const sv = nextService(v, today);
    if (sv && sv.status !== 'ok') {
      out.push({ key: `veh:${v.id}:service:${v.lastServiceKm ?? 0}:${v.lastServiceDate ?? ''}`, category: 'Vehicle', title: `${v.name}${sv.status === 'over' ? '保養已到期' : '快要保養'}`, body: [sv.kmLeft != null ? (sv.kmLeft >= 0 ? `還有 ${sv.kmLeft.toLocaleString('en-US')} km` : `超過 ${(-sv.kmLeft).toLocaleString('en-US')} km`) : null, sv.dueDate ? `或 ${sv.dueDate.replace(/-/g, '/')}` : null].filter(Boolean).join(' '), action: 'openVehicle', actionLabel: '記錄保養', date: today, owners: [], ref: { vehicleId: v.id } });
    }
    for (const r of fixedReminders(v, today)) {
      if (r.daysLeft > vLead) continue;
      out.push({ key: `veh:${v.id}:${r.key}:${r.date}`, category: 'Vehicle', title: `${v.name}：${r.label}`, body: `${r.window ? `繳納期間 ${r.window}・` : ''}${r.daysLeft < 0 ? `已過 ${-r.daysLeft} 天` : r.daysLeft === 0 ? '今天' : `${r.daysLeft} 天後`}`, action: 'openVehicle', actionLabel: '記錄繳費', date: addDays(r.date, -vLead), owners: [], ref: { vehicleId: v.id } });
    }
  }
  return out;
}

/** 我目前的通知 */
export function myNotifications(s: SyncState, me: { id: string; role: Role }, today: string, nowIso: string) {
  const rules = rulesOf(s);
  const enabled = new Set(liveRows<{ key: string; isEnabled: boolean }>(s, 'module').filter((m) => m.isEnabled).map((m) => m.key));
  // 停用的模組不通知（車輛有資料但模組沒開時也不打擾）
  return visibleNotifications(candidates(s, rules, today), rules, statesOf(s, me.id), me, nowIso).filter((n) => enabled.size === 0 || enabled.has(n.module));
}

