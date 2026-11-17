import { ITEM_TEMPLATES } from '@home/shared';
import { assistantModeFor, DEFAULT_ACCESS, syncSetupTarget, deviceModelEnabled } from '../src/data/access';
import { mutations } from '../src/data/mutations';

jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` };
});

describe('首次設定：資料存取設定', () => {
  it('預設：只存在這支手機、權限用到時再問、只在手機上處理、不允許線上模型', () => {
    expect(DEFAULT_ACCESS).toEqual({ storage: 'local', camera: false, notifications: false, photos: false, aiLocal: true, aiOnline: false });
  });
  it('選雲端硬碟或自架服務，完成後導到同步設定；只存在手機不導', () => {
    expect(syncSetupTarget('local')).toBeNull();
    expect(syncSetupTarget('gdrive')).toBe('/household?setup=drive');
    expect(syncSetupTarget('relay')).toBe('/household?setup=relay');
  });
  it('AI 兩個都關＝只用內建規則；其餘自動', () => {
    expect(assistantModeFor({ aiLocal: true, aiOnline: false })).toBe('auto');
    expect(assistantModeFor({ aiLocal: false, aiOnline: true })).toBe('auto');
    expect(assistantModeFor({ aiLocal: false, aiOnline: false })).toBe('rules');
  });
  it('手機上的模型：沒設定過（舊版）時照用，明確關閉才不用', () => {
    expect(deviceModelEnabled(null)).toBe(true);
    expect(deviceModelEnabled({})).toBe(true);
    expect(deviceModelEnabled({ aiLocal: false })).toBe(false);
  });
  it('存取設定不寫進變更紀錄', () => {
    const m = mutations.createHousehold({ name: '甜蜜的家', memberId: 'm1', displayName: '爸爸', modules: [], spaces: ['廚房'], items: [], devices: {} });
    const json = JSON.stringify(m.ops);
    expect(json).not.toMatch(/storage|aiLocal|aiOnline|camera/);
  });
});

describe('首次設定：72 項範本建立物品', () => {
  it('全選 72 項：都建立成耗材，預設空間有選才連結，換算與效期照範本', () => {
    const m = mutations.createHousehold({ name: '甜蜜的家', memberId: 'm1', displayName: '爸爸', modules: [], spaces: ['廚房', '浴室'], items: ITEM_TEMPLATES.map((x) => x.key), devices: {} });
    const items = m.ops.filter((o) => o.entity === 'item' && o.kind === 'create');
    expect(items).toHaveLength(72);
    const f = (o: (typeof m.ops)[number]) => o.fields as Record<string, unknown>;
    const loc = new Map(m.ops.filter((o) => o.entity === 'location').map((o) => [f(o).name, o.entityId]));
    const tissue = items.find((o) => f(o).templateKey === 'tissue')!;
    expect(tissue.fields).toMatchObject({ name: '衛生紙', baseUnit: '包', trackExpiry: false, defaultLocationId: null, tags: ['日用品'] });
    const soy = items.find((o) => f(o).templateKey === 'soy-sauce')!;
    expect(soy.fields).toMatchObject({ trackExpiry: true, defaultLocationId: loc.get('廚房'), tags: ['調味料'] });
  });
});
