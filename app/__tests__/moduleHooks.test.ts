import { applyOp, DEFAULT_PET_PARTS, DEFAULT_PET_SCENE, emptyIntent, emptyMaterialized, HlcClock, type Op } from '@home/shared';
import type { Mutation } from '../src/data/mutations';
import { disabledModuleReply, onlineContext, respond } from '../src/data/assistant';
import { petModule } from '../src/modules/pet/module';
import { petMutations } from '../src/modules/pet/mutations';
import type { SyncState } from '../src/data/sync';

jest.mock('../src/data/persist', () => ({ persist: { read: async () => null, write: async () => {} } }));
jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` };
});

function home(modules: string[]) {
  const m = emptyMaterialized();
  let seq = 0;
  const clock = new HlcClock('d', undefined, () => Date.parse('2026-12-19T02:00:00Z') + seq);
  const d = {
    get s(): SyncState { return { entities: m.entities }; },
    run(mu: Mutation | string) {
      if (typeof mu === 'string') throw new Error(mu);
      mu.ops.forEach((o, i) => applyOp(m, { ...o, id: `d-${seq + 1}-${i}`, device: 'd', seq: ++seq, hlc: clock.tick(), author: 'mom' } as Op));
    },
  };
  d.run({ label: '家', ops: [
    ...modules.map((k) => ({ entity: 'module', entityId: k, kind: 'create' as const, fields: { key: k, isEnabled: true } })),
    { entity: 'member', entityId: 'mom', kind: 'create', fields: { displayName: '媽媽', role: 'Admin' } },
    { entity: 'item', entityId: 'i1', kind: 'create', fields: { name: '衛生紙', trackingType: 'Consumable', baseUnit: '包' } },
    { entity: 'vehicle', entityId: 'v1', kind: 'create', fields: { name: '家用車', kind: 'Car' } },
  ] });
  return d;
}

describe('模組掛勾（issue 249）', () => {
  it('成員移除：寵物模組回傳軟刪除自己的寵物；沒有寵物時不產生紀錄', () => {
    const d = home(['inventory', 'pet']);
    expect(petModule.onMemberRemoved!(d.s, 'mom')).toEqual([]);
    d.run(petMutations.savePet(d.s, 'mom', { name: '糰子', parts: DEFAULT_PET_PARTS, scene: DEFAULT_PET_SCENE }, 1));
    expect(petModule.onMemberRemoved!(d.s, 'mom')).toEqual([{ entity: 'pet', entityId: 'mom', kind: 'delete' }]);
  });

  it('線上 AI 只附帶模組宣告的名稱；上鎖的模組不送；沒宣告的模組（寵物）不送', () => {
    const d = home(['inventory', 'vehicle', 'pet']);
    d.run(petMutations.savePet(d.s, 'mom', { name: '糰子', parts: DEFAULT_PET_PARTS, scene: DEFAULT_PET_SCENE }, 1));
    const all = onlineContext(d.s, () => true);
    expect(all).toContain('家裡登記的物品：衛生紙');
    expect(all).toContain('家裡的車：家用車');
    expect(all).not.toContain('糰子');
    const locked = onlineContext(d.s, (m) => m !== 'inventory');
    expect(locked).not.toContain('衛生紙');
    expect(locked).toContain('家用車');
  });

  it('意圖所屬模組停用時不回應（開畫面與不涉及模組的意圖照常）', () => {
    const d = home(['inventory']);
    const enabled = (m: string) => m === 'inventory';
    expect(disabledModuleReply({ ...emptyIntent('ledger_entry'), amount: 120 }, enabled)?.text).toBe('家計簿模組沒有開啟，可以到家庭與設定開啟。');
    expect(respond(d.s, { ...emptyIntent('vehicle_event'), amount: 1200 }, '2026-12-19', { enabled }).text).toBe('車輛管理模組沒有開啟，可以到家庭與設定開啟。');
    expect(disabledModuleReply(emptyIntent('purchase'), enabled)).toBeNull();
    expect(disabledModuleReply(emptyIntent('tool'), enabled)).toBeNull();
    expect(disabledModuleReply({ ...emptyIntent('navigate'), target: 'ledger' }, enabled)).toBeNull();
  });

  it('說明只列啟用模組的 assistHelp', () => {
    const d = home(['inventory']);
    const text = respond(d.s, emptyIntent('unknown'), '2026-12-19', { enabled: (m) => m === 'inventory' }).text ?? '';
    expect(text).toContain('查庫存');
    expect(text).not.toContain('加油');
    expect(text).toContain('開畫面或小工具');
  });
});
