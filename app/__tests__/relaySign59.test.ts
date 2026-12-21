import { generateSoftwareIdentity, softwareSigner, verifyRelayRequest, bodyHash, relayTransport, relayTokenHash, relayTokenProof, canonicalRelayRequest } from '@home/shared';
import { ensureRelayDevice, relaySignForSync, relaySignState, resetRelayAuthCache } from '../src/data/relayAuth';
import { ensureSoftwareIdentity, readStoredIdentity, removeIdentity, setIdentityBackend } from '../src/data/identity';
import { secure } from '../src/data/secure';
import { deviceLabel, unknownRelayDevices } from '../src/data/devices';

const cfg = { url: 'http://192.168.1.10:8787', token: 'tok-xxxxxxxxxxxxxxxxxx', householdId: 'h-0001' };

/** 假中繼：記錄請求、驗證簽章、依設定回應 */
function fakeRelay(mode: { status?: number; signedOnly?: boolean } = {}) {
  const calls: Array<{ method: string; path: string; ok: string; body: string }> = [];
  const f = (async (u: string, init: RequestInit = {}) => {
    const h = init.headers as Record<string, string>;
    const path = u.replace(cfg.url, '');
    const body = typeof init.body === 'string' ? init.body : '';
    const parsed = body ? JSON.parse(body) as { pub?: string } : {};
    const ok = h['x-lairen-sig'] && parsed.pub ? verifyRelayRequest(parsed.pub, { method: init.method ?? 'GET', path, bodyHash: bodyHash(body), ts: h['x-lairen-ts'], nonce: h['x-lairen-nonce'], device: h['x-lairen-device'], sig: h['x-lairen-sig'] }) : 'none';
    calls.push({ method: init.method ?? 'GET', path, ok, body });
    if (mode.status === 0) throw new Error('offline');
    if (path.endsWith('/devices') && init.method === 'POST') {
      if (mode.status) return new Response('{}', { status: mode.status });
      return new Response(JSON.stringify({ ok: true }), { status: mode.signedOnly ? 202 : 200 });
    }
    if (path.endsWith('/devices')) return new Response(JSON.stringify({ signedOnly: false, devices: [{ deviceId: 'dev-0001', pub: 'x', at: '' }], pending: [{ deviceId: 'new-0001', pub: 'y', at: '' }] }), { status: 200 });
    return new Response('{}', { status: 404 });
  }) as unknown as typeof fetch;
  return { f, calls };
}

beforeEach(async () => {
  resetRelayAuthCache();
  setIdentityBackend(null);
  await removeIdentity();
});

describe('同步中繼裝置簽章（#59，App 端）', () => {
  it('第一次同步：建立軟體身分金鑰、自行登記（由那把金鑰自己簽）；之後不重複登記', async () => {
    const r = fakeRelay();
    const sign = await relaySignForSync(cfg, 'dev-0001', r.f);
    expect(sign?.deviceId).toBe('dev-0001');
    expect(r.calls).toHaveLength(1);
    expect(r.calls[0]).toMatchObject({ method: 'POST', path: '/h/h-0001/devices', ok: 'ok' });
    expect(JSON.parse(r.calls[0].body)).toEqual({ deviceId: 'dev-0001', pub: sign!.signer.sign });
    expect((await readStoredIdentity())?.kind).toBe('software');
    await relaySignForSync(cfg, 'dev-0001', r.f);
    expect(r.calls).toHaveLength(1);
  });

  it('只接受簽章的家庭：登記進入待核准；舊版中繼（404）不簽、照舊用權杖；連不上時丟錯', async () => {
    const pending = fakeRelay({ signedOnly: true });
    const sign = await relaySignForSync(cfg, 'dev-0001', pending.f);
    expect(await ensureRelayDevice(cfg, sign!, pending.f)).toBe('pending');
    resetRelayAuthCache();
    expect(await relaySignForSync(cfg, 'dev-0001', fakeRelay({ status: 404 }).f)).toBeNull();
    resetRelayAuthCache();
    await expect(relaySignForSync(cfg, 'dev-0001', fakeRelay({ status: 0 }).f)).rejects.toThrow('連不上');
  });

  it('#253 新版中繼（/health 宣告 token-proof）：登記與同步都不帶權杖本身，改帶權杖證明', async () => {
    const seen: Array<{ path: string; headers: Record<string, string>; body: string }> = [];
    const f = (async (u: string, init: RequestInit = {}) => {
      const headers = (init.headers ?? {}) as Record<string, string>;
      const path = u.replace(cfg.url, '');
      seen.push({ path, headers, body: typeof init.body === 'string' ? init.body : '' });
      if (path === '/health') return new Response(JSON.stringify({ ok: true, version: '0.4.0', features: ['token-proof'] }), { status: 200 });
      if (path.endsWith('/devices')) return new Response(JSON.stringify({ ok: true }), { status: 200 });
      return new Response('{}', { status: 200 });
    }) as unknown as typeof fetch;
    const sign = await relaySignForSync(cfg, 'dev-0001', f);
    expect(sign?.proof).toBe(true);
    await relayTransport({ ...cfg, sign }, f).vector();
    const reqs = seen.filter((x) => x.path !== '/health');
    expect(reqs).toHaveLength(2);
    for (const r of reqs) {
      expect(r.headers.Authorization).toBeUndefined();
      const h = r.headers;
      const msg = canonicalRelayRequest({ method: r.path.endsWith('/devices') ? 'POST' : 'GET', path: r.path, bodyHash: bodyHash(r.body), ts: h['x-lairen-ts'], nonce: h['x-lairen-nonce'], device: h['x-lairen-device'] });
      expect(h['x-lairen-proof']).toBe(relayTokenProof(relayTokenHash(cfg.token), msg));
    }
    expect(JSON.stringify(seen)).not.toContain(cfg.token);
  });

  it('issue 253 同時要身分金鑰（設定中繼與背景同步）只建立一把', async () => {
    const [a, b, c] = await Promise.all([ensureSoftwareIdentity(), ensureSoftwareIdentity(), ensureSoftwareIdentity()]);
    expect(new Set([a.sign, b.sign, c.sign]).size).toBe(1);
    expect((await readStoredIdentity())?.sign).toBe(a.sign);
  });

  it('設定頁狀態：已登記時列出裝置與待核准', async () => {
    const st = await relaySignState(cfg, 'dev-0001', fakeRelay().f);
    expect(st).toMatchObject({ me: 'registered', signedOnly: false, pending: [{ deviceId: 'new-0001' }] });
  });

  it('安全晶片的身分金鑰不見時不覆蓋成軟體金鑰（讓設定頁提示重新產生）', async () => {
    await secure.write('device.identity', { v: 1, kind: 'hardware', alias: 'lairen.identity', sign: generateSoftwareIdentity().sign, agree: generateSoftwareIdentity().agree, strongBox: false });
    await expect(ensureSoftwareIdentity()).rejects.toThrow('不見了');
    expect((await readStoredIdentity())?.kind).toBe('hardware');
    expect(await relaySignForSync(cfg, 'dev-0001', fakeRelay().f).catch(() => 'err')).toBe('err');
  });

  it('離開最高：先由舊金鑰替新的軟體金鑰背書，再刪除；之後存成軟體身分', async () => {
    const k = generateSoftwareIdentity();
    await secure.write('device.identity', { v: 1, kind: 'software', ...k });
    const seen: string[] = [];
    await removeIdentity(async (old, pub) => { seen.push(old.sign, pub); });
    const now = await readStoredIdentity();
    expect(seen[0]).toBe(k.sign);
    expect(now?.kind).toBe('software');
    expect(now?.sign).toBe(seen[1]);
    void softwareSigner;
  });

  it('核准畫面的裝置名稱', () => {
    const s = { entities: { member: { m1: { id: 'm1', isDeleted: false, displayName: '媽媽', devices: { 'dev-abcd': 'pub' } } }, personalKeyProof: { 'm1:dev-abcd': { id: 'm1:dev-abcd', isDeleted: false, name: 'Android' } } } } as never;
    expect(deviceLabel(s, 'dev-abcd')).toBe('媽媽的Android・DEV-');
    expect(deviceLabel(s, 'zzzz-0001')).toBe('未知的裝置・ZZZZ');
  });

  it('中繼上不是家人的已登記裝置要列出來（權杖外流時被搶先登記），自己這台不列', () => {
    const s = { entities: { member: { m1: { id: 'm1', isDeleted: false, displayName: '媽媽', devices: { 'dev-abcd': 'pub' } } } } } as never;
    const reg = [{ deviceId: 'dev-abcd' }, { deviceId: 'me-00001' }, { deviceId: 'zzzz-0001' }];
    expect(unknownRelayDevices(s, reg, 'me-00001').map((d) => d.deviceId)).toEqual(['zzzz-0001']);
  });
});
