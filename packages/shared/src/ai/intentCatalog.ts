import type { ModuleKey } from '../modules';
import type { PhoneScope } from './phoneCheck';

/**
 * AI 助手意圖目錄（#108）：意圖種類、欄位、所屬模組、例句與易混淆反例、畫面與生活資訊主題、快速指令。
 * 內建規則、Gemini Nano 與線上模型共用同一份（poc/gemini-nano IntentSchema.kt 同步），
 * 統一入口（#107）的「快速指令」也從這裡來。
 */

export type IntentKind =
  | 'query_stock' | 'purchase' | 'consume' | 'discard' | 'asset_event'
  | 'ledger_entry' | 'vehicle_event' | 'plan_event' | 'meal_rsvp' | 'bill'
  | 'life_query' | 'contact_action' | 'navigate' | 'circle_lend' | 'tool'
  | 'shopping_add' | 'todo' | 'goal' | 'phone_check' | 'read_aloud' | 'phone_security'
  | 'needs_cloud' | 'unknown';

export const INTENTS: readonly IntentKind[] = [
  'query_stock', 'purchase', 'consume', 'discard', 'asset_event',
  'ledger_entry', 'vehicle_event', 'plan_event', 'meal_rsvp', 'bill',
  'life_query', 'contact_action', 'navigate', 'circle_lend', 'tool',
  'shopping_add', 'todo', 'goal', 'phone_check', 'read_aloud', 'phone_security',
  'needs_cloud', 'unknown',
];

export type VehicleRecordKind = 'Fuel' | 'Charge' | 'Service' | 'Repair' | 'Parking';
export type LifeTopic = 'weather' | 'rain' | 'air' | 'oil' | 'suspension' | 'invoice' | 'rail' | 'bus' | 'holiday' | 'alert' | 'uv' | 'sun' | 'almanac' | 'festival';
export type NavTarget = 'ledger' | 'budget' | 'report' | 'items' | 'shopping' | 'locations' | 'plans' | 'todos' | 'vehicle' | 'life' | 'due' | 'notifications' | 'settings' | 'circles' | 'contacts' | 'history'
  | 'pet' | 'meals' | 'goals' | 'polls' | 'anniversaries' | 'bills' | 'insurance' | 'tools' | 'scan' | 'devices' | 'messages' | 'magnifier' | 'security';
export type ToolKind = 'timer' | 'dinner';
export type MealKind = 'breakfast' | 'lunch' | 'dinner';
export type PlanRepeat = 'None' | 'Weekly' | 'Monthly' | 'Yearly';

export interface Intent {
  intent: IntentKind;
  item: string | null;
  quantity: number | null;
  unit: string | null;
  amount: number | null;
  store: string | null;
  date: string | null;
  asset: string | null;
  eventType: 'maintenance' | 'repair' | null;
  /** 「用完了」沒說數量：全部用完（只有內建規則會設） */
  allUsed?: boolean;
  // ── #108 新意圖的欄位（舊輸出沒有，一律選填） ──
  /** 行程標題、帳單名稱、帳目說明 */
  title?: string | null;
  /** 家計簿分類 key（LEDGER_CATEGORIES） */
  category?: string | null;
  entryType?: 'Income' | 'Expense' | null;
  /** 使用者明確說「個人帳」才記到個人帳；預設共用帳、不讀個人帳 */
  personal?: boolean;
  vehicle?: string | null;
  recordType?: VehicleRecordKind | null;
  odometer?: number | null;
  liters?: number | null;
  /** HH:MM */
  time?: string | null;
  repeat?: PlanRepeat | null;
  meal?: MealKind | null;
  /** 用餐確認：true 會回家吃、false 不回家吃 */
  attend?: boolean | null;
  billAction?: 'remind' | 'paid' | null;
  /** 帳單每月幾號 */
  dueDay?: number | null;
  topic?: LifeTopic | null;
  contact?: string | null;
  channel?: 'call' | 'line' | 'sms' | null;
  target?: NavTarget | null;
  /** 親友圈對象（家庭或朋友稱呼） */
  circle?: string | null;
  direction?: 'lend' | 'borrow' | 'return' | null;
  tool?: ToolKind | null;
  minutes?: number | null;
  /** 存錢目標：存入（deposit）、新增（create）、問進度（query）；目標名稱放 title、目標日放 date */
  goalAction?: 'deposit' | 'create' | 'query' | null;
  /** #289 手機設定小幫手：症狀主題（只有內建規則會設，一律在手機上處理） */
  phoneScope?: PhoneScope | null;
}

export const emptyIntent = (intent: IntentKind): Intent => ({ intent, item: null, quantity: null, unit: null, amount: null, store: null, date: null, asset: null, eventType: null });

/** 意圖所屬模組（模組上鎖 #94：涉及上鎖模組先要求解鎖；issue 249 模組停用時不回應）；null＝不涉及模組資料 */
export type IntentModule = ModuleKey;

export const NAV_TARGETS: Record<NavTarget, { label: string; href: string; module: IntentModule | null; words: string[] }> = {
  ledger: { label: '家計簿', href: '/ledger', module: 'ledger', words: ['家計簿', '記帳本', '帳本', '記帳'] },
  budget: { label: '預算', href: '/ledger/budget', module: 'ledger', words: ['預算'] },
  report: { label: '報表', href: '/ledger/report', module: 'ledger', words: ['報表', '收支報表'] },
  items: { label: '物品', href: '/items', module: 'inventory', words: ['物品清單', '物品', '庫存清單', '倉管'] },
  shopping: { label: '採購清單', href: '/shopping', module: 'inventory', words: ['採購清單', '購物清單', '待買清單', '採購'] },
  locations: { label: '位置', href: '/items?view=locations', module: 'inventory', words: ['位置', '收納位置'] },
  plans: { label: '家庭計劃', href: '/plans', module: 'plans', words: ['家庭計劃', '行事曆', '月曆', '行程', '計劃'] },
  todos: { label: '待辦', href: '/plans/todos', module: 'plans', words: ['待辦清單', '待辦'] },
  vehicle: { label: '車輛', href: '/vehicle', module: 'vehicle', words: ['車輛管理', '車輛', '車子', '愛車'] },
  life: { label: '生活資訊', href: '/life', module: 'life', words: ['生活資訊'] },
  due: { label: '快到期', href: '/due', module: 'inventory', words: ['保固快到期', '保固到期', '快到期', '保固', '效期'] },
  notifications: { label: '通知', href: '/notifications', module: null, words: ['通知中心', '通知'] },
  settings: { label: '家庭與設定', href: '/household', module: null, words: ['家庭與設定', '設定'] },
  circles: { label: '親友圈', href: '/circles', module: 'inventory', words: ['親友圈'] },
  contacts: { label: '通訊錄', href: '/contacts', module: null, words: ['通訊錄', '聯絡人'] },
  history: { label: '紀錄', href: '/history', module: null, words: ['異動紀錄', '紀錄'] },
  pet: { label: '電子寵物', href: '/pet', module: 'pet', words: ['電子寵物', '寵物'] },
  // 不用「吃飯」：「去吃飯」不是開畫面
  meals: { label: '吃飯', href: '/plans/meals', module: 'plans', words: ['吃飯頁', '用餐安排', '用餐', '菜單'] },
  goals: { label: '目標', href: '/plans/goals', module: 'plans', words: ['家庭目標', '存錢目標', '目標'] },
  polls: { label: '出席調查', href: '/polls', module: 'plans', words: ['出席調查', '投票', '調查'] },
  anniversaries: { label: '紀念日', href: '/anniversaries', module: 'plans', words: ['紀念日', '生日清單'] },
  bills: { label: '固定支出', href: '/ledger/bills', module: 'ledger', words: ['固定支出', '帳單', '繳費'] },
  insurance: { label: '車輛保險', href: '/vehicle/insurance', module: 'vehicle', words: ['車輛保險', '車險', '強制險'] },
  tools: { label: '小工具', href: '/tools', module: null, words: ['小工具', '工具'] },
  scan: { label: '掃描', href: '/scan', module: 'inventory', words: ['掃描', '掃條碼', '掃發票', '掃收據'] },
  // #291 放大鏡（相機放大、開燈、停住畫面）；「字太小看不到」等說法由 seeHearRule 判斷
  magnifier: { label: '放大鏡', href: '/magnifier', module: null, words: ['放大鏡'] },
  // #292：「打開安全設定」開來人的安全設定（不是可疑權限健檢）
  security: { label: '安全設定', href: '/security', module: null, words: ['安全設定', '安全等級', 'App 鎖', 'App鎖'] },
  devices: { label: '我的裝置', href: '/devices', module: null, words: ['我的裝置', '裝置'] },
  // issue 104-A 家庭訊息；「傳訊息給媽媽」沒有開畫面的動詞，仍是聯絡
  messages: { label: '家庭訊息', href: '/messages', module: null, words: ['家庭訊息', '家人訊息', '訊息', '聊天室'] },
};

export const LIFE_TOPIC_LABEL: Record<LifeTopic, string> = {
  weather: '天氣', rain: '降雨', air: '空氣品質', oil: '油價', suspension: '停班停課', invoice: '發票對獎',
  rail: '火車時刻', bus: '公車到站', holiday: '放假與補班', alert: '天氣特報',
  uv: '紫外線', sun: '日出日落', almanac: '農民曆', festival: '節日',
};

/** 每個意圖的說明、模組、例句（≥5 正例）與易混淆反例（說法像、但應該是別的意圖） */
export interface IntentDef {
  kind: IntentKind;
  label: string;
  module: IntentModule | null;
  /** 寫入類意圖：一律產生確認卡，確認後才寫入 */
  writes: boolean;
  examples: string[];
  confusions: Array<{ input: string; intent: IntentKind }>;
}

export const INTENT_DEFS: Record<Exclude<IntentKind, 'unknown'>, IntentDef> = {
  query_stock: { kind: 'query_stock', label: '查庫存', module: 'inventory', writes: false, examples: ['衛生紙還剩幾包？', '冰箱還有幾瓶鮮奶', '洗衣精還夠用嗎', '電池放在哪', '米還有多少'], confusions: [{ input: '今天天氣如何', intent: 'life_query' }] },
  purchase: { kind: 'purchase', label: '記採購', module: 'inventory', writes: true, examples: ['昨天在全聯買了洗衣精 199 元', '好市多買了一箱衛生紙 589', '買了牛奶兩瓶 130 元', '在屈臣氏買牙膏 2 條 158 元', '剛剛買了三罐鮪魚罐頭，總共 105'], confusions: [{ input: '午餐 120', intent: 'ledger_entry' }] },
  consume: { kind: 'consume', label: '記使用', module: 'inventory', writes: true, examples: ['用了 2 包衛生紙', '拿了三罐罐頭', '洗衣精用完了', '喝掉一瓶鮮奶', '吃了兩顆蛋'], confusions: [{ input: '晚餐吃了 350', intent: 'ledger_entry' }] },
  discard: { kind: 'discard', label: '記丟棄', module: 'inventory', writes: true, examples: ['鮮奶過期了，丟掉一瓶', '吐司發霉丟了', '丟掉兩顆壞掉的蘋果', '優格過期丟掉', '香蕉臭掉了丟一串'], confusions: [] },
  asset_event: { kind: 'asset_event', label: '記設備', module: 'inventory', writes: true, examples: ['冷氣清洗好了，花了 1800', '洗衣機壞了，找師傅修好花 2500', '淨水器今天換濾心了', '除濕機壞了', '冰箱送修 1200'], confusions: [{ input: '換機油 1800', intent: 'vehicle_event' }, { input: '打給陳師傅', intent: 'contact_action' }] },
  ledger_entry: { kind: 'ledger_entry', label: '記一筆', module: 'ledger', writes: true, examples: ['午餐 120', '薪水入帳 52000', '電費 1350', '計程車 260 元', '看電影花了 640'], confusions: [{ input: '繳了電話費', intent: 'bill' }, { input: '加油 1200', intent: 'vehicle_event' }, { input: '買了洗衣精 199 元', intent: 'purchase' }] },
  vehicle_event: { kind: 'vehicle_event', label: '記車輛', module: 'vehicle', writes: true, examples: ['加油 1200 里程 35210', '換機油 1800', '加滿 95 共 1350', '充電 320 元', '停車費 60'], confusions: [{ input: '油價多少', intent: 'life_query' }, { input: '冷氣保養 1800', intent: 'asset_event' }] },
  plan_event: { kind: 'plan_event', label: '新增行程', module: 'plans', writes: true, examples: ['週六 10 點帶小明打疫苗', '媽生日 3/5', '下週三下午三點看牙醫', '明天晚上七點家庭聚餐', '12/24 聖誕交換禮物'], confusions: [{ input: '今晚不回家吃飯', intent: 'meal_rsvp' }, { input: '看牙醫花了 800', intent: 'ledger_entry' }] },
  meal_rsvp: { kind: 'meal_rsvp', label: '用餐確認', module: 'plans', writes: true, examples: ['今晚不回家吃飯', '中午不回來吃', '晚餐我會回家吃', '今天不用煮我的晚餐', '明天晚上回家吃飯'], confusions: [{ input: '晚餐吃什麼', intent: 'tool' }, { input: '晚餐 250', intent: 'ledger_entry' }] },
  bill: { kind: 'bill', label: '繳費', module: 'ledger', writes: true, examples: ['管理費 2000 每月 10 號', '繳了電話費', '電費繳了 1350', '提醒我每月 5 號繳房租 15000', '保費每年 3/15 繳 24000'], confusions: [{ input: '電費 1350', intent: 'ledger_entry' }] },
  life_query: { kind: 'life_query', label: '生活資訊', module: 'life', writes: false, examples: ['今天天氣如何', '明天會下雨嗎', '油價多少', '明天停班停課嗎', '發票中了嗎', '下班的火車幾點', '紫外線強嗎', '今天幾點日落', '今天農曆幾號', '中秋節是哪天'], confusions: [{ input: '加油 1200', intent: 'vehicle_event' }, { input: '今天天氣不錯', intent: 'unknown' }] },
  contact_action: { kind: 'contact_action', label: '聯絡', module: null, writes: false, examples: ['打給陳師傅', '傳 LINE 給媽媽', '打電話給管理室', '撥給爸爸', '傳訊息給老婆'], confusions: [{ input: '陳師傅修好洗衣機 2500', intent: 'asset_event' }] },
  navigate: { kind: 'navigate', label: '開畫面', module: null, writes: false, examples: ['開家計簿', '看保固快到期', '打開採購清單', '去車輛', '顯示家庭計劃'], confusions: [{ input: '下週三看牙醫', intent: 'plan_event' }, { input: '開了一瓶醬油', intent: 'consume' }] },
  circle_lend: { kind: 'circle_lend', label: '親友圈借用', module: 'inventory', writes: true, examples: ['把電鑽借給王家', '梯子借給隔壁老王', '帳篷借給小陳家', '電鑽借出去給王家', '跟王家借帳篷'], confusions: [{ input: '借了 5000 給弟弟', intent: 'ledger_entry' }] },
  tool: { kind: 'tool', label: '小工具', module: null, writes: false, examples: ['計時 10 分鐘', '倒數 3 分鐘', '今天吃什麼', '晚餐吃什麼', '幫我計時 30 秒'], confusions: [{ input: '今晚不回家吃飯', intent: 'meal_rsvp' }] },
  shopping_add: { kind: 'shopping_add', label: '加入採購', module: 'inventory', writes: true, examples: ['記得買牛奶', '要買衛生紙兩包', '把洗衣精加到採購清單', '採購清單加雞蛋', '醬油快沒了'], confusions: [{ input: '買了牛奶兩瓶 130 元', intent: 'purchase' }, { input: '洗衣精用完了', intent: 'consume' }] },
  todo: { kind: 'todo', label: '新增待辦', module: 'plans', writes: true, examples: ['提醒我倒垃圾', '待辦：換床單', '加個待辦 週六洗車', '別忘了明天收包裹', '記得幫植物澆水'], confusions: [{ input: '明天下午三點看牙醫', intent: 'plan_event' }, { input: '提醒我每月 5 號繳房租', intent: 'bill' }, { input: '提醒我 10 分鐘', intent: 'tool' }, { input: '記得買牛奶', intent: 'shopping_add' }] },
  goal: { kind: 'goal', label: '存錢目標', module: 'plans', writes: true, examples: ['存 500 到旅遊基金', '日本旅遊存了三千', '新增存錢目標 換車 30萬 明年底', '旅遊基金存多少了', '買車還差多少'], confusions: [{ input: '薪水入帳 52000', intent: 'ledger_entry' }, { input: '看目標', intent: 'navigate' }] },
  // #289：內建規則專用（不交給模型），不屬於模組、不受上鎖影響
  phone_check: { kind: 'phone_check', label: '手機設定', module: null, writes: false, examples: ['手機怎麼都沒聲音', '螢幕好暗', '不能上網了', '畫面一直轉', '手機怪怪的', '打字變英文', '手電筒關不掉', '字變好小'], confusions: [{ input: '打電話給媽媽', intent: 'contact_action' }, { input: '傳 LINE 給媽媽', intent: 'contact_action' }, { input: '計時 10 分鐘', intent: 'tool' }, { input: '網路費 599', intent: 'ledger_entry' }] },
  // #291：內建規則專用（照片只在手機上辨識、念出來，不交給模型）
  read_aloud: { kind: 'read_aloud', label: '念給我聽', module: null, writes: false, examples: ['幫我念這張', '這張寫什麼', '藥袋怎麼吃', '念給我聽', '這封信在說什麼', '帳單上面寫什麼'], confusions: [{ input: '打開掃描', intent: 'navigate' }, { input: '念一下今天行程', intent: 'navigate' }, { input: '傳 LINE 給媽媽', intent: 'contact_action' }, { input: '字變好小', intent: 'phone_check' }] },
  // #292：內建規則專用（在手機上讀哪些 App 拿了危險權限，不交給模型）；「手機怪怪的」不包含這個檢查
  phone_security: { kind: 'phone_security', label: '手機安全', module: null, writes: false, examples: ['我的手機有沒有被監控', '手機是不是中毒了', '檢查手機安全', '有沒有木馬', '有奇怪的 App 嗎', '手機有病毒嗎'], confusions: [{ input: '手機怪怪的', intent: 'phone_check' }, { input: '打開安全設定', intent: 'navigate' }, { input: '幫我檢查手機', intent: 'phone_check' }] },
  needs_cloud: { kind: 'needs_cloud', label: '分析', module: 'ledger', writes: false, examples: ['這個月日用品為什麼超支？', '幫我比較這三個月的餐飲花費', '下個月預算怎麼抓比較好', '分析一下今年的水電費趨勢', '哪個月花最多'], confusions: [] },
};

export const intentModuleKey = (i: Pick<Intent, 'intent' | 'target'>): IntentModule | null =>
  i.intent === 'navigate' ? (i.target ? NAV_TARGETS[i.target]?.module ?? null : null) : i.intent === 'unknown' ? null : INTENT_DEFS[i.intent].module;

/** 內建模組的說明（App 端改由各模組的 assistHelp 提供，issue 249） */
export const DEFAULT_HELP_LINES: ReadonlyArray<{ module: IntentModule; line: string }> = [
  { module: 'inventory', line: '查庫存、記採購使用丟棄、加入採購清單（「用了 2 包衛生紙」「記得買牛奶」）' },
  { module: 'ledger', line: '記一筆或繳費（「午餐 120」「管理費 2000 每月 10 號」）' },
  { module: 'vehicle', line: '記加油保養（「加油 1200 里程 35210」）' },
  { module: 'plans', line: '加行程、待辦、紀念日、出席調查、用餐確認、存錢目標（「週六 10 點打疫苗」「媽媽生日 5/20」「週六聚餐誰能來」「存 500 到旅遊基金」）' },
  { module: 'life', line: '問天氣、油價、停班停課、發票（「明天會下雨嗎」）' },
];

/** unknown 時列出能做的事（只列模組有開的）；moduleLines＝各模組的說明（預設內建模組） */
export function helpText(enabled?: (m: IntentModule) => boolean, moduleLines: ReadonlyArray<{ module: IntentModule; line: string }> = DEFAULT_HELP_LINES): string {
  const on = (m: IntentModule) => !enabled || enabled(m);
  // 全家共用（不屬於模組）：通訊錄聯絡（#106）、開畫面與小工具
  const lines = [...moduleLines.filter((l) => on(l.module)).map((l) => l.line), '打電話或傳訊息給聯絡人、留言給全家（「打給陳師傅」「傳 LINE 給媽媽」「跟全家說今晚吃火鍋」）', '開畫面或小工具（「開家計簿」「計時 10 分鐘」）', '檢查手機設定（「手機沒聲音」「螢幕好暗」「手機怪怪的」）', '念給你聽或放大看（「幫我念這張」「藥袋怎麼吃」「放大鏡」）', '檢查手機有沒有可疑的 App（「手機有沒有被監控」「有沒有木馬」）'];
  return `我可以幫你：\n${lines.map((l) => `・${l}`).join('\n')}\n寫入前都會先讓你確認。`;
}

// ── 快速指令（#107 統一入口與 #108 共用） ──

export type QuickContext = 'inventory' | 'ledger' | 'plans' | 'vehicle' | 'life' | 'item' | 'any';
export interface QuickCommand {
  key: string;
  label: string;
  /** 對應的意圖（上鎖過濾、說明用） */
  intent: IntentKind;
  module: IntentModule | null;
  /** 帶入輸入列的文字（使用者補完後送出） */
  prefill?: string;
  /** 直接開啟的畫面（不經 AI） */
  href?: string;
  /** 在哪些畫面優先建議 */
  contexts: QuickContext[];
  icon: string;
}

export const QUICK_COMMANDS: readonly QuickCommand[] = [
  { key: 'entry', label: '記一筆', intent: 'ledger_entry', module: 'ledger', href: '/ledger?action=add', contexts: ['ledger', 'any'], icon: 'ledger' },
  { key: 'usedUp', label: '用完了', intent: 'consume', module: 'inventory', href: '/used-up', contexts: ['inventory', 'item'], icon: 'items' },
  { key: 'shopping', label: '加入採購', intent: 'purchase', module: 'inventory', href: '/shopping?action=add', contexts: ['inventory'], icon: 'shopping' },
  { key: 'scan', label: '掃描', intent: 'purchase', module: 'inventory', href: '/scan', contexts: ['inventory', 'ledger'], icon: 'scan' },
  { key: 'fuel', label: '加油', intent: 'vehicle_event', module: 'vehicle', prefill: '加油 ', contexts: ['vehicle'], icon: 'vehicle' },
  { key: 'odometer', label: '更新里程', intent: 'vehicle_event', module: 'vehicle', href: '/vehicle?action=odometer', contexts: ['vehicle'], icon: 'vehicle' },
  { key: 'plan', label: '新增行程', intent: 'plan_event', module: 'plans', prefill: '明天 ', contexts: ['plans', 'any'], icon: 'plans' },
  { key: 'todo', label: '新增待辦', intent: 'todo', module: 'plans', prefill: '提醒我', contexts: ['plans'], icon: 'plans' },
  { key: 'goal', label: '存錢', intent: 'goal', module: 'plans', prefill: '存 ', contexts: ['plans'], icon: 'plans' },
  { key: 'meal', label: '今晚不回家吃', intent: 'meal_rsvp', module: 'plans', prefill: '今晚不回家吃飯', contexts: ['plans'], icon: 'plans' },
  { key: 'weather', label: '今天天氣', intent: 'life_query', module: 'life', prefill: '今天天氣如何', contexts: ['life'], icon: 'life' },
  { key: 'stock', label: '查庫存', intent: 'query_stock', module: 'inventory', prefill: '還剩多少', contexts: ['inventory', 'item'], icon: 'items' },
  // #291：不在預設清單（排在最後），搜尋「放大」才出現
  { key: 'magnifier', label: '放大鏡', intent: 'navigate', module: null, href: '/magnifier', contexts: [], icon: 'magnifier' },
];

/** 依目前畫面排序快速指令：情境符合的在前，上鎖或停用模組的不列 */
export function quickCommandsFor(ctx: QuickContext | null, allowed: (m: IntentModule) => boolean): QuickCommand[] {
  const list = QUICK_COMMANDS.filter((c) => !c.module || allowed(c.module));
  if (!ctx) return list;
  return [...list].sort((a, b) => Number(b.contexts.includes(ctx)) - Number(a.contexts.includes(ctx)));
}
