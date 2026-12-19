/**
 * 登錄發票的配對狀態（issue #35）：建議、整批快捷、摘要。純函式；寫入在 mutations.saveInvoice。
 * 建議不會自動寫入：使用者套用（或按整批快捷）後按「確認」才寫。
 */
import { guessNewItem, SUGGEST_THRESHOLD, suggestMatch, type MatchableItem, type MatchSuggestion, type NewItemGuess } from '@home/shared';
import type { ItemRow, LocationRow } from './data';
import type { PurchaseLineRow, PurchaseRow } from '../ledger/data';
import { findAlias, type AliasRow } from './scan';
import { liveRows, type SyncState } from '../../data/sync';

export interface InvoiceLineDraft {
  name: string; quantity: number; unitPrice: number;
  /** 已配對的家裡物品（null＝只記帳或新增物品） */
  itemId: string | null;
  /** 確認時一併新增的物品 */
  newItem: NewItemGuess | null;
  unit: string; perUnit: number;
  remember: boolean;
  /** 依記住的對應自動配對 */
  auto: boolean;
  suggestion: MatchSuggestion | null;
  /** 使用者已決定只記帳（不再列為新品項） */
  ledgerOnly: boolean;
}

export type LineStatus = 'matched' | 'suggested' | 'new' | 'ledger';

/** 可配對的家裡物品（耗材），別名＝各賣方記住的發票品名 */
export function matchableItems(s: SyncState): MatchableItem[] {
  const aliases = new Map<string, string[]>();
  for (const a of liveRows<AliasRow>(s, 'productAlias')) aliases.set(a.itemId, [...(aliases.get(a.itemId) ?? []), a.name]);
  return liveRows<ItemRow>(s, 'item')
    .filter((i) => i.trackingType === 'Consumable')
    .map((i) => ({ id: i.id, name: i.name, baseUnit: i.baseUnit, conversions: i.conversions, templateKey: i.templateKey ?? null, aliases: aliases.get(i.id) ?? [] }));
}

/** 掃到發票時每行的初始狀態：記住的對應直接配對；其他只給建議（不套用） */
export function draftLine(s: SyncState, sellerId: string, l: { name: string; quantity: number; unitPrice: number }, items: MatchableItem[]): InvoiceLineDraft {
  const a = findAlias(s, sellerId, l.name);
  const remembered = a && items.some((i) => i.id === a.itemId) ? { itemId: a.itemId, unit: a.unit, perUnit: a.perUnit } : null;
  const suggestion = suggestMatch(l.name, items, undefined, remembered);
  if (suggestion?.source === 'alias') return { ...l, itemId: suggestion.itemId, newItem: null, unit: suggestion.unit, perUnit: suggestion.perUnit, remember: false, auto: true, suggestion, ledgerOnly: false };
  return { ...l, itemId: null, newItem: null, unit: '件', perUnit: 1, remember: true, auto: false, suggestion, ledgerOnly: false };
}

export function lineStatus(l: InvoiceLineDraft): LineStatus {
  if (l.itemId || l.newItem) return 'matched';
  if (l.ledgerOnly) return 'ledger';
  if (l.suggestion?.itemId && l.suggestion.score >= SUGGEST_THRESHOLD) return 'suggested';
  return 'new';
}

export function matchSummary(lines: InvoiceLineDraft[]): Record<LineStatus, number> {
  const out: Record<LineStatus, number> = { matched: 0, suggested: 0, new: 0, ledger: 0 };
  for (const l of lines) out[lineStatus(l)]++;
  return out;
}

/** 套用某一行的建議（家裡已有的物品） */
export function applySuggestion(l: InvoiceLineDraft): InvoiceLineDraft {
  const s = l.suggestion;
  if (!s?.itemId) return l;
  return { ...l, itemId: s.itemId, newItem: null, unit: s.unit, perUnit: s.perUnit, remember: true, auto: false, ledgerOnly: false };
}

/** 新增成物品（依範本推測單位、空間、效期；name 可改） */
export function asNewItem(l: InvoiceLineDraft, name?: string): InvoiceLineDraft {
  const g = guessNewItem(l.name, undefined, name);
  return { ...l, itemId: null, newItem: g, unit: g.baseUnit, perUnit: g.perUnit, remember: true, auto: false, ledgerOnly: false };
}

/** 只記帳（不入庫） */
export function asLedgerOnly(l: InvoiceLineDraft): InvoiceLineDraft {
  return { ...l, itemId: null, newItem: null, unit: '件', perUnit: 1, auto: false, ledgerOnly: true };
}

/** 整批：全部套用建議 */
export const applyAllSuggestions = (lines: InvoiceLineDraft[]) => lines.map((l) => (lineStatus(l) === 'suggested' ? applySuggestion(l) : l));
/** 整批：新品項都新增成物品 */
export const addAllNew = (lines: InvoiceLineDraft[]) => lines.map((l) => (lineStatus(l) === 'new' ? asNewItem(l) : l));
/** 整批：其餘只記帳 */
export const restLedgerOnly = (lines: InvoiceLineDraft[]) => lines.map((l) => (lineStatus(l) === 'suggested' || lineStatus(l) === 'new' ? asLedgerOnly(l) : l));

/** 配對面板「最近買過」：依最近購買日排序的物品 id */
export function recentItemIds(s: SyncState, limit = 8): string[] {
  const dates = new Map(liveRows<PurchaseRow>(s, 'purchase').map((p) => [p.id, p.date]));
  const last = new Map<string, string>();
  for (const l of liveRows<PurchaseLineRow>(s, 'purchaseLine')) {
    if (!l.itemId) continue;
    const d = dates.get(l.purchaseId) ?? '';
    if (d > (last.get(l.itemId) ?? '')) last.set(l.itemId, d);
  }
  return [...last.entries()].sort((a, b) => b[1].localeCompare(a[1])).slice(0, limit).map(([id]) => id);
}

/** 範本預設空間 → 同名的第一層位置 */
export function spaceLocationId(s: SyncState, space: string | null): string | null {
  if (!space) return null;
  return liveRows<LocationRow>(s, 'location').find((l) => !l.parentId && l.name === space)?.id ?? null;
}
