import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { auth, createApp, register, resetDatabase } from './helpers';

let app: INestApplication;
const http = () => request(app.getHttpServer());

beforeAll(async () => {
  await resetDatabase();
  ({ app } = await createApp());
});
afterAll(async () => {
  await app.close();
});

async function household(name = '測試家') {
  const u = await register(app, '爸爸');
  await http().post('/households').set(auth(u.accessToken)).send({ name }).expect(201);
  const h = auth(u.accessToken);
  return { u, h };
}

describe('第一次使用', () => {
  it('範本建立第一層位置與數量 0 的物品；食品預設追蹤效期；填數量建立批次與安全存量', async () => {
    const { h } = await household();
    expect((await http().post('/onboarding/templates').set(h).send({ spaces: [], items: [] }).expect(400)).body.errors.spaces[0]).toBe('至少選一個空間');
    const r = await http().post('/onboarding/templates').set(h).send({ spaces: ['廚房', '儲藏室', '我的工作室'], items: ['tissue', 'rice'] }).expect(201);
    expect(r.body.items).toHaveLength(2);
    // 重送不重複建立
    await http().post('/onboarding/templates').set(h).send({ spaces: ['廚房'], items: ['tissue'] }).expect(201);
    const locs = (await http().get('/locations').set(h)).body;
    expect(locs.map((l: { name: string }) => l.name)).toEqual(['廚房', '儲藏室', '我的工作室']);
    const items = (await http().get('/items').set(h)).body;
    expect(items).toHaveLength(2);
    const rice = items.find((i: { name: string }) => i.name === '白米');
    const tissue = items.find((i: { name: string }) => i.name === '衛生紙');
    expect(rice).toMatchObject({ trackExpiry: true, stock: 0, defaultLocationId: locs[0].id });
    expect(tissue.conversions).toEqual([{ unitName: '串', factorToBase: 12 }, { unitName: '箱', factorToBase: 72 }]);

    const tasks = (await http().post('/onboarding/quantities').set(h).send({ items: [{ itemId: tissue.id, quantity: 9 }] }).expect(201)).body;
    expect(tasks.done).toEqual(expect.arrayContaining(['household', 'spaces', 'itemQty']));
    const after = (await http().get(`/items/${tissue.id}`).set(h)).body;
    expect(after).toMatchObject({ stock: 9, safetyStock: 4 });
    expect(after.batches).toHaveLength(1);
    await http().patch('/onboarding/tasks').set(h).send({ hidden: true }).expect(200);
    expect((await http().get('/onboarding/tasks').set(h)).body.hidden).toBe(true);
  });
});

describe('位置樹', () => {
  it('4 層、防循環、同層不重複、刪除規則與復原', async () => {
    const { h } = await household();
    const mk = async (name: string, parentId: string | null = null) => (await http().post('/locations').set(h).send({ id: randomUUID(), name, parentId }).expect(201)).body.id as string;
    const a = await mk('客廳');
    const b = await mk('電視櫃', a);
    const c = await mk('左抽屜', b);
    const d = await mk('小盒子', c);
    expect((await http().post('/locations').set(h).send({ name: '太深', parentId: d }).expect(400)).body.title).toBe('位置最多 4 層');
    expect((await http().post('/locations').set(h).send({ name: '客廳' }).expect(400)).body.errors.name[0]).toBe('同一層已經有這個名稱');
    expect((await http().patch(`/locations/${b}`).set(h).send({ parentId: c }).expect(400)).body.title).toBe('不能搬到自己或底下的位置');
    const kitchen = await mk('廚房');
    await http().patch(`/locations/${c}`).set(h).send({ parentId: kitchen }).expect(200);

    // 有子位置不能刪
    expect((await http().delete(`/locations/${c}`).set(h).expect(409)).body.title).toMatch('底下還有其他位置');
    // 有物品需選搬移目標
    const item = (await http().post('/items').set(h).send({ trackingType: 'Consumable', name: '電池', baseUnit: '顆', initial: { quantity: 4, unit: '顆', locationId: d } }).expect(201)).body;
    const res = await http().delete(`/locations/${d}`).set(h).expect(409);
    expect(res.body.type).toBe('location-has-items');
    expect((await http().delete(`/locations/${d}?moveItemsTo=${a}`).set(h).expect(200)).body.moved).toBe(1);
    const detail = (await http().get(`/items/${item.id}`).set(h)).body;
    expect(detail.batches[0].locationId).toBe(a);
    await http().post(`/locations/${d}/restore`).set(h).expect(204);
    expect((await http().get('/locations').set(h)).body.some((l: { id: string }) => l.id === d)).toBe(true);
  });
});

describe('物品與庫存', () => {
  it('單位換算入庫、FEFO 扣量、庫存不足、復原、重送冪等', async () => {
    const { h } = await household();
    const id = randomUUID();
    const created = await http()
      .post('/items')
      .set(h)
      .send({
        id, trackingType: 'Consumable', name: '衛生紙', baseUnit: '包', tags: ['日用品'], trackExpiry: true, safetyStock: 24,
        conversions: [{ unitName: '串', factorToBase: 12 }, { unitName: '箱', factorToBase: 72 }],
        initial: { quantity: 1, unit: '箱', expiryDate: '2027-06-01' },
      })
      .expect(201);
    expect(created.body.stock).toBe(72);
    // 重送同一個 id 不重複
    await http().post('/items').set(h).send({ id, trackingType: 'Consumable', name: '衛生紙', baseUnit: '包' }).expect(201);
    expect((await http().get('/items?q=日用').set(h)).body).toHaveLength(1);

    await http().post(`/items/${id}/transactions`).set(h).send({ type: 'In', quantity: 2, unit: '串', expiryDate: '2027-01-01' }).expect(201);
    await http().post(`/items/${id}/transactions`).set(h).send({ type: 'In', quantity: 6, unit: '包' }).expect(201); // 未填效期
    let d = (await http().get(`/items/${id}`).set(h)).body;
    expect(d.stock).toBe(102);

    const useId = randomUUID();
    await http().post(`/items/${id}/transactions`).set(h).send({ id: useId, type: 'Use', quantity: 30, unit: '包' }).expect(201);
    await http().post(`/items/${id}/transactions`).set(h).send({ id: useId, type: 'Use', quantity: 30, unit: '包' }).expect(201); // 重送
    d = (await http().get(`/items/${id}`).set(h)).body;
    expect(d.stock).toBe(72);
    const byExpiry = Object.fromEntries(d.batches.map((b: { expiryDate: string | null; remaining: number }) => [b.expiryDate ?? 'none', b.remaining]));
    // 最早到期（2027-01-01，24 包）先扣完，再扣 2027-06-01 的 6 包
    expect(byExpiry).toEqual({ '2027-06-01': 66, none: 6 });

    const short = await http().post(`/items/${id}/transactions`).set(h).send({ type: 'Use', quantity: 2, unit: '箱' }).expect(409);
    expect(short.body.errors.quantity[0]).toBe('庫存不足，目前只有 72 包');
    await http().post(`/items/${id}/transactions`).set(h).send({ type: 'Use', quantity: 1, unit: '盒' }).expect(400);

    await http().delete(`/transactions/${useId}`).set(h).expect(204);
    expect((await http().get(`/items/${id}`).set(h)).body.stock).toBe(102);

    // 盤點調整
    await http().post(`/items/${id}/transactions`).set(h).send({ type: 'Adjust', quantity: -2, unit: '包', reason: '盤點' }).expect(201);
    expect((await http().get(`/items/${id}`).set(h)).body.stock).toBe(100);
  });

  it('類型不可更改、樂觀鎖衝突回傳伺服器版、刪除可復原', async () => {
    const { h } = await household();
    const it = (await http().post('/items').set(h).send({ trackingType: 'Consumable', name: '洗衣精', baseUnit: '瓶' }).expect(201)).body;
    await http().patch(`/items/${it.id}`).set(h).send({ trackingType: 'Asset', name: '洗衣精（大）', baseUpdatedAt: it.updatedAt }).expect(200);
    const after = (await http().get(`/items/${it.id}`).set(h)).body;
    expect(after.trackingType).toBe('Consumable');
    const stale = await http().patch(`/items/${it.id}`).set(h).send({ name: '舊版', baseUpdatedAt: it.updatedAt }).expect(409);
    expect(stale.body.server.name).toBe('洗衣精（大）');

    await http().patch(`/items/${it.id}`).set(h).send({ conversions: [{ unitName: '瓶', factorToBase: 2 }] }).expect(400);
    await http().delete(`/items/${it.id}`).set(h).expect(204);
    await http().get(`/items/${it.id}`).set(h).expect(404);
    await http().post(`/items/${it.id}/restore`).set(h).expect(204);
    await http().get(`/items/${it.id}`).set(h).expect(200);
  });
});

describe('設備', () => {
  it('保養推算、更換耗材扣庫存、丟棄保留紀錄、憑證與私有存取', async () => {
    const { h } = await household();
    const outsider = await household('別人家');
    const filter = (await http().post('/items').set(h).send({ trackingType: 'Consumable', name: '冷氣濾網', baseUnit: '片', initial: { quantity: 3, unit: '片' } }).expect(201)).body;
    const ac = (await http().post('/items').set(h).send({ trackingType: 'Asset', name: '客廳冷氣', asset: { purchaseDate: '2025-06-01', warrantyUntil: '2028-06-01', serialNumber: 'AC-123' } }).expect(201)).body;
    expect(ac.missingDocuments).toEqual(['WarrantyCard', 'Receipt', 'SerialLabel']);
    const assetId = ac.asset.id;

    const scheds = (await http().put(`/assets/${assetId}/schedules`).set(h).send({ schedules: [{ type: 'Maintenance', title: '清洗濾網', intervalDays: 90, lastDoneAt: '2026-08-01' }] }).expect(200)).body;
    expect(scheds[0].nextDueAt).toBe('2026-10-30');
    await http().post(`/assets/${assetId}/events`).set(h).send({ type: 'Maintenance', eventDate: '2026-11-13', description: '清洗', scheduleId: scheds[0].id }).expect(201);
    await http().post(`/assets/${assetId}/events`).set(h).send({ type: 'ConsumableReplace', eventDate: '2026-11-13', consumableItemId: filter.id, consumableQuantity: 1 }).expect(201);
    const fd = (await http().get(`/items/${filter.id}`).set(h)).body;
    expect(fd.stock).toBe(2);
    expect(fd.transactions[0].assetEventId).toBeTruthy();

    const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201a5f7a7ae0000000049454e44ae426082', 'hex');
    const doc = await http().post(`/assets/${assetId}/documents`).set(h).field('type', 'WarrantyCard').attach('file', png, { filename: 'card.png', contentType: 'image/png' }).expect(201);
    await http().post(`/assets/${assetId}/documents`).set(h).field('type', 'Receipt').attach('file', Buffer.from('x'), { filename: 'a.txt', contentType: 'text/plain' }).expect(400);

    let detail = (await http().get(`/items/${ac.id}/asset`).set(h).expect(200)).body;
    expect(detail.missingDocuments).toEqual(['Receipt', 'SerialLabel']);
    expect(detail.schedules[0]).toMatchObject({ lastDoneAt: '2026-11-13', nextDueAt: '2027-02-11' });
    expect(detail.nextDueAt).toBe('2027-02-11');
    const url = new URL(detail.documents[0].url);
    const file = await http().get(url.pathname + url.search).expect(200);
    expect(file.headers['content-type']).toContain('image/png');
    await http().get(url.pathname + '?token=bad').expect(403);
    // 其他家庭看不到這個設備，也就拿不到簽章 URL
    await http().get(`/items/${ac.id}/asset`).set(outsider.h).expect(404);

    await http().delete(`/documents/${doc.body.id}`).set(h).expect(204);
    await http().post(`/documents/${doc.body.id}/restore`).set(h).expect(204);

    await http().post(`/assets/${assetId}/events`).set(h).send({ type: 'Dispose', eventDate: '2026-11-13', description: '壞了' }).expect(201);
    detail = (await http().get(`/items/${ac.id}/asset`).set(h)).body;
    expect(detail.asset.status).toBe('Disposed');
    expect(detail.events.map((e: { type: string }) => e.type)).toEqual(expect.arrayContaining(['Dispose', 'Maintenance', 'ConsumableReplace']));
  });
});

describe('同步', () => {
  it('倉管資料進入增量同步，可由異動加總算出庫存', async () => {
    const { h } = await household();
    const it = (await http().post('/items').set(h).send({ trackingType: 'Consumable', name: '牙膏', baseUnit: '條', initial: { quantity: 3, unit: '條' } }).expect(201)).body;
    const s = (await http().get('/sync').set(h)).body;
    expect(s.changes.item.map((i: { id: string }) => i.id)).toContain(it.id);
    const total = s.changes.transaction.filter((t: { itemId: string; isDeleted: boolean }) => t.itemId === it.id && !t.isDeleted).reduce((n: number, t: { quantityBase: number }) => n + t.quantityBase, 0);
    expect(total).toBe(3);
    expect(s.changes.item[0].householdId).toBeUndefined();
  });
});
