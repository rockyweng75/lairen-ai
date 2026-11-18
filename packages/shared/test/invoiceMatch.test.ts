import { describe, expect, it } from 'vitest';
import { coreName, guessNewItem, matchTemplate, parsePack, perUnitFor, rankItems, suggestMatch, type MatchableItem } from '../src';

const home: MatchableItem[] = [
  { id: 'tp', name: '衛生紙', baseUnit: '包', conversions: [{ unitName: '串', factorToBase: 12 }], templateKey: 'tissue' },
  { id: 'milk', name: '鮮奶', baseUnit: '瓶', templateKey: 'milk' },
  { id: 'det', name: '洗衣精', baseUnit: '瓶', templateKey: 'detergent' },
  { id: 'egg', name: '雞蛋', baseUnit: '顆', conversions: [{ unitName: '盒', factorToBase: 10 }], templateKey: 'eggs' },
  { id: 'aa', name: '電池（3 號）', baseUnit: '顆', templateKey: 'battery-aa' },
  { id: 'rice', name: '白米', baseUnit: '包', templateKey: 'rice' },
  { id: 'yog', name: '優格', baseUnit: '杯' },
  { id: 'pod', name: '洗衣球', baseUnit: '盒', templateKey: 'laundry-pods' },
];

describe('parsePack：包裝數量', () => {
  it.each([
    ['舒潔抽取式衛生紙100抽x12包', { quantity: 12, unit: '包', kind: 'count' }],
    ['義美蛋10入', { quantity: 10, unit: '入', kind: 'count' }],
    ['悅氏礦泉水600ml*24瓶/箱', { quantity: 24, unit: '瓶', kind: 'count' }],
    ['舒潔衛生紙100抽12包/串', { quantity: 12, unit: '包', kind: 'count' }],
    ['統一科學麵40g*5包', { quantity: 5, unit: '包', kind: 'count' }],
    ['Kirkland廚房紙巾 12捲裝', { quantity: 12, unit: '捲', kind: 'count' }],
    ['一匙靈抗菌洗衣精補充包1.5kg', { quantity: 1.5, unit: 'kg', kind: 'measure' }],
    ['光泉鮮乳936ml', { quantity: 936, unit: 'ml', kind: 'measure' }],
    ['泰山純水2L', { quantity: 2, unit: 'L', kind: 'measure' }],
    ['金頂鹼性電池3號４入', { quantity: 4, unit: '入', kind: 'count' }],
    ['ＯＫ繃 ×２０片', { quantity: 20, unit: '片', kind: 'count' }],
  ])('%s', (name, want) => {
    expect(parsePack(name)).toEqual(want);
  });
  it('沒有數量時回傳 null', () => {
    expect(parsePack('購物袋')).toBeNull();
    expect(parsePack('白蘭濃縮洗衣精補充包')).toBeNull();
  });
});

describe('perUnitFor：每件多少基本單位', () => {
  it('同單位、泛用單位直接帶入；換算單位乘倍數；重量容量算 1 件', () => {
    expect(perUnitFor(parsePack('x12包'), { baseUnit: '包' })).toBe(12);
    expect(perUnitFor(parsePack('10入'), { baseUnit: '顆' })).toBe(10);
    expect(perUnitFor(parsePack('2盒'), { baseUnit: '顆', conversions: [{ unitName: '盒', factorToBase: 10 }] })).toBe(20);
    expect(perUnitFor(parsePack('936ml'), { baseUnit: '瓶' })).toBe(1);
    expect(perUnitFor(parsePack('2kg'), { baseUnit: 'kg' })).toBe(2);
    expect(perUnitFor(parsePack('3罐'), { baseUnit: '瓶' })).toBe(1);
    expect(perUnitFor(null, { baseUnit: '瓶' })).toBe(1);
  });
});

describe('coreName', () => {
  it('去掉包裝與數量', () => {
    expect(coreName('義美蛋10入')).toBe('義美蛋');
    expect(coreName('光泉鮮乳936ml')).toBe('光泉鮮乳');
    expect(coreName('統一科學麵40g*5包')).toBe('統一科學麵');
  });
});

describe('suggestMatch：真實發票品名', () => {
  it.each([
    ['舒潔抽取式衛生紙100抽x12包', 'tp', 12],
    ['光泉鮮乳936ml', 'milk', 1],
    ['一匙靈抗菌洗衣精補充包1.5kg', 'det', 1],
    ['義美蛋10入', 'egg', 10],
    ['金頂鹼性電池3號4入', 'aa', 4],
    ['白蘭濃縮洗衣精補充包', 'det', 1],
    ['池上米3kg', 'rice', 1],
    ['寶僑Ariel洗衣膠囊', 'pod', 1],
  ])('%s → 家裡的物品', (name, itemId, per) => {
    const s = suggestMatch(name, home);
    expect(s?.itemId).toBe(itemId);
    expect(s?.perUnit).toBe(per);
    expect(s!.score).toBeGreaterThanOrEqual(0.5);
  });
  it.each([
    ['好市多咖啡豆1.13kg', 'coffee-beans'],
    ['金蘭醬油1000ml', 'soy-sauce'],
    ['台灣米酒', 'rice-wine'],
    ['桂格大燕麥片1100g', 'oatmeal'],
    ['悅氏礦泉水600ml*24瓶/箱', 'water'],
    ['Kirkland廚房紙巾*12捲', 'kitchen-towel'],
    ['可果美蕃茄醬500g', 'ketchup'],
  ])('%s → 家裡沒有，依範本建議新增', (name, key) => {
    const s = suggestMatch(name, home);
    expect(s).toMatchObject({ source: 'template', itemId: null, templateKey: key });
  });
  it('悅氏 24 瓶/箱：範本建議每件 24 瓶', () => {
    expect(suggestMatch('悅氏礦泉水600ml*24瓶/箱', home)).toMatchObject({ unit: '瓶', perUnit: 24 });
  });
  it('記住的對應優先，分數 1', () => {
    const s = suggestMatch('光泉鮮乳936ml', home, undefined, { itemId: 'yog', unit: '杯', perUnit: 4 });
    expect(s).toMatchObject({ source: 'alias', itemId: 'yog', score: 1, perUnit: 4 });
  });
  it('記住的物品已刪除時改用比對', () => {
    expect(suggestMatch('光泉鮮乳936ml', home, undefined, { itemId: 'gone', unit: '瓶', perUnit: 1 })?.itemId).toBe('milk');
  });
  it('物品別名（其他賣方記住的品名）', () => {
    const items = [...home, { id: 'cat', name: '貓咪主食', baseUnit: '罐', aliases: ['汪喵星球主食罐80g'] }];
    expect(suggestMatch('汪喵星球主食罐80g', items)?.itemId).toBe('cat');
  });
  it('一個字的名稱只比對品名結尾：米果不會配到白米', () => {
    expect(suggestMatch('旺旺仙貝米果', [{ id: 'r', name: '米', baseUnit: '包' }])).toBeNull();
    expect(suggestMatch('台灣米酒', home)?.templateKey).toBe('rice-wine');
  });
  it('看不懂的品名回傳 null', () => {
    expect(suggestMatch('購物袋', home)).toBeNull();
    expect(suggestMatch('', home)).toBeNull();
  });
});

describe('rankItems：配對面板建議排序', () => {
  it('鮮乳：鮮奶排第一，無關物品不列', () => {
    const r = rankItems('光泉鮮乳936ml', home);
    expect(r[0].item.id).toBe('milk');
    expect(r.map((x) => x.item.id)).not.toContain('aa');
  });
});

describe('guessNewItem：新增物品預設值', () => {
  it('依範本推測單位、空間、效期', () => {
    expect(guessNewItem('好市多咖啡豆1.13kg')).toMatchObject({ name: '咖啡豆', baseUnit: '包', trackExpiry: true, defaultSpace: '廚房', templateKey: 'coffee-beans', perUnit: 1 });
  });
  it('沒有範本：用核心名稱與包裝單位', () => {
    expect(guessNewItem('乖乖玉米脆條6包')).toMatchObject({ name: '乖乖玉米脆條', baseUnit: '包', templateKey: null, perUnit: 6 });
    expect(guessNewItem('神秘商品')).toMatchObject({ name: '神秘商品', baseUnit: '個', perUnit: 1 });
  });
  it('自訂名稱也會比對範本', () => {
    expect(guessNewItem('XX鮮乳936ml', undefined, '鮮乳')).toMatchObject({ name: '鮮乳', baseUnit: '瓶', templateKey: 'milk' });
  });
  it('matchTemplate 取最長關鍵字', () => {
    expect(matchTemplate('玄米油1L')?.template.key).toBe('cooking-oil');
  });
});
