import { describe, expect, it } from 'vitest';
import { checkDevice, compareDevices, compareOffers, deviceMonthKwh, evaluateDevice, isSummerMonth, monthlyBill, offerPerItemBase, splitBill, timerLeft, unitInfo, versusHistory } from '../src/tools';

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

describe('新設備耗電評估', () => {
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
  it('新設備：功率×時數或年耗電量，算多付的累進電費', () => {
    const ac = { id: 'a', name: '冷氣', watts: 1000, hoursPerDay: 8, season: 'summer' as const };
    expect(deviceMonthKwh(ac)).toBe(240);
    expect(deviceMonthKwh({ id: 'f', name: '冰箱', yearKwh: 360, season: 'all' })).toBe(30);
    expect(deviceMonthKwh({ id: 's', name: '冷氣', yearKwh: 800, season: 'summer' })).toBe(200);
    const e = evaluateDevice(ac, 300);
    expect(e.summerMonthCost).toBe(monthlyBill(540, true) - monthlyBill(300, true));
    expect(e.otherMonthCost).toBe(0);
    expect(e.yearCost).toBe(e.summerMonthCost * 4);
    expect(e.yearKwh).toBe(960);
    // 家裡用電越多，同一台多付越多
    expect(evaluateDevice(ac, 700).yearCost).toBeGreaterThan(evaluateDevice(ac, 100).yearCost);
    const fridge = evaluateDevice({ id: 'f', name: '冰箱', yearKwh: 360, season: 'all' }, 300);
    expect(fridge.yearCost).toBe(fridge.summerMonthCost * 4 + fridge.otherMonthCost * 8);
  });
  it('比較候選設備：最省電、總花費最低、回本年數', () => {
    const r = compareDevices([
      { id: 'a', name: '便宜款', watts: 1200, hoursPerDay: 8, price: 20000, season: 'summer' },
      { id: 'b', name: '變頻款', watts: 800, hoursPerDay: 8, price: 26000, season: 'summer' },
    ], 300, 10);
    expect(r.leastPower).toBe(1);
    const saved = r.rows[0].yearCost - r.rows[1].yearCost;
    expect(r.payback).toEqual({ efficient: 1, cheaper: 0, years: Math.round((6000 / saved) * 10) / 10 });
    expect(r.rows[0].total).toBe(20000 + r.rows[0].yearCost * 10);
    expect(r.leastTotal).toBe(r.rows[0].total! < r.rows[1].total! ? 0 : 1);
    const one = compareDevices([{ id: 'a', name: 'x', yearKwh: 100, season: 'all' }]);
    expect(one.leastPower).toBeNull();
    expect(one.payback).toBeNull();
    expect(one.rows[0].total).toBeNull();
  });
  it('驗證候選設備', () => {
    expect(checkDevice({ name: '', watts: 100, hoursPerDay: 1, season: 'all' })).toContain('名稱');
    expect(checkDevice({ name: 'a', watts: 0, hoursPerDay: 1, season: 'all' })).toContain('功率');
    expect(checkDevice({ name: 'a', watts: 100, hoursPerDay: 30, season: 'all' })).toContain('時數');
    expect(checkDevice({ name: 'a', yearKwh: 0, season: 'all' })).toContain('年耗電量');
    expect(checkDevice({ name: 'a', yearKwh: 300, price: -1, season: 'all' })).toContain('售價');
    expect(checkDevice({ name: 'a', yearKwh: 300, season: 'all' })).toBeNull();
  });
});

describe('計時器', () => {
  it('剩餘時間文字', () => {
    expect(timerLeft(65_000, 0).text).toBe('1:05');
    expect(timerLeft(3_725_000, 0).text).toBe('1:02:05');
    expect(timerLeft(0, 5000)).toEqual({ sec: 0, text: '0:00' });
  });
});
