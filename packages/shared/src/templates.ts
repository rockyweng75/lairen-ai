/** 第一次使用的空間與物品範本（data-model「第一次使用」） */
export const SPACE_TEMPLATES = ['客廳', '廚房', '浴室', '主臥室', '次臥室', '陽台', '儲藏室', '玄關', '書房'] as const;

export interface ItemTemplate {
  key: string;
  name: string;
  group: '日用品' | '食品' | '設備耗材';
  baseUnit: string;
  conversions?: Array<{ unitName: string; factorToBase: number }>;
  defaultSpace: string;
  trackExpiry: boolean;
}

export const ITEM_TEMPLATES: readonly ItemTemplate[] = [
  { key: 'tissue', name: '衛生紙', group: '日用品', baseUnit: '包', conversions: [{ unitName: '串', factorToBase: 12 }, { unitName: '箱', factorToBase: 72 }], defaultSpace: '儲藏室', trackExpiry: false },
  { key: 'detergent', name: '洗衣精', group: '日用品', baseUnit: '瓶', defaultSpace: '陽台', trackExpiry: false },
  { key: 'dish-soap', name: '洗碗精', group: '日用品', baseUnit: '瓶', defaultSpace: '廚房', trackExpiry: false },
  { key: 'shampoo', name: '洗髮精', group: '日用品', baseUnit: '瓶', defaultSpace: '浴室', trackExpiry: false },
  { key: 'toothpaste', name: '牙膏', group: '日用品', baseUnit: '條', defaultSpace: '浴室', trackExpiry: false },
  { key: 'garbage-bag', name: '垃圾袋', group: '日用品', baseUnit: '捲', defaultSpace: '廚房', trackExpiry: false },
  { key: 'rice', name: '白米', group: '食品', baseUnit: '包', defaultSpace: '廚房', trackExpiry: true },
  { key: 'eggs', name: '雞蛋', group: '食品', baseUnit: '顆', conversions: [{ unitName: '盒', factorToBase: 10 }], defaultSpace: '廚房', trackExpiry: true },
  { key: 'milk', name: '鮮奶', group: '食品', baseUnit: '瓶', defaultSpace: '廚房', trackExpiry: true },
  { key: 'noodles', name: '泡麵', group: '食品', baseUnit: '包', conversions: [{ unitName: '袋', factorToBase: 5 }, { unitName: '箱', factorToBase: 30 }], defaultSpace: '儲藏室', trackExpiry: true },
  { key: 'water', name: '礦泉水', group: '食品', baseUnit: '瓶', conversions: [{ unitName: '箱', factorToBase: 24 }], defaultSpace: '儲藏室', trackExpiry: true },
  { key: 'ac-filter', name: '冷氣濾網', group: '設備耗材', baseUnit: '片', defaultSpace: '儲藏室', trackExpiry: false },
  { key: 'water-filter', name: '淨水器濾心', group: '設備耗材', baseUnit: '支', defaultSpace: '廚房', trackExpiry: false },
  { key: 'battery-aa', name: '三號電池', group: '設備耗材', baseUnit: '顆', conversions: [{ unitName: '排', factorToBase: 4 }], defaultSpace: '儲藏室', trackExpiry: false },
  { key: 'bulb', name: '燈泡', group: '設備耗材', baseUnit: '顆', defaultSpace: '儲藏室', trackExpiry: false },
];

export const ONBOARDING_TASK_KEYS = ['household', 'spaces', 'itemQty', 'carrier', 'invite'] as const;
export type OnboardingTaskKey = (typeof ONBOARDING_TASK_KEYS)[number];
export const ONBOARDING_TASK_LABEL: Record<OnboardingTaskKey, string> = {
  household: '建立你的家', spaces: '設定家裡的空間', itemQty: '填寫常用物品的數量', carrier: '設定手機條碼載具', invite: '邀請家人加入',
};
