/** 模組清單定義在程式碼；資料表只存各家庭的啟用狀態（data-model §1 HouseholdModule） */
export const MODULE_KEYS = ['inventory', 'ledger', 'plans', 'vehicle', 'life', 'pet', 'smarthome', 'network'] as const;
export type ModuleKey = (typeof MODULE_KEYS)[number];

/**
 * 模組清單（manifest，issue 248）：一個模組由哪些部分組成。
 * 這裡只放與平台無關的資料；畫面、首頁卡片、推播等 App 端擴充點見 app/src/modules（docs/module-guide.md）。
 */
export interface ModuleManifest {
  key: ModuleKey;
  name: string;
  /** 不可停用（目前所有模組都可停用；家庭至少保留一個模組，見 checkModuleToggle） */
  required: boolean;
  /** 尚未開放（暫不做：智能設備、網路管理） */
  comingSoon: boolean;
  defaultEnabled: boolean;
  sortOrder: number;
  /** 圖示名稱（app/src/components/Icon.tsx 的 IconName） */
  icon: string;
  /**
   * 模組擁有的資料表（變更紀錄的 entity）。一個資料表只屬於一個模組；
   * 家庭、成員、裝置、通知、訊息、通訊錄等全家共用的資料表屬於核心（CORE_ENTITIES）。
   */
  entities: readonly string[];
}

/** 舊名稱（相容） */
export type ModuleDefinition = ModuleManifest;

/** 宣告模組（只做型別檢查；集中在 MODULE_REGISTRY 註冊） */
export const defineModule = (m: ModuleManifest): ModuleManifest => m;

/** 核心資料表：不屬於任何模組，模組只能透過核心 API 寫入 */
export const CORE_ENTITIES = [
  'household', 'member', 'module', 'onboarding', 'householdRule', 'householdKeyGrant', 'householdRotation', 'personalKeyGrant', 'personalKeyProof',
  'deviceClaim', 'deviceIdentity', 'deviceRevoke', 'keyring', 'keyShare', 'keyShareGrant',
  'notificationPref', 'notificationRule', 'notificationSettings', 'notificationState', 'message', 'messageRead', 'contact',
] as const;

export const MODULE_REGISTRY: readonly ModuleManifest[] = [
  defineModule({
    key: 'inventory', name: '居家倉管', required: false, comingSoon: false, defaultEnabled: true, sortOrder: 0, icon: 'items',
    entities: ['item', 'itemBarcode', 'batch', 'location', 'asset', 'assetEvent', 'document', 'schedule', 'transaction', 'shopping', 'purchase', 'purchaseLine', 'productAlias', 'invoice', 'circleListing', 'circleLoan'],
  }),
  defineModule({
    key: 'ledger', name: '家計簿', required: false, comingSoon: false, defaultEnabled: true, sortOrder: 1, icon: 'wallet',
    entities: ['ledgerEntry', 'budget', 'recurringBill', 'billPayment'],
  }),
  defineModule({
    key: 'plans', name: '家庭計劃', required: false, comingSoon: false, defaultEnabled: true, sortOrder: 2, icon: 'calendar',
    entities: ['planEvent', 'planException', 'planCompletion', 'poll', 'pollVote', 'anniversary', 'mealRound', 'mealRoundReply', 'mealCheck', 'mealHabit', 'mealSettings', 'dish', 'savingsGoal', 'savingsDeposit'],
  }),
  defineModule({
    key: 'vehicle', name: '車輛管理', required: false, comingSoon: false, defaultEnabled: false, sortOrder: 3, icon: 'car',
    entities: ['vehicle', 'vehicleRecord', 'vehiclePolicy', 'vehicleBooking', 'vehicleClaim', 'serviceItem', 'bookingNote'],
  }),
  // 生活資訊只用公開資料與裝置快取，沒有自己的資料表
  defineModule({ key: 'life', name: '生活資訊', required: false, comingSoon: false, defaultEnabled: false, sortOrder: 4, icon: 'weather', entities: [] }),
  defineModule({
    key: 'pet', name: '電子寵物', required: false, comingSoon: false, defaultEnabled: false, sortOrder: 5, icon: 'pet',
    entities: ['pet', 'petCare', 'petMemorial', 'petWalk'],
  }),
  defineModule({ key: 'smarthome', name: '智能設備', required: false, comingSoon: true, defaultEnabled: false, sortOrder: 6, icon: 'utility', entities: [] }),
  defineModule({ key: 'network', name: '網路管理', required: false, comingSoon: true, defaultEnabled: false, sortOrder: 7, icon: 'wifi', entities: [] }),
];

/** 資料表屬於哪個模組；核心資料表或未知的回傳 null */
export function entityModule(entity: string): ModuleKey | null {
  return MODULE_REGISTRY.find((m) => m.entities.includes(entity))?.key ?? null;
}

/**
 * 註冊表檢查（測試與開發版啟動時用）：key 不重複、資料表不重複、不與核心資料表重疊。
 * 回傳問題清單，沒有問題時為空陣列。
 */
export function checkModuleRegistry(list: readonly ModuleManifest[] = MODULE_REGISTRY): string[] {
  const out: string[] = [];
  const keys = new Set<string>();
  const owner = new Map<string, string>();
  for (const m of list) {
    if (keys.has(m.key)) out.push(`模組 ${m.key} 重複`);
    keys.add(m.key);
    for (const e of m.entities) {
      if ((CORE_ENTITIES as readonly string[]).includes(e)) out.push(`${m.key} 的資料表 ${e} 是核心資料表`);
      const prev = owner.get(e);
      if (prev) out.push(`資料表 ${e} 同時屬於 ${prev} 與 ${m.key}`);
      owner.set(e, m.key);
    }
  }
  return out;
}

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
