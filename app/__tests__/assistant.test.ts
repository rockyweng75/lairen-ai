import { applyOp, emptyMaterialized, HlcClock, type Op } from '@home/shared';
import { cardEffects, confirmCard, respond, understand, type Card, type LocalModel } from '../src/data/assistant';
import { itemViews } from '../src/modules/inventory/data';
import { entryViews } from '../src/modules/ledger/data';
import { mutations, type Mutation } from '../src/data/mutations';
import { liveRows, type SyncState } from '../src/data/sync';

jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` };
});

function device() {
  const m = emptyMaterialized();
  let seq = 0;
  let t = 1_763_000_000_000;
  const clock = new HlcClock('d', undefined, () => (t += 10));
  return {
    get s(): SyncState { return { entities: m.entities }; },
    run<T extends Mutation | string>(mu: T): Exclude<T, string> {
      if (typeof mu === 'string') throw new Error(mu);
      (mu as Mutation).ops.forEach((o, i) => applyOp(m, { ...o, id: `d-${seq + 1}-${i}`, device: 'd', seq: ++seq, hlc: clock.tick(), author: 'm' } as Op));
      return mu as Exclude<T, string>;
    },
  };
}
const today = '2026-11-13';
function home() {
  const d = device();
  d.run(mutations.createConsumable({ name: '衛生紙', baseUnit: '包', conversions: [{ unitName: '箱', factorToBase: 72 }], safetyStock: 6, trackExpiry: false, defaultLocationId: null, tags: [], initial: { quantity: 4, unit: '包', expiryDate: null, locationId: null } }));
  d.run(mutations.createAsset({ name: '客廳冷氣', tags: [], locationId: null, serialNumber: null, purchaseDate: null, warrantyUntil: null }));
  return d;
}
const fake = (text: string, opts: { available?: boolean; delay?: number; error?: string } = {}): LocalModel => ({
  available: async () => opts.available ?? true,
  generate: () => new Promise((r) => setTimeout(() => r({ text, error: opts.error ?? null }), opts.delay ?? 0)),
});

describe('助手：引擎路由', () => {
  it('本機 Gemini 輸出合格 → 使用本機結果', async () => {
    const u = await understand('用了兩包衛生紙', home().s, today, 'auto', fake('```json\n{"intent":"consume","item":"衛生紙","quantity":2,"unit":"包"}\n```'));
    expect(u).toMatchObject({ engine: 'local', intent: { intent: 'consume', item: '衛生紙', quantity: 2 } });
  });
  it('本機輸出不合格式、逾時、錯誤或未下載 → 退回內建規則並說明原因', async () => {
    const s = home().s;
    expect(await understand('用了 2 包衛生紙', s, today, 'auto', fake('{"intent":"use"}'))).toMatchObject({ engine: 'rules', note: expect.stringContaining('不合格式'), intent: { intent: 'consume', item: '衛生紙' } });
    expect(await understand('用了 2 包衛生紙', s, today, 'auto', fake('{}', { delay: 50 }), 10)).toMatchObject({ engine: 'rules', note: '本機逾時（> 0.01 秒）' });
    expect(await understand('用了 2 包衛生紙', s, today, 'auto', fake('', { error: 'quota' }))).toMatchObject({ engine: 'rules', note: '本機模型發生錯誤' });
    expect(await understand('用了 2 包衛生紙', s, today, 'auto', fake('', { available: false }))).toMatchObject({ engine: 'rules', note: '本機模型尚未可用' });
    expect(await understand('用了 2 包衛生紙', s, today, 'rules', fake('{"intent":"consume","item":"x"}'))).toMatchObject({ engine: 'rules', note: undefined });
  });
});

describe('助手：回覆與確認卡片', () => {
  it('查庫存直接回答，不產生卡片', () => {
    const r = respond(home().s, { intent: 'query_stock', item: '衛生紙', quantity: null, unit: null, amount: null, store: null, date: null, asset: null, eventType: null }, today);
    expect(r.card).toBeUndefined();
    expect(r.text).toContain('衛生紙還有 4 包');
    expect(r.text).toContain('低於安全存量 6 包');
  });

  it('採購：缺金額擋下；確認後入庫、劃掉清單、記帳，並記錄來源對話', () => {
    const d = home();
    const tp = itemViews(d.s).find((i) => i.name === '衛生紙')!;
    d.run(mutations.addShopping({ itemId: tp.id, name: '衛生紙', quantity: 1, unit: '箱' }));
    const card = respond(d.s, { intent: 'purchase', item: '衛生紙', quantity: 1, unit: '箱', amount: null, store: '好市多', date: null, asset: null, eventType: null }, today).card!;
    expect(confirmCard(d.s, card, 'msg-1')).toEqual({ field: 'amount', error: '請輸入金額' });
    const filled: Card = { ...card, fields: { ...card.fields, amount: '589' } };
    expect(cardEffects(d.s, filled)).toEqual(['入庫 1 箱（72 包）', '劃掉採購清單「衛生紙」', '記帳 NT$ 589（日用品）']);
    const r = confirmCard(d.s, filled, 'msg-1');
    if ('error' in r) throw new Error(r.error);
    d.run(r.mutation);
    expect(itemViews(d.s).find((i) => i.name === '衛生紙')!.stock).toBe(76);
    expect(entryViews(d.s, 'm', () => null)[0]).toMatchObject({ amount: 589, category: 'daily' });
    expect(liveRows<{ status: string }>(d.s, 'shopping').every((x) => x.status === 'Bought')).toBe(true);
    expect(liveRows<{ sourceMessageId: string | null; type: string }>(d.s, 'transaction').filter((x) => x.type === 'In').some((x) => x.sourceMessageId === 'msg-1')).toBe(true);
  });

  it('使用與丟棄扣庫存；不存在的物品或單位擋下', () => {
    const d = home();
    const use = respond(d.s, { intent: 'consume', item: '衛生紙', quantity: 2, unit: '包', amount: null, store: null, date: null, asset: null, eventType: null }, today).card!;
    const r = confirmCard(d.s, use, 'm2');
    if ('error' in r) throw new Error(r.error);
    d.run(r.mutation);
    expect(itemViews(d.s).find((i) => i.name === '衛生紙')!.stock).toBe(2);
    expect(confirmCard(d.s, { ...use, fields: { ...use.fields, item: '牙膏' } }, 'm3')).toEqual({ field: 'item', error: '家裡沒有登記「牙膏」' });
    expect(confirmCard(d.s, { ...use, fields: { ...use.fields, unit: '串' } }, 'm3')).toMatchObject({ field: 'unit' });
  });

  it('設備保養：花費同步記入家計簿「居家維護」', () => {
    const d = home();
    const card = respond(d.s, { intent: 'asset_event', item: null, quantity: null, unit: null, amount: 1800, store: null, date: null, asset: '冷氣', eventType: 'maintenance' }, today).card!;
    expect(card.fields.item).toBe('客廳冷氣');
    const r = confirmCard(d.s, card, 'm4');
    if ('error' in r) throw new Error(r.error);
    d.run(r.mutation);
    expect(entryViews(d.s, 'm', () => null)[0]).toMatchObject({ amount: 1800, category: 'home', source: 'Repair' });
    expect(liveRows<{ sourceMessageId: string }>(d.s, 'assetEvent')[0].sourceMessageId).toBe('m4');
  });

  it('分析類與無關問題不產生卡片', () => {
    const s = home().s;
    expect(respond(s, { intent: 'needs_cloud', item: null, quantity: null, unit: null, amount: null, store: null, date: null, asset: null, eventType: null }, today).link?.href).toBe('/ledger/report');
    expect(respond(s, { intent: 'unknown', item: null, quantity: null, unit: null, amount: null, store: null, date: null, asset: null, eventType: null }, today).text).toContain('查庫存');
  });

  it('「衛生紙上週用完了」：全部用完、記錄用完日並加入採購清單', () => {
    const d = home();
    const card = respond(d.s, { intent: 'consume', item: '衛生紙', quantity: null, unit: null, amount: null, store: null, date: '2026-11-06', asset: null, eventType: null, allUsed: true }, today).card!;
    expect(card.fields).toMatchObject({ quantity: '4', date: '2026-11-06' });
    expect(cardEffects(d.s, card)).toEqual(['全部用完（4 包），用完日 2026/11/06', '加入採購清單']);
    const r = confirmCard(d.s, card, 'm5');
    if ('error' in r) throw new Error(r.error);
    d.run(r.mutation);
    expect(itemViews(d.s).find((i) => i.name === '衛生紙')!.stock).toBe(0);
    expect(liveRows<{ occurredOn: string; type: string }>(d.s, 'transaction').find((x) => x.type === 'Use')!.occurredOn).toBe('2026-11-06');
    expect(liveRows<{ status: string }>(d.s, 'shopping').filter((x) => x.status === 'Pending')).toHaveLength(1);
  });
});
