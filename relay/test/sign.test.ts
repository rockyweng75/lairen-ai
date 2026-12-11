import {
  approveRelayDevice, canonicalRelayRequest, generateSoftwareIdentity, registerHousehold, registerRelayDevice, relayDevices, relayTransport, relayWsUrl, removeRelayDevice,
  RelayError, circleRelayPublisher, setRelaySignedOnly, signRelayRequest, softwareSigner, bodyHash, verifyRelayRequest, type RelaySigner,
} from '@home/shared';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import * as path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createRelay, verifyP256Sig, canonical } from '../src/server';
import type { Server } from 'http';
import { webcrypto } from 'crypto';

if (!globalThis.crypto) (globalThis as unknown as { crypto: unknown }).crypto = webcrypto;

let server: Server;
let url: string;
let clock = Date.now();
const dataDir = path.join(mkdtempSync(path.join(tmpdir(), 'relay-sign-')), 'data');

beforeAll(async () => {
  server = createRelay({ dataDir, adminSecret: 'secret', now: () => clock, rateLimit: { requests: 0, authFailures: 0 } });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

const H = 'household-sign-0001';
const TOKEN = 'sign-full-token-xxxxxxxxxxxx';
const dev = (id: string): RelaySigner & { pub: string } => {
  const k = generateSoftwareIdentity();
  return { deviceId: id, signer: softwareSigner(k), pub: k.sign };
};
const phone = dev('phone-0001');
const tablet = dev('tablet-0001');
const cfg = (sign?: RelaySigner | null, token = TOKEN) => ({ url, token, householdId: H, sign });
const status = async (p: Promise<unknown>) => { try { await p; return 200; } catch (e) { return (e as RelayError).status; } };

/** 自己組請求（測重放、竄改、時間差） */
async function raw(signer: RelaySigner, method: string, p: string, body?: string, opts: { ts?: number; headers?: Record<string, string> } = {}) {
  const h = await signRelayRequest(signer, method, p, body ?? null, opts.ts ?? clock);
  return { h, send: (over: Record<string, string> = {}) => fetch(url + p, { method, headers: { Authorization: `Bearer ${TOKEN}`, ...(body ? { 'Content-Type': 'application/json' } : {}), ...h, ...opts.headers, ...over }, body }) };
}

describe('簽章格式（shared 與中繼一致）', () => {
  it('shared 簽、中繼驗；竄改任一欄位都不過', async () => {
    const h = await signRelayRequest(phone, 'POST', '/h/x/batches', '[]', 1000);
    const r = { method: 'POST', path: '/h/x/batches', bodyHash: bodyHash('[]'), ts: h['x-lairen-ts'], nonce: h['x-lairen-nonce'], device: phone.deviceId };
    expect(canonical(r)).toBe(canonicalRelayRequest(r));
    expect(verifyP256Sig(phone.pub, canonical(r), h['x-lairen-sig'])).toBe(true);
    expect(verifyRelayRequest(phone.pub, { ...r, sig: h['x-lairen-sig'] }, 1000)).toBe('ok');
    expect(verifyRelayRequest(phone.pub, { ...r, sig: h['x-lairen-sig'], path: '/h/x/snapshot' }, 1000)).toBe('bad-signature');
    expect(verifyRelayRequest(phone.pub, { ...r, sig: h['x-lairen-sig'], bodyHash: bodyHash('[1]') }, 1000)).toBe('bad-signature');
    expect(verifyRelayRequest(tablet.pub, { ...r, sig: h['x-lairen-sig'] }, 1000)).toBe('bad-signature');
    expect(verifyRelayRequest(phone.pub, { ...r, sig: h['x-lairen-sig'] }, 1000 + 5 * 60_000 + 1)).toBe('skew');
  });
});

describe('#59 中繼：裝置簽章請求', () => {
  it('混合相容：未登記、未開「只接受簽章」時只用權杖照常同步', async () => {
    await registerHousehold(url, H, TOKEN, 'secret');
    await relayTransport(cfg()).push([{ device: 'old-app-0001', fromSeq: 1, toSeq: 1, data: 'x' }]);
    expect(await relayTransport(cfg()).vector()).toEqual({ 'old-app-0001': 1 });
  });

  it('自行登記：要由那把金鑰自己簽；之後簽章請求通過，未登記的簽章被拒', async () => {
    expect(await registerRelayDevice(cfg(phone), { deviceId: phone.deviceId, pub: phone.pub })).toBe('registered');
    // 用別把金鑰簽、宣稱是手機的公鑰：拒絕
    const fake = { ...tablet, deviceId: 'thief-0001' };
    expect(await status(registerRelayDevice(cfg(fake), { deviceId: 'thief-0001', pub: phone.pub }))).toBe(401);
    expect(await relayTransport(cfg(phone)).vector()).toEqual({ 'old-app-0001': 1 });
    // 簽了但沒登記：拒絕（不退回只用權杖）
    expect(await status(relayTransport(cfg(tablet)).vector())).toBe(401);
    const list = await relayDevices(cfg(phone));
    expect(list.devices.map((d) => d.deviceId)).toEqual([phone.deviceId]);
  });

  it('竄改 body、路徑、時間差、重放都拒絕', async () => {
    const p = `/h/${H}/batches`;
    const body = JSON.stringify([{ device: phone.deviceId, fromSeq: 1, toSeq: 1, data: 'a' }]);
    const r1 = await raw(phone, 'POST', p, body);
    expect((await r1.send()).status).toBe(200);
    // 同一組簽章再送一次（重放）
    expect((await r1.send()).status).toBe(401);
    // body 被換掉
    const r2 = await raw(phone, 'POST', p, body);
    expect((await fetch(url + p, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, ...r2.h }, body: body.replace('"a"', '"b"') })).status).toBe(401);
    // 簽 vector、送 snapshot
    const r3 = await raw(phone, 'GET', `/h/${H}/vector`);
    expect((await fetch(`${url}/h/${H}/snapshot`, { headers: { Authorization: `Bearer ${TOKEN}`, ...r3.h } })).status).toBe(401);
    // 時間差 6 分鐘
    const r4 = await raw(phone, 'GET', `/h/${H}/vector`, undefined, { ts: clock - 6 * 60_000 });
    const res4 = await r4.send();
    expect(res4.status).toBe(401);
    expect(await res4.json()).toEqual({ error: 'clock skew' });
    // 4 分鐘內可以
    const r5 = await raw(phone, 'GET', `/h/${H}/vector`, undefined, { ts: clock - 4 * 60_000 });
    expect((await r5.send()).status).toBe(200);
    // 簽章格式錯誤
    expect((await r5.send({ 'x-lairen-sig': 'AAAA' })).status).toBe(401);
  });

  it('「只接受簽章」：要簽章才能開；開啟後只有權杖的請求一律拒絕（偷到權杖也用不了）', async () => {
    expect(await status(setRelaySignedOnly(cfg(), true))).toBe(401);
    await setRelaySignedOnly(cfg(phone), true);
    const e = await relayTransport(cfg()).vector().catch((x) => x as RelayError);
    expect((e as RelayError).status).toBe(401);
    expect((e as RelayError).message).toMatch('只接受裝置簽章');
    expect(await relayTransport(cfg(phone)).vector()).toMatchObject({ [phone.deviceId]: 1 });
    // 只有權杖不能關掉、不能刪裝置、不能換權杖
    expect(await status(setRelaySignedOnly(cfg(), false))).toBe(401);
    expect(await status(removeRelayDevice(cfg(), phone.deviceId))).toBe(401);
    const rot = await fetch(`${url}/h/${H}/rotate`, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ token: 'z'.repeat(30) }) });
    expect(rot.status).toBe(401);
  });

  it('開啟後新裝置自行登記進入待核准，家人在已登記的裝置核准後才能同步', async () => {
    expect(await registerRelayDevice(cfg(tablet), { deviceId: tablet.deviceId, pub: tablet.pub })).toBe('pending');
    const e = await relayTransport(cfg(tablet)).vector().catch((x) => x as RelayError);
    expect((e as RelayError).message).toMatch('等待家人核准');
    // 待核准的裝置不能核准自己、不能改設定
    expect(await status(approveRelayDevice(cfg(tablet), tablet.deviceId))).toBe(401);
    const list = await relayDevices(cfg(phone));
    expect(list).toMatchObject({ signedOnly: true, pending: [{ deviceId: tablet.deviceId, pub: tablet.pub }] });
    await approveRelayDevice(cfg(phone), tablet.deviceId);
    expect(await relayTransport(cfg(tablet)).vector()).toMatchObject({ [phone.deviceId]: 1 });
    expect((await relayDevices(cfg(tablet))).pending).toEqual([]);
  });

  it('WebSocket：只接受簽章時要在網址帶簽章', async () => {
    const open = (u: string) => new Promise<string>((resolve) => {
      const ws = new WebSocket(u);
      ws.on('message', (d) => { resolve(String(d)); ws.close(); });
      ws.on('error', () => resolve('error'));
      ws.on('unexpected-response', () => resolve('rejected'));
    });
    expect(await open(await relayWsUrl(cfg()))).toBe('rejected');
    expect(await open(await relayWsUrl(cfg(phone)))).toContain('ready');
  });

  it('親友圈：只接受簽章時，只有權杖不能改圈的唯讀權杖、發布或刪除；簽章後可以；別家的圈唯讀權杖照常讀', async () => {
    const pub = (sign?: RelaySigner | null) => circleRelayPublisher({ url, household: H, token: TOKEN, sign });
    const C = 'circle-sign-0001';
    const env = { v: 1, circle: C, household: H, version: 1, data: 'sealed' } as never;
    expect(await status(pub().setReader(C, 'attacker-reader-token-xx'))).toBe(401);
    expect(await status(pub().publish(C, env))).toBe(401);
    expect(await status(pub().remove(C))).toBe(401);
    await pub(phone).setReader(C, 'family-reader-token-xxxx');
    await pub(phone).publish(C, env);
    const r = await fetch(`${url}/c/${H}/${C}/feed`, { headers: { Authorization: 'Bearer family-reader-token-xxxx' } });
    expect(r.status).toBe(200);
    expect(await status(pub(tablet).remove(C))).toBe(200);
  });

  it('移除裝置（簽章）後它的簽章失效；關閉「只接受簽章」後舊裝置又能只用權杖', async () => {
    await removeRelayDevice(cfg(phone), tablet.deviceId);
    expect(await status(relayTransport(cfg(tablet)).vector())).toBe(401);
    await setRelaySignedOnly(cfg(phone), false);
    expect(await relayTransport(cfg()).vector()).toMatchObject({ [phone.deviceId]: 1 });
  });

  it('中繼只存公鑰', async () => {
    const { readFileSync } = await import('fs');
    const meta = readFileSync(path.join(dataDir, H, 'meta.json'), 'utf8');
    expect(meta).toContain(phone.pub);
    expect(meta).not.toContain(TOKEN);
    expect(meta).not.toMatch(/Priv/);
    clock += 1;
  });
});
