import { describe, expect, it } from 'vitest';
import { ITEM_ICON_NAMES, itemIconOf, matchItemIcon } from '../src/itemIcon';

describe('品項圖示', () => {
  it('依名稱配對，最長關鍵字優先', () => {
    expect(matchItemIcon('咖啡機', [], 'Asset')).toEqual({ icon: 'coffee', by: '咖啡機' });
    expect(matchItemIcon('魚油').icon).toBe('pill');
    expect(matchItemIcon('罐頭').icon).toBe('container');
    expect(matchItemIcon('氣炸鍋', [], 'Asset').icon).toBe('microwave');
    expect(matchItemIcon('漂白水').icon).toBe('spray-can');
    expect(matchItemIcon('筆電', [], 'Asset').icon).toBe('laptop');
  });
  it('名稱配不到時看標籤，再配不到用預設', () => {
    expect(matchItemIcon('好市多大包裝', ['衛生紙']).icon).toBe('scroll');
    expect(matchItemIcon('桌遊')).toEqual({ icon: 'package', by: null });
    expect(matchItemIcon('不明設備', [], 'Asset')).toEqual({ icon: 'plug', by: null });
  });
  it('開始使用的範本物品都有專屬圖示', () => {
    for (const n of ['衛生紙', '洗衣精', '洗碗精', '洗髮精', '牙膏', '垃圾袋', '白米', '雞蛋', '鮮奶', '泡麵', '礦泉水', '冷氣濾網', '淨水器濾心', '三號電池', '燈泡']) {
      expect(matchItemIcon(n).by, n).not.toBeNull();
    }
  });
  it('自己挑的圖示優先；不認得的名稱忽略', () => {
    expect(itemIconOf({ name: '衛生紙', trackingType: 'Consumable', icon: 'cat' })).toBe('cat');
    expect(itemIconOf({ name: '衛生紙', trackingType: 'Consumable', icon: 'nope' })).toBe('scroll');
    expect(ITEM_ICON_NAMES.length).toBeGreaterThan(70);
  });
});
