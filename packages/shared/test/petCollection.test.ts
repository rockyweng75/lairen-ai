import { describe, expect, it } from 'vitest';
import { petCollection, petNextMilestone } from '../src/petCollection';

describe('收集冊（issue 209）', () => {
  const base = { habit: 'cat' as const, level: 3, adoptedAt: '2026-10-01T02:00:00.000Z', today: '2026-12-16', districts: 6, bestDaySteps: 1200 };
  it('依等級解鎖配件與背景，沒拿到的寫取得方式', () => {
    const c = petCollection(base);
    expect(c.unlock.find((i) => i.key === 'acc:hat')).toMatchObject({ got: true });
    expect(c.unlock.find((i) => i.key === 'acc:flower')).toMatchObject({ got: false, how: 'Lv 5 解鎖' });
    expect(c.unlock.some((i) => i.key === 'acc:none' || i.key === 'far:hill')).toBe(false);
  });
  it('地點：走過的鄉鎮區與單日步數', () => {
    const c = petCollection(base);
    expect(c.places.map((i) => i.got)).toEqual([true, false, false, false]);
    expect(c.places[1].how).toContain('目前 6 個');
  });
  it('紀念日：過去的依時間排，下一個顯示倒數', () => {
    const c = petCollection(base);
    expect(c.anniv.map((i) => [i.label, i.got])).toEqual([['來家裡滿月', true], ['來家裡 100 天', false]]);
    expect(c.anniv[1].how).toBe('再 24 天');
    expect(petNextMilestone(null, '2026-12-16')).toBeNull();
  });
  it('動作：習性與天氣動作', () => {
    const c = petCollection(base);
    expect(c.motions.some((i) => i.key === 'habit:knead')).toBe(true);
    expect(c.motions.find((i) => i.key === 'wx:huddle')?.how).toBe('天氣冷的時候');
  });
});
