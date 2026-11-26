import { circleRelayPublisher, fetchCircleFeed, generateKey, openFeed, registerHousehold, rotateRelayToken, sealFeed, CircleChannelError, type CircleFeed, type CircleKeyRing } from '@home/shared';
import { mkdtempSync, readdirSync, readFileSync, statSync } from 'fs';
import { tmpdir } from 'os';
import * as path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createRelay } from '../src/server';
import type { Server } from 'http';
import { webcrypto } from 'crypto';

if (!globalThis.crypto) (globalThis as unknown as { crypto: unknown }).crypto = webcrypto;

let server: Server;
let url: string;
const dataDir = path.join(mkdtempSync(path.join(tmpdir(), 'relay-circle-')), 'data');
const walk = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(path.join(d, n)).isDirectory() ? walk(path.join(d, n)) : [path.join(d, n)]));

beforeAll(async () => {
  server = createRelay({ dataDir, adminSecret: 'secret' });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

const H = 'household-wang-0001';
const CID = 'circle-0000-0001';
const TOKEN = 'wang-full-token-xxxxxxxxxx';
const READ = 'circle-read-token-yyyyyyyyyy';
const ring: CircleKeyRing = { epoch: 1, keys: { 1: generateKey() } };
const feed = (version: number, name = '電鑽'): CircleFeed => ({ v: 1, circle: CID, household: H, nick: '王家', version, epoch: 1, items: [{ id: 'i', name, mode: 'lend', status: 'available' }], requests: [], replies: [], members: [] });
const put = (token: string, body: unknown, cid = CID) => fetch(`${url}/c/${H}/${cid}/feed`, { method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

describe('#95 中繼：親友圈 namespace 與唯讀權杖', () => {
  it('家庭完整權杖發布；圈唯讀權杖讀得到；中繼只存密文', async () => {
    await registerHousehold(url, H, TOKEN, 'secret');
    const pub = circleRelayPublisher({ url, household: H, token: TOKEN });
    await pub.setReader(CID, READ);
    await pub.publish(CID, sealFeed(ring, feed(1)));
    const env = await fetchCircleFeed(CID, { kind: 'relay', url, household: H, token: READ });
    expect(openFeed(ring, env!, { circle: CID, household: H }).items[0].name).toBe('電鑽');
    for (const f of walk(dataDir)) {
      const t = readFileSync(f, 'utf8');
      expect(t).not.toContain('電鑽');
      expect(t).not.toContain(READ);
      expect(t).not.toContain(TOKEN);
    }
  });

  it('唯讀權杖不能寫入、不能換唯讀權杖、不能刪除，也不能讀家庭的同步資料', async () => {
    expect((await put(READ, sealFeed(ring, feed(9)))).status).toBe(403);
    expect((await fetch(`${url}/c/${H}/${CID}/reader`, { method: 'PUT', headers: { Authorization: `Bearer ${READ}` }, body: JSON.stringify({ token: 'x'.repeat(20) }) })).status).toBe(403);
    expect((await fetch(`${url}/c/${H}/${CID}/feed`, { method: 'DELETE', headers: { Authorization: `Bearer ${READ}` } })).status).toBe(403);
    expect((await fetch(`${url}/h/${H}/vector`, { headers: { Authorization: `Bearer ${READ}` } })).status).toBe(401);
    expect((await fetch(`${url}/h/${H}/batches?vector={}`, { headers: { Authorization: `Bearer ${READ}` } })).status).toBe(401);
  });

  it('沒有權杖或錯的權杖 401；圈唯讀權杖讀不到別的圈', async () => {
    expect((await fetch(`${url}/c/${H}/${CID}/feed`)).status).toBe(401);
    expect((await fetch(`${url}/c/${H}/${CID}/feed`, { headers: { Authorization: 'Bearer wrong-token-zzzzzzzzz' } })).status).toBe(401);
    expect((await fetch(`${url}/c/${H}/circle-0000-0002/feed`, { headers: { Authorization: `Bearer ${READ}` } })).status).toBe(401);
  });

  it('版本只能往上（舊版本 409，不會被倒回去）；格式不對 400', async () => {
    expect((await put(TOKEN, sealFeed(ring, feed(1, '舊的')))).status).toBe(409);
    expect((await put(TOKEN, { ...sealFeed(ring, feed(2)), household: 'other-household' })).status).toBe(400);
    expect((await put(TOKEN, sealFeed(ring, feed(2)))).status).toBe(200);
  });

  it('換唯讀權杖：舊的立即失效（或寬限期內只能讀）；新的讀得到', async () => {
    const pub = circleRelayPublisher({ url, household: H, token: TOKEN });
    const READ2 = 'circle-read-token-2-zzzzzzzzzz';
    await pub.setReader(CID, READ2, 7);
    expect((await fetch(`${url}/c/${H}/${CID}/feed`, { headers: { Authorization: `Bearer ${READ}` } })).status).toBe(200);
    const READ3 = 'circle-read-token-3-wwwwwwwwww';
    await pub.setReader(CID, READ3, 0);
    expect((await fetch(`${url}/c/${H}/${CID}/feed`, { headers: { Authorization: `Bearer ${READ}` } })).status).toBe(401);
    expect((await fetch(`${url}/c/${H}/${CID}/feed`, { headers: { Authorization: `Bearer ${READ2}` } })).status).toBe(401);
    await expect(fetchCircleFeed(CID, { kind: 'relay', url, household: H, token: READ })).rejects.toBeInstanceOf(CircleChannelError);
    expect(await fetchCircleFeed(CID, { kind: 'relay', url, household: H, token: READ3 })).not.toBeNull();
  });

  it('家庭換同步權杖（#52）後，舊的家庭權杖不能再發布；退出時刪除發布內容', async () => {
    const NEW = 'wang-full-token-2-xxxxxxxxxx';
    await rotateRelayToken({ url, token: TOKEN, householdId: H }, NEW);
    expect((await put(TOKEN, sealFeed(ring, feed(5)))).status).toBe(401);
    expect((await put(NEW, sealFeed(ring, feed(5)))).status).toBe(200);
    await circleRelayPublisher({ url, household: H, token: NEW }).remove(CID);
    expect((await fetch(`${url}/c/${H}/${CID}/feed`, { headers: { Authorization: `Bearer ${NEW}` } })).status).toBe(404);
  });
});
