import { describe, expect, it } from 'vitest';
import {
  addProviderUsage, createLifeFetcher, entitlementActive, fetchBusEta, fetchRail, memoryLifeStore, pollBuses, providerPoints, refreshLife, resolveTdxAccess,
  signUnlockCode, unlockKeyPair, utf8Length, verifyUnlockCode, type Entitlement, type LifeFetch, type UnlockPayload,
} from '../src';

// 測試用金鑰（固定種子，不是正式金鑰）
const kp = unlockKeyPair(new Uint8Array(32).fill(7));
const other = unlockKeyPair(new Uint8Array(32).fill(9));
const today = '2026-11-20';
const payload = (over: Partial<UnlockPayload> = {}): UnlockPayload => ({ v: 1, id: 'u1', plan: 'tdx', features: ['rail', 'bus'], exp: '2027-11-20', ...over });

describe('解鎖碼（Ed25519 簽章，離線驗證）', () => {
  it('供應商簽發的碼可以通過驗證', () => {
    const code = signUnlockCode(payload(), kp.privateKey);
    expect(code.startsWith('TDX1-')).toBe(true);
    expect(verifyUnlockCode(code, kp.publicKey, today)).toEqual({ ok: true, payload: payload() });
    // 前後空白、換行（從訊息貼上）也可以
    expect(verifyUnlockCode(`  ${code.slice(0, 20)}\n${code.slice(20)} `, kp.publicKey, today).ok).toBe(true);
  });
  it('別的私鑰簽的、被竄改的、過期的、格式錯的都拒絕', () => {
    expect(verifyUnlockCode(signUnlockCode(payload(), other.privateKey), kp.publicKey, today)).toEqual({ ok: false, reason: 'signature' });
    const code = signUnlockCode(payload({ exp: '2026-12-01' }), kp.privateKey);
    const forged = signUnlockCode(payload({ exp: null }), other.privateKey).split('.')[0] + '.' + code.split('.')[1];
    expect(verifyUnlockCode(forged, kp.publicKey, today)).toEqual({ ok: false, reason: 'signature' });
    expect(verifyUnlockCode(signUnlockCode(payload({ exp: '2026-11-19' }), kp.privateKey), kp.publicKey, today)).toEqual({ ok: false, reason: 'expired' });
    expect(verifyUnlockCode(signUnlockCode(payload({ exp: today }), kp.privateKey), kp.publicKey, today).ok).toBe(true);
    expect(verifyUnlockCode('hello', kp.publicKey, today)).toEqual({ ok: false, reason: 'format' });
    expect(verifyUnlockCode('TDX1-abc', kp.publicKey, today)).toEqual({ ok: false, reason: 'format' });
    expect(verifyUnlockCode(code, null, today)).toEqual({ ok: false, reason: 'noKey' });
  });
});

describe('用哪種方式查 TDX', () => {
  const ent = (over: Partial<Entitlement> = {}): Entitlement => ({ ...payload(), code: 'TDX1-x', at: 0, ...over });
  const keys = { clientId: 'id', clientSecret: 's' };
  const base = { keys: null, entitlement: null, providerUrl: 'https://tdx.example.com/', today, feature: 'rail' as const };

  it('自己的金鑰：免費，有金鑰就能查', () => {
    expect(resolveTdxAccess({ ...base, mode: 'byok', keys })).toEqual({ access: { kind: 'byok', keys } });
    expect(resolveTdxAccess({ ...base, mode: 'byok' })).toEqual({ blocked: 'needKey' });
    // 解鎖了但選自己的金鑰：仍用自己的金鑰
    expect(resolveTdxAccess({ ...base, mode: 'byok', entitlement: ent() })).toEqual({ blocked: 'needKey' });
  });
  it('供應商服務：要有效解鎖且有代理網址', () => {
    expect(resolveTdxAccess({ ...base, mode: 'provider', entitlement: ent() })).toEqual({ access: { kind: 'provider', baseUrl: 'https://tdx.example.com', code: 'TDX1-x' } });
    expect(resolveTdxAccess({ ...base, mode: 'provider' })).toEqual({ blocked: 'locked' });
    expect(resolveTdxAccess({ ...base, mode: 'provider', entitlement: ent({ exp: '2026-11-01' }) })).toEqual({ blocked: 'locked' });
    expect(resolveTdxAccess({ ...base, mode: 'provider', entitlement: ent({ features: ['bus'] }) })).toEqual({ blocked: 'locked' });
    expect(resolveTdxAccess({ ...base, mode: 'provider', entitlement: ent(), providerUrl: null })).toEqual({ blocked: 'providerUnavailable' });
    expect(entitlementActive(ent({ exp: null }), today, 'bus')).toBe(true);
  });
});

describe('供應商服務的請求', () => {
  function fake() {
    const calls: Array<{ url: string; headers?: Record<string, string> }> = [];
    const fn: LifeFetch = async (url, init) => {
      calls.push({ url, headers: init?.headers });
      const body = url.includes('/Bus/') ? '[{"RouteName":{"Zh_tw":"235"},"Direction":0,"EstimateTime":180,"StopStatus":0}]' : url.includes('/THSR/') ? '[]' : '{"TrainTimetables":[]}';
      return { status: 200, headers: { get: () => null }, text: async () => body };
    };
    return { fn, calls };
  }
  const provider = { kind: 'provider' as const, baseUrl: 'https://tdx.example.com', code: 'TDX1-abc' };

  it('時刻表與公車走代理網址、帶解鎖碼，不換 TDX 權杖', async () => {
    const { fn, calls } = fake();
    const f = createLifeFetcher({ fetch: fn, store: memoryLifeStore(), now: () => 0 });
    expect((await fetchRail(f, 'TRA', '1000', '1210', today, 'auto', provider, 0)).status).toBe('fresh');
    expect((await fetchBusEta(f, provider, 'Taipei', '1001', 0)).data?.[0]).toMatchObject({ route: '235', minutes: 3 });
    expect(calls.map((c) => c.url.split('?')[0])).toEqual([
      'https://tdx.example.com/api/basic/v3/Rail/TRA/DailyTrainTimetable/OD/1000/to/1210/2026-11-20',
      'https://tdx.example.com/api/basic/v2/Bus/EstimatedTimeOfArrival/City/Taipei/PassThrough/Station/1001',
    ]);
    expect(calls.every((c) => c.headers?.['x-unlock-code'] === 'TDX1-abc' && !c.headers?.authorization)).toBe(true);
  });

  it('不能查時回傳原因、不發請求（未解鎖不會偷偷用別的方式）', async () => {
    const { fn, calls } = fake();
    const f = createLifeFetcher({ fetch: fn, store: memoryLifeStore(), now: () => 0 });
    expect(await fetchRail(f, 'THSR', '1000', '1040', today, 'auto', { blocked: 'locked' })).toMatchObject({ status: 'error', error: 'locked' });
    const settings = { locations: [], rails: [{ id: 'r', kind: 'TRA' as const, from: '1000', to: '1210' }], buses: [{ id: 'b', city: 'Taipei', stationId: '1', name: 'x' }], fuel: null };
    await refreshLife(f, settings, { tdx: { clientId: 'id', clientSecret: 's' } }, 0, 'auto', { blocked: 'providerUnavailable' });
    expect(await pollBuses(f, settings, { tdx: { clientId: 'id', clientSecret: 's' } }, 0, 'auto', { blocked: 'locked' })).toEqual({});
    expect(calls.filter((c) => c.url.includes('tdx'))).toHaveLength(0);
  });

  it('回應位元組數交給用量統計', async () => {
    const { fn } = fake();
    const seen: number[] = [];
    const f = createLifeFetcher({ fetch: fn, store: memoryLifeStore(), now: () => 0, onResponse: (i) => seen.push(i.bytes) });
    await fetchRail(f, 'THSR', '1000', '1040', today, 'auto', provider, 0);
    expect(seen).toEqual([2]);
  });
});

describe('供應商服務用量估算（1,500 次＝1 點、100 MB＝1 點，取大者）', () => {
  it('按月累計、換月歸零', () => {
    let u = addProviderUsage(null, '2026-11', 1000);
    u = addProviderUsage(u, '2026-11', 2000);
    expect(u).toEqual({ month: '2026-11', calls: 2, bytes: 3000 });
    expect(addProviderUsage(u, '2026-12', 10)).toEqual({ month: '2026-12', calls: 1, bytes: 10 });
  });
  it('點數取次數與流量的大者', () => {
    expect(providerPoints({ month: 'm', calls: 1500, bytes: 0 })).toBe(1);
    expect(providerPoints({ month: 'm', calls: 300, bytes: 200 * 1024 * 1024 })).toBe(2);
    expect(providerPoints(null)).toBe(0);
  });
  it('UTF-8 位元組數', () => {
    expect(utf8Length('abc')).toBe(3);
    expect(utf8Length('臺北')).toBe(6);
    expect(utf8Length('😀')).toBe(4);
  });
});
