/** 模組清單定義在程式碼；資料表只存各家庭的啟用狀態（data-model §1 HouseholdModule） */
export const MODULE_KEYS = ['inventory', 'ledger', 'plans', 'vehicle', 'smarthome', 'network'] as const;
export type ModuleKey = (typeof MODULE_KEYS)[number];

export interface ModuleDefinition {
  key: ModuleKey;
  name: string;
  /** 不可停用（居家倉管） */
  required: boolean;
  /** 尚未開放（暫不做：智能設備、網路管理） */
  comingSoon: boolean;
  defaultEnabled: boolean;
  sortOrder: number;
}

export const MODULE_REGISTRY: readonly ModuleDefinition[] = [
  { key: 'inventory', name: '居家倉管', required: true, comingSoon: false, defaultEnabled: true, sortOrder: 0 },
  { key: 'ledger', name: '家計簿', required: false, comingSoon: false, defaultEnabled: true, sortOrder: 1 },
  { key: 'plans', name: '家庭計劃', required: false, comingSoon: false, defaultEnabled: true, sortOrder: 2 },
  { key: 'vehicle', name: '車輛管理', required: false, comingSoon: false, defaultEnabled: false, sortOrder: 3 },
  { key: 'smarthome', name: '智能設備', required: false, comingSoon: true, defaultEnabled: false, sortOrder: 4 },
  { key: 'network', name: '網路管理', required: false, comingSoon: true, defaultEnabled: false, sortOrder: 5 },
];

export function getModule(key: string): ModuleDefinition | undefined {
  return MODULE_REGISTRY.find((m) => m.key === key);
}

/** 回傳錯誤訊息；可變更時回傳 null */
export function checkModuleToggle(key: string, enable: boolean): string | null {
  const def = getModule(key);
  if (!def) return '沒有這個模組';
  if (def.required && !enable) return `${def.name}是核心模組，不能停用`;
  if (def.comingSoon && enable) return `${def.name}尚未開放`;
  return null;
}
