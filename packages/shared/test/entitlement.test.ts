import { describe, expect, it } from 'vitest';
import {
  accessModeOf, accessModesFor, addUsage, fetchAirQuality, fetchWeather, meteoRequest, resolveMeteoAccess, createLifeFetcher, entitlementCovers, fetchBusEta, fetchRail, memoryLifeStore, PAID_PLATFORMS, platformOfUrl, pollBuses, refreshLife,
  resolveAccess, resolveTdxAccess, signUnlockCode, unlockKeyPair, usageCost, utf8Length, verifyUnlockCode, type Entitlement, type LifeFetch, type UnlockPayload,
} from '../src';

// 測試用金鑰（固定種子，不是正式金鑰）
const kp = unlockKeyPair(new Uint8Array(32).fill(7));
const other = unlockKeyPair(new Uint8Array(32).fill(9));
const today = '2026-11-20';
const payload = (over: Partial<UnlockPayload> = {}): UnlockPayload => ({ v: 2, id: 'u1', plan: 'opendata', platforms: { tdx: ['rail', 'bus'] }, exp: '2027-11-20', ...over });

describe('解鎖碼（Ed25519 簽章，離線驗證）', () => {
  it('供應商簽發的碼可以通過驗證；貼上時的空白換行忽略', () => {
    const code = signUnlockCode(payload(), kp.privateKey);
    expect(verifyUnlockCode(code, kp.publicKey, today)).toEqual({ ok: true, payload: payload() });
    expect(verifyUnlockCode(`  ${code.slice(0, 20)}\n${code.slice(20)} `, kp.publicKey, today).ok).toBe(true);
  });
  it('第一版（只有 TDX）的碼仍可使用', () => {
    const v1 = signUnlockCode({ v: 1, id: 'old', plan: 'tdx', features: ['rail', 'bus'], exp: null }, kp.privateKey);
    expect(verifyUnlockCode(v1, kp.publicKey, today)).toEqual({ ok: true, payload: { v: 2, id: 'old', plan: 'opendata', platforms: { tdx: ['rail', 'bus'] }, exp: null } });
  });
  it('不認得的平台與功能會略過', () => {
    const code = signUnlockCode({ ...payload(), platforms: { tdx: ['rail', 'teleport'], mars: ['x'] } as never }, kp.privateKey);
    expect(verifyUnlockCode(code, kp.publicKey, today)).toMatchObject({ ok: true, payload: { platforms: { tdx: ['rail'] } } });
  });
  it('別的私鑰簽的、被竄改的、過期的、格式錯的都拒絕', () => {
    expect(verifyUnlockCode(signUnlockCode(payload(), other.privateKey), kp.publicKey, today)).toEqual({ ok: false, reason: 'signature' });
    const code = signUnlockCode(payload({ exp: '2026-12-01' }), kp.privateKey);
    const forged = signUnlockCode(payload({ exp: null }), other.privateKey).split('.')[0] + '.' + code.split('.')[1];
    expect(verifyUnlockCode(forged, kp.publicKey, today)).toEqual({ ok: false, reason: 'signature' });
    expect(verifyUnlockCode(signUnlockCode(payload({ exp: '2026-11-19' }), kp.privateKey), kp.publicKey, today)).toEqual({ ok: false, reason: 'expired' });
    expect(verifyUnlockCode(signUnlockCode(payload({ exp: today }), kp.privateKey), kp.publicKey, today).ok).toBe(true);
    expect(verifyUnlockCode('hello', kp.publicKey, today)).toEqual({ ok: false, reason: 'format' });
    expect(verifyUnlockCode(code, null, today)).toEqual({ ok: false, reason: 'noKey' });
  });
});

describe('付費平台共同規則：自己的金鑰（免費）或訂閱線上平台', () => {
  const ent = (over: Partial<Entitlement> = {}): Entitlement => ({ ...payload(), code: 'TDX1-x', at: 0, ...over });
  const base = { platform: 'tdx' as const, feature: 'rail', hasKey: false, entitlement: null, subscriptionUrl: 'https://sub.example.com/', today };

  it('自己的金鑰：有金鑰就能查（解鎖了也不影響）', () => {
    expect(resolveAccess({ ...base, mode: 'byok', hasKey: true })).toEqual({ access: { kind: 'byok' } });
    expect(resolveAccess({ ...base, mode: 'byok', entitlement: ent() })).toEqual({ blocked: 'needKey' });
  });
  it('訂閱：要有效解鎖、含該功能、且有訂閱網址；網址帶平台路徑', () => {
    expect(resolveAccess({ ...base, mode: 'subscription', entitlement: ent() })).toEqual({ access: { kind: 'subscription', baseUrl: 'https://sub.example.com/tdx', code: 'TDX1-x' } });
    expect(resolveAccess({ ...base, mode: 'subscription' })).toEqual({ blocked: 'locked' });
    expect(resolveAccess({ ...base, mode: 'subscription', entitlement: ent({ exp: '2026-11-01' }) })).toEqual({ blocked: 'locked' });
    expect(resolveAccess({ ...base, mode: 'subscription', entitlement: ent({ platforms: { tdx: ['bus'] } }) })).toEqual({ blocked: 'locked' });
    expect(resolveAccess({ ...base, mode: 'subscription', entitlement: ent(), subscriptionUrl: null })).toEqual({ blocked: 'subscriptionUnavailable' });
    expect(entitlementCovers(ent({ exp: null }), today, 'tdx', 'bus')).toBe(true);
  });
  it('TDX：自己的金鑰帶上 Client ID／Secret', () => {
    const keys = { clientId: 'id', clientSecret: 's' };
    expect(resolveTdxAccess({ mode: 'byok', keys, entitlement: null, subscriptionUrl: null, today, feature: 'rail' })).toEqual({ access: { kind: 'byok', keys } });
  });
  it('設定裡的模式（相容舊版 tdxMode）', () => {
    expect(accessModeOf({}, 'tdx')).toBe('byok');
    expect(accessModeOf({ tdxMode: 'provider' }, 'tdx')).toBe('subscription');
    expect(accessModeOf({ accessModes: { tdx: 'byok' }, tdxMode: 'provider' }, 'tdx')).toBe('byok');
  });
  it('每個付費平台都登記了功能與計費規則', () => {
    for (const p of Object.values(PAID_PLATFORMS)) {
      expect(Object.keys(p.features).length).toBeGreaterThan(0);
      expect(p.cost ? p.cost.callsPerUnit > 0 : !!p.costNote).toBe(true);
      expect(p.signupUrl).toMatch(/^https:\/\//);
    }
  });
});

describe('訂閱的請求', () => {
  function fake() {
    const calls: Array<{ url: string; headers?: Record<string, string> }> = [];
    const fn: LifeFetch = async (url, init) => {
      calls.push({ url, headers: init?.headers });
      const body = url.includes('/Bus/') ? '[{"RouteName":{"Zh_tw":"235"},"Direction":0,"EstimateTime":180,"StopStatus":0}]' : url.includes('/THSR/') ? '[]' : '{"TrainTimetables":[]}';
      return { status: 200, headers: { get: () => null }, text: async () => body };
    };
    return { fn, calls };
  }
  const sub = { kind: 'subscription' as const, baseUrl: 'https://sub.example.com/tdx', code: 'TDX1-abc' };

  it('時刻表與公車走訂閱代理、帶解鎖碼，不換 TDX 權杖', async () => {
    const { fn, calls } = fake();
    const f = createLifeFetcher({ fetch: fn, store: memoryLifeStore(), now: () => 0 });
    expect((await fetchRail(f, 'TRA', '1000', '1210', today, 'auto', sub, 0)).status).toBe('fresh');
    expect((await fetchBusEta(f, sub, 'Taipei', '1001', 0)).data?.[0]).toMatchObject({ route: '235', minutes: 3 });
    expect(calls.map((c) => c.url.split('?')[0])).toEqual([
      'https://sub.example.com/tdx/api/basic/v3/Rail/TRA/DailyTrainTimetable/OD/1000/to/1210/2026-11-20',
      'https://sub.example.com/tdx/api/basic/v2/Bus/EstimatedTimeOfArrival/City/Taipei/PassThrough/Station/1001',
    ]);
    expect(calls.every((c) => c.headers?.['x-unlock-code'] === 'TDX1-abc' && !c.headers?.authorization)).toBe(true);
    expect(platformOfUrl(calls[0].url, 'https://sub.example.com')).toBe('tdx');
    expect(platformOfUrl('https://tdx.transportdata.tw/api/basic/x', 'https://sub.example.com')).toBeNull();
  });

  it('不能查時回傳原因、不發請求（未解鎖不會偷偷用別的方式）', async () => {
    const { fn, calls } = fake();
    const f = createLifeFetcher({ fetch: fn, store: memoryLifeStore(), now: () => 0 });
    expect(await fetchRail(f, 'THSR', '1000', '1040', today, 'auto', { blocked: 'locked' })).toMatchObject({ status: 'error', error: 'locked' });
    const settings = { locations: [], rails: [{ id: 'r', kind: 'TRA' as const, from: '1000', to: '1210' }], buses: [{ id: 'b', city: 'Taipei', stationId: '1', name: 'x' }], fuel: null };
    await refreshLife(f, settings, { tdx: { clientId: 'id', clientSecret: 's' } }, 0, 'auto', { rail: { blocked: 'subscriptionUnavailable' } });
    expect(await pollBuses(f, settings, { tdx: { clientId: 'id', clientSecret: 's' } }, 0, 'auto', { blocked: 'locked' })).toEqual({});
    expect(calls.filter((c) => c.url.includes('tdx'))).toHaveLength(0);
  });

  it('回應位元組數交給用量統計', async () => {
    const { fn } = fake();
    const seen: number[] = [];
    const f = createLifeFetcher({ fetch: fn, store: memoryLifeStore(), now: () => 0, onResponse: (i) => seen.push(i.bytes) });
    await fetchRail(f, 'THSR', '1000', '1040', today, 'auto', sub, 0);
    expect(seen).toEqual([2]);
  });
});

describe('訂閱用量估算（依平台計費規則；TDX：1,500 次或 100 MB 為 1 點，取大者）', () => {
  it('各平台按月累計、換月歸零', () => {
    let u = addUsage(null, 'tdx', '2026-11', 1000);
    u = addUsage(u, 'tdx', '2026-11', 2000);
    expect(u).toEqual({ tdx: { month: '2026-11', calls: 2, bytes: 3000 } });
    expect(addUsage(u, 'tdx', '2026-12', 10)).toEqual({ tdx: { month: '2026-12', calls: 1, bytes: 10 } });
  });
  it('計費單位取次數與流量的大者', () => {
    expect(usageCost('tdx', { month: 'm', calls: 1500, bytes: 0 })).toBe(1);
    expect(usageCost('tdx', { month: 'm', calls: 300, bytes: 200 * 1024 * 1024 })).toBe(2);
    expect(usageCost('tdx', null)).toBe(0);
    // 按方案月費計的平台不估點數
    expect(usageCost('openMeteo', { month: 'm', calls: 10, bytes: 0 })).toBeNull();
  });
  it('UTF-8 位元組數', () => {
    expect(utf8Length('abc')).toBe(3);
    expect(utf8Length('臺北')).toBe(6);
    expect(utf8Length('😀')).toBe(4);
  });
});

describe('天氣與空品（Open-Meteo）：免費方案、自己的金鑰、訂閱，由使用者選擇', () => {
  const FREE = 'https://api.open-meteo.com/v1/forecast?latitude=25.03&longitude=121.54';
  it('三種方式都可以選，預設免費（非商業）', () => {
    expect(accessModesFor('openMeteo')).toEqual(['free', 'byok', 'subscription']);
    expect(accessModesFor('tdx')).toEqual(['byok', 'subscription']);
    expect(accessModeOf({}, 'openMeteo')).toBe('free');
    // TDX 沒有免費方案：設定成 free 也視為自己的金鑰
    expect(accessModeOf({ accessModes: { tdx: 'free' } }, 'tdx')).toBe('byok');
  });
  it('網址改寫：免費原樣、自己的金鑰改商用主機加 apikey、訂閱走代理帶解鎖碼', () => {
    expect(meteoRequest(FREE, { kind: 'free' })).toEqual({ url: FREE });
    expect(meteoRequest(FREE, { kind: 'byok', apiKey: 'k&1' })).toEqual({ url: 'https://customer-api.open-meteo.com/v1/forecast?latitude=25.03&longitude=121.54&apikey=k%261' });
    expect(meteoRequest('https://air-quality-api.open-meteo.com/v1/air-quality?x=1', { kind: 'byok', apiKey: 'k' }).url).toBe('https://customer-air-quality-api.open-meteo.com/v1/air-quality?x=1&apikey=k');
    expect(meteoRequest(FREE, { kind: 'subscription', baseUrl: 'https://sub.example.com/openMeteo', code: 'TDX1-c' }))
      .toEqual({ url: 'https://sub.example.com/openMeteo/api/v1/forecast?latitude=25.03&longitude=121.54', headers: { 'x-unlock-code': 'TDX1-c' } });
    expect(platformOfUrl('https://sub.example.com/openMeteo/api/v1/forecast', 'https://sub.example.com')).toBe('openMeteo');
  });
  it('判斷：自己的金鑰沒填就不查；訂閱要解鎖含天氣或空品', () => {
    const base = { apiKey: null, entitlement: null, subscriptionUrl: 'https://sub.example.com', today, feature: 'weather' as const };
    expect(resolveMeteoAccess({ ...base, mode: 'free' })).toEqual({ access: { kind: 'free' } });
    expect(resolveMeteoAccess({ ...base, mode: 'byok' })).toEqual({ blocked: 'needKey' });
    expect(resolveMeteoAccess({ ...base, mode: 'byok', apiKey: 'k' })).toEqual({ access: { kind: 'byok', apiKey: 'k' } });
    const ent: Entitlement = { ...payload({ platforms: { openMeteo: ['weather'] } }), code: 'c', at: 0 };
    expect(resolveMeteoAccess({ ...base, mode: 'subscription', entitlement: ent })).toEqual({ access: { kind: 'subscription', baseUrl: 'https://sub.example.com/openMeteo', code: 'c' } });
    expect(resolveMeteoAccess({ ...base, mode: 'subscription', entitlement: ent, feature: 'air' })).toEqual({ blocked: 'locked' });
  });
  it('實際送出的請求；不能查時不發請求', async () => {
    const calls: string[] = [];
    const fn: LifeFetch = async (url) => { calls.push(url); return { status: 200, headers: { get: () => null }, text: async () => '{}' }; };
    const f = createLifeFetcher({ fetch: fn, store: memoryLifeStore(), now: () => 0 });
    const loc = { id: 'h', label: '家', district: '臺北市大安區' };
    await fetchWeather(f, loc, 'auto', { kind: 'byok', apiKey: 'k' });
    await fetchAirQuality(f, '臺北市大安區', 'auto', { kind: 'free' });
    expect(calls[0]).toMatch(/^https:\/\/customer-api\.open-meteo\.com\/v1\/forecast\?.*&apikey=k$/);
    expect(calls[1]).toMatch(/^https:\/\/air-quality-api\.open-meteo\.com\//);
    const blocked = await fetchWeather(f, { ...loc, district: '新竹市東區' }, 'auto', { blocked: 'locked' });
    expect(blocked).toMatchObject({ status: 'error', error: 'locked' });
    expect(calls).toHaveLength(2);
  });
});
