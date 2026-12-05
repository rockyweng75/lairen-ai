/** 模組清單定義在程式碼；資料表只存各家庭的啟用狀態（data-model §1 HouseholdModule） */
export const MODULE_KEYS = ['inventory', 'ledger', 'plans', 'vehicle', 'life', 'pet', 'smarthome', 'network'] as const;
export type ModuleKey = (typeof MODULE_KEYS)[number];

export interface ModuleDefinition {
  key: ModuleKey;
  name: string;
  /** 不可停用（目前所有模組都可停用；家庭至少保留一個模組，見 checkModuleToggle） */
  required: boolean;
  /** 尚未開放（暫不做：智能設備、網路管理） */
  comingSoon: boolean;
  defaultEnabled: boolean;
  sortOrder: number;
}

export const MODULE_REGISTRY: readonly ModuleDefinition[] = [
  { key: 'inventory', name: '居家倉管', required: false, comingSoon: false, defaultEnabled: true, sortOrder: 0 },
  { key: 'ledger', name: '家計簿', required: false, comingSoon: false, defaultEnabled: true, sortOrder: 1 },
  { key: 'plans', name: '家庭計劃', required: false, comingSoon: false, defaultEnabled: true, sortOrder: 2 },
  { key: 'vehicle', name: '車輛管理', required: false, comingSoon: false, defaultEnabled: false, sortOrder: 3 },
  { key: 'life', name: '生活資訊', required: false, comingSoon: false, defaultEnabled: false, sortOrder: 4 },
  { key: 'pet', name: '電子寵物', required: false, comingSoon: false, defaultEnabled: false, sortOrder: 5 },
  { key: 'smarthome', name: '智能設備', required: false, comingSoon: true, defaultEnabled: false, sortOrder: 6 },
  { key: 'network', name: '網路管理', required: false, comingSoon: true, defaultEnabled: false, sortOrder: 7 },
];

export function getModule(key: string): ModuleDefinition | undefined {
  return MODULE_REGISTRY.find((m) => m.key === key);
}

/** 可開啟的模組（排除尚未開放），依 registry 順序 */
export function availableModules(): readonly ModuleDefinition[] {
  return MODULE_REGISTRY.filter((m) => !m.comingSoon);
}

/**
 * 模組開關的驗證；回傳錯誤訊息，可變更時回傳 null。
 * enabledKeys：目前已啟用的模組；停用時至少要保留一個可用的模組。
 */
export function checkModuleToggle(key: string, enable: boolean, enabledKeys: readonly string[]): string | null {
  const def = getModule(key);
  if (!def) return '沒有這個模組';
  if (def.required && !enable) return `${def.name}不能停用`;
  if (def.comingSoon && enable) return `${def.name}尚未開放`;
  if (!enable) {
    const rest = enabledKeys.filter((k) => k !== key && !!getModule(k) && !getModule(k)!.comingSoon);
    if (!rest.length) return '至少要保留一個模組';
  }
  return null;
}

/** 開 App 要進入的模組：上次使用且仍啟用的模組，否則第一個啟用的模組；都沒有時 null */
export function startModule(enabledKeys: readonly string[], last: string | null | undefined): ModuleKey | null {
  const on = availableModules().filter((m) => enabledKeys.includes(m.key));
  if (last && on.some((m) => m.key === last)) return last as ModuleKey;
  return on[0]?.key ?? null;
}
