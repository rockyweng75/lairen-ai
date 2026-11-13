import { describe, expect, it } from 'vitest';
import {
  allocateUse, checkLocationPlacement, conversionPreview, depthOf, fefoOrder, formatQuantity, isLowStock, locationPath,
  missingDocuments, moveTargets, nextDueAt, statusAfterEvent, toBase, validateConversions, warrantyState, createItemSchema,
} from '../src';

const tree = [
  { id: 'a', name: '客廳', parentId: null },
  { id: 'b', name: '電視櫃', parentId: 'a' },
  { id: 'c', name: '左抽屜', parentId: 'b' },
  { id: 'd', name: '小盒子', parentId: 'c' },
  { id: 'e', name: '廚房', parentId: null },
];

describe('位置樹', () => {
  it('層數與路徑', () => {
    expect(depthOf(tree, 'd')).toBe(4);
    expect(locationPath(tree, 'c')).toBe('客廳 › 電視櫃 › 左抽屜');
  });
  it('最多 4 層', () => {
    expect(checkLocationPlacement(tree, { name: '更深', parentId: 'd' })).toBe('位置最多 4 層');
    // 把 b（高度 3）搬到 e 底下 → 1 + 3 = 4 OK
    expect(checkLocationPlacement(tree, { id: 'b', name: '電視櫃', parentId: 'e' })).toBeNull();
    // 把 b 搬到 c 底下：循環
    expect(checkLocationPlacement(tree, { id: 'b', name: '電視櫃', parentId: 'c' })).toBe('不能搬到自己或底下的位置');
    expect(checkLocationPlacement(tree, { id: 'b', name: '電視櫃', parentId: 'b' })).toBe('不能搬到自己或底下的位置');
  });
  it('同層名稱不重複（不分大小寫、去空白）', () => {
    expect(checkLocationPlacement(tree, { name: ' 廚房 ', parentId: null })).toBe('同一層已經有這個名稱');
    expect(checkLocationPlacement(tree, { name: '廚房', parentId: 'a' })).toBeNull();
  });
  it('搬移目標排除自己、子孫與超過層數者', () => {
    expect(moveTargets(tree, 'b').map((n) => n.id)).toEqual(['a', 'e']);
    expect(moveTargets(tree, 'd').map((n) => n.id).sort()).toEqual(['a', 'b', 'c', 'e']);
  });
});

describe('單位換算', () => {
  const conv = [{ unitName: '串', factorToBase: 12 }, { unitName: '箱', factorToBase: 72 }];
  it('換算與顯示', () => {
    expect(toBase(2, '包', conv, '箱')).toBe(144);
    expect(toBase(1, '包', conv, '盒')).toBeNull();
    expect(formatQuantity(18, '包', conv, '串')).toBe('1.5 串');
    expect(conversionPreview('包', conv)).toEqual(['1 箱 = 6 串 = 72 包', '1 串 = 12 包']);
  });
  it('驗證', () => {
    expect(validateConversions('包', [{ unitName: '包', factorToBase: 2 }])).toMatch('重複');
    expect(validateConversions('包', [{ unitName: '串', factorToBase: 1 }])).toMatch('大於 1');
    expect(validateConversions('包', conv)).toBeNull();
  });
});

describe('FEFO', () => {
  const batches = [
    { id: 'none', expiryDate: null, createdAt: '2026-01-01', remaining: 5 },
    { id: 'late', expiryDate: '2027-01-01', createdAt: '2026-01-02', remaining: 5 },
    { id: 'early', expiryDate: '2026-12-01', createdAt: '2026-01-03', remaining: 3 },
  ];
  it('最早到期優先、未填效期最後', () => {
    expect(fefoOrder(batches).map((b) => b.id)).toEqual(['early', 'late', 'none']);
  });
  it('跨批次扣量；不足回傳 null；指定批次', () => {
    expect(allocateUse(batches, 4)).toEqual([{ batchId: 'early', quantity: 3 }, { batchId: 'late', quantity: 1 }]);
    expect(allocateUse(batches, 14)).toBeNull();
    expect(allocateUse(batches, 2, 'none')).toEqual([{ batchId: 'none', quantity: 2 }]);
  });
  it('低庫存', () => {
    expect(isLowStock(2, 3)).toBe(true);
    expect(isLowStock(3, 3)).toBe(false);
    expect(isLowStock(0, null)).toBe(false);
  });
});

describe('設備', () => {
  it('必要憑證缺漏', () => {
    expect(missingDocuments(['Receipt', 'Manual'])).toEqual(['WarrantyCard', 'SerialLabel']);
  });
  it('保養推算與狀態', () => {
    expect(nextDueAt('2026-11-13', 90)).toBe('2027-02-11');
    expect(statusAfterEvent('InUse', 'Dispose')).toBe('Disposed');
    expect(statusAfterEvent('Repairing', 'Repair')).toBe('InUse');
  });
  it('保固狀態（30 天內提醒）', () => {
    expect(warrantyState('2026-12-01', '2026-11-13')).toBe('expiring');
    expect(warrantyState('2027-12-01', '2026-11-13')).toBe('active');
    expect(warrantyState('2026-11-01', '2026-11-13')).toBe('expired');
  });
});

describe('物品 schema', () => {
  it('依類型驗證', () => {
    expect(createItemSchema.safeParse({ trackingType: 'Consumable', name: '衛生紙', baseUnit: '包' }).success).toBe(true);
    expect(createItemSchema.safeParse({ trackingType: 'Asset', name: '冷氣', asset: {} }).success).toBe(true);
    expect(createItemSchema.safeParse({ trackingType: 'Asset', name: '冷氣' }).success).toBe(false);
  });
});

import { budgetState, formatNtd, isValidCarrier, suggestedQuantity } from '../src';
describe('家計簿規則', () => {
  it('預算狀態、金額格式、建議量、載具格式', () => {
    expect(budgetState(7900, 10000)).toBe('ok');
    expect(budgetState(8000, 10000)).toBe('warn');
    expect(budgetState(10001, 10000)).toBe('over');
    expect(budgetState(100, null)).toBe('none');
    expect(formatNtd(-1617)).toBe('-NT$ 1,617');
    expect(formatNtd(389)).toBe('NT$ 389');
    expect(suggestedQuantity(3, 4)).toBe(5);
    expect(suggestedQuantity(10, 4)).toBe(1);
    expect(isValidCarrier('/AB12C3D')).toBe(true);
    expect(isValidCarrier('AB12C3D')).toBe(false);
  });
});

import { ledgerHints, shiftMonth, suggestBudget } from '../src';
describe('預算與報表規則', () => {
  it('建議值＝近 3 月平均取整 500', () => {
    expect(suggestBudget([7350, 8100, 6720])).toBe(7500);
    expect(suggestBudget([100, 0, 0])).toBe(500);
    expect(suggestBudget([0, 0, 0])).toBe(0);
    expect(suggestBudget([1000, 9000, 6000, 6000])).toBe(7000);
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
  });
  it('提示：大增、超支、非計畫', () => {
    const h = ledgerHints({ month: '2026-11', byCategory: { dining: 9000, daily: 3000 }, prevAvg: { dining: 6000, daily: 2900 }, budgets: { daily: 2500 }, unplanned: { amount: 368, count: 2 } });
    expect(h).toEqual(['餐飲比近 3 個月平均多 50%（NT$ 3,000）', '日用品超出預算 NT$ 500', '非計畫購買 2 筆，共 NT$ 368']);
  });
});
