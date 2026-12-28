import { answerAppFn, type AppFnResult, type AppFnSnapshot } from '@home/shared';
import { readFileSync, writeFileSync } from 'fs';
import { join } from 'path';

/**
 * ＃111-B：原生殼（Kotlin AppFnCore）與 shared answerAppFn 的對照案例。
 * 這裡用 shared 算出每個案例的答案，跟模組裡的 appfn-cases.json 比對；Kotlin 的 AppFnCoreTest 跑同一份檔案。
 * 改了 shared 的驗證或回答文字：`UPDATE_APPFN_CASES=1 npx jest appFunctionsNative` 重新產生，再跑 Kotlin 測試。
 */
const FILE = join(__dirname, '../modules/expo-app-functions/android/src/test/resources/appfn-cases.json');

const full: AppFnSnapshot = {
  v: 1, at: '2026-12-28T08:00:00.000Z', today: '2026-12-28', enabled: true,
  modules: ['inventory', 'life', 'plans', 'ledger'],
  stock: [
    { name: '衛生紙', qty: 3, unit: '包', place: '儲藏室 › 上層', tags: ['日用品'] },
    { name: '廚房紙巾', qty: 1.5, unit: '捲', place: null },
    { name: 'Coffee 豆', qty: 0.25, unit: 'kg', place: '廚房' },
    { name: '洗衣精', qty: 0, unit: '瓶', place: '陽台', tags: ['清潔'] },
  ],
  search: [
    { m: 'inventory', kind: '物品', title: '衛生紙', sub: '還有 3 包' },
    { m: 'inventory', kind: '設備', title: '冷氣', sub: '' },
    { m: 'plans', kind: '行程', title: '回診', sub: '2027/01/03' },
    { m: 'ledger', kind: '固定支出', title: '電費', sub: '每期 5 日' },
    { m: 'inventory', kind: '物品', title: '衛生紙補充包', sub: '還有 2 包' },
  ],
  upcoming: [
    { m: 'inventory', date: '2026-12-29', title: '牛奶到期' },
    { m: 'plans', date: '2027-01-03 09:30', title: '回診' },
    { m: 'ledger', date: '2027-01-05', title: '繳電費' },
    { m: 'plans', date: '2027-01-20', title: '家庭聚餐' },
  ],
  life: { weather: '台北市今天多雲，18–23 度，降雨機率 20%。', oil: '92 無鉛 29.1 元' },
};
const SNAPS: Record<string, AppFnSnapshot | null> = {
  full,
  off: { ...full, enabled: false, modules: [] },
  none: { ...full, modules: [] },
  invOnly: { ...full, modules: ['inventory'] },
  missing: null,
};

const many = Array.from({ length: 12 }, (_, i) => ({ m: 'inventory' as const, kind: '物品' as const, title: `紙${i}`, sub: '' }));
SNAPS.many = { ...full, search: many };

type Case = { snap: string; fn: string; args: Record<string, unknown> | null };
const CASES: Case[] = [
  // 唯讀
  { snap: 'full', fn: 'queryStock', args: { item: '衛生紙' } },
  { snap: 'full', fn: 'queryStock', args: { item: ' 紙 ' } },
  { snap: 'full', fn: 'queryStock', args: { item: 'coffee豆' } },
  { snap: 'full', fn: 'queryStock', args: { item: '清潔' } },
  { snap: 'full', fn: 'queryStock', args: { item: '醬油' } },
  { snap: 'full', fn: 'searchAll', args: { q: '衛生紙' } },
  { snap: 'full', fn: 'searchAll', args: { q: '2027' } },
  { snap: 'full', fn: 'searchAll', args: { q: '沒有的東西' } },
  { snap: 'many', fn: 'searchAll', args: { q: '紙' } },
  { snap: 'full', fn: 'lifeInfo', args: { kind: 'weather' } },
  { snap: 'full', fn: 'lifeInfo', args: { kind: 'holiday' } },
  { snap: 'full', fn: 'lifeInfo', args: { kind: 'stock' } },
  { snap: 'full', fn: 'upcoming', args: {} },
  { snap: 'full', fn: 'upcoming', args: null },
  { snap: 'full', fn: 'upcoming', args: { days: 30 } },
  { snap: 'full', fn: 'upcoming', args: { days: '10' } },
  { snap: 'full', fn: 'upcoming', args: { days: 0 } },
  { snap: 'full', fn: 'upcoming', args: { days: 2.5 } },
  { snap: 'invOnly', fn: 'upcoming', args: { days: 1 } },
  // 寫入：只產生待確認
  { snap: 'full', fn: 'recordExpense', args: { item: '午餐', amount: 120 } },
  { snap: 'full', fn: 'recordExpense', args: { item: '午餐', amount: '120' } },
  { snap: 'full', fn: 'recordExpense', args: { item: '午餐' } },
  { snap: 'full', fn: 'recordExpense', args: { item: '午餐', amount: 0 } },
  { snap: 'full', fn: 'recordPurchase', args: { item: '衛生紙', qty: 2, unit: '串', amount: 299 } },
  { snap: 'full', fn: 'recordPurchase', args: { item: '蘋果', qty: 1.255 } },
  { snap: 'full', fn: 'markUsed', args: { item: '雞蛋', qty: '2', unit: '顆' } },
  { snap: 'full', fn: 'addShopping', args: { item: '牛奶\u200b\t 鮮奶', unit: '' } },
  { snap: 'full', fn: 'addPlan', args: { title: '回診', date: '2027-01-03', time: '09:30' } },
  { snap: 'full', fn: 'addPlan', args: { title: '回診', date: '2027-02-30' } },
  { snap: 'full', fn: 'addPlan', args: { title: '回診', date: '2027-1-3' } },
  { snap: 'full', fn: 'addPlan', args: { title: '回診', date: '2027-01-03', time: '24:00' } },
  { snap: 'invOnly', fn: 'addPlan', args: { title: '回診', date: '2027-01-03' } },
  // 驗證與授權
  { snap: 'full', fn: 'deleteAll', args: {} },
  { snap: 'full', fn: 'queryStock', args: { item: '衛生紙', apiKey: 'x' } },
  { snap: 'full', fn: 'queryStock', args: { item: '衛生紙', color: '紅' } },
  { snap: 'full', fn: 'queryStock', args: { item: 'sk-abcdefghijklmnop' } },
  { snap: 'full', fn: 'queryStock', args: { item: 3 } },
  { snap: 'full', fn: 'queryStock', args: { item: '一二三四五六七八九十一二三四五六七八九十一二三四五六七八九十一二三四五六七八九十一' } },
  { snap: 'full', fn: 'queryStock', args: { item: '   ' } },
  { snap: 'off', fn: 'queryStock', args: { item: '衛生紙' } },
  { snap: 'missing', fn: 'queryStock', args: { item: '衛生紙' } },
  { snap: 'none', fn: 'searchAll', args: { q: '衛生紙' } },
  { snap: 'invOnly', fn: 'lifeInfo', args: { kind: 'weather' } },
  { snap: 'invOnly', fn: 'recordExpense', args: { item: '午餐', amount: 120 } },
];

/** 與 Kotlin AppFnCore.resultJson 相同形狀（待確認只比 fn 與 args） */
const shape = (r: AppFnResult) => {
  if (!r.ok) return { ok: false, code: r.code, message: r.message };
  const o: Record<string, unknown> = { ok: true, text: r.text };
  if ('items' in r && r.items) o.items = r.items;
  if ('pending' in r) o.pending = { fn: r.pending.fn, args: r.pending.args };
  return o;
};

describe('＃111-B 原生殼對照案例', () => {
  const ctx = { caller: '手機 AI', at: '2026-12-28T08:00:00.000Z', id: 'test' };
  const expected = { snapshots: SNAPS, cases: CASES.map((c) => ({ ...c, expect: shape(answerAppFn(SNAPS[c.snap], c.fn, c.args, ctx)) })) };

  it('appfn-cases.json 與 shared 的答案一致（Kotlin 測試跑同一份）', () => {
    if (process.env.UPDATE_APPFN_CASES === '1') writeFileSync(FILE, `${JSON.stringify(expected, null, 2)}\n`);
    const onDisk = JSON.parse(readFileSync(FILE, 'utf8'));
    expect(onDisk).toEqual(JSON.parse(JSON.stringify(expected)));
  });

  it('案例涵蓋每個函式與每種錯誤', () => {
    const fns = new Set(CASES.map((c) => c.fn));
    for (const f of ['queryStock', 'searchAll', 'lifeInfo', 'upcoming', 'recordExpense', 'recordPurchase', 'markUsed', 'addShopping', 'addPlan']) expect(fns.has(f)).toBe(true);
    const codes = new Set(expected.cases.map((c) => (c.expect.ok ? 'ok' : (c.expect as { code: string }).code)));
    for (const k of ['ok', 'unknownFunction', 'invalidArgument', 'disabled', 'notGranted', 'noData']) expect(codes.has(k)).toBe(true);
  });
});

describe('＃111-B 橋接與建置旗標', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { makeAppFnBridge, appFnUnsupportedText, APP_FN_MIN_SDK } = require('../src/features/appFunctions/bridge') as typeof import('../src/features/appFunctions/bridge');
  const plugin = require('../plugins/withAppFunctions');
  const native = (registered: boolean, sdk: number) => ({ registered, sdk, writeSnapshot: jest.fn(async () => {}), takeInbox: jest.fn(async () => 'x'), takeLog: jest.fn(async () => 'y') });

  it('只有 Android 16 以上、APK 有打包 AppFunctionService 才支援', async () => {
    expect(makeAppFnBridge(native(true, APP_FN_MIN_SDK), 'android').supported).toBe(true);
    expect(makeAppFnBridge(native(true, 35), 'android').supported).toBe(false);
    expect(makeAppFnBridge(native(false, 37), 'android').supported).toBe(false);
    expect(makeAppFnBridge(null, 'android').supported).toBe(false);
    expect(makeAppFnBridge(native(true, 37), 'web').supported).toBe(false);
    const n = native(true, 37);
    const b = makeAppFnBridge(n, 'android');
    await b.writeSnapshot('{}');
    expect(n.writeSnapshot).toHaveBeenCalledWith('{}');
    expect(await b.takeInbox()).toBe('x');
    expect(await b.takeLog()).toBe('y');
    // 不支援時什麼都不寫
    const off = native(false, 37);
    await makeAppFnBridge(off, 'android').writeSnapshot('{}');
    expect(off.writeSnapshot).not.toHaveBeenCalled();
  });

  it('設定頁說明不支援的原因', () => {
    expect(appFnUnsupportedText(native(true, 36), 'android')).toBeNull();
    expect(appFnUnsupportedText(native(true, 34), 'android')).toMatch('Android 16 以上');
    expect(appFnUnsupportedText(native(false, 36), 'android')).toMatch('還沒有接上手機 AI');
    expect(appFnUnsupportedText(null, 'android')).toMatch('還沒有接上手機 AI');
    expect(appFnUnsupportedText(native(true, 36), 'ios')).toMatch('只支援 Android');
  });

  it('建置旗標：只有 LAIREN_APPFN=1 才加 KSP 與 lairen.appFunctions', () => {
    expect(plugin.enabled({ LAIREN_APPFN: '1' })).toBe(true);
    expect(plugin.enabled({})).toBe(false);
    expect(plugin.enabled({ LAIREN_APPFN: 'true' })).toBe(false);
    const root = "buildscript {\n  repositories {\n    google()\n  }\n  dependencies {\n    classpath('com.android.tools.build:gradle')\n  }\n}\n";
    const once = plugin.applyRootGradle(root);
    expect(once).toContain(`classpath('com.google.devtools.ksp:symbol-processing-gradle-plugin:${plugin.KSP_VERSION}')`);
    expect(plugin.applyRootGradle(once)).toBe(once);
    expect(() => plugin.applyRootGradle('allprojects {}')).toThrow();
    const props = plugin.applyProps([{ type: 'property', key: 'a', value: '1' }, { type: 'property', key: 'lairen.appFunctions', value: 'false' }]);
    expect(props.filter((p: { key: string }) => p.key === 'lairen.appFunctions')).toEqual([{ type: 'property', key: 'lairen.appFunctions', value: 'true' }]);
    expect(props[0]).toEqual({ type: 'property', key: 'a', value: '1' });
  });

  it('模組的 build.gradle 依旗標決定是否打包 AppFunctionService', () => {
    const g = readFileSync(join(__dirname, '../modules/expo-app-functions/android/build.gradle'), 'utf8');
    expect(g).toMatch(/findProperty\('lairen\.appFunctions'\)/);
    expect(g).toMatch(/if \(appFunctions\) \{\s*apply plugin: 'com\.google\.devtools\.ksp'/);
    expect(g).toContain("ksp 'androidx.appfunctions:appfunctions-compiler:1.0.0'");
    const m = readFileSync(join(__dirname, '../modules/expo-app-functions/android/src/appfn/AndroidManifest.xml'), 'utf8');
    expect(m).toContain('android.permission.BIND_APP_FUNCTION_SERVICE');
    expect(m).toContain('lairen_app_functions.xml');
    // 主 manifest 不宣告服務：沒開旗標的 APK 沒有手機 AI 入口
    expect(readFileSync(join(__dirname, '../modules/expo-app-functions/android/src/main/AndroidManifest.xml'), 'utf8')).not.toContain('service');
  });
});
