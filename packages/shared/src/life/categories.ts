import type { LifeCardId } from './layout';

/**
 * 生活資訊分類（#64 §1）：頁首分類列＝今天＋使用者開啟的分類（有自己頁面的）＋設定。
 * - 關閉的分類不顯示、**不發任何請求**（refreshLife 依此略過）
 * - 需要金鑰的分類（車班）沒有金鑰或訂閱時鎖定為關閉，畫面提示到資料來源填金鑰
 * - 停班停課是安全資訊：關掉只是不出現在分類列，有公告時今天頁頂部照常顯示（照常查詢）
 * 設定存在這台裝置（LifeSettings.categories），不同步。
 */
export type LifeCategoryId = 'weather' | 'almanac' | 'air' | 'oil' | 'invoice' | 'suspension' | 'rail';

export interface LifeCategoryMeta {
  id: LifeCategoryId;
  label: string;
  desc: string;
  /** 預設開啟 */
  on: boolean;
  /** 自己的頁面（分類列可切換）；沒有的只出現在今天頁 */
  href: string | null;
  /** 今天頁屬於這個分類的卡片 */
  cards: LifeCardId[];
  /** 需要金鑰（或訂閱）才能開 */
  needs?: 'tdx';
  /** 安全資訊：關閉只影響分類列 */
  safety?: boolean;
}

export const LIFE_CATEGORIES: readonly LifeCategoryMeta[] = [
  { id: 'weather', label: '天氣', desc: '目前天氣、逐 3 小時、未來一週、紫外線與日出日落', on: true, href: null, cards: ['weather', 'hourly', 'week'] },
  { id: 'almanac', label: '節氣', desc: '農曆、節氣、節日倒數與宜忌（手機計算，不連網）', on: true, href: '/life/almanac', cards: ['almanac'] },
  { id: 'oil', label: '油價', desc: '本週／下週牌價與漲跌', on: true, href: '/life/oil', cards: ['oil'] },
  { id: 'invoice', label: '發票', desc: '開獎後自動對獎', on: true, href: '/life/invoice', cards: ['invoice'] },
  { id: 'suspension', label: '停班停課', desc: '有公告時今天頁頂部一律顯示（安全資訊）', on: true, href: '/life/suspension', cards: ['suspension'], safety: true },
  { id: 'air', label: '空氣品質', desc: '附在目前天氣裡（模型推估）', on: false, href: null, cards: ['air'] },
  { id: 'rail', label: '車班', desc: '台鐵／高鐵時刻與公車到站', on: false, href: '/life/transit', cards: ['rail'], needs: 'tdx' },
];
const META = new Map(LIFE_CATEGORIES.map((c) => [c.id, c]));
export const lifeCategoryMeta = (id: LifeCategoryId) => META.get(id)!;

export interface LifeCategoryPref { id: LifeCategoryId; on: boolean }
export interface LifeCategoryState extends LifeCategoryPref { locked: boolean }
export interface CategoryContext {
  /** 有 TDX 金鑰或訂閱 */
  tdxReady: boolean;
  /** 舊版已設定常用車班（沒存過分類設定時，車班預設跟著開） */
  hasRails?: boolean;
}

/** 依使用者順序整理（丟掉不認得的、補上新分類、鎖定需金鑰的） */
export function lifeCategories(prefs: readonly LifeCategoryPref[] | undefined | null, ctx: CategoryContext): LifeCategoryState[] {
  const seen = new Set<LifeCategoryId>();
  const out: LifeCategoryState[] = [];
  const lockedOf = (id: LifeCategoryId) => META.get(id)!.needs === 'tdx' && !ctx.tdxReady;
  for (const p of prefs ?? []) {
    if (!META.has(p.id) || seen.has(p.id)) continue;
    seen.add(p.id);
    const locked = lockedOf(p.id);
    out.push({ id: p.id, on: !!p.on && !locked, locked });
  }
  LIFE_CATEGORIES.forEach((c, i) => {
    if (seen.has(c.id)) return;
    seen.add(c.id);
    const locked = lockedOf(c.id);
    const on = !locked && (c.on || (!prefs && c.id === 'rail' && !!ctx.hasRails));
    const prev = LIFE_CATEGORIES.slice(0, i).reverse().find((x) => seen.has(x.id) && x.id !== c.id);
    const at = prev ? out.findIndex((x) => x.id === prev.id) + 1 : 0;
    out.splice(at, 0, { id: c.id, on, locked });
  });
  return out;
}

export const categoryOn = (cats: readonly LifeCategoryState[], id: LifeCategoryId) => !!cats.find((c) => c.id === id)?.on;

/** 開關（鎖定的不能開） */
export function toggleCategory(cats: readonly LifeCategoryState[], id: LifeCategoryId, on: boolean): LifeCategoryPref[] {
  return cats.map((c) => ({ id: c.id, on: c.id === id ? on && !c.locked : c.on }));
}
export function moveCategory(cats: readonly LifeCategoryState[], id: LifeCategoryId, dir: -1 | 1): LifeCategoryPref[] {
  const list = cats.map((c) => ({ id: c.id, on: c.on }));
  const i = list.findIndex((c) => c.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return list;
  [list[i], list[j]] = [list[j], list[i]];
  return list;
}

/** 今天頁的卡片屬於哪個分類（沒有的＝不受分類影響，例如「和你家有關」） */
export function cardCategory(card: LifeCardId): LifeCategoryId | null {
  return LIFE_CATEGORIES.find((c) => c.cards.includes(card))?.id ?? null;
}
/** 卡片在分類設定下能不能出現（停班停課是安全資訊，一律可以） */
export function cardAllowed(cats: readonly LifeCategoryState[], card: LifeCardId): boolean {
  const c = cardCategory(card);
  if (!c || META.get(c)!.safety) return true;
  return categoryOn(cats, c);
}

/** 分類列：今天＋開啟且有頁面的分類＋設定 */
export function lifeSections(cats: readonly LifeCategoryState[]): Array<{ key: string; label: string; href: string }> {
  return [
    { key: 'index', label: '今天', href: '/life' },
    ...cats.filter((c) => c.on && META.get(c.id)!.href).map((c) => ({ key: c.id, label: META.get(c.id)!.label, href: META.get(c.id)!.href! })),
    { key: 'settings', label: '設定', href: '/life/settings' },
  ];
}
