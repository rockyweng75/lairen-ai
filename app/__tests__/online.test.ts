import { applyOp, emptyMaterialized, HlcClock, type Op, type OnlineConfig } from '@home/shared';
import { confirmCard, photoReply, respond, understand, type OnlineModel } from '../src/data/assistant';
import { analysisSummary } from '../src/modules/ledger/analysis';
import { batchViews, itemViews } from '../src/modules/inventory/data';
import { mutations, type Mutation } from '../src/data/mutations';
import { callOnline } from '../src/data/onlineModel';
import type { SyncState } from '../src/data/sync';

jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` };
});
jest.mock('expo-image-manipulator', () => ({}));
jest.mock('../src/data/persist', () => ({ persist: { read: async () => null, write: async () => {} } }));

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
const today = '2026-11-16';
function home() {
  const d = device();
  d.run(mutations.createConsumable({ name: '牛奶', baseUnit: '瓶', conversions: [], safetyStock: null, trackExpiry: false, defaultLocationId: null, tags: [], initial: { quantity: 2, unit: '瓶', expiryDate: null, locationId: null } }));
  return d;
}
const cfg: OnlineConfig = { provider: 'gemini', apiKey: 'k', model: 'gemini-3.8-flash' };
const model = (out: string | Error): OnlineModel & { calls: { system: string; text: string }[] } => {
  const calls: { system: string; text: string }[] = [];
  return { config: cfg, calls, call: async (_c, r) => { calls.push({ system: r.system, text: r.text }); if (out instanceof Error) throw out; return out; } };
};

describe('線上模型：路由', () => {
  it('規則看得懂的句子不呼叫線上模型', async () => {
    const m = model('{"intent":"consume","item":"牛奶","quantity":1,"unit":"瓶"}');
    const d = home();
    d.run(mutations.createConsumable({ name: '衛生紙', baseUnit: '包', conversions: [], safetyStock: null, trackExpiry: false, defaultLocationId: null, tags: [], initial: { quantity: 5, unit: '包', expiryDate: null, locationId: null } }));
    expect(await understand('用了 2 包衛生紙', d.s, today, 'auto', null, 8000, m)).toMatchObject({ engine: 'rules', intent: { intent: 'consume', item: '衛生紙', quantity: 2 } });
    expect(await understand('喝掉一瓶牛奶', d.s, today, 'auto', null, 8000, m)).toMatchObject({ engine: 'rules' });
    expect(await understand('昨天在全聯買牛奶 65 元', d.s, today, 'auto', null, 8000, m)).toMatchObject({ engine: 'rules', intent: { intent: 'purchase', amount: 65 } });
    expect(m.calls).toHaveLength(0);
  });
  it('規則看不懂或缺必要欄位才呼叫線上模型，系統提示附上家裡的物品名稱', async () => {
    const m = model('{"intent":"consume","item":"牛奶","quantity":1,"unit":"瓶"}');
    const u = await understand('早餐配了點牛奶', home().s, today, 'auto', null, 8000, m);
    expect(u).toMatchObject({ engine: 'online', provider: 'Google Gemini', intent: { intent: 'consume', item: '牛奶' } });
    expect(m.calls).toHaveLength(1);
    expect(m.calls[0].system).toContain('牛奶');
    // 記採購缺金額：規則沒把握 → 線上
    await understand('買了牛奶', home().s, today, 'auto', null, 8000, m);
    expect(m.calls).toHaveLength(2);
  });
  it('#94 倉管上鎖且還沒解鎖：不把物品名稱送給線上模型', async () => {
    const m = model('{"intent":"consume","item":"牛奶","quantity":1,"unit":"瓶"}');
    await understand('早餐配了點牛奶', home().s, today, 'auto', null, 8000, m, { hidden: new Set(['inventory']) });
    expect(m.calls).toHaveLength(1);
    expect(m.calls[0].system).not.toContain('家裡登記的物品');
  });
  it('分析類問題交給線上判斷，維持同意流程', async () => {
    const m = model('{"intent":"needs_cloud"}');
    expect(await understand('這個月為什麼花這麼多', home().s, today, 'auto', null, 8000, m)).toMatchObject({ engine: 'online', intent: { intent: 'needs_cloud' } });
  });
  it('線上失敗或格式錯 → 退回內建規則並說明；只用規則時不呼叫線上', async () => {
    const s = home().s;
    expect(await understand('早餐配了點牛奶', s, today, 'auto', null, 8000, model(new Error('API 金鑰無效')))).toMatchObject({ engine: 'rules', note: 'API 金鑰無效' });
    expect(await understand('早餐配了點牛奶', s, today, 'auto', null, 8000, model('{"intent":"x"}'))).toMatchObject({ engine: 'rules', note: expect.stringContaining('不合格式') });
    const m = model('{}');
    await understand('早餐配了點牛奶', s, today, 'rules', null, 8000, m);
    expect(m.calls).toHaveLength(0);
  });
  it('分析問題：有線上模型時先徵求同意，彙總只含分類數字', () => {
    const d = home();
    d.run(mutations.addEntry({ type: 'Expense', amount: 1200, date: '2026-11-10', category: 'dining', paymentMethod: 'Cash', note: '秘密晚餐', source: 'Manual', sourceRefId: null }, null));
    const summary = analysisSummary(d.s, today);
    expect(summary).toContain('2026-11');
    expect(summary).toContain('1,200');
    expect(summary).not.toContain('秘密晚餐');
        const intent = { intent: 'needs_cloud', item: null, quantity: null, unit: null, amount: null, store: null, date: null, asset: null, eventType: null } as const;
    expect(respond(d.s, intent as never, today, { onlineProvider: 'Google Gemini', question: '這個月花太多嗎', summary }).consent).toMatchObject({ state: 'pending', summary });
    expect(respond(d.s, intent as never, today).consent).toBeUndefined();
  });
});

describe('照片辨識結果', () => {
  it('效期標籤 → 補效期卡片；確認後寫入最舊未填效期的批次並開啟效期追蹤', () => {
    const d = home();
    const r = photoReply(d.s, { kind: 'expiry', store: null, date: null, total: null, items: [], expiryDate: '2026-12-01', product: '牛奶 936ml' }, today);
    expect(r.card).toMatchObject({ kind: 'expiry', fields: { item: '牛奶', date: '2026-12-01' } });
    const c = confirmCard(d.s, r.card!, 'msg-p');
    if ('error' in c) throw new Error(c.error);
    d.run(c.mutation);
    const it = itemViews(d.s).find((i) => i.name === '牛奶')!;
    expect(it.trackExpiry).toBe(true);
    expect(batchViews(d.s, it.id)[0].expiryDate).toBe('2026-12-01');
  });
  it('收據帶出採購單草稿；商品給快速回覆；看不懂則請重拍', () => {
    const s = home().s;
    const rc = photoReply(s, { kind: 'receipt', store: '全聯', date: '2026-11-15', total: 199, items: [{ name: '洗衣精', quantity: 1, unit: null, amount: 199 }], expiryDate: null, product: null }, today);
    expect(rc.receipt?.items).toHaveLength(1);
    expect(rc.text).toContain('全聯');
    expect(photoReply(s, { kind: 'product', store: null, date: null, total: null, items: [], expiryDate: null, product: '牛奶' }, today).quick).toEqual(['牛奶還剩多少', '牛奶用完了', '買了牛奶']);
    expect(photoReply(s, { kind: 'unknown', store: null, date: null, total: null, items: [], expiryDate: null, product: null }, today).text).toContain('再試試');
  });
});

describe('callOnline 錯誤訊息', () => {
  const res = (status: number, body: unknown = {}) => (async () => ({ ok: status < 300, status, json: async () => body })) as unknown as typeof fetch;
  it('依狀態碼回中文訊息、成功時取出文字', async () => {
    await expect(callOnline(cfg, { system: 's', text: 't' }, 1000, res(401))).rejects.toThrow(/金鑰/);
    await expect(callOnline(cfg, { system: 's', text: 't' }, 1000, res(429))).rejects.toThrow(/額度|頻繁|稍後/);
    await expect(callOnline({ ...cfg, apiKey: '' }, { system: 's', text: 't' }, 1000, res(200))).rejects.toThrow();
    await expect(callOnline(cfg, { system: 's', text: 't' }, 1000, res(200, { candidates: [{ content: { parts: [{ text: 'OK' }] } }] }))).resolves.toBe('OK');
  });
});
