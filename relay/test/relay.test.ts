import { applyOp, emptyMaterialized, formatHlc, generateKey, materialize, registerHousehold, relayTransport, rotateRelayToken, syncOnce, type Materialized, type Op } from '@home/shared';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import * as path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createRelay } from '../src/server';
import type { Server } from 'http';
import { webcrypto } from 'crypto';

if (!globalThis.crypto) (globalThis as unknown as { crypto: unknown }).crypto = webcrypto;

const canonical = (v: unknown): string =>
  JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));

let server: Server;
let url: string;
// 子資料夾尚不存在：中繼需自行建立
const dataDir = path.join(mkdtempSync(path.join(tmpdir(), 'relay-')), 'data');

beforeAll(async () => {
  server = createRelay({ dataDir, adminSecret: 'secret' });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const addr = server.address() as { port: number };
  url = `http://127.0.0.1:${addr.port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

/** 模擬裝置：本機紀錄 + 套用 */
function device(name: string) {
  const ops: Op[] = [];
  const photos = new Map<string, Uint8Array>();
  let seq = 0;
  let ms = 1_700_000_000_000;
  const m = emptyMaterialized();
  return {
    name, ops, photos, m,
    write(entity: string, entityId: string, kind: Op['kind'], fields?: Record<string, unknown>) {
      const o: Op = { id: `${name}-${++seq}`, device: name, seq, hlc: formatHlc({ ms: (ms += 10), counter: 0, device: name }), author: name, entity, entityId, kind, fields };
      ops.push(o);
      applyOp(m, o);
    },
    ctx(transport: ReturnType<typeof relayTransport>, key: string) {
      return {
        transport, key, device: name, batchSize: 3,
        localOps: async () => ops,
        receive: async (incoming: Op[]) => {
          const ids = new Set(ops.map((o) => o.id));
          const fresh = incoming.filter((o) => !ids.has(o.id));
          fresh.forEach((o) => { ops.push(o); applyOp(m, o); });
          return fresh.length;
        },
        photos: {
          referenced: async () => Object.values(m.entities.document ?? {}).map((d) => d.photo as string),
          readLocal: async (h: string) => photos.get(h) ?? null,
          writeLocal: async (h: string, d: Uint8Array) => void photos.set(h, d),
        },
      };
    },
  };
}

describe('同步中繼', () => {
  const hid = 'household-0001';
  const token = 'token-abcdefghijklmnop';
  const key = generateKey();

  it('登記需要管理密碼；權杖錯誤拒絕存取', async () => {
    await expect(registerHousehold(url, hid, token, 'wrong')).rejects.toThrow('管理密碼');
    await registerHousehold(url, hid, token, 'secret');
    await registerHousehold(url, hid, token, 'secret'); // 同權杖重送 OK
    await expect(registerHousehold(url, hid, 'another-token-xxxxxxx', 'secret')).rejects.toThrow('已在伺服器登記');
    await expect(relayTransport({ url, token: 'bad-token-xxxxxxxxxx', householdId: hid }).vector()).rejects.toThrow('拒絕存取');
  });

  it('兩台裝置經中繼同步：分批推送、只拉缺少的、照片加密、中繼只看得到密文', async () => {
    const t = relayTransport({ url, token, householdId: hid });
    const a = device('dev-aaaaaaaa');
    const b = device('dev-bbbbbbbb');
    a.write('item', 'x', 'create', { name: '衛生紙', baseUnit: '包' });
    for (let i = 0; i < 6; i++) a.write('transaction', `t${i}`, 'create', { itemId: 'x', quantityBase: 1 });
    a.write('document', 'd1', 'create', { assetId: 'a', type: 'Receipt', photo: 'f'.repeat(64) });
    a.photos.set('f'.repeat(64), new Uint8Array([1, 2, 3, 4]));

    const r1 = await syncOnce(a.ctx(t, key));
    expect(r1).toMatchObject({ pushed: 8, pulled: 0, photosUp: 1 });
    expect(await t.vector()).toEqual({ 'dev-aaaaaaaa': 8 });

    // 中繼上的檔案看不到明文
    const fs = await import('fs');
    const files = fs.readdirSync(path.join(dataDir, hid, 'batches', 'dev-aaaaaaaa'));
    expect(files).toHaveLength(3);
    const raw = fs.readFileSync(path.join(dataDir, hid, 'batches', 'dev-aaaaaaaa', files[0]), 'utf8');
    expect(raw).not.toContain('衛生紙');

    b.write('item', 'x', 'patch', { note: '放儲藏室' });
    const r2 = await syncOnce(b.ctx(t, key));
    expect(r2).toMatchObject({ pulled: 8, pushed: 1, photosDown: 1 });
    expect(b.photos.get('f'.repeat(64))).toEqual(new Uint8Array([1, 2, 3, 4]));

    const r3 = await syncOnce(a.ctx(t, key));
    expect(r3).toMatchObject({ pulled: 1, pushed: 0 });
    expect(a.m.entities.item.x).toMatchObject({ name: '衛生紙', note: '放儲藏室' });
    expect(canonical(a.m.entities)).toBe(canonical(b.m.entities));

    // 再同步一次沒有東西要搬
    expect(await syncOnce(a.ctx(t, key))).toMatchObject({ pulled: 0, pushed: 0, photosUp: 0 });
  });

  it('金鑰不同的裝置解不開資料', async () => {
    const t = relayTransport({ url, token, householdId: hid });
    const c = device('dev-cccccccc');
    const r = await syncOnce(c.ctx(t, generateKey()));
    expect(r.pulled).toBe(0);
  });

  it('寫入後以 WebSocket 通知其他裝置', async () => {
    const ws = new WebSocket(`${url.replace('http', 'ws')}/h/${hid}/ws?token=${token}`);
    const msgs: string[] = [];
    await new Promise<void>((r) => ws.on('message', (d) => { msgs.push(String(d)); if (msgs.length === 1) r(); }));
    const got = new Promise<void>((r) => ws.on('message', () => r()));
    const a = device('dev-dddddddd');
    a.write('item', 'y', 'create', { name: 'z' });
    await syncOnce(a.ctx(relayTransport({ url, token, householdId: hid }), key));
    await got;
    expect(msgs[0]).toContain('ready');
    ws.close();
    const bad = new WebSocket(`${url.replace('http', 'ws')}/h/${hid}/ws?token=nope`);
    await new Promise<void>((r) => bad.on('error', () => r()));
  });

  it('換權杖：舊權杖只能讀、不能寫；新權杖可讀寫；批次不可被覆寫', async () => {
    const newToken = 'token-rotated-0000000001';
    await rotateRelayToken({ url, token, householdId: hid }, newToken);
    const oldT = relayTransport({ url, token, householdId: hid });
    const newT = relayTransport({ url, token: newToken, householdId: hid });
    expect(Object.keys(await oldT.vector()).length).toBeGreaterThan(0);
    await expect(oldT.push([{ device: 'dev-eeeeeeee', fromSeq: 1, toSeq: 1, data: 'x' }])).rejects.toThrow();
    // 覆寫既有批次無效
    const before = await newT.pull({});
    await newT.push([{ device: before[0].device, fromSeq: before[0].fromSeq, toSeq: before[0].toSeq, data: 'garbage' }]);
    const after = await newT.pull({});
    expect(after[0].data).toBe(before[0].data);
    await expect(rotateRelayToken({ url, token, householdId: hid }, 'token-by-old-xxxxxxxxx')).rejects.toThrow();
  });

  it('快照：累積夠多紀錄自動產生；新裝置先載入快照，只拉之後的批次', async () => {
    const hid2 = 'household-0002';
    const tok = 'token-snapshot-xxxxxxxxx';
    await registerHousehold(url, hid2, tok, 'secret');
    const t = relayTransport({ url, token: tok, householdId: hid2 });
    const a = device('dev-ffffffff');
    for (let i = 0; i < 6; i++) a.write('item', `i${i}`, 'create', { name: `物品${i}` });
    const ctxA = {
      ...a.ctx(t, key),
      snapshot: { every: 5, base: async () => null, load: async () => {}, build: async () => ({ vector: { 'dev-ffffffff': a.ops.length }, data: a.m }) },
    };
    const r = await syncOnce(ctxA);
    expect(r.snapshotSaved).toBe(true);
    a.write('item', 'i6', 'create', { name: '物品6' });
    await syncOnce({ ...ctxA, snapshot: { ...ctxA.snapshot, every: 1000 } });

    // 新裝置
    const d = device('dev-99999999');
    let base: Record<string, number> = {};
    const ctxD = {
      ...d.ctx(t, key),
      snapshot: {
        base: async () => base,
        load: async (v: Record<string, number>, data: unknown) => {
          base = v;
          Object.assign(d.m, data as Materialized);
        },
        build: async () => null,
      },
    };
    const rd = await syncOnce(ctxD);
    expect(rd.snapshotLoaded).toBe(true);
    expect(rd.pulled).toBe(1); // 只拉快照之後的 1 筆
    expect(Object.keys(d.m.entities.item)).toHaveLength(7);
    expect(canonical(d.m.entities)).toBe(canonical(materialize(a.ops).entities));
  });
});

