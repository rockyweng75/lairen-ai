import type { NotifyView, PlannedPush } from '@home/shared';
import { LOCKED_WIDGET_TEXT } from '../src/data/widgets';
import {
  areaLockKey, coreLockOfPushKey, filterByModule, hiddenModules, intentModule, isLockOn, lockableModules, lockMethodProblem, LOCKED_TEXT, maskNotices, maskPush, maskSummaries, moduleNeedsUnlock,
  MODULES_LOCKED, onModulesBackground, onModulesForeground, toggleModuleLock, unlockModuleState, visibleByCategory, effectiveTimeout, type LockKey,
} from '../src/data/moduleLock';
import { normalizeMeta, normalizeModuleLock } from '../src/data/vaultCore';
import { needsUnlock, onForeground, TIMEOUT_OPTIONS, timeoutLabel } from '../src/data/appLock';

const MIN = 60_000;
const ledgerOnly = { modules: ['ledger'], timeoutMin: 5 as const };

describe('模組上鎖（#94）：每個模組各自的鎖狀態', () => {
  it('可上鎖的模組：已開放的模組＋家庭訊息（issue 104-A）＋通訊錄（issue 106）＋助手（不含尚未開放）', () => {
    const keys = lockableModules().map((m) => m.key);
    expect(keys).toEqual(['inventory', 'ledger', 'plans', 'vehicle', 'life', 'pet', 'messages', 'contacts', 'assistant']);
    expect(areaLockKey('messages')).toBe('messages');
    expect(areaLockKey('contacts')).toBe('contacts');
    expect(areaLockKey('ledger')).toBe('ledger');
    expect(areaLockKey('items')).toBe('inventory');
    expect(areaLockKey('home')).toBeNull();
    expect(areaLockKey('assistant')).toBe('assistant');
    expect(areaLockKey('household')).toBeNull();
  });

  it('只鎖有開的模組；解鎖各自計算', () => {
    const s = MODULES_LOCKED;
    expect(moduleNeedsUnlock(ledgerOnly, s, 'ledger', 0)).toBe(true);
    expect(moduleNeedsUnlock(ledgerOnly, s, 'inventory', 0)).toBe(false);
    expect(moduleNeedsUnlock(null, s, 'ledger', 0)).toBe(false);
    const two = { modules: ['ledger', 'plans'], timeoutMin: 5 as const };
    const u = unlockModuleState(s, 'ledger', 0);
    expect(moduleNeedsUnlock(two, u, 'ledger', 1)).toBe(false);
    expect(moduleNeedsUnlock(two, u, 'plans', 1)).toBe(true);
    expect([...hiddenModules(two, u, 1)]).toEqual(['plans']);
  });

  it('開關模組鎖：依模組順序、全部關掉變 null', () => {
    let s = toggleModuleLock(null, 'assistant', true);
    s = toggleModuleLock(s, 'ledger', true);
    expect(s).toEqual({ modules: ['ledger', 'assistant'], timeoutMin: 5 });
    expect(isLockOn(s, 'ledger')).toBe(true);
    s = toggleModuleLock(s, 'ledger', false);
    s = toggleModuleLock(s, 'assistant', false);
    expect(s).toBeNull();
  });

  it('設定只存在裝置：vault meta 正規化（不合法的模組名、逾時）', () => {
    expect(normalizeModuleLock({ modules: ['ledger', 'ledger', 'BAD!', 3], timeoutMin: 0 })).toEqual({ modules: ['ledger'], timeoutMin: 0 });
    expect(normalizeModuleLock({ modules: [] })).toBeUndefined();
    expect(normalizeMeta({ moduleLock: { modules: ['plans'], timeoutMin: 99 } }).moduleLock).toEqual({ modules: ['plans'], timeoutMin: 5 });
    expect(normalizeMeta({}).moduleLock).toBeUndefined();
  });

  it('沒有任何驗證方式時不能開', () => {
    expect(lockMethodProblem({ device: false, pin: false })).toMatch(/PIN/);
    expect(lockMethodProblem({ device: false, pin: true })).toBeNull();
    expect(lockMethodProblem({ device: true, pin: false })).toBeNull();
  });
});

describe('模組上鎖：逾時重新上鎖（與 App 鎖共用）', () => {
  it('背景超過逾時回前景全部重新上鎖；沒超過沿用', () => {
    let s = unlockModuleState(MODULES_LOCKED, 'ledger', 0);
    s = onModulesBackground(s, 1000);
    expect(onModulesBackground(s, 5000).backgroundAt).toBe(1000);
    expect(moduleNeedsUnlock(ledgerOnly, s, 'ledger', 1000 + 4 * MIN)).toBe(false);
    expect(moduleNeedsUnlock(ledgerOnly, s, 'ledger', 1000 + 6 * MIN)).toBe(true);
    expect(onModulesForeground(ledgerOnly, s, 1000 + 4 * MIN).unlocked.ledger).toBe(0);
    expect(onModulesForeground(ledgerOnly, s, 1000 + 6 * MIN)).toEqual(MODULES_LOCKED);
  });

  it('「直到離開 App」：一進背景就重新上鎖', () => {
    const lock = { modules: ['ledger'], timeoutMin: 0 as const };
    const s = onModulesBackground(unlockModuleState(MODULES_LOCKED, 'ledger', 0), 10);
    expect(onModulesForeground(lock, s, 11)).toEqual(MODULES_LOCKED);
  });

  it('App 鎖開著時用 App 鎖的逾時', () => {
    const app = { mode: 'sensitive' as const, timeoutMin: 1 as const };
    expect(effectiveTimeout(ledgerOnly, app)).toBe(1);
    expect(effectiveTimeout(ledgerOnly, null)).toBe(5);
    const s = onModulesBackground(unlockModuleState(MODULES_LOCKED, 'ledger', 0), 0);
    expect(onModulesForeground(ledgerOnly, s, 2 * MIN, app)).toEqual(MODULES_LOCKED);
  });

  it('App 鎖也支援「直到離開 App」', () => {
    expect(TIMEOUT_OPTIONS).toEqual([1, 5, 15, 0]);
    expect(timeoutLabel(0)).toBe('直到離開 App');
    const lock = { mode: 'app' as const, timeoutMin: 0 as const };
    const s = { unlockedAt: 0, backgroundAt: 100 };
    expect(needsUnlock(lock, s, 101, 'app')).toBe(true);
    expect(onForeground(lock, s, 101).unlockedAt).toBeNull();
    expect(normalizeMeta({ appLock: { mode: 'app', timeoutMin: 0 } }).appLock).toEqual({ mode: 'app', timeoutMin: 0 });
  });
});

const notice = (key: string, module: NotifyView['module'], title: string) => ({ key, module, title, body: '內容' }) as unknown as NotifyView;

describe('模組上鎖：資訊不外露', () => {
  it('模組選單摘要顯示「已上鎖」而非數字', () => {
    const out = maskSummaries({ inventory: '待買 6', ledger: '本月 3 筆共用帳' }, new Set<LockKey>(['ledger']));
    expect(out).toEqual({ inventory: '待買 6', ledger: LOCKED_TEXT });
  });

  it('待處理：上鎖模組不列內容，只寫「家計簿有 2 筆待處理」', () => {
    const list = [notice('budget:1', 'ledger', '日用品預算超支 NT$ 1,200'), notice('stock:1', 'inventory', '衛生紙不足'), notice('budget:2', 'ledger', '餐飲 80%')];
    const r = maskNotices(list, new Set<LockKey>(['ledger']));
    expect(r.shown.map((n) => n.title)).toEqual(['衛生紙不足']);
    expect(r.locked).toEqual([{ module: 'ledger', count: 2, text: '家計簿有 2 筆待處理' }]);
    expect(JSON.stringify(r.locked)).not.toMatch(/預算|1,200|餐飲/);
    expect(visibleByCategory([{ category: 'Budget', title: 'x' }, { category: 'Stock', title: 'y' }, { category: null, title: 'z' }], new Set<LockKey>(['ledger'])).map((x) => x.title)).toEqual(['y', 'z']);
  });

  it('推播改通用文字；混合摘要只要有上鎖就整則通用；網址不帶內容', () => {
    const moduleOf = (k: string): LockKey | null => (k.startsWith('budget') ? 'ledger' : k.startsWith('todo') ? 'plans' : k.startsWith('life.') ? 'life' : null);
    const p: PlannedPush = { id: 'p1', at: 0, title: '日用品預算超支', body: '已用 NT$ 3,200', keys: ['budget:1'], url: '/ledger/budget' };
    expect(maskPush(p, moduleOf, new Set<LockKey>(['ledger']))).toEqual({ ...p, title: '家計簿有新的提醒', body: '解鎖後查看內容', url: '/notifications' });
    expect(maskPush(p, moduleOf, new Set<LockKey>(['plans']))).toBe(p);
    const digest: PlannedPush = { id: 'd', at: 0, title: '今天 3 則提醒', body: '倒垃圾、預算', keys: ['todo:1', 'budget:1'] };
    const m = maskPush(digest, moduleOf, new Set<LockKey>(['plans']));
    expect(m.title).toBe('來人 AI 有新的提醒');
    expect(m.body).not.toMatch(/倒垃圾|預算/);
    expect(maskPush({ id: 'l', at: 0, title: '明天降雨 80%', body: '帶傘', keys: ['life.rain:2026-11-27'] }, moduleOf, new Set<LockKey>(['life'])).title).toBe('生活資訊有新的提醒');
  });

  it('家庭訊息上鎖（issue 104-A）：推播改通用文字、開訊息要先解鎖', () => {
    expect(coreLockOfPushKey('msg:abc')).toBe('messages');
    expect(coreLockOfPushKey('todo:1')).toBeNull();
    const p: PlannedPush = { id: 'msg:1', at: 0, title: '家庭訊息・媽媽', body: '晚上吃火鍋', keys: ['msg:1'], url: '/messages?thread=family' };
    expect(maskPush(p, coreLockOfPushKey, new Set<LockKey>(['messages']))).toEqual({ ...p, title: '家庭訊息有新的提醒', body: '解鎖後查看內容', url: '/notifications' });
    expect(maskPush(p, coreLockOfPushKey, new Set<LockKey>(['contacts']))).toBe(p);
    expect(intentModule({ intent: 'navigate', target: 'messages' } as never)).toBe('messages');
  });

  it('桌面小工具文字', () => {
    expect(LOCKED_WIDGET_TEXT).toBe('已上鎖・點開解鎖');
  });

  it('助手：意圖對應模組；搜尋：上鎖模組的結果不顯示', () => {
    expect(intentModule({ intent: 'query_stock', item: '衛生紙' } as never)).toBe('inventory');
    expect(intentModule({ intent: 'needs_cloud' } as never)).toBe('ledger');
    expect(intentModule({ intent: 'unknown' } as never)).toBeNull();
    const rows = [{ id: 1, m: 'inventory' as LockKey }, { id: 2, m: 'ledger' as LockKey }, { id: 3, m: null }];
    expect(filterByModule(rows, (r) => r.m, new Set<LockKey>(['ledger'])).map((r) => r.id)).toEqual([1, 3]);
  });
});
