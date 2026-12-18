import { mkdtempSync } from 'fs';
import type { Server } from 'http';
import { tmpdir } from 'os';
import * as path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createRelay, seqVector } from '../src/server';

/** 安全強化：錯誤輸入不能讓伺服器出錯、WebSocket 不收大訊息、回應帶安全標頭 */
let server: Server;
let url: string;
const dataDir = path.join(mkdtempSync(path.join(tmpdir(), 'relay-hard-')), 'data');
const HID = 'house-hardening';
const TOKEN = 'token-hardening-0123456789';
const auth = { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' };

beforeAll(async () => {
  server = createRelay({ dataDir, adminSecret: 'secret' });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const r = await fetch(`${url}/h/${HID}/register`, { method: 'POST', headers: { 'X-Relay-Secret': 'secret' }, body: JSON.stringify({ token: TOKEN }) });
  expect(r.status).toBe(201);
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

describe('中繼輸入驗證', () => {
  it('權杖不是字串時回 400（不是 500）', async () => {
    for (const token of [['a'.repeat(16)], { length: 20 }, 12345678901234567890, 'x'.repeat(600)]) {
      const r = await fetch(`${url}/h/house-other-1/register`, { method: 'POST', headers: { 'X-Relay-Secret': 'secret' }, body: JSON.stringify({ token }) });
      expect(r.status).toBe(400);
    }
    const r = await fetch(`${url}/h/${HID}/rotate`, { method: 'POST', headers: auth, body: JSON.stringify({ token: ['x'.repeat(20)] }) });
    expect(r.status).toBe(400);
  });

  it('格式錯誤的 JSON 回 400', async () => {
    const r = await fetch(`${url}/h/${HID}/batches`, { method: 'POST', headers: auth, body: '{not json' });
    expect(r.status).toBe(400);
    const q = await fetch(`${url}/h/${HID}/batches?vector=${encodeURIComponent('{bad')}`, { headers: auth });
    expect(q.status).toBe(400);
  });

  it('版本向量不是物件時拒絕', async () => {
    for (const v of ['null', '[]', '5', '"x"']) {
      const r = await fetch(`${url}/h/${HID}/batches?vector=${encodeURIComponent(v)}`, { headers: auth });
      expect(r.status).toBe(400);
    }
    const ok = await fetch(`${url}/h/${HID}/batches?vector=${encodeURIComponent('{"device-aaaa":3}')}`, { headers: auth });
    expect(ok.status).toBe(200);
    const snap = await fetch(`${url}/h/${HID}/snapshot`, { method: 'PUT', headers: auth, body: JSON.stringify({ vector: [1], data: 'x' }) });
    expect(snap.status).toBe(400);
  });

  it('批次清單裡不是物件的項目回 400', async () => {
    for (const body of ['[null]', '[1]', '[{"device":5,"fromSeq":1,"toSeq":1,"data":"x"}]']) {
      const r = await fetch(`${url}/h/${HID}/batches`, { method: 'POST', headers: auth, body });
      expect(r.status).toBe(400);
    }
  });

  it('seqVector 只留下非負整數，略過格式不對的項目', () => {
    expect(seqVector({ 'device-aaaa': 0, 'device-bbbb': 7 })).toEqual({ 'device-aaaa': 0, 'device-bbbb': 7 });
    expect(seqVector(JSON.parse('{"__proto__":1,"a":"5","b":-1,"c":1.5,"d":3}'))).toEqual({ d: 3 });
    expect(seqVector({ 'device-aaaa': Number.MAX_SAFE_INTEGER + 2 })).toEqual({});
    expect(seqVector(null)).toBeNull();
  });

  it('回應帶 nosniff 與 no-store', async () => {
    const r = await fetch(`${url}/h/${HID}/vector`, { headers: auth });
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
    expect(r.headers.get('cache-control')).toBe('no-store');
  });
});

describe('WebSocket', () => {
  it('用戶端送出大訊息時中斷連線', async () => {
    const ws = new WebSocket(`${url.replace('http', 'ws')}/h/${HID}/ws?token=${TOKEN}`);
    await new Promise<void>((r) => ws.once('message', () => r()));
    const closed = new Promise<number>((r) => ws.once('close', (code) => r(code)));
    ws.send('x'.repeat(64 * 1024));
    expect(await closed).toBe(1009);
  });
});
