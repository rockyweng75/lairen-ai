import { availableModules, todayTaipei, type ModuleKey } from '@home/shared';
import { liveRows, type SyncState } from './sync';
import { appModule, appModules, moduleOfArea } from '../modules/registry';

/** 各模組的入口路由（issue 248：由模組註冊表產生；#63 倉管入口是物品頁，首頁是跨模組的「今天」） */
export const moduleRoute = (key: string): string | undefined => appModule(key)?.route;

/** 路由第一段屬於哪個模組（不在任何模組的是全家共用：今天、家庭與設定、通知、助手…），由模組的 areas 宣告 */
export const areaModule = (area: string | undefined): ModuleKey | null => moduleOfArea(area);

/** 路由區域：略過路由群組（#63 底部分頁群組 `(tabs)` 內含今天、物品、採購與各模組），例 ['(tabs)', 'ledger', 'bills'] → 'ledger' */
export function areaOf(segments: readonly string[]): string | undefined {
  return segments.find((x) => !/^\(.*\)$/.test(x));
}

/** 已啟用的模組（排除尚未開放），依 registry 順序 */
export function enabledModuleKeys(s: SyncState): ModuleKey[] {
  const on = new Set(liveRows<{ key: string; isEnabled: boolean }>(s, 'module').filter((m) => m.isEnabled).map((m) => m.key));
  return availableModules().filter((m) => on.has(m.key)).map((m) => m.key);
}

export const isModuleOn = (s: SyncState, key: ModuleKey) => enabledModuleKeys(s).includes(key);

/** 開 App 的起始路由（#63）：跨模組的「今天」；模組都停用時到「家庭與設定」 */
export function startRoute(s: SyncState): string {
  return enabledModuleKeys(s).length ? '/home' : '/household';
}

/** 這個路由區域在目前的模組設定下能不能進（模組停用時導回起始路由） */
export function areaAllowed(s: SyncState, area: string | undefined): boolean {
  const m = areaModule(area);
  return !m || enabledModuleKeys(s).includes(m);
}

/** 模組選單上的今日摘要，例：「待買 6・快到期 2」「今天 2 件」（各模組的 summary） */
export function moduleSummaries(s: SyncState, today = todayTaipei()): Partial<Record<ModuleKey, string>> {
  const out: Partial<Record<ModuleKey, string>> = {};
  const on = enabledModuleKeys(s);
  for (const m of appModules()) if (m.summary && on.includes(m.key)) out[m.key] = m.summary(s, today);
  return out;
}

/** 模組內的子頁（#63：原本各模組自己的底部分頁，改為頁首分段切換；由模組的 sections 宣告） */
export const moduleSections = (key: string): ReadonlyArray<{ key: string; label: string; href: string }> | undefined => appModule(key)?.sections;

/** 目前網址是哪個模組的哪個子頁（不是子頁的，例如 /life/oil，回傳 null） */
const LIFE_PAGES = ['/life/transit', '/life/oil', '/life/invoice', '/life/suspension', '/life/almanac'];

export function sectionsFor(pathname: string, lifeOptions?: Array<{ key: string; label: string; href: string }> | null): { module: string; value: string; options: ReadonlyArray<{ key: string; label: string; href: string }> } | null {
  const path = pathname.split('?')[0].replace(/\/+$/, '') || '/';
  const module = path.split('/')[1] ?? '';
  // #64 生活資訊：分類列依使用者開啟的分類
  const options = module === 'life' && lifeOptions ? lifeOptions : moduleSections(module);
  const hit = options?.find((o) => o.href === path);
  if (options && hit) return { module, value: hit.key, options };
  // 生活資訊的分類頁（例：沒開的車班）仍顯示分類列，只是不選取任何一項
  if (module === 'life' && options && LIFE_PAGES.includes(path)) return { module, value: '', options };
  return null;
}
