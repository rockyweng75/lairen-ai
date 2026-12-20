import { applyOp, emptyMaterialized, HlcClock, type Op } from '@home/shared';
import { lifeFetcher, lifePushes49, localInvoices, recallItems, setClaimed } from '../src/modules/life/data';
import { mutations, type Mutation } from '../src/data/mutations';
import type { SyncState } from '../src/data/sync';

jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` };
});

function device() {
  const m = emptyMaterialized();
  let seq = 0;
  const clock = new HlcClock('d', undefined, () => Date.now());
  return {
    get s(): SyncState { return { entities: m.entities }; },
    run(mu: Mutation | string) {
      if (typeof mu === 'string') throw new Error(mu);
      mu.ops.forEach((o, i) => applyOp(m, { ...o, id: `d-${seq + 1}-${i}`, device: 'd', seq: ++seq, hlc: clock.tick(), author: 'm' } as Op));
      return mu;
    },
  };
}
const c = (entity: string, entityId: string, fields: Record<string, unknown>) => ({ entity, entityId, kind: 'create' as const, fields });
function withInvoices() {
  const d = device();
  d.run({ label: 't', ops: [
    c('purchase', 'p1', { operationId: 'op1', date: '2026-08-12', store: '全聯', ownerUserId: null }), c('invoice', 'inv:AB00000444', { number: 'AB00000444', date: '2026-08-12', operationId: 'op1' }),
    c('purchase', 'p2', { operationId: 'op2', date: '2026-07-30', store: '家樂福', ownerUserId: 'dad' }), c('invoice', 'inv:CD00004444', { number: 'CD00004444', operationId: 'op2' }),
    c('purchase', 'p3', { operationId: 'op3', date: '2026-08-01', store: '7-11', ownerUserId: 'mom' }), c('invoice', 'inv:EF33334444', { number: 'EF33334444', operationId: 'op3' }),
  ] });
  return d;
}
const draw = { period: '11507', special: '12345678', grand: '87654321', first: ['11112222', '33334444', '55556666'], extraSixth: ['706'] };

describe('生活資訊 #49 App 資料', () => {
  it('發票對獎只用手機上的發票；個人帳的只在本人裝置對', () => {
    const d = withInvoices();
    expect(localInvoices(d.s, 'dad').map((i) => `${i.number}:${i.personal}`)).toEqual(['AB00000444:false', 'CD00004444:true']);
    expect(localInvoices(d.s, 'mom').map((i) => i.number)).toEqual(['AB00000444', 'EF33334444']);
    expect(localInvoices(d.s, 'dad')[1]).toMatchObject({ date: '2026-07-30', store: '家樂福', purchaseId: 'p2' });
  });
  it('中獎推播每期一次；已領獎不推；領獎期限前 14 天提醒', async () => {
    const d = withInvoices();
    await lifeFetcher.writeCache('invoice.draws', [draw]);
    const now = Date.parse('2026-09-26T09:00:00+08:00');
    const p = await lifePushes49(d.s, 'dad', now, new Set());
    expect(p.map((x) => `${x.id}|${x.title}`)).toEqual(['life.invoice.11507|發票中獎 2 張・共 $1,200']);
    expect(await lifePushes49(d.s, 'dad', now, new Set(['life.invoice.11507']))).toEqual([]);
    const late = await lifePushes49(d.s, 'dad', Date.parse('2026-12-25T09:00:00+08:00'), new Set(['life.invoice.11507']));
    expect(late.map((x) => x.id)).toEqual(['life.claim.11507']);
    await setClaimed(['inv:AB00000444', 'inv:CD00004444'], 'e1');
    expect(await lifePushes49(d.s, 'dad', now, new Set())).toEqual([]);
  });
  it('停班停課推播：同一次公告只推一次，內容變動才再推', async () => {
    const d = device();
    const sus = { active: true, updatedAt: null, entries: [{ county: '臺北市', text: '明天停止上班、停止上課。', status: 'stop' }] };
    await lifeFetcher.writeCache('suspension', sus);
    const now = Date.parse('2026-09-30T20:00:00+08:00');
    const p1 = await lifePushes49(d.s, 'dad', now, new Set());
    expect(p1.map((x) => x.title)).toEqual(['停班停課公告・1 縣市']);
    expect(await lifePushes49(d.s, 'dad', now, new Set())).toEqual([]);
    await lifeFetcher.writeCache('suspension', { ...sus, entries: [...sus.entries, { county: '新北市', text: '明天停止上班、停止上課。', status: 'stop' }] });
    expect((await lifePushes49(d.s, 'dad', now, new Set())).map((x) => x.title)).toEqual(['停班停課公告・2 縣市']);
  });
  it('回收比對用的物品：耗材名稱＋綁定條碼', () => {
    const d = device();
    const m = d.run(mutations.createConsumable({ name: '燕麥片', baseUnit: '包', conversions: [], safetyStock: null, trackExpiry: true, defaultLocationId: null, tags: [] }));
    d.run(mutations.bindBarcode('4710000123456', m.ids!.itemId, '包', null));
    expect(recallItems(d.s)).toEqual([{ id: m.ids!.itemId, name: '燕麥片', barcodes: ['4710000123456'] }]);
  });
});
