import { applyOp, DEFAULT_PET_PARTS, DEFAULT_PET_SCENE, emptyIntent, emptyMaterialized, HlcClock, type Op } from '@home/shared';
import { mutations, type Mutation } from '../src/data/mutations';
import { disabledModuleReply, onlineContext, respond } from '../src/data/assistant';
import { petModule } from '../src/modules/pet/module';
import { petMutations } from '../src/modules/pet/mutations';
import { vehicleModule } from '../src/modules/vehicle/module';
import { plansModule } from '../src/modules/plans/module';
import { activeBookings, bookingsOfRemovedMember } from '../src/modules/vehicle/data';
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

  it('成員移除：取消他還沒結束的共用車預約（過去、已取消、已還車、別人的不動）', () => {
    const d = home(['vehicle']);
    const b = (id: string, memberId: string, start: string, end: string, extra: Record<string, unknown> = {}) => ({ entity: 'vehicleBooking', entityId: id, kind: 'create' as const, fields: { vehicleId: 'v1', memberId, kind: 'Use', start, end, cancelled: false, returnedAt: null, ...extra } });
    d.run({ label: '預約', ops: [
      b('future', 'mom', '2026-12-30T09:00', '2026-12-30T12:00'),
      b('now', 'mom', '2026-12-24T09:00', '2026-12-24T18:00'),
      b('past', 'mom', '2026-12-01T09:00', '2026-12-01T12:00'),
      b('gone', 'mom', '2026-12-31T09:00', '2026-12-31T12:00', { cancelled: true }),
      b('back', 'mom', '2026-12-24T08:00', '2026-12-24T20:00', { returnedAt: '2026-12-24T10:00' }),
      b('dad', 'dad', '2026-12-30T13:00', '2026-12-30T15:00'),
    ] });
    expect(bookingsOfRemovedMember(d.s, 'mom', '2026-12-24T10:30').map((x) => x.id).sort()).toEqual(['future', 'now']);
    // 掛勾用現在時間：遠在未來的預約一定會被取消
    d.run({ label: '更遠', ops: [b('far', 'mom', '2099-01-01T09:00', '2099-01-01T12:00')] });
    expect(vehicleModule.onMemberRemoved!(d.s, 'mom')).toContainEqual({ entity: 'vehicleBooking', entityId: 'far', kind: 'patch', fields: { cancelled: true } });
    expect(vehicleModule.onMemberRemoved!(d.s, 'dad').map((o) => o.entityId)).not.toContain('far');
  });

  it('issue 165-B：車已出售、不再使用或刪除時，它的預約不提醒、不進行事曆（紀錄保留）', () => {
    const d = home(['vehicle']);
    d.run({ label: '預約', ops: [{ entity: 'vehicleBooking', entityId: 'b1', kind: 'create', fields: { vehicleId: 'v1', memberId: 'mom', kind: 'Use', start: '2099-01-01T09:00', end: '2099-01-01T12:00', cancelled: false } }] });
    expect(activeBookings(d.s).map((b) => b.id)).toEqual(['b1']);
    d.run({ label: '出售', ops: [{ entity: 'vehicle', entityId: 'v1', kind: 'patch', fields: { retired: 'sold' } }] });
    expect(activeBookings(d.s)).toEqual([]);
    d.run({ label: '恢復', ops: [{ entity: 'vehicle', entityId: 'v1', kind: 'patch', fields: { retired: null } }] });
    expect(activeBookings(d.s)).toHaveLength(1);
    d.run({ label: '刪除', ops: [{ entity: 'vehicle', entityId: 'v1', kind: 'delete', fields: {} }] });
    expect(activeBookings(d.s)).toEqual([]);
  });

  it('沒設定同步時移除成員也會跑模組掛勾（寵物、待辦負責人一起處理）', () => {
    const d = home(['pet', 'plans']);
    d.run({ label: '準備', ops: [
      { entity: 'pet', entityId: 'mom', kind: 'create', fields: { name: '糰子' } },
      { entity: 'planEvent', entityId: 't1', kind: 'create', fields: { kind: 'Todo', title: '倒垃圾', startDate: '2026-12-30', assignees: ['mom'] } },
    ] });
    const m = mutations.removeMember(d.s, 'mom');
    expect(m.ops.map((o) => `${o.entity}:${o.entityId}:${o.kind}`)).toEqual(expect.arrayContaining(['member:mom:delete', 'pet:mom:delete', 'planEvent:t1:patch']));
  });

  it('成員移除：行程負責人與掌廚名單拿掉他；只指派給他的改成全家', () => {
    const d = home(['plans']);
    const ev = (id: string, assignees: string[]) => ({ entity: 'planEvent', entityId: id, kind: 'create' as const, fields: { kind: 'Todo', title: id, startDate: '2026-12-30', assignees } });
    d.run({ label: '計劃', ops: [ev('onlyMom', ['mom']), ev('both', ['mom', 'dad']), ev('dadOnly', ['dad']), ev('all', []),
      { entity: 'mealSettings', entityId: 'household', kind: 'create', fields: { cooks: ['mom', 'dad'] } }] });
    const ops = plansModule.onMemberRemoved!(d.s, 'mom');
    expect(ops).toEqual(expect.arrayContaining([
      { entity: 'planEvent', entityId: 'onlyMom', kind: 'patch', fields: { assignees: [] } },
      { entity: 'planEvent', entityId: 'both', kind: 'patch', fields: { assignees: ['dad'] } },
      { entity: 'mealSettings', entityId: 'household', kind: 'patch', fields: { cooks: ['dad'] } },
    ]));
    expect(ops).toHaveLength(3);
    expect(plansModule.onMemberRemoved!(d.s, 'kid')).toEqual([]);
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
