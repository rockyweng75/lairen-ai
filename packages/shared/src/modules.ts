/** 模組清單定義在程式碼；資料表只存各家庭的啟用狀態（data-model §1 HouseholdModule） */
export const MODULE_KEYS = ['inventory', 'ledger', 'plans', 'vehicle', 'life', 'pet', 'smarthome', 'network', 'sample'] as const;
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
  /**
   * 依賴的其他模組（issue 250）：可以引用對方的公開程式（modules/<key>/ 下的檔案）、寫入對方的資料表。
   * 對方可能停用，畫面要自己判斷（例：記加油同時寫一筆家計簿，家計簿停用時資料保留、只是看不到）。
   */
  uses?: readonly ModuleKey[];
  /**
   * 只在開發版出現（issue 251，例：範例模組）。正式版當作不存在：不列在模組設定、不能開啟。
   * App 啟動時依 __DEV__ 呼叫 setDevModules；測試預設關閉。
   */
  devOnly?: boolean;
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
    // 採購同時記帳（家計簿）、完成採購行程（家庭計劃）、發票對獎資料（生活資訊）
    uses: ['ledger', 'plans', 'life'],
  }),
  defineModule({
    key: 'ledger', name: '家計簿', required: false, comingSoon: false, defaultEnabled: true, sortOrder: 1, icon: 'wallet',
    entities: ['ledgerEntry', 'budget', 'recurringBill', 'billPayment'],
    // 帳目來自採購或車輛紀錄：刪帳目時一起處理來源；繳費日遇假日（生活資訊的公開資料）
    uses: ['inventory', 'vehicle', 'life'],
  }),
  defineModule({
    key: 'plans', name: '家庭計劃', required: false, comingSoon: false, defaultEnabled: true, sortOrder: 2, icon: 'calendar',
    entities: ['planEvent', 'planException', 'planCompletion', 'poll', 'pollVote', 'anniversary', 'mealRound', 'mealRoundReply', 'mealCheck', 'mealHabit', 'mealSettings', 'dish', 'savingsGoal', 'savingsDeposit'],
    // 採購行程、菜色缺的材料加採購（倉管）；紀念日禮物記帳（家計簿）；車輛預約顯示在月曆；放假與節日（生活資訊）
    uses: ['inventory', 'ledger', 'vehicle', 'life'],
  }),
  defineModule({
    key: 'vehicle', name: '車輛管理', required: false, comingSoon: false, defaultEnabled: false, sortOrder: 3, icon: 'car',
    entities: ['vehicle', 'vehicleRecord', 'vehiclePolicy', 'vehicleBooking', 'vehicleClaim', 'serviceItem', 'bookingNote'],
    // 加油保養記帳、保費與稅費固定支出（家計簿）；保養待辦（家庭計劃）；收據與耗材（倉管）；油價（生活資訊）
    uses: ['ledger', 'plans', 'inventory', 'life'],
  }),
  // 生活資訊只用公開資料與裝置快取，沒有自己的資料表；提醒會讀其他模組（收衣服、召回比對物品、加油提醒、行程天氣）
  defineModule({ key: 'life', name: '生活資訊', required: false, comingSoon: false, defaultEnabled: false, sortOrder: 4, icon: 'weather', entities: [], uses: ['inventory', 'plans', 'vehicle', 'ledger'] }),
  defineModule({
    key: 'pet', name: '電子寵物', required: false, comingSoon: false, defaultEnabled: false, sortOrder: 5, icon: 'pet',
    entities: ['pet', 'petCare', 'petMemorial', 'petWalk'],
    // 寵物依全家的家事（倉管、計劃、用餐）與天氣（生活資訊）反應
    uses: ['inventory', 'plans', 'life'],
  }),
  defineModule({ key: 'smarthome', name: '智能設備', required: false, comingSoon: true, defaultEnabled: false, sortOrder: 6, icon: 'utility', entities: [] }),
  defineModule({ key: 'network', name: '網路管理', required: false, comingSoon: true, defaultEnabled: false, sortOrder: 7, icon: 'wifi', entities: [] }),
  // 範例模組（issue 251，scripts/new-module.js 產生）：清單、新增面板、左滑刪除、首頁卡片；只在開發版出現
  defineModule({ key: 'sample', name: '範例模組', required: false, comingSoon: false, defaultEnabled: false, sortOrder: 8, icon: 'tip', entities: ['sampleNote'], devOnly: true }),
  // new-module: manifest（腳手架在這行之前插入新模組，請保留）
];

let devModules = false;
/** 開發版顯示 devOnly 模組（App 啟動時依 __DEV__ 設定；測試可暫時打開） */
export function setDevModules(on: boolean): void {
  devModules = on;
}

/** 模組可以開啟：不是尚未開放，也不是正式版裡的開發用模組 */
export function isModuleOpen(m: ModuleManifest): boolean {
  return !m.comingSoon && (!m.devOnly || devModules);
}

/** 資料表屬於哪個模組；核心資料表或未知的回傳 null */
export function entityModule(entity: string): ModuleKey | null {
  return MODULE_REGISTRY.find((m) => m.entities.includes(entity))?.key ?? null;
}

/**
 * 註冊表檢查（測試與開發版啟動時用）：key 不重複、資料表不重複、不與核心資料表重疊、依賴的模組存在。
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
  // 依賴的模組要存在、不能依賴自己
  for (const m of list) for (const u of m.uses ?? []) {
    if (u === m.key) out.push(`${m.key} 不能依賴自己`);
    else if (!keys.has(u)) out.push(`${m.key} 依賴的模組 ${u} 不存在`);
  }
  return out;
}

export function getModule(key: string): ModuleDefinition | undefined {
  return MODULE_REGISTRY.find((m) => m.key === key);
}

/** 可開啟的模組（排除尚未開放與正式版的開發用模組），依 registry 順序 */
export function availableModules(): readonly ModuleDefinition[] {
  return MODULE_REGISTRY.filter(isModuleOpen);
}

/**
 * 模組開關的驗證；回傳錯誤訊息，可變更時回傳 null。
 * enabledKeys：目前已啟用的模組；停用時至少要保留一個可用的模組。
 */
export function checkModuleToggle(key: string, enable: boolean, enabledKeys: readonly string[]): string | null {
  const def = getModule(key);
  if (!def) return '沒有這個模組';
  if (def.required && !enable) return `${def.name}不能停用`;
  if (!isModuleOpen(def) && enable) return `${def.name}尚未開放`;
  if (!enable) {
    const rest = enabledKeys.filter((k) => k !== key && !!getModule(k) && isModuleOpen(getModule(k)!));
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
