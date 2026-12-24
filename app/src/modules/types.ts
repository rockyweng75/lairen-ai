import type { ModuleKey, OpDraft, PlannedPush } from '@home/shared';
import type { ComponentType } from 'react';
import type { SyncState } from '../data/sync';
import type { ModuleAccent } from '../theme';
import type { WidgetPalette } from '../widgets/theme';

/**
 * App 端的模組定義（issue 248）。與平台無關的部分（名稱、資料表）在 @home/shared 的 ModuleManifest；
 * 這裡是 App 才有的擴充點。分成兩份，避免資料層（可在測試直接載入）引入畫面元件：
 * - AppModule（modules/<key>/module.ts）：純資料與函式，註冊在 modules/registry.ts
 * - ModuleUi（modules/<key>/ui.tsx）：畫面元件、推播、桌面小工具，註冊在 modules/ui.ts
 * 規則與步驟見 docs/module-guide.md。
 */

export interface ModuleSection { key: string; label: string; href: string }

/** 推播 key 前綴（例 'pet:'）：上鎖時遮蔽內容、已送出紀錄保留多久 */
export interface ModulePushPrefix { prefix: string; keepMs: number }

export interface AppModule {
  key: ModuleKey;
  /** 模組入口路由 */
  route: string;
  /** 路由第一段（expo-router 的 area）屬於這個模組：模組停用時不能進、上鎖時要驗證 */
  areas: readonly string[];
  /** 強調色（design tokens 的模組色） */
  accent: ModuleAccent;
  /** 頁首分段切換的子頁 */
  sections?: readonly ModuleSection[];
  /** 不在分段裡、但要顯示分段列（不選取任何一項）的頁面，例：生活資訊沒開的分類頁 */
  sectionPages?: readonly string[];
  /** 分段很多時改用可橫向捲動的 Chip 列；customizeHref＝最後的「自訂」按鈕開啟的網址（後面會加時間戳，讓同一頁也能重開） */
  sectionChips?: { customizeHref?: string };
  /** 模組選單上的今日摘要（模組啟用時才呼叫） */
  summary?: (s: SyncState, today: string) => string;
  pushPrefixes?: readonly ModulePushPrefix[];
  /** Android 桌面小工具的資料（畫面在 ModuleUi.widgetViews） */
  widgets?: readonly ModuleWidget[];
  /**
   * 成員被移出家庭時，模組要一起處理的資料（軟刪除）；併進核心「移除成員並更換金鑰」的同一個 Mutation。
   * 例：電子寵物每人一隻，成員移除時寵物一起軟刪除。
   */
  onMemberRemoved?: (s: SyncState, memberId: string) => OpDraft[];
  /**
   * 離開家庭時，清掉模組自己存在這台裝置、屬於這個家庭的東西（不寫變更紀錄）；失敗不擋離開。
   * 例：家庭計劃把已寫入手機月曆的行程刪掉，避免離開後留下不再更新的事件。
   */
  onLeaveHousehold?: (householdId: string) => Promise<void>;
  /**
   * 模組資料引用的照片雜湊（照片存在裝置的照片快取）：同步管道照這份清單加密搬運給家人，離開家庭時照這份清單刪掉。
   * 例：居家倉管的保固憑證、車輛的收據與保單照片。
   */
  photos?: (s: SyncState) => string[];
  /** 建立家庭時模組的初始資料（併進「建立家庭」的同一個 Mutation）；例：居家倉管依選的空間與常用物品建立位置與物品 */
  onHouseholdCreated?: (input: { memberId: string; spaces: readonly string[]; items: readonly string[] }) => OpDraft[];
  /**
   * 線上 AI 可以附帶的名稱（docs/data-model.md §8）：預設不送任何模組資料。
   * 模組上鎖且還沒解鎖時不送；只送名稱，不送數量、金額、備註。
   */
  onlineNames?: { max: number; names: (s: SyncState) => string[]; prompt: (names: string[]) => string };
  /** 助手說明（意圖 unknown 時「我可以幫你」的一行；模組啟用才列） */
  assistHelp?: string;
}

/** 推播排程時模組拿得到的資料（PushScheduler 提供） */
export interface ModulePushContext {
  sync: SyncState;
  meId: string;
  now: number;
  /** 已送出的推播（key → 送出時間） */
  sent: Readonly<Record<string, number>>;
  /** 套用勿擾時段 */
  afterQuiet: (ms: number) => number;
}

export interface ModulePush {
  /** 計算要預排的推播；模組停用時不會呼叫 */
  plan: (ctx: ModulePushContext) => Promise<PlannedPush[]>;
  /** 偏好改變時通知重排，回傳取消訂閱 */
  subscribe?: (onChange: () => void) => () => void;
}

/** Android 桌面小工具（名稱需同時登記在 app.json 的 react-native-android-widget 與 data/widgets.ts 的 WidgetName） */
export interface ModuleWidget<T = unknown> {
  name: string;
  /** 小工具資料（存進小工具快取，不可含金鑰；倉管上鎖不影響，模組自己判斷是否上鎖） */
  data: (s: SyncState, ctx: { meId: string | null; nowIso: string; lockedModules: readonly string[] }) => T;
}

export interface ModuleUi {
  key: ModuleKey;
  /** 一直掛在根畫面的背景元件（不顯示內容，例：月曆同步、資料遷移、親友圈同步）；模組自己判斷是否啟用 */
  Background?: ComponentType;
  /** App 進入可用畫面（首頁畫好、互動結束）時通知；false＝沒有家庭（首次設定中），不要發網路請求 */
  onAppReady?: (ready: boolean) => void;
  /** 首頁最上方的警示（模組啟用且沒上鎖時顯示），例：強制險過期 */
  HomeAlert?: ComponentType;
  /** 動態的頁首分段（例：生活資訊依開啟的分類）；回傳 null 時用 AppModule.sections */
  useSections?: () => ReadonlyArray<ModuleSection> | null;
  /** 首頁「今天」的卡片（模組啟用時顯示） */
  HomeCard?: ComponentType<{ today: string }>;
  /** 通知設定頁的模組區塊 */
  NotificationSettings?: ComponentType;
  push?: ModulePush;
  /** 桌面小工具畫面（key 是小工具名稱，data 來自 AppModule.widgets） */
  widgetViews?: Readonly<Record<string, ComponentType<{ data: unknown; p: WidgetPalette }>>>;
}
