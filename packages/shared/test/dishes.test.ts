import { describe, expect, it } from 'vitest';
import raw from '../src/data/dishes.json';
import { BUILTIN_DISHES, checkIngredients, DEFAULT_WHEEL_PREFS, dishAllowed, DishesFile, dishWeight, findItem, frequentEateries, isSeasoning, leftoverDishes, nameScore, pickWeighted, recipeSearchUrl, scaleQty, validateDish, type StockItem } from '../src/dishes';

const item = (name: string, stock: number, baseUnit = '顆', extra: Partial<StockItem> = {}): StockItem => ({ id: name, name, baseUnit, conversions: [], stock, nearestExpiry: null, ...extra });

describe('內建家常菜庫', () => {
  it('JSON 結構符合 zod，約 80 道，菜名不重複', () => {
    expect(() => DishesFile.parse(raw)).not.toThrow();
    expect(BUILTIN_DISHES.length).toBeGreaterThanOrEqual(80);
    expect(new Set(BUILTIN_DISHES.map((d) => d.name)).size).toBe(BUILTIN_DISHES.length);
    expect(BUILTIN_DISHES.every((d) => d.ingredients.some((i) => !isSeasoning(i)))).toBe(true);
    expect(DishesFile.safeParse({ version: 1, note: '', dishes: [{ name: 'x', cat: 'dessert', serves: 1, tags: [], ing: [['a', 1, '個']] }] }).success).toBe(false);
  });
});

describe('品名比對', () => {
  it('完全相同、同義、互相包含', () => {
    expect(nameScore('雞蛋', '雞蛋')).toBe(2);
    expect(nameScore('雞蛋', '洗選蛋')).toBe(2);
    expect(nameScore('蔥', '青蔥')).toBe(2);
    expect(nameScore('豬絞肉', '絞肉')).toBe(2);
    expect(nameScore('高麗菜', '有機高麗菜')).toBeGreaterThan(0);
    expect(nameScore('五花肉', '五花肉片')).toBe(1);
    expect(nameScore('蔥', '洋蔥')).toBe(0);
    expect(findItem('雞蛋', [item('茶葉蛋', 3), item('雞蛋', 10)])?.name).toBe('雞蛋');
  });
});

describe('材料對照庫存', () => {
  it('依人數換算；有／不夠／沒有／調味料／單位對不上', () => {
    const dish = { serves: 3, ingredients: [{ name: '雞蛋', qty: 3, unit: '顆' }, { name: '番茄', qty: 2, unit: '顆' }, { name: '蔥', qty: 1, unit: '根' }, { name: '鹽', qty: 1, unit: '匙' }, { name: '牛奶', qty: 200, unit: 'ml' }] };
    const items = [item('雞蛋', 10), item('番茄', 1), item('牛奶', 1, '瓶')];
    const r = checkIngredients(dish, items, 6);
    expect(r.map((x) => x.status)).toEqual(['have', 'short', 'none', 'seasoning', 'unknown']);
    expect(r[0].need).toBe(6);
    expect(r[1]).toMatchObject({ need: 4, missing: 3 });
    expect(r[2].missing).toBe(2);
    expect(scaleQty(0.5, 4, 2)).toBe(0.25);
  });
  it('單位換算：盒換成顆', () => {
    const egg = item('雞蛋', 8, '顆', { conversions: [{ unitName: '盒', factorToBase: 10 }] });
    const r = checkIngredients({ serves: 2, ingredients: [{ name: '雞蛋', qty: 1, unit: '盒' }] }, [egg]);
    expect(r[0]).toMatchObject({ status: 'short', needBase: 10, missing: 0.2 });
  });
  it('調味料可在我的菜色改成要比對', () => {
    const r = checkIngredients({ serves: 1, ingredients: [{ name: '醬油', qty: 1, unit: '瓶', seasoning: false }] }, []);
    expect(r[0].status).toBe('none');
  });
});

describe('轉盤', () => {
  const dish = BUILTIN_DISHES.find((d) => d.name === '番茄炒蛋')!;
  it('排除與素食、分類', () => {
    expect(dishAllowed(dish, DEFAULT_WHEEL_PREFS)).toBe(true);
    expect(dishAllowed(dish, { ...DEFAULT_WHEEL_PREFS, exclude: ['蛋'] })).toBe(false);
    expect(dishAllowed(BUILTIN_DISHES.find((d) => d.name === '沙茶牛肉')!, { ...DEFAULT_WHEEL_PREFS, exclude: ['牛'] })).toBe(false);
    expect(dishAllowed(BUILTIN_DISHES.find((d) => d.name === '三杯雞')!, { ...DEFAULT_WHEEL_PREFS, vegetarian: true })).toBe(false);
    expect(dishAllowed(dish, { ...DEFAULT_WHEEL_PREFS, cats: ['soup'] })).toBe(false);
  });
  it('快到期食材加權、最近抽過降權', () => {
    expect(dishWeight(dish, [], [])).toBe(1);
    expect(dishWeight(dish, ['番茄', '洗選蛋', '鹽'], [])).toBe(5);
    expect(dishWeight(dish, ['番茄'], ['番茄炒蛋'])).toBe(0.6);
  });
  it('依權重抽', () => {
    expect(pickWeighted([1, 3], 0)).toBe(0);
    expect(pickWeighted([1, 3], 0.24)).toBe(0);
    expect(pickWeighted([1, 3], 0.26)).toBe(1);
    expect(pickWeighted([1, 3], 0.9999)).toBe(1);
    expect(pickWeighted([0, 0], 0.5)).toBe(-1);
    expect(pickWeighted([], 0.5)).toBe(-1);
  });
});

describe('剩食料理與外食', () => {
  it('用到最多快到期食材的排前面，列出缺的', () => {
    const r = leftoverDishes(BUILTIN_DISHES, ['番茄', '雞蛋'], [item('蔥', 3)]);
    expect(r[0].uses.sort()).toEqual(['番茄', '雞蛋']);
    expect(r.find((x) => x.dish.name === '番茄炒蛋')!.missing).toEqual([]);
    expect(leftoverDishes(BUILTIN_DISHES, [])).toEqual([]);
  });
  it('外食常去：近 90 天餐飲備註 2 次以上', () => {
    const e = (date: string, note: string, category = '餐飲') => ({ date, note, category, type: 'Expense' });
    const r = frequentEateries([e('2026-12-01', '八方雲集'), e('2026-11-20', '八方雲集 鍋貼'), e('2026-11-01', '麥當勞'), e('2026-08-01', '麥當勞'), e('2026-12-02', '全聯', '日用品'), e('2026-12-03', '全聯', '日用品')], '2026-12-10');
    expect(r).toEqual([{ name: '八方雲集', count: 2 }]);
  });
});

describe('我的菜色驗證與看作法', () => {
  it('驗證', () => {
    const ok = { name: '阿嬤的滷肉', cat: 'main' as const, serves: 4, tags: [], ingredients: [{ name: '五花肉', qty: 600, unit: 'g' }] };
    expect(validateDish(ok)).toBeNull();
    expect(validateDish({ ...ok, name: ' ' })).toContain('菜名');
    expect(validateDish({ ...ok, serves: 0 })).toContain('份量');
    expect(validateDish({ ...ok, ingredients: [] })).toContain('材料');
    expect(validateDish({ ...ok, ingredients: [{ name: '五花肉', qty: 0, unit: 'g' }] })).toContain('數量');
  });
  it('看作法只產生搜尋連結', () => {
    expect(recipeSearchUrl('番茄炒蛋')).toBe('https://icook.tw/search/%E7%95%AA%E8%8C%84%E7%82%92%E8%9B%8B');
  });
});

describe('AI 產生（只送菜名或食材名稱）', () => {
  it('解析材料：容錯 cat／serves，過濾未知標籤，標記 AI', async () => {
    const { parseDishAi, parseLeftoverAi, leftoverAiInput } = await import('../src/dishes');
    const d = parseDishAi('好的：{"cat":"main","serves":"4","tags":["快速","下飯"],"ingredients":[{"name":"雞蛋","qty":3,"unit":"顆"},{"name":"鹽","qty":"1","unit":"匙"}]}', ' 金沙蛋 ');
    expect(d).toMatchObject({ name: '金沙蛋', cat: 'main', serves: 4, tags: ['快速'], ai: true });
    expect(d!.ingredients[1]).toEqual({ name: '鹽', qty: 1, unit: '匙' });
    expect(parseDishAi('{"cat":"x","ingredients":[]}', 'x')).toBeNull();
    expect(parseDishAi('不知道', 'x')).toBeNull();
    expect(parseDishAi('{"cat":"dessert","ingredients":[{"name":"糯米","qty":1,"unit":"杯"}]}', '湯圓')!.cat).toBe('main');
    const l = parseLeftoverAi('{"dishes":[{"name":"番茄炒蛋","uses":["番茄","牛肉"]}]}', ['番茄', '雞蛋']);
    expect(l).toEqual([{ name: '番茄炒蛋', uses: ['番茄'] }]);
    expect(parseLeftoverAi('{}', [])).toBeNull();
    expect(leftoverAiInput(['番茄', '雞蛋'])).toBe('快到期的食材：番茄、雞蛋');
  });
});
