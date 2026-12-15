import { describe, expect, it } from 'vitest';
import {
  answerAppFn, appFnAccess, appFnLogEntry, appFnOpenModules, appFnPendingLink, appFnStripMoney, APP_FN_DEFS, APP_FN_LOG_MAX, APP_FN_NAMES, APP_FN_PENDING_TEXT,
  buildAppFnSnapshot, DEFAULT_APP_FN_SETTINGS, importAppFnInbox, normalizeAppFnSettings, pushAppFnLog, validateAppFnArgs, type AppFnSettings, type AppFnSnapshot, type AppFnSource,
} from '../src/ai/appFunctions';
import { ruleParse } from '../src/ai/intent';
import { parseLairenLink } from '../src/deeplink';

const ALL = ['inventory', 'ledger', 'plans', 'vehicle', 'life'];
const on: AppFnSettings = { ...DEFAULT_APP_FN_SETTINGS, enabled: true };
const ctx = { enabled: ALL, locked: [] as string[] };
const call = { caller: 'com.google.android.apps.bard', at: '2026-12-15T08:00:00.000Z', id: 'c1' };

const src: AppFnSource = {
  stock: [{ name: '衛生紙', qty: 3, unit: '包', place: '儲藏室・上層', tags: ['紙類'] }, { name: '濕紙巾', qty: 0, unit: '包', place: null }],
  search: [
    { m: 'inventory', kind: '物品', title: '衛生紙', sub: '還有 3 包' },
    { m: 'ledger', kind: '帳目', title: '午餐', sub: '2026/12/14・NT$ 1,200' },
    { m: 'plans', kind: '行程', title: '看牙醫', sub: '2026/12/20' },
    { m: 'contacts', kind: '聯絡人', title: '王醫師', sub: '醫療' },
  ],
  upcoming: [
    { m: 'plans', date: '2026-12-20T19:00', title: '聚餐' },
    { m: 'inventory', date: '2026-12-17', title: '牛奶到期' },
    { m: 'ledger', date: '2026-12-16', title: '電費 1,234 元' },
    { m: 'vehicle', date: '2027-01-30', title: '小白・保養' },
  ],
  life: { weather: '台北今天 18–23°C，降雨機率 40%', oil: '95 無鉛 30.2 元' },
};
const snap = (s: AppFnSettings = on, c = ctx): AppFnSnapshot => buildAppFnSnapshot(src, appFnOpenModules(s, c), { enabled: s.enabled, today: '2026-12-15', at: call.at });

describe('AppFunctions 定義（issue 111）', () => {
  it('9 個函式：4 個唯讀、5 個寫入；寫入都有對應模組', () => {
    expect(APP_FN_NAMES).toHaveLength(9);
    expect(APP_FN_NAMES.filter((n) => APP_FN_DEFS[n].kind === 'read')).toEqual(['queryStock', 'searchAll', 'lifeInfo', 'upcoming']);
    for (const n of APP_FN_NAMES) if (APP_FN_DEFS[n].kind === 'write') expect(APP_FN_DEFS[n].module).not.toBeNull();
  });
});

describe('輸入驗證', () => {
  it('必填、限長、去控制字元', () => {
    expect(validateAppFnArgs('queryStock', {})).toMatchObject({ ok: false, code: 'invalidArgument' });
    expect(validateAppFnArgs('queryStock', { item: 'x'.repeat(41) })).toMatchObject({ ok: false });
    expect(validateAppFnArgs('queryStock', { item: ' 衛生\u0000紙 ' })).toEqual({ ok: true, name: 'queryStock', args: { item: '衛生 紙' } });
  });
  it('拒絕不認得的函式與參數、金鑰類參數與值', () => {
    expect(validateAppFnArgs('deleteAll', {})).toMatchObject({ code: 'unknownFunction' });
    expect(validateAppFnArgs('queryStock', { item: '衛生紙', place: 'x' })).toMatchObject({ ok: false });
    expect(validateAppFnArgs('queryStock', { item: '衛生紙', token: 'x' })).toMatchObject({ ok: false, message: '不接受金鑰或同步設定類參數' });
    expect(validateAppFnArgs('searchAll', { q: 'sk-abcdefghijklmnop' })).toMatchObject({ ok: false });
    expect(validateAppFnArgs('queryStock', [1])).toMatchObject({ ok: false });
  });
  it('數字範圍、整數、日期與時間格式、列舉', () => {
    expect(validateAppFnArgs('recordExpense', { item: '午餐', amount: 120 })).toMatchObject({ ok: true });
    expect(validateAppFnArgs('recordExpense', { item: '午餐', amount: '120' })).toMatchObject({ ok: true, args: { amount: 120 } });
    expect(validateAppFnArgs('recordExpense', { item: '午餐', amount: 0 })).toMatchObject({ ok: false });
    expect(validateAppFnArgs('recordExpense', { item: '午餐', amount: 12.5 })).toMatchObject({ ok: false });
    expect(validateAppFnArgs('upcoming', { days: 31 })).toMatchObject({ ok: false });
    expect(validateAppFnArgs('addPlan', { title: '聚餐', date: '2026-02-30' })).toMatchObject({ ok: false });
    expect(validateAppFnArgs('addPlan', { title: '聚餐', date: '2026-12-20', time: '25:00' })).toMatchObject({ ok: false });
    expect(validateAppFnArgs('lifeInfo', { kind: 'stock' })).toMatchObject({ ok: false });
  });
});

describe('授權過濾', () => {
  it('預設關閉；預設授權倉管、生活資訊、家庭計劃', () => {
    expect(normalizeAppFnSettings(null)).toEqual({ enabled: false, modules: ['inventory', 'life', 'plans'], log: true });
    expect(normalizeAppFnSettings({ enabled: true, modules: ['ledger', 'personal', 'pet'] }).modules).toEqual(['ledger']);
    expect(appFnAccess('queryStock', DEFAULT_APP_FN_SETTINGS, ctx)).toMatchObject({ code: 'disabled' });
  });
  it('家計簿、車輛要另外開；上鎖模組拒絕；停用模組不開放', () => {
    expect(appFnAccess('recordExpense', on, ctx)).toMatchObject({ code: 'notGranted' });
    const withLedger = { ...on, modules: [...on.modules, 'ledger' as const] };
    expect(appFnAccess('recordExpense', withLedger, ctx)).toEqual({ ok: true });
    expect(appFnAccess('recordExpense', withLedger, { enabled: ALL, locked: ['ledger'] })).toMatchObject({ code: 'locked' });
    expect(appFnAccess('queryStock', on, { enabled: ['life'], locked: [] })).toMatchObject({ code: 'notGranted' });
    expect(appFnOpenModules(on, { enabled: ALL, locked: ['inventory'] })).toEqual(['life', 'plans']);
    // 助手上鎖：手機 AI 全部不提供
    expect(appFnOpenModules(on, { enabled: ALL, locked: ['assistant'] })).toEqual([]);
    expect(appFnAccess('queryStock', on, { enabled: ALL, locked: ['assistant'] })).toMatchObject({ code: 'locked' });
  });
});

describe('快照只有最小必要欄位', () => {
  it('只含開放模組；不含價格', () => {
    const s = snap();
    expect(s.modules).toEqual(['inventory', 'life', 'plans']);
    expect(s.search.map((r) => r.m)).toEqual(['inventory', 'plans']);
    expect(s.upcoming.map((r) => r.title)).toEqual(['牛奶到期', '聚餐']);
    const withLedger = snap({ ...on, modules: ['ledger'] });
    expect(withLedger.search[0]).toMatchObject({ title: '午餐', sub: '2026/12/14' });
    expect(withLedger.upcoming[0].title).toBe('電費');
    expect(JSON.stringify(withLedger)).not.toMatch(/NT\$|1,200|1,234/);
  });
  it('總開關關閉、上鎖時是空的', () => {
    const off = snap(DEFAULT_APP_FN_SETTINGS);
    expect(off).toMatchObject({ enabled: false, modules: [], stock: [], search: [], upcoming: [], life: {} });
    expect(snap(on, { enabled: ALL, locked: ['inventory', 'life', 'plans'] }).stock).toEqual([]);
  });
  it('去金額', () => {
    expect(appFnStripMoney('2026/12/14・NT$ 1,200')).toBe('2026/12/14');
    expect(appFnStripMoney('電費 1,234 元')).toBe('電費');
  });
});

describe('唯讀回答', () => {
  it('查庫存回數量與位置；找不到回 noData', () => {
    expect(answerAppFn(snap(), 'queryStock', { item: '衛生紙' }, call)).toMatchObject({ ok: true, text: '衛生紙：還有 3 包，放在儲藏室・上層' });
    expect(answerAppFn(snap(), 'queryStock', { item: '紙類' }, call)).toMatchObject({ ok: true });
    expect(answerAppFn(snap(), 'queryStock', { item: '洗衣精' }, call)).toMatchObject({ ok: false, code: 'noData' });
  });
  it('搜尋只回開放模組；近期依天數', () => {
    expect(answerAppFn(snap(), 'searchAll', { q: '午餐' }, call)).toMatchObject({ ok: false, code: 'noData' });
    expect(answerAppFn(snap(), 'searchAll', { q: '牙醫' }, call)).toMatchObject({ ok: true, items: ['行程・看牙醫（2026/12/20）'] });
    expect(answerAppFn(snap(), 'upcoming', { days: 3 }, call)).toMatchObject({ ok: true, items: ['12/17 牛奶到期'] });
    expect(answerAppFn(snap(), 'upcoming', {}, call)).toMatchObject({ ok: true, items: ['12/17 牛奶到期', '12/20 19:00 聚餐'] });
  });
  it('生活資訊只讀快照；沒資料引導更新', () => {
    expect(answerAppFn(snap(), 'lifeInfo', { kind: 'weather' }, call)).toMatchObject({ ok: true, text: '台北今天 18–23°C，降雨機率 40%' });
    expect(answerAppFn(snap(), 'lifeInfo', { kind: 'invoice' }, call)).toMatchObject({ ok: false, code: 'noData' });
  });
  it('沒有快照、關閉或未授權都拒絕', () => {
    expect(answerAppFn(null, 'queryStock', { item: '衛生紙' }, call)).toMatchObject({ code: 'disabled' });
    expect(answerAppFn(snap(on, { enabled: ALL, locked: ['inventory'] }), 'queryStock', { item: '衛生紙' }, call)).toMatchObject({ code: 'notGranted' });
  });
});

describe('寫入只產生待確認', () => {
  it('回傳「已送到來人等待確認」與待確認項目，不碰快照內容', () => {
    const r = answerAppFn(snap(), 'addShopping', { item: '衛生紙', qty: 2, unit: '包' }, call);
    expect(r).toEqual({ ok: true, text: APP_FN_PENDING_TEXT, pending: { id: 'c1', fn: 'addShopping', args: { item: '衛生紙', qty: 2, unit: '包' }, caller: call.caller, at: call.at } });
    expect(answerAppFn(snap(), 'recordExpense', { item: '午餐', amount: 120 }, call)).toMatchObject({ ok: false, code: 'notGranted' });
  });
  it('待確認轉成連結指令，內建規則看得懂', () => {
    const parse = (fn: Parameters<typeof appFnPendingLink>[0]['fn'], args: Record<string, string | number>) => {
      const r = parseLairenLink(appFnPendingLink({ fn, args })!);
      if (!r.ok) throw new Error(r.reason);
      return r.command;
    };
    const rec = (c: ReturnType<typeof parse>) => ruleParse((c as { text: string }).text, { today: '2026-12-15', items: ['衛生紙'] });
    expect(rec(parse('recordExpense', { item: '午餐', amount: 120 }))).toMatchObject({ intent: 'ledger_entry', amount: 120, title: '午餐' });
    expect(rec(parse('recordPurchase', { item: '衛生紙', qty: 2, unit: '包', amount: 150 }))).toMatchObject({ intent: 'purchase', item: '衛生紙', quantity: 2, amount: 150 });
    expect(rec(parse('markUsed', { item: '衛生紙', qty: 1, unit: '包' }))).toMatchObject({ intent: 'consume', item: '衛生紙', quantity: 1 });
    expect(rec(parse('addPlan', { title: '聚餐', date: '2026-12-20', time: '19:00' }))).toMatchObject({ intent: 'plan_event', date: '2026-12-20', time: '19:00', title: '聚餐' });
    expect(parse('addShopping', { item: '衛生紙', qty: 2, unit: '包' })).toEqual({ kind: 'add-shopping', item: '衛生紙', qty: 2, unit: '包' });
  });
});

describe('收件匣重新驗證', () => {
  const line = (o: object) => JSON.stringify({ id: 'x', caller: 'gemini', at: '2026-12-15T07:59:00.000Z', ...o });
  const now = '2026-12-15T08:00:00.000Z';
  it('通過的變成確認卡；壞掉、唯讀、未授權、過期的丟掉', () => {
    const raw = [
      line({ fn: 'addShopping', args: { item: '衛生紙' } }),
      'not json',
      line({ fn: 'queryStock', args: { item: '衛生紙' } }),
      line({ fn: 'recordExpense', args: { item: '午餐', amount: 120 } }),
      line({ fn: 'addShopping', args: { item: '衛生紙' }, at: '2026-12-13T08:00:00.000Z' }),
      line({ fn: 'addShopping', args: { item: '衛生紙', relay: 'x' } }),
    ].join('\n');
    const r = importAppFnInbox(raw, on, { ...ctx, now });
    expect(r.accepted).toHaveLength(1);
    expect(r.accepted[0].link).toEqual({ ok: true, command: { kind: 'add-shopping', item: '衛生紙', qty: null, unit: null } });
    expect(r.rejected).toBe(5);
  });
  it('總開關關閉或上鎖後，收件匣全部丟掉；一次最多 5 筆', () => {
    const raw = line({ fn: 'addShopping', args: { item: '衛生紙' } });
    expect(importAppFnInbox(raw, DEFAULT_APP_FN_SETTINGS, { ...ctx, now }).accepted).toHaveLength(0);
    expect(importAppFnInbox(raw, on, { enabled: ALL, locked: ['inventory'], now }).accepted).toHaveLength(0);
    expect(importAppFnInbox(Array(7).fill(raw).join('\n'), on, { ...ctx, now })).toMatchObject({ rejected: 2 });
  });
});

describe('AI 存取紀錄', () => {
  it('只記函式名、時間、呼叫者、結果；新的在前、上限 200；關閉時不記', () => {
    const e = appFnLogEntry('queryStock', 'com.google.android.apps.bard', call.at, { ok: true, text: '衛生紙：還有 3 包' });
    expect(e).toEqual({ fn: 'queryStock', at: call.at, caller: 'com.google.android.apps.bard', result: 'ok' });
    expect(appFnLogEntry('rm', '', call.at, { ok: false, code: 'unknownFunction', message: '' }).fn).toBe('unknown');
    const many = Array.from({ length: 250 }, (_, i) => ({ ...e, at: `2026-12-15T08:${String(i % 60).padStart(2, '0')}:00.000Z` }));
    expect(pushAppFnLog([], many, on)).toHaveLength(APP_FN_LOG_MAX);
    const later = { ...e, at: '2026-12-15T09:00:00.000Z' };
    expect(pushAppFnLog([e], later, on)[0]).toBe(later);
    expect(pushAppFnLog([e], later, { log: false })).toEqual([e]);
  });
});
