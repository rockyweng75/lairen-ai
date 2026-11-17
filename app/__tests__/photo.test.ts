import { applyOp, emptyMaterialized, HlcClock, type OnlineConfig, type OnlineRequest, type Op } from '@home/shared';
import { itemViews } from '../src/data/inventory';
import { mutations, type Mutation } from '../src/data/mutations';
import { analyzePhoto, type PhotoDeps } from '../src/data/photoPipeline';
import type { SyncState } from '../src/data/sync';

jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` };
});

function device() {
  const m = emptyMaterialized();
  let seq = 0;
  let t = Date.parse('2026-11-16T02:00:00Z');
  const clock = new HlcClock('d', undefined, () => (t += 10));
  return {
    get s(): SyncState { return { entities: m.entities }; },
    run(mu: Mutation | string) {
      if (typeof mu === 'string') throw new Error(mu);
      mu.ops.forEach((o, i) => applyOp(m, { ...o, id: `d-${seq + 1}-${i}`, device: 'd', seq: ++seq, hlc: clock.tick(), author: 'mom' } as Op));
      return mu;
    },
  };
}
const today = '2026-11-16';
const LEFT = `AB1234567811511131234${'00000104'}${'00000111'}00000000${'12345678'}${'A'.repeat(24)}:**********:1:2:1:鮮奶936ml:1:95`;
const RIGHT = '**可樂:1:49';

function deps(over: Partial<PhotoDeps> & { reply?: string } = {}) {
  const calls: OnlineRequest[] = [];
  const photo = jest.fn(async () => ({ mimeType: 'image/jpeg', base64: 'xx' }));
  const d: PhotoDeps = {
    scanCodes: async () => [],
    recognizeText: async () => null,
    online: over.reply !== undefined ? { config: { provider: 'openai' } as unknown as OnlineConfig, call: async (_c, r) => { calls.push(r); return over.reply!; } } : null,
    photoForModel: photo,
    ...over,
  };
  return { d, calls, photo };
}

function setup() {
  const h = device();
  h.run(mutations.createConsumable({ name: '鮮奶', baseUnit: '瓶', conversions: [], safetyStock: null, trackExpiry: true, defaultLocationId: null, tags: [], initial: { quantity: 1, unit: '瓶', expiryDate: null, locationId: null } }));
  const milk = itemViews(h.s)[0];
  h.run(mutations.bindBarcode('4710088432018', milk.id, '瓶', null));
  return h;
}

describe('助手照片分層辨識', () => {
  it('讀到電子發票 QR：交給掃描頁，不辨識文字也不連網', async () => {
    const h = setup();
    const ocr = jest.fn(async () => '有效日期 2026.12.01');
    const { d, calls } = deps({ scanCodes: async () => [{ type: 'qr', data: RIGHT }, { type: 'qr', data: LEFT }], recognizeText: ocr, reply: '{}' });
    expect(await analyzePhoto(h.s, 'file://a.jpg', today, d)).toEqual({ kind: 'invoice', codes: [LEFT, RIGHT] });
    expect(ocr).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);
  });

  it('條碼＋效期文字：補效期卡片帶入綁定的物品，標示手機上辨識', async () => {
    const h = setup();
    const { d, calls, photo } = deps({ scanCodes: async () => [{ type: 'ean13', data: '4710088432018' }], recognizeText: async () => '製造日期 2026.11.10\n有效日期 2026.11.24', reply: '{}' });
    const r = await analyzePhoto(h.s, 'file://a.jpg', today, d);
    expect(r.kind).toBe('reply');
    if (r.kind !== 'reply') return;
    expect(r.layer).toBe('ocr');
    expect(r.message).toMatchObject({ engine: 'device', note: '文字辨識，沒有傳送資料', card: { kind: 'expiry', fields: { item: '鮮奶', date: '2026-11-24' } } });
    expect(calls).toHaveLength(0);
    expect(photo).not.toHaveBeenCalled();
  });

  it('只有已綁定的條碼：快速回覆', async () => {
    const h = setup();
    const { d } = deps({ scanCodes: async () => [{ type: 'ean13', data: '4710088432018' }] });
    const r = await analyzePhoto(h.s, 'file://a.jpg', today, d);
    expect(r).toMatchObject({ kind: 'reply', layer: 'code', message: { engine: 'device', quick: ['鮮奶還剩多少', '鮮奶用完了', '買了鮮奶'] } });
  });

  it('收據：只送辨識出的文字給線上模型，不送照片', async () => {
    const h = setup();
    const text = '全聯福利中心\n鮮乳 936ml 95\n衛生紙 219\n合計 314';
    const reply = JSON.stringify({ kind: 'receipt', store: '全聯', date: '2026-11-16', total: 314, items: [{ name: '鮮奶', quantity: 1, unit: '瓶', amount: 95 }, { name: '衛生紙', quantity: 1, unit: '串', amount: 219 }], expiryDate: null, product: null });
    const { d, calls, photo } = deps({ recognizeText: async () => text, reply });
    const r = await analyzePhoto(h.s, 'file://a.jpg', today, d, 'OpenAI');
    expect(r).toMatchObject({ kind: 'reply', layer: 'text', message: { engine: 'online', provider: 'OpenAI', note: '已傳送辨識出的文字，沒有傳送照片', receipt: { store: '全聯', total: 314 } } });
    expect(calls).toHaveLength(1);
    expect(calls[0].text).toBe(text);
    expect(calls[0].image).toBeUndefined();
    expect(photo).not.toHaveBeenCalled();
  });

  it('以上都不行且線上模型已開啟：才送照片，並標示送出了照片', async () => {
    const h = setup();
    const { d, calls, photo } = deps({ recognizeText: async () => '936ml 冷藏', reply: JSON.stringify({ kind: 'product', product: '鮮奶', store: null, date: null, total: null, items: [], expiryDate: null }) });
    const r = await analyzePhoto(h.s, 'file://a.jpg', today, d);
    expect(r).toMatchObject({ kind: 'reply', layer: 'photo', message: { engine: 'online', note: '已傳送照片（縮小到 768 寬）' } });
    expect(photo).toHaveBeenCalledTimes(1);
    expect(calls[0].image).toBeDefined();
  });

  it('沒有線上模型：依讀到的內容提示，不送任何資料', async () => {
    const h = setup();
    expect(await analyzePhoto(h.s, 'u', today, deps({ scanCodes: async () => [{ type: 'ean13', data: '4710088412345' }] }).d)).toMatchObject({ kind: 'needsOnline', message: { link: { href: '/scan' } } });
    const receipt = await analyzePhoto(h.s, 'u', today, deps({ recognizeText: async () => '小計 95\n鮮乳 95\n合計 95' }).d);
    expect(receipt.kind === 'needsOnline' && receipt.message.text).toContain('只會傳送辨識出的文字');
    const none = await analyzePhoto(h.s, 'u', today, deps().d);
    expect(none).toMatchObject({ kind: 'needsOnline' });
    // 辨識失敗不會讓流程中斷
    const broken = await analyzePhoto(h.s, 'u', today, deps({ scanCodes: async () => { throw new Error('x'); }, recognizeText: async () => { throw new Error('y'); } }).d);
    expect(broken.kind).toBe('needsOnline');
  });
});
