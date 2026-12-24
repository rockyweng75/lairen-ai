import { describe, expect, it } from 'vitest';
import type { NotifyCandidate } from '../src/notifications';
import type { LifeTip } from '../src/life/rules';
import {
  buildSuggestions, DEFAULT_SUGGEST_PREFS, EMPTY_SUGGEST_MEMORY, inSuggestQuiet, markHandled, maskSuggestions, muteKind, normalizeSuggestPrefs, planSuggestionPushes,
  pruneSuggestMemory, snooze, snoozeChoices, snoozeUntil, suggestPushId, unmarkHandled, urgencyOf, visibleSuggestions, type SuggestSnapshot,
} from '../src/suggest';

const today = '2026-12-04';
const ms = (iso: string) => Date.parse(iso);
const n = (p: Partial<NotifyCandidate> & Pick<NotifyCandidate, 'key' | 'category'>): NotifyCandidate => ({ title: p.key, body: '', action: null, actionLabel: null, date: today, owners: [], ref: {}, ...p });

const low = n({ key: 'stock:milk:tx1', category: 'Stock', title: '牛奶不足', body: '剩 1 瓶', action: 'addShopping', ref: { itemId: 'milk' } });
const yogurt = n({ key: 'exp:b1', category: 'Expiry', title: '優格 2 天後到期', due: '2026-12-06', action: 'useUp', ref: { itemId: 'yog', batchId: 'b1' } });
const filter = n({ key: 'mnt:s1:2026-12-01', category: 'Maintenance', title: '淨水器：換濾心', due: '2026-12-01', action: 'logMaintenance', ref: { itemId: 'w', assetId: 'a', scheduleId: 's1' } });
const todo = n({ key: 'todo:e1:2026-12-04', category: 'Todo', title: '倒垃圾', due: today, action: 'completeTodo', owners: ['dad'], ref: { eventId: 'e1', date: today } });
const budget = n({ key: 'budget:2026-12:food:warn', category: 'Budget', title: '餐飲已用 85%', ref: { category: 'food' } });
const car = n({ key: 'veh:v1:svc:oil:0:', category: 'Vehicle', title: '小白：機油快到了', due: '2026-12-20', ref: { vehicleId: 'v1', vehicleItem: 'svc:oil', vehicleItemKind: 'service' } });
const loan = n({ key: 'loan:out:L1:2026-12-05', category: 'Loan', title: '李家借的「電鑽」明天到期', due: '2026-12-05', url: '/circles/C1', ref: { circleId: 'C1', loanId: 'L1' } });
const rain: LifeTip = { id: 'rain:2026-12-04', kind: 'rain', title: '下午降雨 70%', body: '出門帶傘', actionLabel: null, action: { type: 'none' } };
const storm: LifeTip = { id: 'storm:2026-12-05', kind: 'storm', title: '明天大雨特報', body: '收衣服、檢查排水', actionLabel: '加入待辦', action: { type: 'addTodo', title: '檢查排水', date: '2026-12-04' } };

const snap = (p: Partial<SuggestSnapshot> = {}): SuggestSnapshot => ({ today, notices: [], shoppingItemIds: [], ...p });

describe('主動提醒：各來源規則（#109）', () => {
  it('庫存不足 → 加入採購；已在採購清單就不建議', () => {
    const [s] = buildSuggestions(snap({ notices: [low] }));
    expect(s).toMatchObject({ kind: 'stock', module: 'inventory', source: 'item:milk', actions: [{ type: 'addShopping', label: '加入採購' }] });
    expect(buildSuggestions(snap({ notices: [low], shoppingItemIds: ['milk'] }))).toEqual([]);
    expect(buildSuggestions(snap({ notices: [{ ...low, action: 'openShopping' }] }))).toEqual([]);
  });
  it('到期 → 標記用掉／丟棄；保養 → 記保養；待辦 → 完成', () => {
    const list = buildSuggestions(snap({ notices: [yogurt, filter, todo] }));
    expect(list.find((s) => s.kind === 'expiry')!.actions.map((a) => a.type)).toEqual(['useUp', 'discard']);
    expect(list.find((s) => s.kind === 'care')!.actions[0]).toEqual({ type: 'logMaintenance', label: '記保養' });
    expect(list.find((s) => s.kind === 'plan')).toMatchObject({ owners: ['dad'], actions: [{ type: 'completeTodo' }] });
  });
  it('保固通知（保養類別）→ 查看設備，和 App 的保固建議合併成一張', () => {
    const wty = n({ key: 'wty:a1:2027-01-03', category: 'Maintenance', title: '冷氣：保固 30 天後到期', due: '2027-01-03', action: 'openAsset', url: '/asset/i1', ref: { itemId: 'i1', assetId: 'a1' } });
    const fact = { source: 'wty:a1', kind: 'care' as const, title: '冷氣保固快到期', body: '1/3 到期', due: '2027-01-03', href: '/asset/i1', actionLabel: '查看設備' };
    const list = buildSuggestions(snap({ notices: [wty], facts: [fact] }));
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ kind: 'care', source: 'wty:a1' });
    expect(list[0].actions).toEqual([{ type: 'open', label: '查看設備', href: '/asset/i1' }]);
  });
  it('預算 → 查看明細；車輛 → 新增保養行程（家庭計劃沒開只能查看）；借出 → 提醒歸還', () => {
    const list = buildSuggestions(snap({ notices: [budget, car, loan], plansOn: true }));
    expect(list.find((s) => s.kind === 'budget')).toMatchObject({ module: 'ledger', actions: [{ type: 'open', href: '/ledger/budget' }] });
    expect(list.find((s) => s.kind === 'vehicle')!.actions[0]).toEqual({ type: 'vehicleTodo', label: '新增保養行程' });
    expect(buildSuggestions(snap({ notices: [car] }))[0].actions.map((a) => a.type)).toEqual(['open']);
    expect(list.find((s) => s.kind === 'loan')!.actions[0]).toEqual({ type: 'open', label: '提醒歸還', href: '/circles/C1' });
  });
  it('生活資訊提醒與其他來源（保固、停班課）', () => {
    const list = buildSuggestions(snap({ lifeTips: [rain], facts: [{ source: 'wty:a1', kind: 'care', title: '冷氣保固下月到期', body: '1/3 到期', due: '2027-01-03', href: '/asset/i1', actionLabel: '查看設備' }] }));
    expect(list.find((s) => s.kind === 'life')).toMatchObject({ key: `life:rain:2026-12-04@${today}`, actions: [{ type: 'lifeTip', label: '開啟詳情' }], tip: rain });
    expect(list.find((s) => s.source === 'wty:a1')).toMatchObject({ key: 'wty:a1@2027-01-03', actions: [{ type: 'open', label: '查看設備', href: '/asset/i1' }] });
  });
});

describe('排序與去重', () => {
  it('逾期 > 今天 > 明天 > 之後；颱風大雨排很前面', () => {
    expect(urgencyOf('care', '2026-12-01', today)).toBeGreaterThan(urgencyOf('care', today, today));
    expect(urgencyOf('care', today, today)).toBeGreaterThan(urgencyOf('care', '2026-12-05', today));
    const list = buildSuggestions(snap({ notices: [car, yogurt, filter, budget], lifeTips: [storm] }));
    expect(list[0].kind).toBe('care');
    expect(list.map((s) => s.kind).slice(0, 3)).toEqual(['care', 'life', 'expiry']);
    expect(list.at(-1)!.kind).toBe('budget');
  });
  it('同一個來源只留最急的一張；同一件事 key 固定', () => {
    const est = n({ key: 'est:milk:2026-12-01:1 瓶', category: 'Stock', title: '推估：牛奶約 3 天後用完', action: 'addShopping', ref: { itemId: 'milk' } });
    const list = buildSuggestions(snap({ notices: [est, low] }));
    expect(list).toHaveLength(1);
    expect(buildSuggestions(snap({ notices: [low] }))[0].key).toBe(buildSuggestions(snap({ notices: [low] }))[0].key);
  });
});

describe('已處理、稍後提醒、不要再提醒', () => {
  const list = buildSuggestions(snap({ notices: [low, yogurt, budget] }));
  const now = ms('2026-12-04T10:00:00+08:00');
  it('處理後消失，復原後回來', () => {
    const m = markHandled(EMPTY_SUGGEST_MEMORY, low.key, today);
    expect(visibleSuggestions(list, DEFAULT_SUGGEST_PREFS, m, now).map((s) => s.key)).not.toContain(low.key);
    expect(visibleSuggestions(list, DEFAULT_SUGGEST_PREFS, unmarkHandled(m, low.key), now).map((s) => s.key)).toContain(low.key);
  });
  it('今晚＝20:00、明天＝08:00；過了 20:00 只能選明天；時間到再出現', () => {
    expect(snoozeUntil('tonight', now)).toBe(ms('2026-12-04T20:00:00+08:00'));
    expect(snoozeUntil('tomorrow', now)).toBe(ms('2026-12-05T08:00:00+08:00'));
    expect(snoozeChoices(now)).toEqual(['tonight', 'tomorrow']);
    expect(snoozeChoices(ms('2026-12-04T21:00:00+08:00'))).toEqual(['tomorrow']);
    // 台北 23:30 已是 UTC 同一天 15:30；跨午夜（台北 00:30）時「明天」是隔天早上
    expect(snoozeUntil('tomorrow', ms('2026-12-05T00:30:00+08:00'))).toBe(ms('2026-12-06T08:00:00+08:00'));
    const m = snooze(EMPTY_SUGGEST_MEMORY, yogurt.key, snoozeUntil('tonight', now));
    expect(visibleSuggestions(list, DEFAULT_SUGGEST_PREFS, m, now).map((s) => s.key)).not.toContain(yogurt.key);
    expect(visibleSuggestions(list, DEFAULT_SUGGEST_PREFS, m, ms('2026-12-04T20:00:01+08:00')).map((s) => s.key)).toContain(yogurt.key);
  });
  it('不要再提醒這類：整類不出現，可在設定恢復', () => {
    const p = muteKind(DEFAULT_SUGGEST_PREFS, 'stock');
    expect(visibleSuggestions(list, p, EMPTY_SUGGEST_MEMORY, now).some((s) => s.kind === 'stock')).toBe(false);
    expect(visibleSuggestions(list, muteKind(p, 'stock', false), EMPTY_SUGGEST_MEMORY, now).some((s) => s.kind === 'stock')).toBe(true);
  });
  it('設定正規化與紀錄清理', () => {
    expect(normalizeSuggestPrefs(null)).toEqual(DEFAULT_SUGGEST_PREFS);
    expect(normalizeSuggestPrefs({ muted: ['stock', 'x' as never], dailyLimit: 99, quietFrom: null })).toMatchObject({ muted: ['stock'], dailyLimit: 10, quietFrom: null });
    const m = { handled: { a: '2026-11-01', b: '2026-12-03' }, snoozed: { c: now + 1000, d: now - 2 * 86400000 }, pushed: { 'sug:x': now - 3 * 86400000, 'sug:y': now } };
    const out = pruneSuggestMemory(m, new Set(['c', 'd']), today, now);
    expect(out).toEqual({ handled: { b: '2026-12-03' }, snoozed: { c: now + 1000 }, pushed: { 'sug:y': now } });
  });
});

describe('上鎖遮蔽', () => {
  it('上鎖模組與鎖著的個人帳只算數量、不顯示內容', () => {
    const list = buildSuggestions(snap({ notices: [low, budget], facts: [{ source: 'p1', kind: 'budget', title: '個人帳：餐飲超支', body: '', href: '/ledger', personal: true }] }));
    const r = maskSuggestions(list, new Set(['ledger']), true);
    expect(r.shown.map((s) => s.kind)).toEqual(['stock']);
    expect(r.locked).toEqual([{ module: 'ledger', count: 2 }]);
    const r2 = maskSuggestions(list, new Set(), false);
    expect(r2.locked).toEqual([{ module: 'personal', count: 1 }]);
    expect(r2.shown.some((s) => s.title.includes('個人帳'))).toBe(false);
  });
});

describe('推播：每類開關、每日上限、勿擾時段', () => {
  const list = buildSuggestions(snap({ notices: [low, yogurt, filter, todo, loan], lifeTips: [storm] }));
  const on = { ...DEFAULT_SUGGEST_PREFS, push: true, pushKinds: ['stock', 'expiry', 'care', 'plan', 'loan', 'life'] as const, dailyLimit: 3 };
  const prefs = { ...on, pushKinds: [...on.pushKinds] };
  const noon = ms('2026-12-04T12:00:00+08:00');
  it('預設關閉', () => {
    expect(planSuggestionPushes(list, DEFAULT_SUGGEST_PREFS, EMPTY_SUGGEST_MEMORY, noon, { me: 'mom' })).toEqual([]);
  });
  it('每天最多 3 則、挑最急的；已推過的不重推、算進上限', () => {
    const p = planSuggestionPushes(list, prefs, EMPTY_SUGGEST_MEMORY, noon, { me: 'dad' });
    expect(p).toHaveLength(3);
    expect(p.map((x) => x.id)).toContain(suggestPushId(filter.key));
    const pushed = Object.fromEntries(p.slice(0, 2).map((x) => [x.id, noon - 1000]));
    const again = planSuggestionPushes(list, prefs, { ...EMPTY_SUGGEST_MEMORY, pushed }, noon, { me: 'dad' });
    expect(again).toHaveLength(1);
    expect(again.some((x) => pushed[x.id])).toBe(false);
    // 預排但還沒到時間的不算已送出（重排時重新計算）
    const future = Object.fromEntries(p.map((x) => [x.id, noon + 3600000]));
    expect(planSuggestionPushes(list, prefs, { ...EMPTY_SUGGEST_MEMORY, pushed: future }, noon, { me: 'dad' })).toHaveLength(3);
  });
  it('只推給負責人；關掉的類別、不要再提醒、通知中心已推的都不推', () => {
    const one = { ...prefs, dailyLimit: 10 };
    expect(planSuggestionPushes(list, one, EMPTY_SUGGEST_MEMORY, noon, { me: 'mom' }).some((x) => x.id === suggestPushId(todo.key))).toBe(false);
    expect(planSuggestionPushes(list, { ...one, pushKinds: ['stock'] }, EMPTY_SUGGEST_MEMORY, noon, { me: 'mom' }).map((x) => x.id)).toEqual([suggestPushId(low.key)]);
    expect(planSuggestionPushes(list, muteKind(one, 'stock'), EMPTY_SUGGEST_MEMORY, noon, { me: 'mom' }).some((x) => x.id === suggestPushId(low.key))).toBe(false);
    expect(planSuggestionPushes(list, one, EMPTY_SUGGEST_MEMORY, noon, { me: 'mom', exclude: new Set([yogurt.key]) }).some((x) => x.id === suggestPushId(yogurt.key))).toBe(false);
  });
  it('勿擾時段延到結束；稍後提醒的到時間才推', () => {
    const night = ms('2026-12-04T23:00:00+08:00');
    expect(inSuggestQuiet(night, prefs)).toBe(true);
    const p = planSuggestionPushes(list, prefs, EMPTY_SUGGEST_MEMORY, night, { me: 'dad' });
    expect(p.every((x) => x.at === ms('2026-12-05T07:00:00+08:00'))).toBe(true);
    const m = snooze(EMPTY_SUGGEST_MEMORY, low.key, ms('2026-12-04T20:00:00+08:00'));
    const p2 = planSuggestionPushes(list, { ...prefs, pushKinds: ['stock'] }, m, noon, { me: 'dad' });
    expect(p2[0].at).toBe(ms('2026-12-04T20:00:00+08:00'));
    expect(planSuggestionPushes(list, { ...prefs, quietFrom: null, quietTo: null }, EMPTY_SUGGEST_MEMORY, night, { me: 'dad' })[0].at).toBe(night);
  });
});
