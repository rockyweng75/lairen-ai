/**
 * 晚餐轉盤、家常菜庫、剩食料理（#65 §1～§3）：全部在手機上以規則計算，不連網。
 * 內建家常菜庫在 `data/dishes.json`（只有菜名與材料，不收錄作法文字）；「我的菜色」是家庭共用資料（`dish`，走 mutations）。
 */
import { z } from 'zod';
import raw from './data/dishes.json';
import { toBase, type UnitConversionLike } from './stock';

export type DishCat = 'main' | 'veg' | 'soup' | 'rice';
export const DISH_CATS: readonly DishCat[] = ['main', 'veg', 'soup', 'rice'];
export const DISH_CAT_LABEL: Record<DishCat, string> = { main: '主菜', veg: '青菜', soup: '湯', rice: '飯麵' };
export const DISH_TAGS = ['素', '辣', '快速'] as const;

export interface Ingredient {
  name: string;
  qty: number;
  unit: string;
  /** 調味料：預設視為家裡有、不加採購、不扣庫存（null＝依預設清單判斷） */
  seasoning?: boolean | null;
}
export interface Dish {
  /** 內建：`builtin:<菜名>`；我的菜色：uuid */
  id: string;
  name: string;
  cat: DishCat;
  serves: number;
  tags: string[];
  ingredients: Ingredient[];
  /** 從哪道內建菜複製（我的菜色） */
  from?: string | null;
  /** AI 產生的材料（確認後才存） */
  ai?: boolean;
}

const IngTuple = z.tuple([z.string().min(1).max(20), z.number().positive().max(10000), z.string().min(1).max(6)]);
export const DishJson = z.object({
  name: z.string().min(1).max(20),
  cat: z.enum(['main', 'veg', 'soup', 'rice']),
  serves: z.number().int().min(1).max(12),
  tags: z.array(z.enum(DISH_TAGS)),
  ing: z.array(IngTuple).min(1).max(15),
});
export const DishesFile = z.object({ version: z.number(), note: z.string(), dishes: z.array(DishJson).min(1) });

/** 內建家常菜庫 */
export const BUILTIN_DISHES: readonly Dish[] = DishesFile.parse(raw).dishes.map((d) => ({
  id: `builtin:${d.name}`, name: d.name, cat: d.cat, serves: d.serves, tags: [...d.tags],
  ingredients: d.ing.map(([name, qty, unit]) => ({ name, qty, unit })),
}));

/** 預設視為家裡有的調味料（可在我的菜色逐項改） */
export const SEASONINGS = new Set([
  '鹽', '糖', '冰糖', '醬油', '醬油膏', '米酒', '醋', '麻油', '香油', '油', '胡椒', '白胡椒', '黑胡椒', '太白粉', '地瓜粉', '味醂', '番茄醬',
  '沙茶醬', '辣豆瓣醬', '甜麵醬', '蠔油', '芝麻醬', '美乃滋', '味噌',
]);
export const isSeasoning = (ing: Ingredient) => ing.seasoning ?? SEASONINGS.has(ing.name.trim());

// ── 品名比對 ─────────────────────────────────────
/** 常見同義：比對材料與物品名稱 */
const ALIASES: string[][] = [
  ['雞蛋', '蛋', '土雞蛋', '洗選蛋'], ['蔥', '青蔥'], ['蒜', '大蒜', '蒜頭'], ['薑', '老薑', '嫩薑'], ['豆腐', '板豆腐', '嫩豆腐', '雞蛋豆腐'],
  ['白飯', '米', '白米'], ['香菇', '乾香菇', '鮮香菇'], ['番茄', '牛番茄', '小番茄'], ['紅蘿蔔', '胡蘿蔔'], ['高麗菜', '甘藍'],
  ['豬絞肉', '絞肉'], ['豬肉絲', '肉絲'], ['豬肉片', '肉片'], ['麵條', '麵', '拉麵', '陽春麵'], ['牛奶', '鮮奶'],
];
export const normName = (s: string) => s.trim().replace(/\s+/g, '').toLowerCase();
const aliasGroup = (n: string) => ALIASES.find((g) => g.includes(n));

/** 材料名稱與物品名稱是否相符：完全相同或同義優先（2），其次互相包含（1，至少 2 字） */
export function nameScore(ingredient: string, item: string): number {
  const a = normName(ingredient), b = normName(item);
  if (!a || !b) return 0;
  if (a === b) return 2;
  const g = aliasGroup(a);
  if (g && (g.includes(b) || g.some((x) => b.includes(x) && x.length >= 2))) return 2;
  if ((a.length >= 2 && b.includes(a)) || (b.length >= 2 && a.includes(b))) return 1;
  return 0;
}

export interface StockItem {
  id: string;
  name: string;
  baseUnit: string;
  conversions: UnitConversionLike[];
  /** 目前庫存（基本單位） */
  stock: number;
  /** 最近到期日（有庫存的批次） */
  nearestExpiry: string | null;
}

export function findItem<T extends Pick<StockItem, 'name' | 'stock'>>(name: string, items: readonly T[]): T | null {
  let best: T | null = null, score = 0;
  for (const it of items) {
    const s = nameScore(name, it.name);
    if (s > score || (s === score && s > 0 && best && it.stock > best.stock)) { best = it; score = s; }
  }
  return score > 0 ? best : null;
}

// ── 材料對照庫存 ─────────────────────────────────
export type IngStatus = 'have' | 'short' | 'none' | 'seasoning' | 'unknown';
export interface IngCheck {
  ingredient: Ingredient;
  /** 依人數換算後的需要量（材料單位） */
  need: number;
  status: IngStatus;
  item: StockItem | null;
  /** 需要量換成物品基本單位；單位對不上為 null */
  needBase: number | null;
  /** 缺多少（材料單位，short/none 才有） */
  missing: number;
}

const round = (n: number) => Math.round(n * 100) / 100;
/** 依人數換算份量（最少 1 人） */
export const scaleQty = (qty: number, serves: number, people: number) => round((qty * Math.max(1, people)) / Math.max(1, serves));

/**
 * 材料對照庫存：調味料預設視為有；單位能換算時比數量（有／不夠），換算不了但有庫存時標「unknown」（有，但數量無法比）。
 */
export function checkIngredients(dish: Pick<Dish, 'ingredients' | 'serves'>, items: readonly StockItem[], people: number = dish.serves): IngCheck[] {
  return dish.ingredients.map((ing) => {
    const need = scaleQty(ing.qty, dish.serves, people);
    const item = findItem(ing.name, items.filter((i) => i.stock > 0)) ?? findItem(ing.name, items);
    if (isSeasoning(ing)) return { ingredient: ing, need, status: 'seasoning', item, needBase: null, missing: 0 };
    if (!item || item.stock <= 0) return { ingredient: ing, need, status: 'none', item, needBase: item ? toBase(need, item.baseUnit, item.conversions, ing.unit) : null, missing: need };
    const needBase = toBase(need, item.baseUnit, item.conversions, ing.unit);
    if (needBase == null) return { ingredient: ing, need, status: 'unknown', item, needBase: null, missing: 0 };
    if (item.stock >= needBase) return { ingredient: ing, need, status: 'have', item, needBase, missing: 0 };
    return { ingredient: ing, need, status: 'short', item, needBase, missing: round(need * (1 - item.stock / needBase)) };
  });
}

// ── 轉盤權重 ─────────────────────────────────────
export interface WheelPrefs {
  /** 排除的標籤或材料關鍵字（例：牛、辣）；含「素」＝只抽素食 */
  exclude: string[];
  vegetarian: boolean;
  cats: DishCat[];
}
export const DEFAULT_WHEEL_PREFS: WheelPrefs = { exclude: [], vegetarian: false, cats: ['main', 'veg', 'soup', 'rice'] };

/** 排除：素食只留標「素」的；排除字出現在菜名、標籤或材料名稱就排除 */
export function dishAllowed(d: Pick<Dish, 'name' | 'tags' | 'ingredients' | 'cat'>, prefs: WheelPrefs): boolean {
  if (prefs.cats.length && !prefs.cats.includes(d.cat)) return false;
  if (prefs.vegetarian && !d.tags.includes('素')) return false;
  return !prefs.exclude.some((x) => {
    const k = x.trim();
    return k && (d.name.includes(k) || d.tags.includes(k) || d.ingredients.some((i) => i.name.includes(k)));
  });
}

/**
 * 權重：基本 1；每用到一樣 7 天內到期的食材 +2；最近 7 天抽過（或煮過）的 ×0.2。
 * expiring＝7 天內到期的物品名稱；recent＝最近 7 天抽過的菜名。
 */
export function dishWeight(d: Pick<Dish, 'name' | 'ingredients'>, expiring: readonly string[], recent: readonly string[]): number {
  const hits = d.ingredients.filter((i) => !isSeasoning(i) && expiring.some((e) => nameScore(i.name, e) > 0)).length;
  const w = 1 + hits * 2;
  return recent.includes(d.name) ? Math.round(w * 0.2 * 100) / 100 : w;
}

/** 依權重抽一個（rnd ∈ [0,1)）；全部權重為 0 或清單空回傳 -1 */
export function pickWeighted(weights: readonly number[], rnd: number): number {
  const total = weights.reduce((n, w) => n + Math.max(0, w), 0);
  if (total <= 0) return -1;
  let x = Math.min(0.999999, Math.max(0, rnd)) * total;
  for (let i = 0; i < weights.length; i++) {
    x -= Math.max(0, weights[i]);
    if (x < 0) return i;
  }
  return weights.length - 1;
}

// ── 剩食料理 ─────────────────────────────────────
/** 用到最多快到期食材的菜（至少用到 1 樣），用到的多、缺的少排前面 */
export function leftoverDishes<T extends Pick<Dish, 'name' | 'ingredients'>>(dishes: readonly T[], expiring: readonly string[], items: readonly Pick<StockItem, 'name' | 'stock'>[] = [], limit = 10): Array<{ dish: T; uses: string[]; missing: string[] }> {
  return dishes.map((dish) => {
    const real = dish.ingredients.filter((i) => !isSeasoning(i));
    const uses = expiring.filter((e) => real.some((i) => nameScore(i.name, e) > 0));
    const missing = real.filter((i) => !expiring.some((e) => nameScore(i.name, e) > 0) && !findItem(i.name, items.filter((x) => x.stock > 0))).map((i) => i.name);
    return { dish, uses, missing };
  }).filter((r) => r.uses.length > 0).sort((a, b) => b.uses.length - a.uses.length || a.missing.length - b.missing.length || a.dish.name.localeCompare(b.dish.name)).slice(0, limit);
}

// ── 外食常去 ─────────────────────────────────────
/** 家計簿餐飲類近 90 天的備註（商家）次數，2 次以上、次數多的在前 */
export function frequentEateries(entries: readonly { date: string; category: string; note: string; type?: string }[], today: string, limit = 12): Array<{ name: string; count: number }> {
  const from = new Date(Date.parse(`${today}T00:00:00Z`) - 90 * 86400000).toISOString().slice(0, 10);
  const m = new Map<string, number>();
  for (const e of entries) {
    if (e.type && e.type !== 'Expense') continue;
    if (e.category !== '餐飲' || e.date < from || e.date > today) continue;
    const n = e.note.trim().split(/[\s・,，]/)[0];
    if (!n || n.length > 20) continue;
    m.set(n, (m.get(n) ?? 0) + 1);
  }
  return [...m].filter(([, c]) => c >= 2).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, limit);
}

// ── 我的菜色驗證 ─────────────────────────────────
export function validateDish(d: Pick<Dish, 'name' | 'cat' | 'serves' | 'ingredients' | 'tags'>): string | null {
  if (!d.name.trim()) return '請輸入菜名';
  if (d.name.trim().length > 20) return '菜名最多 20 字';
  if (!DISH_CATS.includes(d.cat)) return '分類不正確';
  if (!(Number.isInteger(d.serves) && d.serves >= 1 && d.serves <= 12)) return '份量需介於 1～12 人份';
  if (!d.ingredients.length) return '至少一樣材料';
  if (d.ingredients.length > 20) return '材料最多 20 樣';
  for (const i of d.ingredients) {
    if (!i.name.trim()) return '材料名稱不可空白';
    if (!(i.qty > 0 && i.qty <= 10000)) return `「${i.name}」數量需大於 0`;
    if (!i.unit.trim()) return `「${i.name}」請填單位`;
  }
  return null;
}

/** 看作法：外部食譜網站搜尋（只開連結，不抓、不存內容） */
export const recipeSearchUrl = (name: string) => `https://icook.tw/search/${encodeURIComponent(name.trim())}`;

// ── AI 產生（有本機 AI 或線上模型時；只送菜名或食材名稱，data-model §8）────────
export const DISH_AI_SYSTEM = [
  '你是台灣家常菜助理。使用者給一個菜名，回覆這道菜的材料清單 JSON，不要作法、不要其他文字。',
  '格式：{"cat":"main|veg|soup|rice","serves":3,"tags":["素"|"辣"|"快速"],"ingredients":[{"name":"雞蛋","qty":3,"unit":"顆"}]}',
  '材料名稱用台灣常見說法，單位用 顆、根、把、g、ml、匙、片、塊、盒、包 等；調味料也列出。最多 15 樣。',
].join('\n');

export const LEFTOVER_AI_SYSTEM = [
  '你是台灣家常菜助理。使用者給幾樣快到期的食材名稱，推薦 3～5 道能用到這些食材的台灣家常菜。',
  '只回覆 JSON，不要作法：{"dishes":[{"name":"菜名","uses":["用到的食材"]}]}',
].join('\n');

const jsonOf = (text: string): unknown => {
  // 取第一個 { 到最後一個 } 之間（不用 /\{[\s\S]*\}/，避免長輸入回溯）
  const a = text.indexOf('{'), b = text.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(text.slice(a, b + 1)); } catch { return null; }
};

const AiDish = z.object({
  cat: z.enum(['main', 'veg', 'soup', 'rice']).catch('main'),
  serves: z.coerce.number().int().min(1).max(12).catch(3),
  tags: z.array(z.string()).catch([]),
  ingredients: z.array(z.object({ name: z.string().min(1).max(20), qty: z.coerce.number().positive().max(10000), unit: z.string().min(1).max(6) })).min(1).max(20),
});

/** 解析 AI 產生的材料：不合格回傳 null；標記 ai＝true，使用者確認後才存成我的菜色 */
export function parseDishAi(text: string, name: string): Omit<Dish, 'id'> | null {
  const r = AiDish.safeParse(jsonOf(text));
  if (!r.success) return null;
  const tags = r.data.tags.filter((t): t is (typeof DISH_TAGS)[number] => (DISH_TAGS as readonly string[]).includes(t));
  return { name: name.trim().slice(0, 20), cat: r.data.cat, serves: r.data.serves, tags, ingredients: r.data.ingredients.map((i) => ({ name: i.name.trim(), qty: i.qty, unit: i.unit.trim() })), ai: true, from: null };
}

const AiLeftover = z.object({ dishes: z.array(z.object({ name: z.string().min(1).max(20), uses: z.array(z.string()).catch([]) })).min(1).max(8) });

/** 解析剩食 AI 建議（只顯示，不寫入）；uses 只保留真的在清單裡的食材 */
export function parseLeftoverAi(text: string, expiring: readonly string[]): Array<{ name: string; uses: string[] }> | null {
  const r = AiLeftover.safeParse(jsonOf(text));
  if (!r.success) return null;
  return r.data.dishes.map((d) => ({ name: d.name.trim(), uses: d.uses.filter((u) => expiring.some((e) => nameScore(u, e) > 0)) })).slice(0, 5);
}

/** 剩食問 AI 的送出內容：只有食材名稱（最多 10 樣），不含數量、到期日 */
export const leftoverAiInput = (expiring: readonly string[]) => `快到期的食材：${expiring.slice(0, 10).join('、')}`;
