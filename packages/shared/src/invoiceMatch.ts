/**
 * 發票品名配對（issue #35）：從電子發票品名猜出是家裡哪個物品、每件多少基本單位。
 * 順序：記住的對應（賣方＋品名）→ 家裡物品名稱／別名 → 72 項範本關鍵字。
 * 只產生建議，寫入一律由使用者確認（app 端 mutations.saveInvoice）。
 */
import { foldText, ITEM_TEMPLATES, type ItemTemplate } from './templates';

// ── 包裝數量 ─────────────────────────────────────────

export interface PackInfo {
  /** 數量（例：12） */
  quantity: number;
  /** 單位（例：包、入、kg） */
  unit: string;
  /** count：可數的包裝；measure：重量或容量（kg、g、ml、L） */
  kind: 'count' | 'measure';
}

/** 視為「個數」的泛用單位：數量直接當基本單位 */
const GENERIC_UNITS = new Set(['入', '個', '件', '顆', '粒', '只', 'pcs', 'pc', '片入']);
const COUNT_UNITS = '包|入|瓶|罐|捲|卷|盒|條|支|顆|片|個|件|袋|串|組|排|抽|杯|粒|只|箱|張|雙|台|pcs|pc';
// 數字前不能是數字或小數點（不從數字中間開始比對），空白限制在 3 個以內，避免回溯（CodeQL js/polynomial-redos）
const MEASURE_RE = /(?<![\d.])(\d+(?:\.\d+)?)\s{0,3}(kg|公斤|g|公克|克|ml|毫升|cc|l|公升)(?![a-z])/i;
const MEASURE_UNIT: Record<string, string> = { 公斤: 'kg', 公克: 'g', 克: 'g', 毫升: 'ml', cc: 'ml', 公升: 'L', l: 'L' };

function toHalf(s: string): string {
  return s.replace(/[！-～]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0)).replace(/　/g, ' ');
}

/**
 * 從品名抓包裝數量：「x12包」「*5包」「10入」「24瓶/箱」「12捲裝」優先；沒有時抓「1.5kg」「936ml」等重量容量。
 * 「100抽x12包」取 12 包（乘號後的才是件數）。
 */
export function parsePack(invoiceName: string): PackInfo | null {
  const s = toHalf(invoiceName);
  // 「24瓶/箱」「12包/串」：斜線前是每件的數量
  const per = s.match(new RegExp(`(\\d+)\\s*(${COUNT_UNITS})\\s*[/／]\\s*(箱|串|組|盒|袋|打|件)`, 'i'));
  if (per) return { quantity: Number(per[1]), unit: per[2], kind: 'count' };
  // 乘號後的件數：x12包、*5包、×6入
  const mult = [...s.matchAll(new RegExp(`[x×*X]\\s*(\\d+)\\s*(${COUNT_UNITS})`, 'gi'))].pop();
  if (mult) return { quantity: Number(mult[1]), unit: mult[2].toLowerCase(), kind: 'count' };
  // 一般「10入」「12捲裝」「6入組」：排除「100抽」這種每包張數（後面還有其他數量時）
  const counts = [...s.matchAll(new RegExp(`(\\d+)\\s*(${COUNT_UNITS})(?:裝|組)?`, 'gi'))].filter((m) => m[2] !== '抽' || !/\d/.test(s.slice((m.index ?? 0) + m[0].length)));
  const c = counts.pop();
  if (c && Number(c[1]) > 0) return { quantity: Number(c[1]), unit: c[2].toLowerCase(), kind: 'count' };
  const m = s.match(MEASURE_RE);
  if (m) {
    const raw = m[2];
    const unit = MEASURE_UNIT[raw.toLowerCase()] ?? MEASURE_UNIT[raw] ?? raw.toLowerCase();
    return { quantity: Number(m[1]), unit: unit === 'l' ? 'L' : unit, kind: 'measure' };
  }
  return null;
}

/** 品名去掉包裝與數量後的核心名稱（例：「義美蛋10入」→「義美蛋」） */
export function coreName(invoiceName: string): string {
  return toHalf(invoiceName)
    .replace(/[x×*X]\s*\d+\s*[^\d\s]{0,2}/g, '')
    .replace(/\d+(?:\.\d+)?\s*[a-zA-Z一-鿿]{0,2}([/／][一-鿿])?/g, '')
    .replace(/[()（）[\]【】]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface MatchableItem {
  id: string;
  name: string;
  baseUnit: string;
  conversions?: Array<{ unitName: string; factorToBase: number }>;
  templateKey?: string | null;
  /** 別名：其他賣方記住的發票品名等 */
  aliases?: string[];
}

/** 依包裝推算每件多少基本單位；推不出來時 1 */
export function perUnitFor(pack: PackInfo | null, item: Pick<MatchableItem, 'baseUnit' | 'conversions'>): number {
  if (!pack || pack.kind === 'measure') {
    if (pack && pack.unit.toLowerCase() === item.baseUnit.toLowerCase()) return pack.quantity;
    return 1;
  }
  if (pack.unit === item.baseUnit || GENERIC_UNITS.has(pack.unit)) return pack.quantity;
  const conv = item.conversions?.find((c) => c.unitName === pack.unit);
  if (conv) return pack.quantity * conv.factorToBase;
  return 1;
}

// ── 建議 ───────────────────────────────────────────

export interface RememberedAlias { itemId: string; unit: string; perUnit: number }

export interface MatchSuggestion {
  /** alias：記住的對應；item：家裡物品名稱或別名；template：範本關鍵字 */
  source: 'alias' | 'item' | 'template';
  /** 家裡的物品；null＝家裡還沒有，可依範本新增 */
  itemId: string | null;
  templateKey: string | null;
  /** 顯示名稱（物品名或範本名） */
  name: string;
  /** 信心分數 0–1 */
  score: number;
  /** 每件的單位與數量（以物品或範本的基本單位計） */
  unit: string;
  perUnit: number;
  /** 比中的字（配對面板搜尋框預填用） */
  keyword: string;
}

/** 分數達到這個才算「有建議」 */
export const SUGGEST_THRESHOLD = 0.5;

/** 關鍵字是否出現在品名：2 字以上直接包含；1 字只在核心名稱結尾（「義美蛋」配「蛋」，「米果」不配「米」） */
function hit(folded: string, foldedCore: string, keyword: string): boolean {
  const k = foldText(keyword);
  if (!k) return false;
  if (k.length >= 2) return folded.includes(k);
  return foldedCore.endsWith(k);
}

function bigrams(s: string): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i < s.length - 1; i++) out.add(s.slice(i, i + 2));
  return out;
}
/** 名稱相似度（Dice 係數，以兩字一組比對） */
export function nameSimilarity(a: string, b: string): number {
  const x = bigrams(foldText(a));
  const y = bigrams(foldText(b));
  if (!x.size || !y.size) return 0;
  let n = 0;
  for (const g of x) if (y.has(g)) n++;
  return (2 * n) / (x.size + y.size);
}

/** 家裡物品依和品名的相關程度排序（配對面板「建議」用）；只回傳有關的 */
export function rankItems(invoiceName: string, items: readonly MatchableItem[], templates: readonly ItemTemplate[] = ITEM_TEMPLATES): Array<{ item: MatchableItem; score: number; keyword: string }> {
  const folded = foldText(invoiceName);
  const core = foldText(coreName(invoiceName));
  const byKey = new Map(templates.map((t) => [t.key, t]));
  const out: Array<{ item: MatchableItem; score: number; keyword: string }> = [];
  for (const item of items) {
    let best = 0;
    let keyword = '';
    const consider = (score: number, kw: string) => { if (score > best) { best = score; keyword = kw; } };
    // 物品名稱（越長越可信）
    if (hit(folded, core, item.name)) consider(0.8 + Math.min(0.15, foldText(item.name).length * 0.03), item.name);
    // 別名：完全相同最可信，包含次之
    for (const a of item.aliases ?? []) {
      const fa = foldText(a);
      if (fa && fa === folded) consider(0.95, coreName(a) || a);
      else if (fa.length >= 2 && (folded.includes(fa) || fa.includes(core) && core.length >= 2)) consider(0.75, coreName(a) || a);
    }
    // 物品來自範本，或與範本同名：用範本關鍵字
    const tpl = (item.templateKey && byKey.get(item.templateKey)) || templates.find((t) => t.name === item.name);
    if (tpl) {
      for (const k of tpl.keywords) if (hit(folded, core, k)) consider(0.7 + Math.min(0.1, foldText(k).length * 0.02), k);
    }
    // 名稱相近
    const sim = nameSimilarity(core || invoiceName, item.name);
    if (sim >= 0.34) consider(0.3 + sim * 0.3, item.name);
    if (best > 0) out.push({ item, score: Math.round(best * 100) / 100, keyword });
  }
  return out.sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name));
}

/** 範本依關鍵字比對：回傳最長關鍵字命中的範本 */
export function matchTemplate(invoiceName: string, templates: readonly ItemTemplate[] = ITEM_TEMPLATES): { template: ItemTemplate; keyword: string } | null {
  const folded = foldText(invoiceName);
  const core = foldText(coreName(invoiceName));
  let best: { template: ItemTemplate; keyword: string; len: number } | null = null;
  for (const t of templates) {
    for (const k of [t.name, ...t.keywords]) {
      const len = foldText(k).length;
      if (hit(folded, core, k) && (!best || len > best.len)) best = { template: t, keyword: k, len };
    }
  }
  return best ? { template: best.template, keyword: best.keyword } : null;
}

/**
 * 發票品名 → 建議配對。
 * 1. 記住的對應（賣方＋品名，app 端查好傳入）→ 分數 1
 * 2. 家裡物品名稱／別名／所屬範本關鍵字
 * 3. 範本關鍵字（家裡還沒有 → itemId null，可一鍵新增）
 * 都沒有回傳 null。
 */
export function suggestMatch(
  invoiceName: string,
  items: readonly MatchableItem[],
  templates: readonly ItemTemplate[] = ITEM_TEMPLATES,
  remembered?: RememberedAlias | null,
): MatchSuggestion | null {
  const pack = parsePack(invoiceName);
  if (remembered) {
    const item = items.find((i) => i.id === remembered.itemId);
    if (item) return { source: 'alias', itemId: item.id, templateKey: item.templateKey ?? null, name: item.name, score: 1, unit: remembered.unit, perUnit: remembered.perUnit, keyword: item.name };
  }
  const ranked = rankItems(invoiceName, items, templates);
  const top = ranked[0];
  if (top && top.score >= SUGGEST_THRESHOLD) {
    return { source: 'item', itemId: top.item.id, templateKey: top.item.templateKey ?? null, name: top.item.name, score: top.score, unit: top.item.baseUnit, perUnit: perUnitFor(pack, top.item), keyword: top.keyword };
  }
  const t = matchTemplate(invoiceName, templates);
  if (t) {
    return { source: 'template', itemId: null, templateKey: t.template.key, name: t.template.name, score: 0.6, unit: t.template.baseUnit, perUnit: perUnitFor(pack, t.template), keyword: t.keyword };
  }
  if (top) return { source: 'item', itemId: top.item.id, templateKey: top.item.templateKey ?? null, name: top.item.name, score: top.score, unit: top.item.baseUnit, perUnit: perUnitFor(pack, top.item), keyword: top.keyword };
  return null;
}

export interface NewItemGuess {
  name: string;
  baseUnit: string;
  conversions: Array<{ unitName: string; factorToBase: number }>;
  trackExpiry: boolean;
  /** 範本預設空間（app 端轉成同名第一層位置） */
  defaultSpace: string | null;
  tags: string[];
  templateKey: string | null;
  /** 每件多少基本單位 */
  perUnit: number;
}

/** 「＋ 新增物品」的預設值：比中範本就照範本；否則用核心名稱與包裝單位推測 */
export function guessNewItem(invoiceName: string, templates: readonly ItemTemplate[] = ITEM_TEMPLATES, nameOverride?: string): NewItemGuess {
  const pack = parsePack(invoiceName);
  const t = matchTemplate(nameOverride?.trim() || invoiceName, templates);
  if (t) {
    const tpl = t.template;
    return { name: nameOverride?.trim() || tpl.name, baseUnit: tpl.baseUnit, conversions: tpl.conversions ?? [], trackExpiry: tpl.trackExpiry, defaultSpace: tpl.defaultSpace, tags: [tpl.group], templateKey: tpl.key, perUnit: perUnitFor(pack, tpl) };
  }
  const unit = pack && pack.kind === 'count' && !GENERIC_UNITS.has(pack.unit) && pack.unit !== '抽' ? pack.unit : '個';
  const name = (nameOverride?.trim() || coreName(invoiceName) || invoiceName).slice(0, 30);
  return { name, baseUnit: unit, conversions: [], trackExpiry: false, defaultSpace: null, tags: [], templateKey: null, perUnit: pack && pack.kind === 'count' ? pack.quantity : 1 };
}
