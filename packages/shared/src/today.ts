import { addDays } from './stock';
import type { ModuleKey } from './modules';

/**
 * 今天頁（#63，跨模組）：待處理清單的排序與合併、快速動作補位、模組摘要（家計簿）。
 * 純函式；資料由 App 端從各模組整理成 TodayPending 交給這裡。
 */

export type TodayPendingKind =
  | 'suspension' | 'stockIssue' | 'bill' | 'loan' | 'restock' | 'low' | 'expiring' | 'todo' | 'trip' | 'maintenance' | 'expiryMissing' | 'pendingAmount' | 'missingDoc';

export interface TodayPending {
  /** 畫面 key（唯一） */
  key: string;
  /**
   * 來源 id，與主動提醒（#109）的 Suggestion.source 同格式（item:<id>、batch:<id>、schedule:<id>、todo:<事件>:<日期>、bill:<id>:<期別>、loan:<id>、life:suspension:<雜湊>）；
   * 同一個來源只留最急的一筆，已顯示成建議卡的來源不再列出
   */
  source: string;
  kind: TodayPendingKind;
  /** 所屬模組（上鎖遮蔽用）；null＝全家共用 */
  module: ModuleKey | null;
  title: string;
  detail: string;
  /** 到期日（YYYY-MM-DD）；沒有到期日的依類別預設急迫度 */
  due: string | null;
  /** 右側動作按鈕文字（沒有＝點整列開詳情） */
  action?: string;
  /** 點整列要開的畫面 */
  href?: string;
  /** App 端執行動作用的參照（物品、批次、帳目…） */
  ref?: Record<string, string>;
  /** 合併成一筆時，原本的項目（效期待補「一次補」） */
  members?: TodayPending[];
}

/** 同一個急迫等級內的類別順序（停班停課永遠最前面） */
const KIND_RANK: Record<TodayPendingKind, number> = {
  suspension: 0, stockIssue: 1, bill: 2, loan: 3, restock: 4, low: 5, expiring: 6, todo: 7, trip: 8, maintenance: 9, expiryMissing: 10, pendingAmount: 11, missingDoc: 12,
};

/** 沒有到期日時的急迫等級：0 逾期、1 今天、2 明天、3 七天內、4 之後或不急 */
const DEFAULT_BUCKET: Record<TodayPendingKind, number> = {
  suspension: 0, stockIssue: 1, bill: 3, loan: 3, restock: 2, low: 2, expiring: 3, todo: 4, trip: 3, maintenance: 3, expiryMissing: 4, pendingAmount: 4, missingDoc: 4,
};

export const TODAY_PENDING_MAX = 5;

/** 急迫等級：0 逾期、1 今天、2 明天、3 七天內、4 之後（停班停課固定 -1，永遠最前面） */
export function pendingBucket(p: Pick<TodayPending, 'kind' | 'due'>, today: string): number {
  if (p.kind === 'suspension') return -1;
  if (!p.due) return DEFAULT_BUCKET[p.kind];
  if (p.due < today) return 0;
  if (p.due === today) return 1;
  if (p.due === addDays(today, 1)) return 2;
  if (p.due <= addDays(today, 7)) return 3;
  return 4;
}

const score = (p: TodayPending, today: string) => pendingBucket(p, today) * 100 + KIND_RANK[p.kind];

/** 依急迫排序：急迫等級 → 類別 → 到期日 → 標題 */
export function sortTodayPending(list: readonly TodayPending[], today: string): TodayPending[] {
  return [...list].sort((a, b) => score(a, today) - score(b, today) || (a.due ?? '9999').localeCompare(b.due ?? '9999') || a.title.localeCompare(b.title));
}

/** 效期待補 2 筆以上合併成一筆「N 件效期待補」，動作「一次補」；只有 1 筆時照舊「補效期」 */
export function mergeExpiryMissing(list: readonly TodayPending[]): TodayPending[] {
  const miss = list.filter((p) => p.kind === 'expiryMissing');
  if (miss.length < 2) return [...list];
  const names = [...new Set(miss.map((p) => p.title))];
  const merged: TodayPending = {
    key: 'expiryMissing:all', source: 'expiryMissing:all', kind: 'expiryMissing', module: 'inventory',
    title: `${miss.length} 件效期待補`, detail: names.length > 3 ? `${names.slice(0, 3).join('、')} 等` : names.join('、'),
    due: null, action: '一次補', members: miss,
  };
  const at = list.findIndex((p) => p.kind === 'expiryMissing');
  const rest = list.filter((p) => p.kind !== 'expiryMissing');
  rest.splice(Math.min(at, rest.length), 0, merged);
  return rest;
}

/**
 * 今天頁待處理：同來源只留最急一筆 → 去掉已顯示成建議卡的來源（不重複 #109）→ 效期待補合併 → 依急迫排序。
 */
export function buildTodayPending(list: readonly TodayPending[], opts: { today: string; suggested?: Iterable<string> }): TodayPending[] {
  const suggested = new Set(opts.suggested ?? []);
  const best = new Map<string, TodayPending>();
  for (const p of list) {
    if (suggested.has(p.source)) continue;
    const prev = best.get(p.source);
    if (!prev || score(p, opts.today) < score(prev, opts.today)) best.set(p.source, p);
  }
  return sortTodayPending(mergeExpiryMissing([...best.values()]), opts.today);
}

/** 上鎖且還沒解鎖的模組：不列內容，只算筆數（「家計簿有 2 筆待處理・已上鎖」） */
export function maskTodayPending(list: readonly TodayPending[], hidden: ReadonlySet<string>): { shown: TodayPending[]; locked: Array<{ module: ModuleKey; count: number }> } {
  const shown: TodayPending[] = [];
  const count = new Map<ModuleKey, number>();
  for (const p of list) {
    if (p.module && hidden.has(p.module)) count.set(p.module, (count.get(p.module) ?? 0) + (p.members?.length ?? 1));
    else shown.push(p);
  }
  return { shown, locked: [...count].map(([module, n]) => ({ module, count: n })) };
}

/** 最多 5 筆＋「全部」；展開後全部列出 */
export function pendingPage<T>(list: readonly T[], expanded: boolean, max = TODAY_PENDING_MAX): { shown: T[]; more: number } {
  if (expanded || list.length <= max) return { shown: [...list], more: 0 };
  return { shown: list.slice(0, max), more: list.length - max };
}

// ── 快速動作（4 格，模組未開啟或上鎖時由下一個補位） ─────────────────
export type QuickActionKey = 'use' | 'entry' | 'shopping' | 'scan' | 'stockIn' | 'todo' | 'logService';
export const QUICK_ACTION_ORDER: ReadonlyArray<{ key: QuickActionKey; module: ModuleKey }> = [
  { key: 'use', module: 'inventory' },
  { key: 'entry', module: 'ledger' },
  { key: 'shopping', module: 'inventory' },
  { key: 'scan', module: 'inventory' },
  { key: 'stockIn', module: 'inventory' },
  { key: 'todo', module: 'plans' },
  { key: 'logService', module: 'vehicle' },
];

/** 例：沒開家計簿 → 用掉、加採購、掃描、入庫 */
export function quickActions(usable: (m: ModuleKey) => boolean, n = 4): QuickActionKey[] {
  return QUICK_ACTION_ORDER.filter((a) => usable(a.module)).slice(0, n).map((a) => a.key);
}

// ── 家計簿摘要卡 ─────────────────────────────────────
export interface LedgerCardEntry { type: string; amount: number | null; date: string; category: string; ownerUserId: string | null }
export interface LedgerCard { expense: number; budget: number | null; remaining: number | null; remainingPct: number | null }

/**
 * 本月支出＝家庭共用＋自己的個人帳（別人的個人帳一律不算，即使傳進來也排除）；
 * 預算剩餘只算共用帳（預算是全家的，個人帳不影響）。
 */
export function ledgerCard(entries: readonly LedgerCardEntry[], meId: string | null, month: string, budgets: Readonly<Record<string, number>>): LedgerCard {
  const mine = entries.filter((e) => e.type === 'Expense' && e.amount != null && e.date.startsWith(month) && (!e.ownerUserId || e.ownerUserId === meId));
  const expense = mine.reduce((n, e) => n + (e.amount ?? 0), 0);
  const cats = Object.keys(budgets).filter((k) => budgets[k] > 0);
  if (!cats.length) return { expense, budget: null, remaining: null, remainingPct: null };
  const budget = cats.reduce((n, k) => n + budgets[k], 0);
  const used = mine.filter((e) => !e.ownerUserId && cats.includes(e.category)).reduce((n, e) => n + (e.amount ?? 0), 0);
  const remaining = budget - used;
  return { expense, budget, remaining, remainingPct: Math.round((remaining / budget) * 100) };
}

// ── 底部分頁（#63：全 App 統一 4 格＋正中間「來人」） ─────────────────
export type BottomTabKey = 'home' | 'items' | 'shopping' | 'ledger' | 'plans' | 'vehicle' | 'life';
const TAB_ORDER: ReadonlyArray<{ key: BottomTabKey; module: ModuleKey | null }> = [
  { key: 'home', module: null },
  { key: 'items', module: 'inventory' },
  { key: 'shopping', module: 'inventory' },
  { key: 'ledger', module: 'ledger' },
  { key: 'plans', module: 'plans' },
  { key: 'vehicle', module: 'vehicle' },
  { key: 'life', module: 'life' },
];

/**
 * 固定「今天／物品／採購／家計簿」＋正中間「來人」（助手）；未開啟的模組由下一個常用模組補位
 * （家庭計劃 → 車輛 → 生活資訊）。例：沒開家計簿 → 今天／物品／採購／家庭計劃。
 */
export function bottomTabs(enabled: readonly string[], n = 4): BottomTabKey[] {
  return TAB_ORDER.filter((x) => !x.module || enabled.includes(x.module)).slice(0, n).map((x) => x.key);
}
