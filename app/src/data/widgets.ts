import { isValidCarrier } from '@home/shared';
import { appModules } from '../modules/registry';
import { dueViews } from './history';
import { homeSummary } from '../modules/inventory/data';
import { shoppingViews } from '../modules/ledger/data';
import { mutations, type Mutation } from './mutations';
import { getRow, liveRows, type SyncState } from './sync';
import { restockViews } from '../modules/inventory/usage';
import { activeVehicles } from '../modules/vehicle/data';
import { isModuleOn } from './modules';

/**
 * Android 桌面小工具的資料組裝（純函式，可在 App 內或背景工作中由本機快照計算）。
 * 桌面不顯示金額與個人帳：這裡只輸出數量、名稱與載具。
 */

export const WIDGET_NAMES = ['TodaySummary', 'ShoppingList', 'MarketMode', 'CarrierBarcode', 'ScanShortcut', 'PetStatus'] as const;
export type WidgetName = (typeof WIDGET_NAMES)[number];

export interface WidgetSummary {
  /** 快到期：30 天內的效期批次（同到期總覽「效期」） */
  expiring: number;
  /** 該補貨：庫存不足＋推估快用完／已用完（同首頁） */
  restock: number;
  /** 待買（同採購清單） */
  toBuy: number;
  /** 該保養：30 天內的保養排程（同到期總覽「保養」） */
  maintenance: number;
}

export interface WidgetShoppingRow {
  id: string;
  name: string;
  /** 例：2 包 */
  quantityText: string;
  /** 庫存不足或推估快用完 */
  runningOut: boolean;
  checked: boolean;
}

export interface WidgetCarrier {
  memberId: string;
  name: string;
  code: string;
}

export interface WidgetData {
  /** 有家庭且這台裝置的成員還在家裡 */
  ready: boolean;
  summary: WidgetSummary;
  shopping: WidgetShoppingRow[];
  checkedCount: number;
  /** 自己排第一，其次是同意出示的家人 */
  carriers: WidgetCarrier[];
  /** 車輛模組啟用且有車：今日摘要的快速動作換上「記里程」 */
  hasVehicle?: boolean;
  /** #94：倉管模組上鎖（今日摘要、採購清單、賣場模式顯示「已上鎖・點開解鎖」，不帶任何數字或名稱） */
  locked?: boolean;
  /** 模組提供的小工具資料（key 是小工具名稱；例：issue 210 寵物狀態，寵物模組上鎖時只顯示通用文字） */
  modules?: Record<string, unknown>;
}

/** 模組提供的小工具資料（issue 248；key 是小工具名稱，例 PetStatus） */
export function moduleWidgetData(s: SyncState, meId: string | null, nowIso: string, lockedModules: readonly string[] = []): Record<string, unknown> {
  return Object.fromEntries(appModules().flatMap((m) => (m.widgets ?? []).map((w) => [w.name, w.data(s, { meId, nowIso, lockedModules })])));
}

export const EMPTY_WIDGET_DATA: WidgetData = { ready: false, summary: { expiring: 0, restock: 0, toBuy: 0, maintenance: 0 }, shopping: [], checkedCount: 0, carriers: [] };

export function widgetSummary(s: SyncState, today: string): WidgetSummary {
  const due = dueViews(s, today);
  const low = homeSummary(s, today).low;
  const restock = restockViews(s, today, new Set(low.map((i) => i.id)));
  return {
    expiring: due.filter((d) => d.kind === 'expiry').length,
    restock: low.length + restock.length,
    toBuy: shoppingViews(s, () => '').length,
    maintenance: due.filter((d) => d.kind === 'maintenance').length,
  };
}

export function widgetShopping(s: SyncState, today: string): WidgetShoppingRow[] {
  const low = homeSummary(s, today).low;
  const short = new Set([...low.map((i) => i.id), ...restockViews(s, today, new Set()).map((r) => r.item.id)]);
  return shoppingViews(s, () => '').map((r) => ({
    id: r.id,
    name: r.name,
    quantityText: `${r.quantity} ${r.unit}`,
    runningOut: !!r.itemId && short.has(r.itemId),
    checked: !!r.checked,
  }));
}

interface MemberRow { id: string; displayName: string; eInvoiceCarrier?: string | null; shareCarrier?: boolean }

export function widgetCarriers(s: SyncState, meId: string | null): WidgetCarrier[] {
  const rows = liveRows<MemberRow>(s, 'member').filter((m) => m.eInvoiceCarrier && isValidCarrier(m.eInvoiceCarrier));
  const mine = rows.filter((m) => m.id === meId);
  const others = rows.filter((m) => m.id !== meId && m.shareCarrier === true).sort((a, b) => a.displayName.localeCompare(b.displayName, 'zh-Hant'));
  return [...mine, ...others].map((m) => ({ memberId: m.id, name: m.displayName, code: m.eInvoiceCarrier! }));
}

export const LOCKED_WIDGET_TEXT = '已上鎖・點開解鎖';

/** 小工具顯示的是倉管資料：倉管上鎖就整個遮蔽（與解鎖與否無關，桌面不是 App 內） */
export const WIDGET_MODULE = 'inventory';

export function widgetData(s: SyncState, opts: { meId: string | null; today: string; lockedModules?: readonly string[]; nowIso?: string }): WidgetData {
  const hasHousehold = liveRows(s, 'household').length > 0;
  const me = getRow(s, 'member', opts.meId);
  if (!hasHousehold || !me) return EMPTY_WIDGET_DATA;
  const modules = moduleWidgetData(s, opts.meId, opts.nowIso ?? new Date().toISOString(), opts.lockedModules);
  if (opts.lockedModules?.includes(WIDGET_MODULE)) return { ...EMPTY_WIDGET_DATA, ready: true, locked: true, carriers: widgetCarriers(s, opts.meId), modules };
  const shopping = widgetShopping(s, opts.today);
  return {
    ready: true,
    summary: widgetSummary(s, opts.today),
    shopping,
    checkedCount: shopping.filter((r) => r.checked).length,
    carriers: widgetCarriers(s, opts.meId),
    // issue 165-B：只有已出售、不再使用的車時不顯示「記里程」
    hasVehicle: isModuleOn(s, 'vehicle') && activeVehicles(s).length > 0,
    modules,
  };
}

/** 小工具上勾選採購項目：透過 mutations 產生變更紀錄 */
export function widgetToggle(s: SyncState, shoppingId: string): Mutation | string {
  return mutations.toggleShopping(s, shoppingId);
}

/** 切換到下一位成員的載具（小工具與條碼頁共用） */
export function nextCarrier(carriers: WidgetCarrier[], current: string | null): WidgetCarrier | null {
  if (!carriers.length) return null;
  const i = carriers.findIndex((c) => c.memberId === current);
  return carriers[(i + 1) % carriers.length];
}

export function pickCarrier(carriers: WidgetCarrier[], memberId: string | null | undefined): WidgetCarrier | null {
  return carriers.find((c) => c.memberId === memberId) ?? carriers[0] ?? null;
}

// ── 開啟 App 的連結（lairen://） ──
export const APP_SCHEME = 'lairen';

export const WIDGET_LINKS = {
  due: '/due?filter=expiry',
  restock: '/home',
  unlock: '/home',
  shopping: '/shopping',
  maintenance: '/due?filter=maintenance',
  scan: '/scan',
  pet: '/pet',
  askPhoto: '/ask?action=photo',
  usedUp: '/used-up',
  record: '/ask?action=type',
  addShopping: '/shopping?action=add',
  checkout: '/shopping?action=checkout',
  carrierSetup: '/shopping?action=carrier',
  onboarding: '/onboarding',
  odometer: '/vehicle?action=odometer',
} as const;

/** 條碼頁只帶成員 id，不把載具號碼放進連結 */
export const carrierLink = (memberId?: string | null) => (memberId ? `/carrier?member=${encodeURIComponent(memberId)}` : '/carrier');

export const deepLink = (path: string) => `${APP_SCHEME}://${path.replace(/^\//, '')}`;
