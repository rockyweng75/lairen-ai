import {
  removeRelayDevice, relayDevices, generateSoftwareIdentity, registerHousehold, registerRelayDevice, relayHealth, relayTransport, relayWsUrl, rotateRelayToken, relayTokenHash,
  circleRelayPublisher, setRelaySignedOnly, signRelayRequest, softwareSigner, type RelayError, type RelaySigner,
} from '@home/shared';
import { mkdtempSync, readFileSync } from 'fs';
import { tmpdir } from 'os';
import * as path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createRelay } from '../src/server';
import type { Server } from 'http';
import { webcrypto } from 'crypto';

if (!globalThis.crypto) (globalThis as unknown as { crypto: unknown }).crypto = webcrypto;

/** #253 權杖證明：簽章請求不帶權杖本身，改帶 HMAC(權杖雜湊, 簽章字串) */
let server: Server;
let url: string;
const clock = Date.now();
const dataDir = path.join(mkdtempSync(path.join(tmpdir(), 'relay-proof-')), 'data');

beforeAll(async () => {
  server = createRelay({ dataDir, adminSecret: 'secret', now: () => clock, rateLimit: { requests: 0, authFailures: 0 } });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

const H = 'household-proof-0001';
const TOKEN = 'proof-full-token-xxxxxxxxxxxx';
const dev = (id: string, proof = true): RelaySigner & { pub: string } => {
  const k = generateSoftwareIdentity();
  return { deviceId: id, signer: softwareSigner(k), pub: k.sign, proof };
};
const phone = dev('phone-0001');
const tablet = dev('tablet-0001');
const cfg = (sign: RelaySigner | null, token = TOKEN) => ({ url, token, householdId: H, sign });
const status = async (p: Promise<unknown>) => { try { await p; return 200; } catch (e) { return (e as RelayError).status; } };

/** 攔截 fetch，記下送出的標頭與 body（確認權杖本身沒有出現） */
const sent: Array<{ url: string; headers: Record<string, string>; body: string }> = [];
const spy: typeof fetch = async (input, init) => {
  sent.push({ url: String(input), headers: { ...((init?.headers as Record<string, string>) ?? {}) }, body: typeof init?.body === 'string' ? init.body : '' });
  return fetch(input, init);
};
const leaked = () => sent.some((s) => s.url.includes(TOKEN) || s.body.includes(TOKEN) || Object.values(s.headers).some((v) => v.includes(TOKEN)));

describe('#253 中繼：權杖證明取代權杖', () => {
  it('/health 宣告支援權杖證明', async () => {
    expect((await relayHealth(url))?.proof).toBe(true);
  });

  it('登記家庭只送權杖雜湊；同一個雜湊重送視為成功', async () => {
    await registerHousehold(url, H, TOKEN, 'secret', spy, undefined, true);
    await registerHousehold(url, H, TOKEN, 'secret', spy, undefined, true);
    expect(leaked()).toBe(false);
    const meta = JSON.parse(readFileSync(path.join(dataDir, H, 'meta.json'), 'utf8')) as { tokenHash: string };
    expect(meta.tokenHash).toBe(relayTokenHash(TOKEN));
  });

  it('自行登記與同步都不帶權杖本身', async () => {
    expect(await registerRelayDevice(cfg(phone), { deviceId: phone.deviceId, pub: phone.pub }, spy)).toBe('registered');
    await relayTransport(cfg(phone), spy).push([{ device: phone.deviceId, fromSeq: 1, toSeq: 1, data: 'x' }]);
    expect(await relayTransport(cfg(phone), spy).vector()).toEqual({ [phone.deviceId]: 1 });
    expect(sent.every((s) => !s.headers.Authorization)).toBe(true);
    expect(leaked()).toBe(false);
  });

  it('證明錯誤（錯的權杖）、沒有簽章、重放都拒絕', async () => {
    expect(await status(relayTransport(cfg(phone, 'wrong-token-xxxxxxxxxxxxxxxx')).vector())).toBe(401);
    const p = `/h/${H}/vector`;
    const h = await signRelayRequest(phone, 'GET', p, null, clock, undefined, TOKEN);
    expect((await fetch(url + p, { headers: h })).status).toBe(200);
    // 同一組標頭（被同一個 Wi-Fi 的人看到）再送一次：nonce 用過
    expect((await fetch(url + p, { headers: h })).status).toBe(401);
    // 只有證明、沒有簽章：拒絕
    expect((await fetch(url + p, { headers: { 'x-lairen-proof': h['x-lairen-proof'] } })).status).toBe(401);
    // 換路徑重用證明：簽章與證明都綁路徑
    expect((await fetch(`${url}/h/${H}/snapshot`, { headers: h })).status).toBe(401);
  });

  it('舊版 App（權杖本身）在相容期照常可用', async () => {
    expect(await relayTransport({ url, token: TOKEN, householdId: H, sign: null }).vector()).toEqual({ [phone.deviceId]: 1 });
  });

  it('WebSocket：查詢字串帶簽章與證明，不帶權杖', async () => {
    const u = await relayWsUrl(cfg(phone));
    expect(u).not.toContain(TOKEN);
    expect(u).not.toContain('token=');
    const ws = new WebSocket(u);
    const first = await new Promise<string>((ok, bad) => { ws.on('message', (d) => ok(String(d))); ws.on('error', bad); });
    expect(JSON.parse(first).type).toBe('ready');
    ws.close();
    // 錯的權杖算出的證明：拒絕
    const bad = new WebSocket(await relayWsUrl(cfg(phone, 'wrong-token-xxxxxxxxxxxxxxxx')));
    expect(await new Promise<string>((ok) => { bad.on('error', () => ok('rejected')); bad.on('open', () => ok('open')); })).toBe('rejected');
  });

  it('只接受簽章時：新裝置用證明自行登記進入待核准', async () => {
    await setRelaySignedOnly(cfg(phone), true);
    expect(await registerRelayDevice(cfg(tablet), { deviceId: tablet.deviceId, pub: tablet.pub })).toBe('pending');
  });

  it('換權杖只送新權杖雜湊；舊權杖的證明只能讀，移除的裝置拿不到新權杖就不能寫', async () => {
    sent.length = 0;
    const NEW = 'proof-new-token-yyyyyyyyyyyyyy';
    await rotateRelayToken(cfg(phone), NEW, spy);
    expect(sent.some((s) => s.body.includes(NEW))).toBe(false);
    expect(sent.some((s) => s.body.includes(relayTokenHash(NEW)))).toBe(true);
    expect(leaked()).toBe(false);
    // 舊權杖的證明：只能讀
    expect(await relayTransport(cfg(phone)).vector()).toEqual({ [phone.deviceId]: 1 });
    // 還沒拿到新權杖的家人重開 App：重送自己的登記只當確認（不退回只用權杖），不能登記別台
    expect(await registerRelayDevice(cfg(phone), { deviceId: phone.deviceId, pub: phone.pub })).toBe('registered');
    expect(await status(registerRelayDevice(cfg(phone), { deviceId: 'other-0001', pub: dev('other-0001').pub }))).toBe(403);
    expect(await status(relayTransport(cfg(phone)).push([{ device: phone.deviceId, fromSeq: 2, toSeq: 2, data: 'y' }]))).toBe(403);
    // 新權杖：可寫
    await relayTransport(cfg(phone, NEW)).push([{ device: phone.deviceId, fromSeq: 2, toSeq: 2, data: 'y' }]);
  });

  it('親友圈：自家用證明發布、唯讀權杖只送雜湊；別家仍用唯讀權杖讀', async () => {
    const NEW = 'proof-new-token-yyyyyyyyyyyyyy';
    sent.length = 0;
    const pub = circleRelayPublisher({ url, household: H, token: NEW, sign: phone }, spy);
    const READ = 'circle-reader-token-zzzzzzzzzz';
    await pub.setReader('circle-0001', READ);
    await pub.publish('circle-0001', { v: 1, circle: 'circle-0001', household: H, version: 1, data: 'sealed' } as never);
    expect(sent.some((s) => s.body.includes(READ) || s.body.includes(NEW) || Object.values(s.headers).some((v) => v.includes(NEW)))).toBe(false);
    const r = await fetch(`${url}/c/${H}/circle-0001/feed`, { headers: { Authorization: `Bearer ${READ}` } });
    expect(r.status).toBe(200);
    // 錯的證明不能發布
    const bad = circleRelayPublisher({ url, household: H, token: 'wrong-token-xxxxxxxxxxxxxxxx', sign: phone });
    expect(await status(bad.publish('circle-0001', { v: 1, circle: 'circle-0001', household: H, version: 2, data: 'x' } as never))).toBe(401);
  });

  it('移除裝置時退役：30 天內只能讀（收得到被移除的紀錄）、不能寫、不在裝置清單、不能重新登記；立刻刪除的不認得', async () => {
    const NEW = 'proof-new-token-yyyyyyyyyyyyyy';
    const old = dev('old-0001');
    // 先登記一台（由已登記的手機代為登記），再退役
    await registerRelayDevice(cfg(phone, NEW), { deviceId: old.deviceId, pub: old.pub });
    await removeRelayDevice(cfg(phone, NEW), old.deviceId, fetch, { retire: true });
    expect((await relayDevices(cfg(phone, NEW))).devices.map((d) => d.deviceId)).not.toContain(old.deviceId);
    // 用舊權杖的證明只能讀；就算拿到新權杖也不能寫
    expect(await relayTransport(cfg(old)).vector()).toBeTruthy();
    expect(await status(relayTransport(cfg(old, NEW)).push([{ device: old.deviceId, fromSeq: 1, toSeq: 1, data: 'z' }]))).toBe(403);
    // App 重開重送同一把公鑰：回已登記（仍只能讀）；換公鑰、由別台代為登記回來：拒絕
    expect(await registerRelayDevice(cfg(old), { deviceId: old.deviceId, pub: old.pub })).toBe('registered');
    expect(await status(relayTransport(cfg(old)).push([{ device: old.deviceId, fromSeq: 1, toSeq: 1, data: 'z' }]))).toBe(403);
    expect(await status(registerRelayDevice(cfg(phone, NEW), { deviceId: old.deviceId, pub: old.pub }))).toBe(403);
    expect(await status(registerRelayDevice(cfg(old), { deviceId: old.deviceId, pub: dev('x-0001').pub }))).toBe(403);
    // 立刻刪除（安全性頁手動移除）：不認得
    const gone = dev('gone-0001');
    await registerRelayDevice(cfg(phone, NEW), { deviceId: gone.deviceId, pub: gone.pub });
    await removeRelayDevice(cfg(phone, NEW), gone.deviceId);
    expect(await status(relayTransport(cfg(gone, NEW)).vector())).toBe(401);
  });

  it('退役裝置拿著目前權杖（只換個人帳金鑰、沒換權杖）也只看得到退役當下的批次', async () => {
    const H2 = 'household-proof-0002';
    const T2 = 'proof-second-token-xxxxxxxxxxx';
    const a = dev('a2-00001');
    const b = dev('b2-00001');
    const c2 = (sign: RelaySigner, token = T2) => ({ url, token, householdId: H2, sign });
    await registerHousehold(url, H2, T2, 'secret', fetch, undefined, true);
    await registerRelayDevice(c2(a), { deviceId: a.deviceId, pub: a.pub });
    await registerRelayDevice(c2(b), { deviceId: b.deviceId, pub: b.pub });
    await relayTransport(c2(a)).push([{ device: a.deviceId, fromSeq: 1, toSeq: 1, data: 'before' }]);
    await removeRelayDevice(c2(a), b.deviceId, fetch, { retire: true });
    await relayTransport(c2(a)).push([{ device: a.deviceId, fromSeq: 2, toSeq: 2, data: 'after' }]);
    expect((await relayTransport(c2(b)).pull({})).map((e) => e.data)).toEqual(['before']);
    expect(await relayTransport(c2(b)).vector()).toEqual({ [a.deviceId]: 1 });
    expect(await status(relayTransport(c2(b)).getSnapshot())).toBe(403);
  });

  it('換權杖時還沒登記過的家人裝置：可用舊權杖自行登記（唯讀），不能蓋掉已登記的裝置', async () => {
    const H3 = 'household-proof-0003';
    const T3 = 'proof-third-token-xxxxxxxxxxxx';
    const N3 = 'proof-third-new-yyyyyyyyyyyyyy';
    const a = dev('a3-00001');
    const late = dev('late-0001');
    const c3 = (sign: RelaySigner, token: string) => ({ url, token, householdId: H3, sign });
    await registerHousehold(url, H3, T3, 'secret', fetch, undefined, true);
    await registerRelayDevice(c3(a, T3), { deviceId: a.deviceId, pub: a.pub });
    await rotateRelayToken(c3(a, T3), N3);
    expect(await registerRelayDevice(c3(late, T3), { deviceId: late.deviceId, pub: late.pub })).toBe('registered');
    expect(await relayTransport(c3(late, T3)).vector()).toBeTruthy();
    expect(await status(relayTransport(c3(late, T3)).push([{ device: late.deviceId, fromSeq: 1, toSeq: 1, data: 'x' }]))).toBe(403);
    const thief = { ...dev('x3-00001'), deviceId: a.deviceId };
    expect(await status(registerRelayDevice(c3(thief, T3), { deviceId: a.deviceId, pub: thief.pub }))).not.toBe(200);
  });
});
