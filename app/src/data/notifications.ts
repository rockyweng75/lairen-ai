import {
  addDays, bookingReminders, budgetState, DEFAULT_EVENING, isShoppingTrip, planReminders, remindAt, reminderBody, planUrl, type PlanReminder, DEFAULT_DELIVERY, DEFAULT_RULES, DEFAULT_SETTINGS, formatNtd, formatQuantity, ledgerCategory, NOTIFY_CATEGORIES, nowTaipei, overdueForNext, upcomingFor,
  visibleNotifications, WARRANTY_REMIND_DAYS, audienceIncludes, compulsoryLapse, lapseReminderDay, loanCandidates, NO_LOANS, type LoanSources, type Delivery, type NotifyCandidate, type NotifyCategory, type NotifyRule, type NotifySettings, type NotifyStateRow, type Role,
} from '@home/shared';
import { budgetsFor, entryViews, expenseByCategory, hasPendingShopping } from '../modules/ledger/data';
import { itemViews, remainingByBatch, type BatchRow, type ScheduleRow, type TxRow } from '../modules/inventory/data';
import { planSets, todoViews, tripShoppingList, type PlanRow } from '../modules/plans/data';
import { getRow, liveRows, type SyncState } from './sync';
import { activeBookings, activeVehicles, kmPerDay, policiesOf, serviceItemsOf, vehicles } from '../modules/vehicle/data';
import { usageViews } from '../modules/inventory/usage';
import { billCandidates, billReminders, billTaxVehicles, billViews, paymentViews, type PrivateOpener } from '../modules/ledger/bills';
import { anniversaryReminders, mealChangeNotices, mealReminders, pollNotices, roundNotices } from '@home/shared';
import { anniversaries } from '../modules/plans/anniversaries';
import { polls, pollVotes } from '../modules/plans/polls';
import { mealChecks, mealDayOff, mealHabits, mealRounds, mealSettingsOf, mealStatsOn, memberIds, memberNames, roundReplies } from '../modules/plans/meals';

/** 用餐確認（#80）：截止前提醒未回覆者（今天與明天） */
export const mealReminderList = (s: SyncState, today: string, nowMs: number) => !mealStatsOn(s) ? [] : mealReminders({ today, settings: mealSettingsOf(s), memberIds: memberIds(s), checks: mealChecks(s), habits: mealHabits(s), nowMs, isOff: mealDayOff });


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
  return { delivery, settings: { ...DEFAULT_SETTINGS, ...(st ? { quietFrom: st.quietFrom !== undefined ? st.quietFrom : DEFAULT_SETTINGS.quietFrom, quietTo: st.quietTo !== undefined ? st.quietTo : DEFAULT_SETTINGS.quietTo, digestTime: st.digestTime ?? DEFAULT_SETTINGS.digestTime, eveningTime: st.eveningTime ?? DEFAULT_EVENING } : {}) } };
}
export function statesOf(s: SyncState, memberId: string): Map<string, NotifyStateRow> {
  const m = new Map<string, NotifyStateRow>();
  for (const r of liveRows<NotifyStateRow & { memberId: string }>(s, 'notificationState')) if (r.memberId === memberId) m.set(r.key, { key: r.key, state: r.state ?? 'Open', readAt: r.readAt ?? null, snoozeUntil: r.snoozeUntil ?? null });
  return m;
}

const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const when = (d: number) => (d < 0 ? `已過期 ${-d} 天` : d === 0 ? '今天到期' : `${d} 天後到期`);

const taipeiDate = (ms: number) => new Date(ms + 8 * 3600000).toISOString().slice(0, 10);
const fromReminder = (r: PlanReminder, action: string, actionLabel: string): NotifyCandidate => ({
  key: r.key, category: r.category, title: r.title, body: r.body, action, actionLabel, date: taipeiDate(r.at), owners: r.owners, ref: r.ref, at: r.at, url: r.url,
});

/**
 * 由目前資料推導所有通知（還沒套用對象與個人狀態）。
 * settings 是看通知那個人的時間設定（提醒時刻依個人的摘要、晚上提醒時間計算）。
 */
export function candidates(s: SyncState, rules: Record<NotifyCategory, NotifyRule>, today: string, now: string = nowTaipei(), settings: NotifySettings = DEFAULT_SETTINGS, loans: LoanSources = NO_LOANS, priv: BillPrivacy = {}): NotifyCandidate[] {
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
    // ＃109：還沒在採購清單的給「加入採購清單」（建議卡一鍵加入），已在清單的開清單
    const pending = hasPendingShopping(s, i.id);
    out.push({ key: `stock:${i.id}:${lastIn.get(i.id)?.id ?? '0'}`, category: 'Stock', title: `${i.name}不足`, body: `剩 ${formatQuantity(i.stock, i.baseUnit, i.conversions)}・安全存量 ${i.safetyStock}${pending ? '，已加入採購清單' : ''}`, action: pending ? 'openShopping' : 'addShopping', actionLabel: pending ? '查看清單' : '加入採購清單', date: today, owners: [], ref: { itemId: i.id } });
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
    out.push({ key: `exp:${b.id}`, category: 'Expiry', title: `${item.name}${when(d)}`, body: `剩 ${formatQuantity(r, item.baseUnit, item.conversions)}・${b.expiryDate.replace(/-/g, '/')}`, action: 'useUp', actionLabel: '標記已用完', date: addDays(b.expiryDate, -lead), due: b.expiryDate, owners: [], ref: { itemId: item.id, batchId: b.id } });
  }

  // 設備保養
  const mLead = rules.Maintenance.leadDays ?? 7;
  for (const sch of liveRows<ScheduleRow>(s, 'schedule')) {
    if (sch.nextDueAt > addDays(today, mLead)) continue;
    const asset = getRow<{ id: string; itemId: string; status: string }>(s, 'asset', sch.assetId);
    const item = asset && byId.get(asset.itemId);
    if (!asset || !item || asset.status === 'Disposed' || asset.status === 'Sold') continue;
    const d = days(today, sch.nextDueAt);
    out.push({ key: `mnt:${sch.id}:${sch.nextDueAt}`, category: 'Maintenance', title: `${item.name}：${sch.title}`, body: d < 0 ? `已超過 ${-d} 天` : d === 0 ? '今天該保養' : `${d} 天後該保養`, action: 'logMaintenance', actionLabel: '完成保養', date: addDays(sch.nextDueAt, -mLead), due: sch.nextDueAt, owners: [], ref: { itemId: item.id, assetId: asset.id, scheduleId: sch.id } });
  }

  // 設備保固（data-model AssetDocument）：到期前 30 天提醒並附上憑證狀況；「不再提醒」、丟棄或轉賣的不提醒
  for (const a of liveRows<{ id: string; itemId: string; status: string; warrantyUntil: string | null; warrantyReminderOff?: boolean }>(s, 'asset')) {
    const item = byId.get(a.itemId);
    if (!item || !a.warrantyUntil || a.warrantyReminderOff || a.status === 'Disposed' || a.status === 'Sold') continue;
    if (a.warrantyUntil < today || a.warrantyUntil > addDays(today, WARRANTY_REMIND_DAYS)) continue;
    const d = days(today, a.warrantyUntil);
    const docs = item.missingDocs.length ? `憑證缺 ${item.missingDocs.length} 項，先補拍再送修` : '保固卡、購買憑證、機身序號都在';
    out.push({ key: `wty:${a.id}:${a.warrantyUntil}`, category: 'Maintenance', title: `${item.name}：保固${d === 0 ? '今天' : ` ${d} 天後`}到期`, body: `${a.warrantyUntil.replace(/-/g, '/')}・${docs}`, action: 'openAsset', actionLabel: '查看憑證', date: addDays(a.warrantyUntil, -WARRANTY_REMIND_DAYS), due: a.warrantyUntil, owners: [], ref: { itemId: item.id, assetId: a.id }, url: `/asset/${item.id}` });
  }

  // 待辦（到期前 leadDays 天起，或到了提醒時間；指派對象＝負責人）
  // 有提醒設定的帶上提醒時刻（準時推播、點擊開待辦）；「不提醒」只在通知中心出現
  const tLead = rules.Todo.leadDays ?? 0;
  const nowMs = Date.parse(`${now}:00+08:00`);
  const tripCount = (e: PlanRow) => tripShoppingList(s, e, today).length;
  for (const v of todoViews(s, null, today)) {
    if (!v.due) continue;
    const at = remindAt(v.event, v.due, settings);
    // 有提醒時刻的：到提醒時間才出現（逾期、或管理者設了提前天數時照舊）
    const byLead = v.due < today || (v.due <= addDays(today, tLead) && (at == null || tLead > 0));
    if (!byLead && (at == null || at > nowMs)) continue;
    const d = days(today, v.due);
    const trip = isShoppingTrip(v.event);
    out.push({
      key: `todo:${v.event.id}:${v.due}`, category: 'Todo', title: v.event.title,
      body: trip || at != null ? reminderBody(v.event, v.due, today, trip ? tripCount(v.event) : undefined) : d < 0 ? `逾期 ${-d} 天` : d === 0 ? '今天' : `${d} 天後`,
      action: 'completeTodo', actionLabel: '完成', date: [addDays(v.due, -tLead), at != null ? taipeiDate(at) : '9999'].sort()[0], due: v.due, owners: v.event.assignees, ref: { eventId: v.event.id, date: v.due },
      at, url: planUrl(v.event, v.due),
    });
  }
  // 行程：到了提醒時間出現，行程結束後消失
  for (const r of planReminders(liveRows<PlanRow>(s, 'planEvent').filter((e) => e.kind === 'Event'), planSets(s), settings, nowMs, { horizonDays: 0 })) {
    if (r.at > nowMs) continue;
    out.push(fromReminder(r, 'openPlan', '查看行程'));
  }
  // 用餐確認（#80）：截止前 30 分鐘提醒未回覆者（截止後消失）；截止後改變回覆通知掌廚者
  for (const r of mealReminderList(s, today, nowMs)) {
    if (r.at > nowMs || (r.until != null && r.until <= nowMs)) continue;
    out.push(fromReminder(r, 'openMeal', '回覆'));
  }
  const mealNames = memberNames(s);
  if (mealStatsOn(s)) out.push(...mealChangeNotices({ today, settings: mealSettingsOf(s), checks: mealChecks(s), name: (id) => mealNames.get(id) ?? '家人' }));
  // 臨時統計（飲料、宵夜）：進行中、還沒回覆的人（不含發起人），截止後消失
  out.push(...roundNotices(mealRounds(s), roundReplies(s), memberIds(s), nowMs, today, (id) => mealNames.get(id) ?? '家人'));
  // 出席意願調查（#80 ②）：未回覆的人（發起人提醒時再推一次）、採用後通知參加者
  out.push(...pollNotices(polls(s), pollVotes(s), memberIds(s), nowMs, today));
  // 紀念日（#80 ③）：提前 N 天與當天（摘要時間），全家；當天結束後消失
  for (const r of anniversaryReminders(anniversaries(s), settings, nowMs, 0)) {
    if (r.at > nowMs || (r.until != null && r.until <= nowMs)) continue;
    out.push(fromReminder(r, 'openAnniversary', '準備'));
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

  // 車輛（#38）：保單到期、保養項目、驗車、牌照稅、燃料費、保固（同總覽「接下來」）
  const vLead = rules.Vehicle.leadDays ?? 30;
  // #81：設了固定支出（牌照稅、燃料費）的車，改由繳費提醒（有金額、可標記已繳），車輛不重複提醒
  const bills = billViews(s, priv.me ?? null, priv.open ?? null);
  const byBill = billTaxVehicles(bills);
  // issue 165-B 已出售、不再使用的車不提醒
  for (const v of activeVehicles(s)) {
    const policies = policiesOf(s, v.id);
    // issue 165-B 強制險過期：過期當天、之後每 3 天、30 天後每週各一則（key 帶提醒日），直到續保或停用；只寫車名與天數
    const lapse = compulsoryLapse(policies, today);
    if (lapse) {
      const day = lapseReminderDay(lapse.daysOver);
      out.push({
        key: `veh:lapse:${v.id}:${lapse.endDate}:${day}`, category: 'Vehicle', title: `${v.name}強制險已過期 ${lapse.daysOver} 天`,
        body: '沒有有效的強制險不能開車上路，請盡快續保', action: 'openVehicle', actionLabel: '續保', date: addDays(lapse.endDate, day), due: lapse.endDate, owners: [],
        ref: { vehicleId: v.id, policyId: lapse.policyId }, url: `/vehicle/insurance?vehicle=${v.id}&renew=${lapse.policyId}`,
      });
    }
    for (const u of upcomingFor(v, policies, serviceItemsOf(s, v.id), today, kmPerDay(s, v, today))) {
      if (lapse && u.refId === lapse.policyId) continue;
      if ((u.kind === 'licenseTax' || u.kind === 'fuelFee') && byBill.has(`${v.id}:${u.kind}`)) continue;
      const policy = u.kind === 'policy' ? policies.find((p) => p.id === u.refId) : undefined;
      // 保單用自己的提醒天數；保養與保固依「快到了」規則；其他依家庭設定的提前天數
      const lead = policy ? Math.max(0, ...policy.remindDays) : u.kind === 'service' || u.kind === 'warranty' ? null : vLead;
      if (lead == null ? u.status === 'ok' : u.daysLeft == null || u.daysLeft > lead) continue;
      const when = [u.daysLeft != null ? (u.daysLeft < 0 ? `已過 ${-u.daysLeft} 天` : u.daysLeft === 0 ? '今天' : `${u.daysLeft} 天後`) : null, u.kmLeft != null ? (u.kmLeft >= 0 ? `還有 ${u.kmLeft.toLocaleString('en-US')} km` : `超過 ${(-u.kmLeft).toLocaleString('en-US')} km`) : null].filter(Boolean).join('・');
      const item = u.kind === 'service' ? serviceItemsOf(s, v.id).find((x) => x.id === u.refId) : undefined;
      out.push({
        key: `veh:${v.id}:${u.key}:${item ? `${item.lastKm ?? 0}:${item.lastDate ?? ''}` : u.date ?? ''}`, category: 'Vehicle',
        title: `${v.name}：${u.label}${u.kind === 'service' ? (u.status === 'over' ? '已過期' : '快到了') : ''}`,
        body: `${u.window ? `繳納期間 ${u.window}・` : ''}${when}`,
        action: 'openVehicle', actionLabel: u.kind === 'service' ? '補登保養' : u.kind === 'policy' ? '續保' : '查看', date: lead == null || !u.date ? today : addDays(u.date, -lead), ...(u.date ? { due: u.date } : {}), owners: [],
        // ＃109：建議卡「新增保養行程／加入待辦」用（mutations.vehicleTodo）
        ref: { vehicleId: v.id, vehicleItem: u.key, vehicleItemKind: u.kind, vehicleItemLabel: u.label, ...(u.date ? { vehicleItemDate: u.date } : {}) },
      });
    }
  }
  // 共用車：超過結束時間未還車，提醒下一位預約者
  const names = new Map(liveRows<{ id: string; displayName: string }>(s, 'member').map((m) => [m.id, m.displayName]));
  const cars = new Map(vehicles(s).map((v) => [v.id, v.name]));
  for (const { overdue, next } of overdueForNext(activeBookings(s), now)) {
    out.push({ key: `veh:overdue:${overdue.id}`, category: 'Vehicle', title: `${cars.get(overdue.vehicleId) ?? '車'}可能還沒還`, body: `${names.get(overdue.memberId) ?? '家人'}的預約 ${overdue.end.slice(11, 16)} 已結束，還沒按「已還車」；你的預約 ${next.start.slice(11, 16)} 開始`, action: 'openVehicle', actionLabel: '查看調配', date: today, owners: [next.memberId], ref: { vehicleId: overdue.vehicleId }, at: Date.parse(`${overdue.end}:00+08:00`), url: '/vehicle/booking' });
  }
  // 車輛預約：開始前 30 分鐘提醒預約人，開始後消失
  for (const r of bookingReminders(activeBookings(s), nowMs, (id) => cars.get(id) ?? '車', 0)) {
    if (r.at > nowMs) continue;
    out.push(fromReminder(r, 'openVehicle', '查看預約'));
  }
  // 親友圈借用（issue 112）：借出／借入到期、別家的借用申請（來源見 circles.ts loanSources）
  out.push(...loanCandidates(loans, today, rules.Loan.leadDays ?? 1));
  // 固定支出（#81）：個人帳的只在本人裝置解得開，也只給本人
  out.push(...billCandidates(bills, paymentViews(s, priv.me ?? null, priv.open ?? null), today, settings));
  return out;
}

/** 個人帳的固定支出：本人 id 與解密（session.openPrivate）；沒有時只看共用帳 */
export interface BillPrivacy { me?: string | null; open?: PrivateOpener | null }

/** 我目前的通知 */
export function myNotifications(s: SyncState, me: { id: string; role: Role }, today: string, nowIso: string, loans: LoanSources = NO_LOANS, open: PrivateOpener | null = null) {
  const rules = rulesOf(s);
  const enabled = new Set(liveRows<{ key: string; isEnabled: boolean }>(s, 'module').filter((m) => m.isEnabled).map((m) => m.key));
  // 停用的模組不通知（車輛有資料但模組沒開時也不打擾）
  const { settings } = prefsOf(s, me.id);
  return visibleNotifications(candidates(s, rules, today, nowTaipei(Date.parse(nowIso)), settings, loans, { me: me.id, open }), rules, statesOf(s, me.id), me, nowIso).filter((n) => enabled.size === 0 || enabled.has(n.module))
    // 未還車只通知下一位預約者、預約提醒只給預約人（不受「誰收到」設定影響）
    .filter((n) => !(ownersOnly(n.key) || n.ref.personal === '1') || n.owners.includes(me.id));
}

const ownersOnly = (key: string) => key.startsWith('veh:overdue:') || key.startsWith('veh:booking:') || key.startsWith('meal:') || key.startsWith('poll:') || key.startsWith('round:');

/**
 * 還沒到時間的家庭計劃提醒與車輛預約（給推播預排）：只留這個人收得到的
 * （負責人；「全家」依通知規則「誰收到」；預約只給預約人）、模組有開、沒有完成或略過的。
 */
export function myUpcomingReminders(s: SyncState, me: { id: string; role: Role }, nowMs: number, open: PrivateOpener | null = null): PlanReminder[] {
  const rules = rulesOf(s);
  const { settings } = prefsOf(s, me.id);
  const enabled = new Set(liveRows<{ key: string; isEnabled: boolean }>(s, 'module').filter((m) => m.isEnabled).map((m) => m.key));
  const on = (k: string) => enabled.size === 0 || enabled.has(k);
  const today = taipeiDate(nowMs);
  const cars = new Map(vehicles(s).map((v) => [v.id, v.name]));
  const list = [
    ...(on('plans') ? planReminders(liveRows<PlanRow>(s, 'planEvent'), planSets(s), settings, nowMs, { tripCount: (e) => tripShoppingList(s, e, today).length }) : []),
    ...(on('vehicle') ? bookingReminders(activeBookings(s), nowMs, (id) => cars.get(id) ?? '車') : []),
    ...(on('ledger') ? billReminders(billViews(s, me.id, open), paymentViews(s, me.id, open), nowMs, settings) : []),
    ...(on('plans') ? mealReminderList(s, today, nowMs) : []),
    ...(on('plans') ? anniversaryReminders(anniversaries(s), settings, nowMs) : []),
  ];
  const states = statesOf(s, me.id);
  return list.filter((r) => {
    const st = states.get(r.key)?.state;
    if (st === 'Done' || st === 'Dismissed') return false;
    return r.ownersOnly ? r.owners.includes(me.id) : audienceIncludes(rules[r.category].audience, me, r.owners);
  });
}

