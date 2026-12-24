import { CATEGORY_MODULE, MODULE_REGISTRY, availableModules, intentModuleKey, type Intent, type ModuleKey, type NotifyCategory, type PlannedPush } from '@home/shared';
import { timedOut } from './appLock';
import { areaModule } from './modules';
import type { AppLockSettings, LockTimeout, ModuleLockSettings } from './vaultCore';

/**
 * 模組上鎖（#94）：純函式，畫面、推播、小工具與測試共用。
 * - 可上鎖：已開放的模組（倉管、家計簿、家庭計劃、車輛、生活資訊…）與助手；個人帳維持原有獨立鎖（#57）
 * - 解鎖各自計算；背景超過逾時（與 App 鎖共用，0＝直到離開 App）回前景全部重新上鎖
 * - 「看不到」＝已上鎖且這次還沒解鎖：App 內摘要、通知、助手、生活資訊卡片都不顯示內容
 * - App 外（推播、桌面小工具）不管解鎖與否，只要上鎖就一律遮蔽
 * - 只影響這台裝置的顯示與操作，不影響同步；設定存在裝置（vault meta，不同步）
 */
/** issue 106 通訊錄、issue 104-A 家庭訊息獨立上鎖（不屬於任何模組，模組停用時照樣可用） */
export type LockKey = ModuleKey | 'assistant' | 'contacts' | 'messages';

/** 不屬於模組、可以獨立上鎖的範圍（路由第一段＝key） */
const CORE_LOCKS: ReadonlyArray<{ key: Exclude<LockKey, ModuleKey>; name: string }> = [{ key: 'messages', name: '家庭訊息' }, { key: 'contacts', name: '通訊錄' }, { key: 'assistant', name: '助手' }];

export interface LockableModule { key: LockKey; name: string }

/** 設定頁列出的模組：已開放的模組＋助手 */
export function lockableModules(): LockableModule[] {
  return [...availableModules().map((m) => ({ key: m.key as LockKey, name: m.name })), ...CORE_LOCKS];
}

export const lockName = (key: LockKey): string => CORE_LOCKS.find((c) => c.key === key)?.name ?? MODULE_REGISTRY.find((m) => m.key === key)?.name ?? key;

/** 路由第一段屬於哪個可上鎖的範圍 */
export const areaLockKey = (area: string | undefined): LockKey | null => CORE_LOCKS.find((c) => c.key === area)?.key ?? areaModule(area);

/** 不屬於模組的推播 key 屬於哪個可上鎖範圍（家庭訊息 `msg:<id>`） */
export const coreLockOfPushKey = (key: string): LockKey | null => (key.startsWith('msg:') ? 'messages' : null);

export interface ModuleLockState {
  /** 各模組上次解鎖時間 */
  unlocked: Partial<Record<LockKey, number>>;
  /** 進背景的時間；null＝在前景 */
  backgroundAt: number | null;
}
export const MODULES_LOCKED: ModuleLockState = { unlocked: {}, backgroundAt: null };

/** 實際使用的逾時：App 鎖開著就跟 App 鎖一樣，否則用模組上鎖自己的（設定頁會同步寫兩邊） */
export const effectiveTimeout = (settings: ModuleLockSettings | null, app: AppLockSettings | null): LockTimeout => app?.timeoutMin ?? settings?.timeoutMin ?? 5;

export const isLockOn = (settings: ModuleLockSettings | null | undefined, key: LockKey) => !!settings?.modules.includes(key);

/** 這個模組現在要不要先解鎖 */
export function moduleNeedsUnlock(settings: ModuleLockSettings | null, s: ModuleLockState, key: LockKey, now: number, app: AppLockSettings | null = null): boolean {
  if (!isLockOn(settings, key)) return false;
  if (s.unlocked[key] === undefined) return true;
  return s.backgroundAt !== null && timedOut(effectiveTimeout(settings, app), s.backgroundAt, now);
}

/** 目前「看不到」的模組（已上鎖且還沒解鎖） */
export function hiddenModules(settings: ModuleLockSettings | null, s: ModuleLockState, now: number, app: AppLockSettings | null = null): Set<LockKey> {
  return new Set((settings?.modules ?? []).filter((k) => moduleNeedsUnlock(settings, s, k as LockKey, now, app)) as LockKey[]);
}

export const unlockModuleState = (s: ModuleLockState, key: LockKey, now: number): ModuleLockState => ({ ...s, unlocked: { ...s.unlocked, [key]: now } });
export const onModulesBackground = (s: ModuleLockState, now: number): ModuleLockState => (s.backgroundAt === null ? { ...s, backgroundAt: now } : s);
/** 回前景：背景超過逾時就全部重新上鎖 */
export function onModulesForeground(settings: ModuleLockSettings | null, s: ModuleLockState, now: number, app: AppLockSettings | null = null): ModuleLockState {
  if (s.backgroundAt === null) return s;
  if (settings && timedOut(effectiveTimeout(settings, app), s.backgroundAt, now)) return MODULES_LOCKED;
  return { ...s, backgroundAt: null };
}

/** 開關某個模組的鎖 */
export function toggleModuleLock(settings: ModuleLockSettings | null, key: LockKey, on: boolean, timeoutMin: LockTimeout = settings?.timeoutMin ?? 5): ModuleLockSettings | null {
  const set = new Set(settings?.modules ?? []);
  if (on) set.add(key); else set.delete(key);
  const order = lockableModules().map((m) => m.key as string);
  const modules = [...set].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  return modules.length ? { modules, timeoutMin } : null;
}

// ── 遮蔽（不外露） ──

export const LOCKED_TEXT = '已上鎖';

/** 模組選單摘要：上鎖的顯示「已上鎖」而非數字 */
export function maskSummaries<T extends Partial<Record<ModuleKey, string>>>(summaries: T, hidden: Set<LockKey>): T {
  const out = { ...summaries };
  for (const k of Object.keys(out) as ModuleKey[]) if (hidden.has(k)) (out as Record<string, string>)[k] = LOCKED_TEXT;
  return out;
}

export const lockedPendingText = (key: LockKey, n: number) => `${lockName(key)}有 ${n} 筆待處理`;

export interface LockedGroup { module: LockKey; count: number; text: string }

/** 待處理清單：上鎖模組的項目不列內容，只寫「家計簿有 2 筆待處理」 */
export function maskNotices<T extends { module: ModuleKey }>(list: T[], hidden: Set<LockKey>): { shown: T[]; locked: LockedGroup[] } {
  const shown: T[] = [];
  const count = new Map<LockKey, number>();
  for (const n of list) {
    if (hidden.has(n.module)) count.set(n.module, (count.get(n.module) ?? 0) + 1);
    else shown.push(n);
  }
  const order = lockableModules().map((m) => m.key);
  const locked = [...count.entries()].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])).map(([module, n]) => ({ module, count: n, text: lockedPendingText(module, n) }));
  return { shown, locked };
}

/** 已處理清單等以類別記錄的：上鎖模組的整筆不顯示 */
export const visibleByCategory = <T extends { category?: NotifyCategory | string | null }>(rows: T[], hidden: Set<LockKey>): T[] =>
  rows.filter((r) => !(r.category && (CATEGORY_MODULE as Record<string, ModuleKey>)[r.category] && hidden.has((CATEGORY_MODULE as Record<string, ModuleKey>)[r.category])));

/**
 * 推播：上鎖模組的內容改成通用文字（出現在鎖定畫面，與解鎖與否無關）。
 * moduleOf 依通知 key 回傳所屬模組；同一則摘要混了好幾個模組時，只要有上鎖的就整則改成通用文字。
 */
export function maskPush(p: PlannedPush, moduleOf: (key: string) => LockKey | null, locked: ReadonlySet<LockKey>): PlannedPush {
  const mods = [...new Set(p.keys.map(moduleOf).filter((m): m is LockKey => !!m))];
  const hit = mods.filter((m) => locked.has(m));
  if (!hit.length) return p;
  const title = mods.length === 1 ? `${lockName(mods[0])}有新的提醒` : '來人 AI 有新的提醒';
  const body = mods.length === 1 ? '解鎖後查看內容' : `${mods.map(lockName).join('、')}有新的提醒，解鎖後查看內容`;
  // 推播點開的網址也不帶內容（例如待辦 id），一律開通知中心
  return { ...p, title, body, url: '/notifications' };
}


/** 助手意圖會用到哪個模組的資料（null＝不碰資料，例如說明） */
export function intentModule(intent: Intent): LockKey | null {
  // issue 106：打電話、傳訊息會讀通訊錄；開通訊錄畫面也算
  if (intent.intent === 'contact_action' || (intent.intent === 'navigate' && intent.target === 'contacts')) return 'contacts';
  // issue 104-A：開家庭訊息
  if (intent.intent === 'navigate' && intent.target === 'messages') return 'messages';
  // ＃108：意圖目錄的所屬模組（記一筆、繳費→家計簿；車輛；行程、用餐→家庭計劃；生活資訊；開畫面依目標）
  return intentModuleKey(intent);
}

/** 搜尋結果等清單：上鎖模組的結果不顯示 */
export const filterByModule = <T>(rows: T[], moduleOf: (row: T) => LockKey | null, hidden: Set<LockKey>): T[] => rows.filter((r) => {
  const m = moduleOf(r);
  return !m || !hidden.has(m);
});

/** 這台裝置能用什麼驗證：生物辨識／裝置密碼、App 內 PIN；兩者都沒有就不能開模組上鎖 */
export function lockMethodProblem(ctx: { device: boolean; pin: boolean }): string | null {
  return ctx.device || ctx.pin ? null : '這台裝置不能用指紋、臉部或手機密碼，請先設定 App 內 PIN';
}
