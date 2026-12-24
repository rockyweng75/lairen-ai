import { ITEM_TEMPLATES, type OpDraft } from '@home/shared';
import { create, uuid } from '../../data/mutationKit';
import { liveRows } from '../../data/sync';
import { shoppingViews } from '../ledger/data';
import type { AppModule } from '../types';
import { homeSummary } from './data';

/** 居家倉管：模組定義（issue 250 從 modules/builtin.ts 搬來）。名稱、資料表、依賴在 @home/shared 的 MODULE_REGISTRY */
export const inventoryModule: AppModule = {
  key: 'inventory',
  // #63：倉管入口改為物品頁，首頁是跨模組的「今天」
  route: '/items',
  // 保固憑證照片（同步給家人、離開家庭時刪除）
  photos: (s) => liveRows<{ photo: string }>(s, 'document').map((d) => d.photo),
  // 親友圈（#95）分享的是倉管物品與借用狀態，歸在倉管（issue 112）：倉管上鎖時親友圈也要驗證、倉管停用時不能進
  areas: ['items', 'shopping', 'locations', 'item', 'asset', 'quantities', 'purchase-add', 'scan', 'purchase', 'used-up', 'circles'],
  accent: 'inventory',
  summary: (s, today) => {
    const shopping = shoppingViews(s, () => '').length;
    const expiring = homeSummary(s, today).expiringSoon.length;
    return shopping || expiring ? [shopping ? `待買 ${shopping}` : '', expiring ? `快到期 ${expiring}` : ''].filter(Boolean).join('・') : '沒有待處理';
  },
  // 線上 AI 只送物品名稱（消耗品在前、設備在後，最多 200 個），不送數量、價格、位置
  onlineNames: {
    max: 200,
    names: (s) => {
      const rows = liveRows<{ name: string; trackingType: string }>(s, 'item');
      return [...rows.filter((i) => i.trackingType === 'Consumable'), ...rows.filter((i) => i.trackingType === 'Asset')].map((i) => i.name);
    },
    prompt: (names) => `家裡登記的物品：${names.join('、')}。item 或 asset 盡量用這些名稱。`,
  },
  assistHelp: '查庫存、記採購使用丟棄、加入採購清單（「用了 2 包衛生紙」「記得買牛奶」）',
  // 建立家庭時：選的空間建成位置、選的常用物品建成消耗品（放在對應空間）
  onHouseholdCreated: ({ spaces, items }) => {
    const ops: OpDraft[] = [];
    const spaceIds = new Map<string, string>();
    spaces.forEach((name, i) => {
      const id = uuid();
      spaceIds.set(name, id);
      ops.push(create('location', id, { name, parentId: null, sortOrder: i }));
    });
    for (const key of items) {
      const t = ITEM_TEMPLATES.find((x) => x.key === key);
      if (!t) continue;
      ops.push(create('item', uuid(), {
        name: t.name, trackingType: 'Consumable', baseUnit: t.baseUnit, conversions: t.conversions ?? [], safetyStock: null, trackExpiry: t.trackExpiry,
        defaultLocationId: spaceIds.get(t.defaultSpace) ?? null, tags: [t.group], note: null, templateKey: key,
      }));
    }
    return ops;
  },
};
