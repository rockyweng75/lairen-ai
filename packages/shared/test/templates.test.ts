import { describe, expect, it } from 'vitest';
import { foldText, ITEM_TEMPLATE_GROUPS, ITEM_TEMPLATES, searchItemTemplates, SPACE_TEMPLATES } from '../src';

describe('常用物品範本', () => {
  it('72 項、9 組', () => {
    expect(ITEM_TEMPLATES).toHaveLength(72);
    expect(ITEM_TEMPLATE_GROUPS).toHaveLength(9);
    const counts = Object.fromEntries(ITEM_TEMPLATE_GROUPS.map((g) => [g, ITEM_TEMPLATES.filter((t) => t.group === g).length]));
    expect(counts).toEqual({ 日用品: 12, 清潔用品: 10, 個人護理: 11, 食品: 10, 飲料: 6, 調味料: 8, 醫藥箱: 5, 寵物: 3, 設備耗材: 7 });
  });
  it('key 與名稱唯一', () => {
    expect(new Set(ITEM_TEMPLATES.map((t) => t.key)).size).toBe(72);
    expect(new Set(ITEM_TEMPLATES.map((t) => t.name)).size).toBe(72);
  });
  it('既有的 key 沒有改名（Item.templateKey 依賴）', () => {
    const keys = new Set(ITEM_TEMPLATES.map((t) => t.key));
    for (const k of ['tissue', 'detergent', 'dish-soap', 'shampoo', 'toothpaste', 'garbage-bag', 'rice', 'eggs', 'milk', 'noodles', 'water', 'ac-filter', 'water-filter', 'battery-aa', 'bulb']) expect(keys.has(k)).toBe(true);
  });
  it('預設空間都在 SPACE_TEMPLATES', () => {
    for (const t of ITEM_TEMPLATES) expect(SPACE_TEMPLATES as readonly string[]).toContain(t.defaultSpace);
  });
  it('每項都有基本單位、關鍵字，換算大於 1 且不與基本單位同名', () => {
    for (const t of ITEM_TEMPLATES) {
      expect(t.baseUnit).toBeTruthy();
      expect(t.keywords.length).toBeGreaterThan(0);
      for (const cv of t.conversions ?? []) {
        expect(cv.factorToBase).toBeGreaterThan(1);
        expect(cv.unitName).not.toBe(t.baseUnit);
      }
    }
    expect(ITEM_TEMPLATES.find((t) => t.key === 'tissue')!.conversions).toContainEqual({ unitName: '串', factorToBase: 12 });
  });
  it('食品與飲料預設追蹤效期', () => {
    for (const t of ITEM_TEMPLATES.filter((x) => x.group === '食品' || x.group === '飲料')) expect(t.trackExpiry).toBe(true);
  });
  it('搜尋名稱與關鍵字（忽略大小寫、全半形）', () => {
    expect(searchItemTemplates('洗衣球').map((t) => t.key)).toEqual(['laundry-pods']);
    expect(searchItemTemplates('咖啡豆').map((t) => t.key)).toContain('coffee-beans');
    expect(searchItemTemplates('ＡＡＡ').map((t) => t.key)).toContain('battery-aaa');
    expect(searchItemTemplates('ok繃').map((t) => t.key)).toEqual(['bandage']);
    expect(searchItemTemplates('  ')).toHaveLength(72);
    expect(searchItemTemplates('不存在的東西')).toHaveLength(0);
  });
  it('foldText', () => {
    expect(foldText('ＯＫ 繃（大）')).toBe('ok繃大');
  });
});
