import { getModule, type ModuleKey } from '@home/shared';
import { inventoryModule } from './inventory/module';
import { ledgerModule } from './ledger/module';
import { lifeModule } from './life/module';
import { plansModule } from './plans/module';
import { vehicleModule } from './vehicle/module';
import { petModule } from './pet/module';
import { sampleModule } from './sample/module';
// new-module: import（腳手架在這行之前插入，請保留）
import type { IconName } from '../components/Icon';
import type { AppModule } from './types';

/**
 * App 模組註冊表（issue 248）：新增模組時在這裡加一行（並在 modules/ui.ts 登記畫面擴充點）。
 * 順序以 @home/shared MODULE_REGISTRY 的 sortOrder 為準；尚未開放（comingSoon）的模組不用註冊。
 */
const LIST: readonly AppModule[] = [inventoryModule, ledgerModule, plansModule, vehicleModule, lifeModule, petModule, sampleModule/* new-module: list */];

export function appModules(): readonly AppModule[] {
  return [...LIST].sort((a, b) => (getModule(a.key)?.sortOrder ?? 99) - (getModule(b.key)?.sortOrder ?? 99));
}

/** 模組圖示（來自 shared 清單的 icon） */
export const moduleIcon = (key: string): IconName => (getModule(key)?.icon ?? 'more') as IconName;

export const appModule = (key: string): AppModule | undefined => LIST.find((m) => m.key === key);

/** 路由第一段屬於哪個模組（不在任何模組的是全家共用：今天、家庭與設定、通知、助手…） */
export function moduleOfArea(area: string | undefined): ModuleKey | null {
  if (!area) return null;
  return LIST.find((m) => m.areas.includes(area))?.key ?? null;
}

/** 推播 key 屬於哪個模組（依模組宣告的前綴） */
export function moduleOfPushKey(key: string): ModuleKey | null {
  return LIST.find((m) => m.pushPrefixes?.some((p) => key.startsWith(p.prefix)))?.key ?? null;
}

/** 已送出推播紀錄要不要保留（依模組宣告的保留時間） */
export function keepPushRecord(key: string, sentAt: number, now: number): boolean {
  return LIST.some((m) => m.pushPrefixes?.some((p) => key.startsWith(p.prefix) && now - sentAt < p.keepMs));
}

/** 註冊表檢查：每個模組都有 shared 清單、key 與路由區域不重複（測試用） */
export function checkAppModules(list: readonly AppModule[] = LIST): string[] {
  const out: string[] = [];
  const areas = new Map<string, string>();
  const keys = new Set<string>();
  for (const m of list) {
    if (!getModule(m.key)) out.push(`${m.key} 沒有在 @home/shared MODULE_REGISTRY 登記`);
    if (keys.has(m.key)) out.push(`模組 ${m.key} 重複`);
    keys.add(m.key);
    for (const a of m.areas) {
      const prev = areas.get(a);
      if (prev) out.push(`路由區域 ${a} 同時屬於 ${prev} 與 ${m.key}`);
      areas.set(a, m.key);
    }
  }
  return out;
}
