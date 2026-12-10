import { describe, expect, it } from 'vitest';
import { compareOffers, estimatePower, isSummerMonth, monthlyBill, offerPerItemBase, splitBill, timerLeft, unitInfo, versusHistory } from '../src/tools';

describe('賣場比價', () => {
  it('換算每 100 ml 並找出最划算；l 與 ml 可互比', () => {
    const r = compareOffers([{ price: 45, size: 1, unit: 'l' }, { price: 25, size: 500, unit: 'ml' }, { price: 0, size: 0, unit: 'ml' }]);
    expect(r.error).toBeNull();
    expect(r.rows[0].perUnit).toBe(4.5);
    expect(r.rows[1].perUnit).toBe(5);
    expect(r.rows[2].perUnit).toBeNull();
    expect(r.best).toBe(0);
    expect(r.saving).toBeCloseTo(0.1);
    expect(r.rows[0].label).toBe('100 ml');
  });
  it('計數單位只能和同單位比；不同類回錯誤', () => {
    expect(compareOffers([{ price: 100, size: 10, unit: '捲' }, { price: 120, size: 12, unit: '捲' }]).rows[0].label).toBe('1 捲');
    expect(compareOffers([{ price: 100, size: 10, unit: '捲' }, { price: 120, size: 100, unit: '抽' }]).error).toContain('單位不同類');
    expect(compareOffers([{ price: 100, size: 1, unit: 'kg' }, { price: 50, size: 500, unit: 'ml' }]).error).toContain('單位不同類');
    expect(compareOffers([{ price: 100, size: 1, unit: 'kg' }]).error).toContain('至少');
    expect(unitInfo('斤').factor).toBe(600);
  });
  it('換成物品基本單位比較購買紀錄', () => {
    const item = { baseUnit: '包', conversions: [{ unitName: '串', factorToBase: 6 }] };
    expect(offerPerItemBase({ price: 120, size: 2, unit: '串' }, item)).toBe(10);
    expect(offerPerItemBase({ price: 30, size: 600, unit: 'ml' }, { baseUnit: 'l', conversions: [] })).toBe(50);
    expect(offerPerItemBase({ price: 30, size: 1, unit: '箱' }, item)).toBeNull();
    const v = versusHistory(11, [10, 12, 9, 10])!;
    expect(v.latest).toBe(10);
    expect(v.min).toBe(9);
    expect(v.vsLatest).toBeCloseTo(0.1);
    expect(versusHistory(10, [])).toBeNull();
  });
});

describe('分帳', () => {
  it('平均：整數、加總等於總額、零頭給付款人；可取整到 10 元', () => {
    const r = splitBill({ total: 1000, mode: 'equal', people: 3 }) as { shares: number[] };
    expect(r.shares).toEqual([334, 333, 333]);
    const t = splitBill({ total: 1000, mode: 'equal', people: 3, roundTo: 10 }) as { shares: number[] };
    expect(t.shares).toEqual([340, 330, 330]);
  });
  it('依比例、各付各的與錯誤', () => {
    const r = splitBill({ total: 900, mode: 'ratio', people: 0, weights: [2, 1] }) as { shares: number[] };
    expect(r.shares).toEqual([600, 300]);
    expect(splitBill({ total: 500, mode: 'each', people: 0, amounts: [200, 300] })).toEqual({ shares: [200, 300] });
    expect(splitBill({ total: 500, mode: 'each', people: 0, amounts: [200, 200] })).toHaveProperty('error');
    expect(splitBill({ total: 0, mode: 'equal', people: 2 })).toHaveProperty('error');
    expect(splitBill({ total: 100, mode: 'equal', people: 1 })).toHaveProperty('error');
    expect(splitBill({ total: 100, mode: 'ratio', people: 0, weights: [0, 0] })).toHaveProperty('error');
  });
});

describe('電費試算', () => {
  it('累進級距：夏月與非夏月', () => {
    expect(isSummerMonth(6)).toBe(true);
    expect(isSummerMonth(10)).toBe(false);
    expect(monthlyBill(100, true)).toBe(168);
    // 120×1.68 + 80×2.45 = 201.6 + 196
    expect(monthlyBill(200, true)).toBe(398);
    expect(monthlyBill(200, false)).toBe(Math.round(201.6 + 80 * 2.16));
    expect(monthlyBill(0, true)).toBe(0);
    expect(monthlyBill(1200, true)).toBeGreaterThan(monthlyBill(1200, false));
  });
  it('依功率與時數估算，最耗電的排前面', () => {
    const e = estimatePower([{ id: 'a', name: '冷氣', watts: 1000, hoursPerDay: 8 }, { id: 'b', name: '冰箱', watts: 150, hoursPerDay: 24 }, { id: 'c', name: '沒填', watts: 0, hoursPerDay: 5 }], 7);
    expect(e.totalKwh).toBe(348);
    expect(e.rows.map((r) => r.id)).toEqual(['a', 'b']);
    expect(e.rows[0].kwh).toBe(240);
    expect(e.bill).toBe(monthlyBill(348, true));
    expect(e.rows.reduce((n, r) => n + r.cost, 0)).toBeCloseTo(e.bill, -1);
  });
});

describe('計時器', () => {
  it('剩餘時間文字', () => {
    expect(timerLeft(65_000, 0).text).toBe('1:05');
    expect(timerLeft(3_725_000, 0).text).toBe('1:02:05');
    expect(timerLeft(0, 5000)).toEqual({ sec: 0, text: '0:00' });
  });
});
